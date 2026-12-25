#!/usr/bin/env node
// Profi Farmář — denní reel (IG + FB + YouTube přes Buffer). Celá mechanika běhu v jednom
// skriptu, aby ji model (i Haiku) jen spouštěl a četl výsledek. Model dělá jen to, co skript
// neumí: zkrácený titulek, první větu popisku a region.
//
// Použití (cesty relativně ke složce skillu):
//   node scripts/reels.mjs check
//   node scripts/reels.mjs candidates
//   node scripts/reels.mjs run <plan.json> [--dry-run]
//
// Výstup: lidsky čitelné řádky + na konci řádek `RESULT {json}`.
// Exit kódy: 0 = OK, 1 = selhalo (nic nevyšlo), 2 = hotovo s problémy (řádky HLÁSIT:).
// PF_DRY_RUN=1 v prostředí vynutí dry-run (testovací úlohy nesmí nic vydat).

import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const SKILL_DIR = dirname(dirname(fileURLToPath(import.meta.url)));
const API = 'https://profifarmar.cz/api/webhook.php';
const BUFFER = 'https://mcp.buffer.com/mcp';
const TZ = 'Europe/Prague';
const SLOT = '18:00';
// IG v celou, FB +90 s, YT +180 s (ať Meta nečte souběžné posty jako spam burst).
const CHANNELS = [['instagram', 0], ['facebook', 90], ['youtube', 180]];
const TITLE_MAX = 60;
const FAKT_MAX = 200;
const CLOSING = 'Více si přečtěte v našem novém článku na profifarmar.cz';
const DURATION = 8;
const BRANDS = ['massey ferguson', 'case ih', 'john deere', 'fendt', 'new holland', 'kubota', 'claas', 'valtra', 'bednar', 'kinze', 'precision planting', 'amazone', 'strautmann', 'cutaro', 'kuhn', 'krone', 'rostselmash', 'zetor', 'väderstad', 'horsch', 'lemken', 'pöttinger', 'rauch', 'grimme', 'sms agro', 'agco', 'kverneland', 'monosem', 'joskin', 'tigo', 'farmet', 'maschio', 'gaspardo', 'deutz', 'steyr', 'mccormick', 'landini', 'arbos', 'solis', 'mahindra', 'iseki', 'yanmar', 'goldoni', 'antonio carraro'];
const KATEGORIE = { 1: 'ROSTLINNÁ VÝROBA', 2: 'ŽIVOČIŠNÁ VÝROBA', 3: 'TECHNIKA', 4: 'LEGISLATIVA', 5: 'TRHY & CENY', 6: 'AGROEKOLOGIE' };
const MESICE = ['LEDEN', 'ÚNOR', 'BŘEZEN', 'DUBEN', 'KVĚTEN', 'ČERVEN', 'ČERVENEC', 'SRPEN', 'ZÁŘÍ', 'ŘÍJEN', 'LISTOPAD', 'PROSINEC'];

const args = process.argv.slice(2);
const cmd = args[0];
const DRY = args.includes('--dry-run') || process.env.PF_DRY_RUN === '1';
const TEST = !DRY && (args.includes('--test') || process.env.PF_TEST === '1');
if (DRY) console.log('DRY-RUN: nic se nenahraje ani nenaplánuje');

function out(result, code) { console.log('RESULT ' + JSON.stringify(result)); process.exit(code); }
function fail(msg, extra = {}) { console.log('CHYBA: ' + msg); out({ ok: false, error: msg, ...extra }, 1); }
function need(...vars) {
  const missing = vars.filter((v) => !process.env[v]);
  if (missing.length) fail(`chybí proměnné prostředí: ${missing.join(', ')} (doplň v Environment u úlohy)`);
}
const sleep = (ms) => new Promise((s) => setTimeout(s, ms));

// ---------- čas v Europe/Prague ----------
function pragueParts(date) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour === '24' ? '00' : p.hour}:${p.minute}` };
}
function pragueToDate(ymd, hm) {
  for (const off of [1, 2]) {
    const d = new Date(`${ymd}T${hm}:00+0${off}:00`);
    const p = pragueParts(d);
    if (p.date === ymd && p.time === hm) return d;
  }
  throw new Error(`neplatný pražský čas ${ymd} ${hm}`);
}
function addDays(ymd, n) { const d = new Date(`${ymd}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function parsePublished(s) {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.\d+)?(?:([+-]\d{2})(?::?(\d{2}))?|Z)?$/.exec(s || '');
  if (!m) return null;
  const d = new Date(`${m[1]}T${m[2]}${m[3] ? `${m[3]}:${m[4] || '00'}` : 'Z'}`);
  return isNaN(d) ? null : d;
}

