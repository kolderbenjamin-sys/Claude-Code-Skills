#!/usr/bin/env node
// Profi Farmář — denní feed post (IG + FB přes Buffer). Celá mechanika běhu v jednom skriptu,
// model jen vybere článek a napíše titulek, region a dva popisky.
//
// Použití (cesty relativně ke složce skillu):
//   node scripts/posts.mjs check
//   node scripts/posts.mjs candidates
//   node scripts/posts.mjs run <plan.json> [--dry-run|--test]
//   node scripts/posts.mjs cleanup-test
//
// Vizuál kreslí renderer scripts/render-story.mjs (format "feed", 1080×1334).
// Výstup: řádky pro člověka + na konci `RESULT {json}`. Exit: 0 OK, 1 fatální chyba, 2 částečně / hlásit.

import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const SKILL_DIR = dirname(dirname(fileURLToPath(import.meta.url)));
const RENDERER = join(SKILL_DIR, 'scripts', 'render-story.mjs');
const ASSETS = join(SKILL_DIR, 'assets');
const OLD_LOG = join(SKILL_DIR, 'data', 'posted-social-log.json'); // zamrazená historie, jen pro čtení
const API = 'https://profifarmar.cz/api/webhook.php';
const BUFFER = 'https://mcp.buffer.com/mcp';
const TZ = 'Europe/Prague';
const SLOT = '14:30';
const FB_OFFSET_S = 90;
const TITLE_MAX = 70;
const IG_MAX = 150;  // text bez hashtagů
const FB_MAX = 250;  // text bez hashtagů a odkazu
const EAGER = 'w_1080,c_scale,q_auto:good,f_jpg,fl_progressive:none'; // IG bere jen baseline JPEG
const KATEGORIE = { 1: 'ROSTLINNÁ VÝROBA', 2: 'ŽIVOČIŠNÁ VÝROBA', 3: 'TECHNIKA', 4: 'LEGISLATIVA', 5: 'TRHY & CENY', 6: 'AGROEKOLOGIE' };
const MESICE = ['LEDEN', 'ÚNOR', 'BŘEZEN', 'DUBEN', 'KVĚTEN', 'ČERVEN', 'ČERVENEC', 'SRPEN', 'ZÁŘÍ', 'ŘÍJEN', 'LISTOPAD', 'PROSINEC'];

const args = process.argv.slice(2);
const cmd = args[0];
const DRY = args.includes('--dry-run') || process.env.PF_DRY_RUN === '1';
const TEST = !DRY && (args.includes('--test') || process.env.PF_TEST === '1');
if (DRY) console.log('DRY-RUN: nic se nenahraje ani nenaplánuje');