// ---------- Profifarmar API ----------
async function fetchArticles() {
  need('AI_API_KEY');
  const r = await fetch(`${API}?limit=10000`, { headers: { Authorization: `Bearer ${process.env.AI_API_KEY}` }, signal: AbortSignal.timeout(60000) });
  if (r.status === 401) fail('Profifarmar API vrátilo 401 — AI_API_KEY je neplatný');
  if (!r.ok) fail(`Profifarmar API vrátilo HTTP ${r.status}`);
  const j = await r.json();
  return j.data ?? j;
}

// ---------- Buffer ----------
// Buffer hlásí limit požadavků i uvnitř odpovědi (ne jen HTTP 429). Požadavek se pak nezpracoval,
// takže je bezpečné počkat a zkusit znovu, i u create_post.
const RATE_RE = /429|rate.?limit|too many requests/i;
async function buffer(name, a) {
  let r;
  for (let attempt = 1; attempt <= 3; attempt++) {
    r = await bufferOnce(name, a);
    if (!r.error || !RATE_RE.test(r.error) || /NEOPAKUJ/.test(r.error) || attempt === 3) return r;
    console.log('  ⏳ Buffer hlásí limit požadavků, čekám 75 s');
    await sleep(75000);
  }
  return r;
}
async function bufferOnce(name, a) {
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: a } });
  let raw = '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(BUFFER, { method: 'POST', headers: { Authorization: `Bearer ${process.env.BUFFER_API_KEY}`, 'Content-Type': 'application/json', Accept: 'text/event-stream, application/json' }, body, signal: AbortSignal.timeout(120000) });
      raw = await r.text();
      // 429 = Buffer požadavek nezpracoval, takže je bezpečné počkat a zkusit znovu (i u create_post).
      if (r.status === 429 && attempt < 3) {
        const wait = Math.min(Number(r.headers.get('retry-after')) || 60, 180);
        console.log(`  ⏳ Buffer 429 (limit požadavků), čekám ${wait} s`);
        await sleep(wait * 1000);
        continue;
      }
      break;
    } catch (e) {
      if (name === 'create_post') return { error: `timeout/síť: ${e.message} (post možná vznikl, NEOPAKUJ)` };
      if (attempt === 3) return { error: `síť: ${e.message}` };
      await sleep(3000 * attempt);
    }
  }
  const line = raw.split('\n').filter((l) => l.startsWith('data: ')).pop();
  let j;
  try { j = JSON.parse(line ? line.slice(6) : raw); } catch { return { error: `nečitelná odpověď: ${raw.slice(0, 200)}` }; }
  if (j.error) return { error: JSON.stringify(j.error).slice(0, 300) };
  const text = j.result?.content?.[0]?.text ?? '';
  if (j.result?.isError || /^MCP error/i.test(text)) return { error: text.slice(0, 300) };
  try { return { data: JSON.parse(text) }; } catch { return { error: text.slice(0, 300) }; }
}
async function bufferSetup() {
  need('BUFFER_API_KEY');
  const acc = await buffer('get_account', {});
  if (acc.error) fail(`Buffer get_account: ${acc.error}`);
  const org = acc.data.organizations?.[0];
  const orgId = org?.organizationId ?? org?.id;
  if (!orgId) fail('Buffer: nenašel jsem organizationId');
  const ch = await buffer('list_channels', { organizationId: orgId });
  if (ch.error) fail(`Buffer list_channels: ${ch.error}`);
  const list = Array.isArray(ch.data) ? ch.data : ch.data.channels ?? [];
  const pick = (s) => list.find((c) => c.service === s && !c.isDisconnected)?.id ?? null;
  return { orgId, instagram: pick('instagram'), facebook: pick('facebook'), youtube: pick('youtube') };
}
// Články, které už reel mají (Buffer, posledních 7 dní, soubor reel_<YYYY-MM>_<id>.mp4).
async function articlesWithReel(orgId) {
  const r = await buffer('list_posts', { organizationId: orgId, status: ['sent', 'scheduled', 'sending', 'error'], first: 100 });
  if (r.error) { console.log(`  ⚠ Buffer list_posts selhal (${r.error}), kontrolu duplicit přeskakuji`); return new Set(); }
  const since = Date.now() - 7 * 86400000;
  const ids = new Set();
  for (const e of r.data.edges ?? []) {
    const n = e.node;
    if (new Date(n.dueAt ?? n.createdAt).getTime() < since) continue;
    const m = /\/reel_\d{4}-\d{2}_([^/]+)\.mp4$/.exec(n.assets?.[0]?.source ?? '');
    if (m) ids.add(m[1]);
  }
  return ids;
}