function out(result, code) {
  console.log('RESULT ' + JSON.stringify(result));
  process.exit(code);
}
function fail(msg, extra = {}) {
  console.log('CHYBA: ' + msg);
  out({ ok: false, error: msg, ...extra }, 1);
}
function need(...vars) {
  const missing = vars.filter((v) => !process.env[v]);
  if (missing.length) fail(`chybí proměnné prostředí: ${missing.join(', ')} (doplň v Environment u úlohy)`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- čas v Europe/Prague ----------
function pragueParts(date) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour === '24' ? '00' : p.hour}:${p.minute}` };
}
// Epoch pro "YYYY-MM-DD HH:MM" v Praze (DST-safe: zkusí oba posuny a vezme ten, který sedí).
function pragueToDate(ymd, hm) {
  for (const off of [1, 2]) {
    const d = new Date(`${ymd}T${hm}:00+0${off}:00`);
    const p = pragueParts(d);
    if (p.date === ymd && p.time === hm) return d;
  }
  throw new Error(`neplatný pražský čas ${ymd} ${hm}`);
}
function addDays(ymd, n) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
// published_at má tvar "2026-08-12 18:19:20+02" (někdy bez zóny = UTC).
function parsePublished(s) {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.\d+)?(?:([+-]\d{2})(?::?(\d{2}))?|Z)?$/.exec(s || '');
  if (!m) return null;
  const off = m[3] ? `${m[3]}:${m[4] || '00'}` : 'Z';
  const d = new Date(`${m[1]}T${m[2]}${off}`);
  return isNaN(d) ? null : d;
}


// ---------- duplicity ----------
// Článek už post má, když: je v zamrazeném logu, nebo v Bufferu leží feed post se souborem
// social_<YYYY-MM>_<id>.jpg, nebo FB text obsahuje odkaz na jeho slug (staré názvy souborů byly podle slugu).
function readOldLog() {
  if (!existsSync(OLD_LOG)) fail(`${OLD_LOG} nenalezen — skill je neúplný, chybí složka data/`);
  return JSON.parse(readFileSync(OLD_LOG, 'utf8'));
}
async function postedKeys(orgId) {
  const ids = new Set();
  const slugs = new Set();
  for (const x of readOldLog()) {
    ids.add(String(x.id));
    const m = /\/clanek\/([^/?#]+)/.exec(x.url ?? '');
    if (m) slugs.add(m[1]);
  }
  let after;
  for (let page = 0; page < 8; page++) { // ~800 postů ≈ 2–3 měsíce, starší historie je v logu
    const r = await buffer('list_posts', { organizationId: orgId, status: ['sent', 'scheduled', 'sending', 'error'], first: 100, ...(after ? { after } : {}) });
    if (r.error) fail(`Buffer list_posts: ${r.error} (bez něj nejde ověřit duplicity)`);
    for (const e of r.data.edges ?? []) {
      const src = e.node.assets?.[0]?.source ?? '';
      if (!/\/social_/.test(src)) continue;
      const m = /\/social_\d{4}-\d{2}_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jpg$/.exec(src);
      if (m) ids.add(m[1]);
      const s = /profifarmar\.cz\/clanek\/([^/\s?#]+)/.exec(e.node.text ?? '');
      if (s) slugs.add(s[1]);
    }
    after = r.data.pageInfo?.hasNextPage ? r.data.pageInfo.endCursor : null;
    if (!after) break;
  }
  return (a) => ids.has(String(a.id)) || slugs.has(a.slug);
}

// ---------- Profifarmar API ----------
async function fetchArticles() {
  need('AI_API_KEY');
  // Bez ?limit vrací API jen 100 záznamů a ne nutně ty nejnovější.
  const r = await fetch(`${API}?limit=10000`, { headers: { Authorization: `Bearer ${process.env.AI_API_KEY}` }, signal: AbortSignal.timeout(60000) });
  if (r.status === 401) fail('Profifarmar API vrátilo 401 — AI_API_KEY je neplatný');
  if (!r.ok) fail(`Profifarmar API vrátilo HTTP ${r.status}`);
  const j = await r.json();
  return j.data ?? j;
}

// ---------- Buffer (MCP přes JSON-RPC) ----------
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
      const r = await fetch(BUFFER, {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.BUFFER_API_KEY}`, 'Content-Type': 'application/json', Accept: 'text/event-stream, application/json' },
        body, signal: AbortSignal.timeout(90000),
      });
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
      // Timeout u create_post neznamená neúspěch — neopakuj zápis naslepo.
      if (name === 'create_post' || name === 'delete_post') return { error: `timeout/síť: ${e.message} (ověř přes list_posts, NEOPAKUJ)` };
      if (attempt === 3) return { error: `síť: ${e.message}` };
      await new Promise((s) => setTimeout(s, 3000 * attempt));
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
  const orgId = org?.organizationId ?? org?.id; // pole se jmenuje organizationId
  if (!orgId) fail('Buffer: nenašel jsem organizationId');
  const ch = await buffer('list_channels', { organizationId: orgId });
  if (ch.error) fail(`Buffer list_channels: ${ch.error}`);
  const list = Array.isArray(ch.data) ? ch.data : ch.data.channels ?? [];
  const pick = (s) => list.find((c) => c.service === s && !c.isDisconnected)?.id ?? null;
  return { orgId, ig: pick('instagram'), fb: pick('facebook') };
}
const LIMIT_RE = /limit|quota|maximum|too many|upgrade|plan/i;

async function createPost(ch, service, text, image, alt, dueIso, testTag = null) {
  const metadata = service === 'instagram'
    ? { instagram: { type: 'post', shouldShareToFeed: true, isAiGenerated: true } }
    : { facebook: { type: 'post' } };
  const base = { channelId: ch, text, assets: [{ image: { url: image, metadata: { altText: alt } } }], schedulingType: 'automatic', metadata };
  if (testTag) {
    const r = await buffer('create_post', { ...base, mode: 'customScheduled', dueAt: dueIso, saveToDraft: true, tagIds: [testTag] });
    return r.error ? { error: r.error } : { id: r.data.id ?? r.data.post?.id ?? null, mode: 'TEST koncept' };
  }
  if (dueIso) {
    const r = await buffer('create_post', { ...base, mode: 'customScheduled', dueAt: dueIso });
    if (!r.error) return { id: r.data.id ?? r.data.post?.id ?? null, mode: 'scheduled' };
    if (!LIMIT_RE.test(r.error)) return { error: r.error };
    console.log(`  ⚠ ${service}: plná fronta Bufferu, posílám ihned (shareNow)`);
  }
  const r = await buffer('create_post', { ...base, mode: 'shareNow' });
  if (r.error) return { error: r.error };
  return { id: r.data.id ?? r.data.post?.id ?? null, mode: dueIso ? 'shareNow (fallback)' : 'shareNow' };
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
async function cloudinaryUpload(pngPath, publicId) {
  need('CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET');
  const { CLOUDINARY_CLOUD_NAME: cloud, CLOUDINARY_API_KEY: key, CLOUDINARY_API_SECRET: secret } = process.env;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const ts = Math.floor(Date.now() / 1000);
    // parametry v podpisu abecedně; file a api_key se nepodepisují
    const sig = createHash('sha1').update(`eager=${EAGER}&folder=SOCIALS&overwrite=true&public_id=${publicId}&timestamp=${ts}${secret}`).digest('hex');
    const fd = new FormData();
    fd.append('file', new Blob([readFileSync(pngPath)], { type: 'image/png' }), basename(pngPath));
    for (const [k, v] of Object.entries({ api_key: key, timestamp: String(ts), signature: sig, folder: 'SOCIALS', public_id: publicId, overwrite: 'true', eager: EAGER })) fd.append(k, v);
    try {
      const r = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, { method: 'POST', body: fd, signal: AbortSignal.timeout(120000) });
      const j = await r.json();
      const url = j.eager?.[0]?.secure_url;
      if (r.ok && url && url.endsWith('.jpg')) return url;
      if (attempt === 2) throw new Error(j.error?.message ?? `HTTP ${r.status}, eager URL chybí`);
    } catch (e) {
      if (attempt === 2) throw e;
    }
    await new Promise((s) => setTimeout(s, 5000));
  }
}

// ---------- příkazy ----------
async function check() {
  const vars = ['AI_API_KEY', 'BUFFER_API_KEY', 'CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'];
  for (const v of vars) console.log(`${v} ${process.env[v] ? 'OK' : 'CHYBI'}`);
  readOldLog();
  if (!existsSync(RENDERER)) fail(`renderer ${RENDERER} chybí`);
  const missing = vars.filter((v) => !process.env[v]);
  if (missing.length) fail(`chybí proměnné prostředí: ${missing.join(', ')} (doplň v Environment u úlohy)`);
  out({ ok: true }, 0);
}

async function perexOf(slug) {
  try {
    const r = await fetch(`https://profifarmar.cz/clanek/${slug}/`, { signal: AbortSignal.timeout(30000) });
    const html = await r.text();
    return /<meta name="description" content="([^"]*)"/.exec(html)?.[1]?.replace(/&quot;/g, '"').replace(/&amp;/g, '&') ?? null;
  } catch { return null; }
}

// Okno: včera 18:00 → teď (Praha). Kandidáti = všechny publikované v okně, které ještě nemají post (bez pevného limitu).
async function candidates() {
  const isPosted = await postedKeys((await bufferSetup()).orgId);
  const articles = await fetchArticles();
  const now = new Date();
  const from = pragueToDate(addDays(pragueParts(now).date, -1), '18:00');
  const inWindow = articles
    .filter((a) => a.status === 'published' && a.cover_image_url)
    .map((a) => ({ a, d: parsePublished(a.published_at) }))
    .filter((x) => x.d && x.d >= from && x.d <= now)
    .sort((x, y) => y.d - x.d);
  const top = inWindow;
  const free = top.filter((x) => !isPosted(x.a));
  console.log(`Okno ${pragueParts(from).date} 18:00 až teď: ${inWindow.length} článků, bez postu: ${free.length}`);
  const rows = [];
  for (const { a, d } of free) {
    const perex = await perexOf(a.slug);
    const r = { id: a.id, title: a.title, kategorie: KATEGORIE[a.category_id] ?? 'ZEMĚDĚLSTVÍ', published: `${pragueParts(d).date} ${pragueParts(d).time}`, perex, url: `https://profifarmar.cz/clanek/${a.slug}/` };
    rows.push(r);
    console.log(`\n${r.published}  ${r.kategorie}  ${r.title}  (id ${r.id})`);
    console.log(`  Perex: ${perex ?? '(nenačetl se, otevři odkaz)'}`);
    console.log(`  Článek: ${r.url}`);
  }
  if (!rows.length) console.log('→ SKIP: žádný vhodný článek v okně, dnes se post nedělá (není to chyba).');
  out({ ok: true, candidates: rows, skip: !rows.length }, 0);
}