// ---------- TEST režim (--test nebo PF_TEST=1) ----------
// Posty se v Bufferu uloží jako KONCEPT (saveToDraft) s tagem TEST-HAIKU: projde validace
// Bufferu, ale nic se nepublikuje a nezabírá to frontu (free limit 10). Smazat: příkaz cleanup-test.
const TEST_TAG = 'TEST-HAIKU';
async function testTagId(orgId) {
  const r = await buffer('list_tags', { organizationId: orgId, first: 100 });
  const list = r.data?.edges?.map((e) => e.node) ?? r.data?.tags ?? (Array.isArray(r.data) ? r.data : []);
  const found = list.find((t) => t.name === TEST_TAG);
  if (found) return found.id;
  const c = await buffer('create_tag', { organizationId: orgId, name: TEST_TAG, color: '#999999' });
  const id = c.data?.id ?? c.data?.tag?.id;
  if (!id) fail(`nepodařilo se založit tag ${TEST_TAG}: ${c.error ?? JSON.stringify(c.data).slice(0, 200)}`);
  return id;
}
// Úklid testovacích souborů na Cloudinary: maže JEN public_id začínající SOCIALS/test_ (ostré mají story_/social_/reel_).
async function cleanupCloudinaryTest() {
  const { CLOUDINARY_CLOUD_NAME: cloud, CLOUDINARY_API_KEY: key, CLOUDINARY_API_SECRET: secret } = process.env;
  if (!cloud || !key || !secret) return { deleted: 0, note: 'Cloudinary proměnné chybí, úklid souborů přeskočen' };
  let deleted = 0;
  for (const type of ['image', 'video']) {
    const url = `https://api.cloudinary.com/v1_1/${cloud}/resources/${type}/upload?prefix=${encodeURIComponent('SOCIALS/test_')}`;
    const r = await fetch(url, { method: 'DELETE', headers: { Authorization: 'Basic ' + Buffer.from(`${key}:${secret}`).toString('base64') }, signal: AbortSignal.timeout(60000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { deleted, note: `Cloudinary ${type}: HTTP ${r.status} ${j.error?.message ?? ''}` };
    deleted += Object.values(j.deleted ?? {}).filter((v) => v === 'deleted').length;
  }
  return { deleted };
}
async function cleanupTest() {
  const ch = await bufferSetup();
  const tag = await testTagId(ch.orgId);
  let deleted = 0;
  const problems = [];
  for (let round = 0; round < 10; round++) {
    const r = await buffer('list_posts', { organizationId: ch.orgId, tagIds: [tag], status: ['draft', 'scheduled', 'error', 'sent', 'sending', 'needs_approval'], first: 100 });
    if (r.error) { problems.push(`list_posts: ${r.error}`); break; }
    const nodes = (r.data.edges ?? []).map((e) => e.node);
    if (!nodes.length) break;
    for (const n of nodes) {
      const d = await buffer('delete_post', { postId: n.id });
      if (d.error) problems.push(`smazání ${n.id}: ${d.error}`); else { deleted++; console.log(`  smazán ${n.channelService} ${n.status} ${n.id}`); }
    }
    if (problems.length) break;
  }
  console.log(`Smazáno testovacích postů: ${deleted}`);
  const cl = await cleanupCloudinaryTest().catch((e) => ({ deleted: 0, note: String(e) }));
  console.log(`Smazáno testovacích souborů na Cloudinary: ${cl.deleted}`);
  if (cl.note) problems.push(cl.note);
  for (const p of problems) console.log('HLÁSIT: ' + p);
  out({ ok: !problems.length, deleted, problems }, problems.length ? 2 : 0);
}

// Úloha „PF cover kvalita" zmenšuje covery starších článků (w_600/w_1200). Pro render chceme originál.
function originalCover(u) {
  return u.replace(/(\/image\/upload\/)(?:(?:f_auto,q_auto,w_\d+|q_auto\/f_auto)\/)+/, '$1');
}

// ---------- Cloudinary ----------
async function cloudinaryUploadVideo(mp4, publicId) {
  const { CLOUDINARY_CLOUD_NAME: cloud, CLOUDINARY_API_KEY: key, CLOUDINARY_API_SECRET: secret } = process.env;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const ts = Math.floor(Date.now() / 1000);
    const sig = createHash('sha1').update(`folder=SOCIALS&overwrite=true&public_id=${publicId}&timestamp=${ts}${secret}`).digest('hex');
    const fd = new FormData();
    fd.append('file', new Blob([readFileSync(mp4)], { type: 'video/mp4' }), basename(mp4));
    for (const [k, v] of Object.entries({ api_key: key, timestamp: String(ts), signature: sig, folder: 'SOCIALS', public_id: publicId, overwrite: 'true' })) fd.append(k, v);
    try {
      const r = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/video/upload`, { method: 'POST', body: fd, signal: AbortSignal.timeout(300000) });
      const j = await r.json();
      if (r.ok && j.secure_url) return j.secure_url;
      if (attempt === 2) throw new Error(j.error?.message ?? `HTTP ${r.status}`);
    } catch (e) { if (attempt === 2) throw e; }
    await sleep(5000);
  }
}

// ---------- výběr ----------
function tierOf(a) {
  const t = (a.title ?? '').toLowerCase();
  if (a.category_id === 3 && BRANDS.some((b) => t.includes(b))) return 1;
  if (a.category_id === 3) return 2;
  return 3;
}

async function check() {
  const vars = ['AI_API_KEY', 'BUFFER_API_KEY', 'CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'];
  for (const v of vars) console.log(`${v} ${process.env[v] ? 'OK' : 'CHYBI'}`);
  const missing = vars.filter((v) => !process.env[v]);
  out({ ok: !missing.length, missing }, missing.length ? 1 : 0);
}

// Okno: včera 18:00 → teď (Praha). Redakce píše večer předem a část přeteče přes půlnoc.
async function candidates() {
  const articles = await fetchArticles();
  const now = new Date();
  const from = pragueToDate(addDays(pragueParts(now).date, -1), '18:00');
  const ch = await bufferSetup();
  const done = await articlesWithReel(ch.orgId);
  const rows = articles
    .filter((a) => a.status === 'published' && a.cover_image_url)
    .map((a) => ({ a, d: parsePublished(a.published_at) }))
    .filter((x) => x.d && x.d >= from && x.d <= now)
    .map(({ a, d }) => ({ id: a.id, slug: a.slug, title: a.title, title_len: [...a.title].length, tier: tierOf(a), kategorie: KATEGORIE[a.category_id] ?? 'ZEMĚDĚLSTVÍ', published: `${pragueParts(d).date} ${pragueParts(d).time}`, has_reel: done.has(String(a.id)), t: d.getTime() }))
    .sort((x, y) => x.tier - y.tier || y.t - x.t);
  const pick = rows.find((r) => !r.has_reel) ?? null;
  console.log(`Okno ${pragueParts(from).date} 18:00 → teď. Článků v okně: ${rows.length}`);
  for (const r of rows) console.log(`  ${r === pick ? '→ VYBRAT' : r.has_reel ? '  má reel' : '        '}  tier ${r.tier}  ${r.published}  ${r.kategorie}  [${r.title_len} zn.]  ${r.title}  (id ${r.id})`);
  let perex = null;
  if (pick) {
    console.log(`Článek: https://profifarmar.cz/clanek/${pick.slug}/`);
    try {
      const html = await (await fetch(`https://profifarmar.cz/clanek/${pick.slug}/`, { signal: AbortSignal.timeout(30000) })).text();
      perex = /<meta name="description" content="([^"]*)"/.exec(html)?.[1]?.replace(/&quot;/g, '"').replace(/&amp;/g, '&') ?? null;
    } catch { /* perex je jen pomůcka */ }
    console.log(`Perex: ${perex ?? '(nenačetl se, otevři odkaz)'}`);
  }
  if (!pick) console.log(rows.length ? 'Všechny články v okně už reel mají → dnes skip.' : 'Žádný publikovaný článek v okně → dnes skip.');
  const tierName = { 1: 'brand (technika značky)', 2: 'technika bez značky', 3: 'obecný článek' };
  out({ ok: true, pick: pick && { id: pick.id, title: pick.title, perex, url: `https://profifarmar.cz/clanek/${pick.slug}/`, tier: pick.tier, tier_name: tierName[pick.tier] }, skip: !pick, in_window: rows.length }, 0);
}

function validatePlan(p, a) {
  const errs = [];
  if (!a) return [`článek id ${p.id} neexistuje`];
  if (a.status !== 'published' || !a.cover_image_url) errs.push('článek není published nebo nemá cover');
  const t = (p.titulek ?? '').trim();
  if (!t) errs.push('chybí titulek');
  if ([...t].length > TITLE_MAX) errs.push(`titulek má ${[...t].length} znaků, max ${TITLE_MAX} (cíl ~50) — přeformuluj`);
  if (/…|\.\.\./.test(t)) errs.push('titulek nesmí obsahovat výpustku — přeformuluj');
  const f = (p.fakt ?? '').trim();
  if (!f) errs.push('chybí fakt (první věta popisku)');
  if ([...f].length > FAKT_MAX) errs.push(`fakt má ${[...f].length} znaků, max ${FAKT_MAX}`);
  if (/#/.test(f)) errs.push('fakt nesmí obsahovat hashtagy');
  if (/\p{Extended_Pictographic}/u.test(f)) errs.push('fakt nesmí obsahovat emoji');
  if (/\n/.test(f)) errs.push('fakt musí být jedna věta bez zalomení');
  if (/profifarmar\.cz/i.test(f)) errs.push('fakt nesmí obsahovat odkaz, uzavírací větu přidá skript');
  if (!p.region || !/^[A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ ]{2,20}$/.test(p.region)) errs.push('region musí být velkými písmeny, např. ČR, EU, FRANCIE');
  return errs;
}

function brightness(ffmpeg, cover) {
  try {
    const buf = execFileSync(ffmpeg, ['-v', 'error', '-i', cover, '-vf', 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,crop=900:420:0:1000,format=gray,scale=1:1', '-f', 'rawvideo', '-']);
    return buf[0];
  } catch { return null; }
}

async function run() {
  const planPath = args[1];
  if (!planPath || planPath.startsWith('--')) fail('použití: reels.mjs run <plan.json> [--dry-run]');
  const p = JSON.parse(readFileSync(planPath, 'utf8'));
  const articles = await fetchArticles();
  const a = articles.find((x) => String(x.id) === String(p.id));
  const errs = validatePlan(p, a);
  if (errs.length) { for (const e of errs) console.log('PLÁN: ' + e); out({ ok: false, error: 'neplatný plán — oprav plan.json a spusť znovu', plan_errors: errs }, 1); }
  let ch = null;
  if (!DRY) {
    need('CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET');
    ch = await bufferSetup();
    if (TEST) { ch.testTag = await testTagId(ch.orgId); console.log('TEST: reel jde do Bufferu jako koncepty s tagem TEST-HAIKU'); }
    const done = await articlesWithReel(ch.orgId);
    if (!TEST && done.has(String(a.id))) fail('tenhle článek už reel má (Buffer, posledních 7 dní) — spusť candidates a vezmi jiný');
  }
  const problems = [];
  const work = mkdtempSync(DRY ? '/tmp/reels-dry-' : '/tmp/reels-');
  const pub = parsePublished(a.published_at);
  const pd = pragueParts(pub).date;
  const titulek = p.titulek.trim();
  const kategorie = KATEGORIE[a.category_id] ?? 'ZEMĚDĚLSTVÍ';
  const datum = `${MESICE[Number(pd.slice(5, 7)) - 1]} ${pd.slice(0, 4)} · ${p.region}`;
  const text = `${p.fakt.trim()}\n\n${CLOSING}`;
  const stem = join(work, `reel_${String(a.id).slice(0, 12)}`);
  const res = { id: a.id, slug: a.slug, titulek, kategorie, datum, text };

  // 1) render vrstev + video
  const cov = await fetch(originalCover(a.cover_image_url), { signal: AbortSignal.timeout(90000) });
  if (!cov.ok) fail(`cover HTTP ${cov.status}`);
  const coverPath = `${stem}.cover.bin`;
  writeFileSync(coverPath, Buffer.from(await cov.arrayBuffer()));
  writeFileSync(`${stem}.json`, JSON.stringify({ titulek, kategorie, datum, coverPath, assetsDir: join(SKILL_DIR, 'assets'), layout: 'gradient', columns: 'edge', layers: true }));
  try {
    execFileSync('node', [join(SKILL_DIR, 'scripts', 'render-reel.mjs'), `${stem}.json`, `${stem}.png`], { stdio: 'inherit' });
    const ffmpeg = execFileSync('bash', [join(SKILL_DIR, 'scripts', 'ensure-ffmpeg.sh')], { encoding: 'utf8' }).trim().split('\n').pop();
    res.jas = brightness(ffmpeg, coverPath);
    if (res.jas !== null && res.jas > 140) problems.push(`fotka je pod titulkem světlá (jas ${res.jas}), titulek může být hůř čitelný`);
    execFileSync('bash', [join(SKILL_DIR, 'scripts', 'png-to-reel.sh'), '--overlay', `${stem}.fg.png`, `${stem}.bg.png`, `${stem}.mp4`, String(DURATION)], { stdio: 'inherit' });
  } catch (e) { fail(`render/video selhalo: ${e.message.split('\n')[0]}`); }
  res.mp4 = `${stem}.mp4`;
  if (DRY) {
    console.log(`\n✓ dry-run: video ${res.mp4}, náhled ${stem}.png, jas ${res.jas}`);
    console.log(`  popisek:\n${text}`);
    for (const pr of problems) console.log('HLÁSIT: ' + pr);
    out({ ok: true, dry_run: true, reel: res, problems }, problems.length ? 2 : 0);
  }

  // 2) Cloudinary
  try { res.video = await cloudinaryUploadVideo(res.mp4, `${TEST ? 'test_' : ''}reel_${pd.slice(0, 7)}_${a.id}`); } catch (e) { fail(`Cloudinary upload selhal: ${e.message}`); }

  // 3) Buffer — 18:00 dnes; když už je po 18:00, hned (s pauzou 90 s mezi kanály)
  const now = new Date();
  const slot = pragueToDate(pragueParts(now).date, SLOT);
  const late = slot <= now;
  for (const [service, offset] of CHANNELS) {
    if (!ch[service]) { problems.push(`kanál ${service} v Bufferu chybí nebo je odpojený — reel na něj nešel`); continue; }
    const meta = service === 'instagram' ? { instagram: { type: 'reel', shouldShareToFeed: false, isAiGenerated: true } }
      : service === 'facebook' ? { facebook: { type: 'reel' } }
      : { youtube: { type: 'short', title: titulek.slice(0, 95), categoryId: '22', notifySubscribers: false, isAiGenerated: true } };
    const post = { channelId: ch[service], text, assets: [{ video: { url: res.video, metadata: { title: titulek.slice(0, 95), thumbnailOffset: 1000 } } }], schedulingType: 'automatic', metadata: meta };
    if (TEST) { post.mode = 'customScheduled'; post.dueAt = new Date(Math.max(slot.getTime(), Date.now() + 86400000) + offset * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z'); post.saveToDraft = true; post.tagIds = [ch.testTag]; }
    else if (late) { if (offset) await sleep(90000); post.mode = 'shareNow'; }
    else { post.mode = 'customScheduled'; post.dueAt = new Date(slot.getTime() + offset * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z'); }
    const r = await buffer('create_post', post);
    if (r.error) { res[service] = { error: r.error }; problems.push(`${service}: ${r.error}`); }
    else res[service] = { id: r.data.id ?? r.data.post?.id ?? null, mode: TEST ? 'TEST koncept' : post.mode, due: post.dueAt ?? 'ihned' };
  }
  const okCount = CHANNELS.filter(([s]) => res[s] && !res[s].error).length;
  console.log(`\n${okCount ? '✓' : '✗'} „${titulek}“ (${kategorie}), jas ${res.jas}`);
  console.log(`  video: ${res.video}`);
  for (const [s] of CHANNELS) if (res[s]) console.log(`  ${s}: ${res[s].error ? 'CHYBA ' + res[s].error : `${res[s].mode} ${res[s].due} id ${res[s].id}`}`);
  for (const pr of problems) console.log('HLÁSIT: ' + pr);
  out({ ok: problems.length === 0, reel: res, problems }, okCount === 0 ? 1 : problems.length ? 2 : 0);
}

const cmds = { 'cleanup-test': cleanupTest, check, candidates, run };
if (!cmds[cmd]) fail('neznámý příkaz — použij check | cleanup-test | candidates | run <plan.json>');
cmds[cmd]().catch((e) => fail(e.stack?.split('\n').slice(0, 3).join(' | ') ?? String(e)));