function hashtags(s) { return (s.match(/#[\p{L}\p{N}_]+/gu) ?? []); }
function bodyLen(s) { return [...s.replace(/#[\p{L}\p{N}_]+/gu, '').replace(/https?:\/\/\S+/g, '').trim()].length; }

function validatePlan(p, articles, isPosted) {
  const errs = [];
  const a = articles.find((x) => String(x.id) === String(p.id));
  if (!a) return [`článek id ${p.id} neexistuje`];
  if (a.status !== 'published' || !a.cover_image_url) errs.push('článek není published nebo nemá cover');
  if (isPosted(a)) errs.push('článek už post má (Buffer nebo starý log), vyber jiný');
  const t = (p.titulek ?? '').trim();
  if (!t) errs.push('chybí titulek');
  if ([...t].length > TITLE_MAX) errs.push(`titulek má ${[...t].length} znaků, max ${TITLE_MAX}, přeformuluj`);
  if (/…|\.\.\.$/.test(t)) errs.push('titulek nesmí končit výpustkou');
  if (!p.region || !/^[A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ ]{2,20}$/.test(p.region)) errs.push('region musí být velkými písmeny, např. ČR, EU, FRANCIE');
  const ig = (p.ig_text ?? '').trim();
  const fb = (p.fb_text ?? '').trim();
  if (!ig) errs.push('chybí ig_text');
  if (!fb) errs.push('chybí fb_text');
  if (hashtags(ig).length !== 5) errs.push(`ig_text musí mít přesně 5 hashtagů, má ${hashtags(ig).length}`);
  if (!hashtags(ig).map((h) => h.toLowerCase()).includes('#profifarmar')) errs.push('ig_text musí obsahovat #profifarmar');
  if (bodyLen(ig) > IG_MAX) errs.push(`ig_text bez hashtagů má ${bodyLen(ig)} znaků, max ${IG_MAX}`);
  if (/https?:\/\//.test(ig)) errs.push('ig_text nesmí mít odkaz (na IG nejde kliknout)');
  const fh = hashtags(fb).length;
  if (fh < 1 || fh > 2) errs.push(`fb_text musí mít 1 až 2 hashtagy, má ${fh}`);
  if (bodyLen(fb) > FB_MAX) errs.push(`fb_text bez hashtagů má ${bodyLen(fb)} znaků, max ${FB_MAX}`);
  if (/https?:\/\//.test(fb)) errs.push('fb_text bez odkazu, odkaz na článek přidá skript sám');
  if (/ProfiFarmář/.test(ig + fb)) errs.push('značka se píše "Profi Farmář" (s mezerou)');
  return errs;
}

function pngSize(path) {
  const b = readFileSync(path);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

async function run() {
  const planPath = args[1];
  if (!planPath || planPath.startsWith('--')) fail('použití: posts.mjs run <plan.json> [--dry-run|--test]');
  const p = JSON.parse(readFileSync(planPath, 'utf8'));
  const ch = await bufferSetup();
  const articles = await fetchArticles();
  const errs = validatePlan(p, articles, await postedKeys(ch.orgId));
  if (errs.length) {
    for (const e of errs) console.log('PLÁN: ' + e);
    out({ ok: false, error: 'neplatný plán, oprav plan.json a spusť znovu', plan_errors: errs }, 1);
  }
  const a = articles.find((x) => String(x.id) === String(p.id));
  if (!DRY) {
    need('CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET');
    if (TEST) { ch.testTag = await testTagId(ch.orgId); console.log('TEST: posty jdou do Bufferu jako koncepty s tagem TEST-HAIKU'); }
    if (!ch.ig && !ch.fb) fail('v Bufferu chybí Instagram i Facebook kanál');
  }
  const problems = [];
  if (!DRY && !ch.ig) problems.push('kanál instagram v Bufferu chybí nebo je odpojený');
  if (!DRY && !ch.fb) problems.push('kanál facebook v Bufferu chybí nebo je odpojený');

  const now = new Date();
  const today = pragueParts(now).date;
  let due = pragueToDate(TEST ? addDays(today, 1) : today, SLOT); // TEST koncept musí mít budoucí čas
  const late = !TEST && due <= now; // slot už dnes uplynul → ihned
  const pub = parsePublished(a.published_at);
  const pd = pragueParts(pub).date;
  const url = `https://profifarmar.cz/clanek/${a.slug}/`;
  const kategorie = KATEGORIE[a.category_id] ?? 'ZEMĚDĚLSTVÍ';
  const titulek = p.titulek.trim();
  const datum = `${MESICE[Number(pd.slice(5, 7)) - 1]} ${pd.slice(0, 4)} · ${p.region}`;
  const fullId = String(a.id).replace(/[^A-Za-z0-9-]/g, '');
  const publicId = `${TEST ? 'test_' : ''}social_${pd.slice(0, 7)}_${fullId}`;
  const fbText = `${p.fb_text.trim()}\n${url}`;
  const r = { id: a.id, titulek, kategorie, datum, url, slot: late ? 'ihned (slot uplynul)' : `${pragueParts(due).date} ${SLOT}`, ig_text: p.ig_text.trim(), fb_text: fbText };

  const workDir = mkdtempSync(DRY ? '/tmp/posts-dry-' : '/tmp/posts-');
  try {
    const cov = await fetch(originalCover(a.cover_image_url), { signal: AbortSignal.timeout(90000) });
    if (!cov.ok) throw new Error(`cover HTTP ${cov.status}`);
    const coverPath = join(workDir, 'cover.bin');
    writeFileSync(coverPath, Buffer.from(await cov.arrayBuffer()));
    const cfgPath = join(workDir, 'post.json');
    const png = join(workDir, 'post.png');
    writeFileSync(cfgPath, JSON.stringify({ titulek, kategorie, datum, coverPath, assetsDir: ASSETS, format: 'feed' }));
    execFileSync('node', [RENDERER, cfgPath, png], { stdio: 'inherit' });
    const [w, h] = pngSize(png);
    if (w !== 1080 || h !== 1334) throw new Error(`render má ${w}×${h}, čekal jsem 1080×1334`);
    r.png = png;
    if (DRY) {
      r.status = 'dry-run';
    } else {
      r.image = await cloudinaryUpload(png, publicId);
      for (const [service, chId, offset, text] of [['instagram', ch.ig, 0, r.ig_text], ['facebook', ch.fb, FB_OFFSET_S, fbText]]) {
        if (!chId) continue;
        let dueIso = null;
        if (late) { if (service === 'facebook' && ch.ig) await sleep(FB_OFFSET_S * 1000); }
        else dueIso = new Date(due.getTime() + offset * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
        const res = await createPost(chId, service, text, r.image, titulek, dueIso, ch.testTag ?? null);
        r[service] = res;
        if (res.error) problems.push(`${service} post se nenaplánoval: ${res.error}`);
        else if (res.mode === 'shareNow (fallback)') problems.push(`${service} post šel ven ihned (plná fronta Bufferu), ne v ${SLOT}`);
      }
      r.status = ['instagram', 'facebook'].some((s) => r[s] && !r[s].error) ? 'ok' : 'failed';
    }
  } catch (e) {
    r.status = 'failed';
    r.error = e.message;
    problems.push(`post selhal: ${e.message}`);
  }
  console.log(`\n${r.status === 'failed' ? '✗' : '✓'} ${r.slot}  „${titulek}“ (${kategorie})`);
  if (r.image) console.log(`    obrázek: ${r.image}`);
  if (r.png && DRY) console.log(`    náhled: ${r.png}`);
  for (const s of ['instagram', 'facebook']) if (r[s]) console.log(`    ${s}: ${r[s].error ? 'CHYBA ' + r[s].error : r[s].mode + ' id ' + r[s].id}`);
  if (r.error) console.log(`    CHYBA: ${r.error}`);
  for (const x of problems) console.log('HLÁSIT: ' + x);
  out({ ok: problems.length === 0, dry_run: DRY, test: TEST, post: r, problems }, r.status === 'failed' ? 1 : problems.length ? 2 : 0);
}

const cmds = { 'cleanup-test': cleanupTest, check, candidates, run };
if (!cmds[cmd]) fail('neznámý příkaz, použij check | candidates | run <plan.json> | cleanup-test');
cmds[cmd]().catch((e) => fail(e.stack?.split('\n').slice(0, 3).join(' | ') ?? String(e)));
