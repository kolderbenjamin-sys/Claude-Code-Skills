#!/usr/bin/env node
// Profi Farmář — denní story (IG + FB přes Buffer). Celá mechanika běhu v jednom skriptu,
// aby ji model (i Haiku) jen spouštěl a četl výsledek. Model dělá jen to, co skript neumí:
// zkracuje titulky a určuje region. Story dostávají jen nové články (včera + dnes), starší se nedoplňují.
//
// Použití (cesty relativně ke složce skillu):
//   node scripts/stories.mjs check
//   node scripts/stories.mjs repair  [--dry-run]
//   node scripts/stories.mjs candidates
//   node scripts/stories.mjs run <plan.json> [--dry-run]
//
// Výstup: lidsky čitelné řádky + na konci řádek `RESULT {json}`.
// Exit kódy: 0 = vše OK, 1 = fatální chyba (nic se nevydalo), 2 = částečný úspěch / co hlásit.

import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const SKILL_DIR = dirname(dirname(fileURLToPath(import.meta.url)));
const LOG_PATH = join(SKILL_DIR, 'data', 'posted-stories-log.json'); // zamrazená historie, jen pro čtení
const API = 'https://profifarmar.cz/api/webhook.php';
const BUFFER = 'https://mcp.buffer.com/mcp';
const TZ = 'Europe/Prague';
// Sloty: IG v celou, FB o 90 s později (ať Meta nečte IG+FB naráz jako spam burst).
const SLOTS = ['06:30', '12:00', '20:00']; // pro 1 až 3 story; při víc story se sloty rovnoměrně rozloží (slotsFor)
function slotsFor(n) {
  if (n <= SLOTS.length) return SLOTS.slice(0, Math.max(n, 1));
  const od = 6 * 60 + 30, doo = 20 * 60, krok = (doo - od) / (n - 1);
  return Array.from({ length: n }, (_, i) => { const m = Math.round(od + i * krok); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; });
}
const FB_OFFSET_S = 90;
const TITLE_MAX = 70;
const EAGER = 'w_1080,c_scale,q_auto:good,f_jpg,fl_progressive:none'; // IG bere jen baseline JPEG
const KATEGORIE = { 1: 'ROSTLINNÁ VÝROBA', 2: 'ŽIVOČIŠNÁ VÝROBA', 3: 'TECHNIKA', 4: 'LEGISLATIVA', 5: 'TRHY & CENY', 6: 'AGROEKOLOGIE' };
const MESICE = ['LEDEN', 'ÚNOR', 'BŘEZEN', 'DUBEN', 'KVĚTEN', 'ČERVEN', 'ČERVENEC', 'SRPEN', 'ZÁŘÍ', 'ŘÍJEN', 'LISTOPAD', 'PROSINEC'];

const args = process.argv.slice(2);
const cmd = args[0];
// PF_DRY_RUN=1 v prostředí vynutí dry-run u všech příkazů (testovací úlohy nesmí nic vydat).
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

// ---------- log ----------
function readLog() {
  if (!existsSync(LOG_PATH)) fail(`${LOG_PATH} nenalezen — skill je neúplný, chybí složka data/`);
  return JSON.parse(readFileSync(LOG_PATH, 'utf8'));
}

// Články, které už story mají: starý log (jen pro čtení, historie do přechodu)
// + Buffer, kde soubor story_<YYYY-MM>_<id článku>.jpg nese ID článku.
async function storiedIds(orgId) {
  const ids = new Set(readLog().map((x) => String(x.id)));
  let after;
  // ~600 postů ≈ 2 měsíce; starší historie je v zamrazeném logu
  for (let page = 0; page < 6; page++) {
    const r = await buffer('list_posts', { organizationId: orgId, status: ['sent', 'scheduled', 'sending', 'error'], first: 100, ...(after ? { after } : {}) });
    if (r.error) fail(`Buffer list_posts: ${r.error} (bez něj nejde ověřit duplicity)`);
    for (const e of r.data.edges ?? []) {
      const m = /\/story_\d{4}-\d{2}_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jpg$/.exec(e.node.assets?.[0]?.source ?? '');
      if (m) ids.add(m[1]);
    }
    after = r.data.pageInfo?.hasNextPage ? r.data.pageInfo.endCursor : null;
    if (!after) break;
  }
  return ids;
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

async function createStory(ch, service, image, alt, dueIso, link, testTag = null) {
  const metadata = service === 'instagram'
    ? { instagram: { type: 'story', shouldShareToFeed: false, link, isAiGenerated: true } }
    : { facebook: { type: 'story' } };
  const base = { channelId: ch, assets: [{ image: { url: image, metadata: { altText: alt } } }], schedulingType: 'automatic', metadata };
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
  const missing = vars.filter((v) => !process.env[v]);
  for (const v of vars) console.log(`${v} ${process.env[v] ? 'OK' : 'CHYBI'}`);
  readLog();
  if (missing.length) out({ ok: false, missing }, 1);
  out({ ok: true }, 0);
}

async function candidates() {
  const done = await storiedIds((await bufferSetup()).orgId);
  const articles = await fetchArticles();
  const now = new Date();
  const today = pragueParts(now).date;
  const yesterday = addDays(today, -1);
  const rows = articles
    .filter((a) => a.status === 'published' && a.cover_image_url && !done.has(String(a.id)))
    .map((a) => ({ a, d: parsePublished(a.published_at) }))
    .filter((x) => x.d)
    .sort((x, y) => y.d - x.d)
    .map(({ a, d }) => {
      const pd = pragueParts(d).date;
      return {
        id: a.id, title: a.title, title_len: [...a.title].length,
        kategorie: KATEGORIE[a.category_id] ?? 'ZEMĚDĚLSTVÍ',
        published: `${pd} ${pragueParts(d).time}`,
        age_days: Math.floor((now - d) / 86400000),
        fresh: pd === today || pd === yesterday,
      };
    });
  const fresh = rows.filter((r) => r.fresh);
  console.log(`Dnes ${today}. Nové (včera + dnes, ještě bez story): ${fresh.length}`);
  for (const r of fresh) console.log(`  NOVÝ ${r.published}  ${r.kategorie}  [${r.title_len} zn.]  ${r.title}  (id ${r.id})`);
  if (!fresh.length) console.log('→ SKIP: žádný nový článek, dnes story nejsou.');
  out({ ok: true, today, fresh, skip: !fresh.length }, 0);
}

function validatePlan(plan, articles, done) {
  const errs = [];
  const byId = new Map(articles.map((a) => [String(a.id), a]));
  if (!Array.isArray(plan.stories) || plan.stories.length === 0) errs.push('plan.stories musí být neprázdné pole');
  const seen = new Set();
  const today = pragueParts(new Date()).date;
  const yesterday = addDays(today, -1);
  for (const [i, s] of (plan.stories ?? []).entries()) {
    const n = `story ${i + 1}`;
    const a = byId.get(String(s.id));
    if (!a) { errs.push(`${n}: článek id ${s.id} neexistuje`); continue; }
    if (a.status !== 'published' || !a.cover_image_url) errs.push(`${n}: článek není published nebo nemá cover`);
    const d = parsePublished(a.published_at);
    if (!d || ![today, yesterday].includes(pragueParts(d).date)) errs.push(`${n}: článek není nový (story jen ze včerejška a dneška)`);
    if (done.has(String(s.id))) errs.push(`${n}: článek už story měl (našel jsem ji v Bufferu nebo starém logu)`);
    if (seen.has(String(s.id))) errs.push(`${n}: stejný článek dvakrát`);
    seen.add(String(s.id));
    const t = (s.titulek ?? '').trim();
    if (!t) errs.push(`${n}: chybí titulek`);
    if ([...t].length > TITLE_MAX) errs.push(`${n}: titulek má ${[...t].length} znaků, max ${TITLE_MAX} — přeformuluj`);
    if (/…|\.\.\.$/.test(t)) errs.push(`${n}: titulek nesmí končit výpustkou — přeformuluj`);
    if (!s.region || !/^[A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ ]{2,20}$/.test(s.region)) errs.push(`${n}: region musí být velkými písmeny, např. ČR, EU, FRANCIE`);
  }
  return errs;
}

function pngSize(path) {
  const b = readFileSync(path);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

async function run() {
  const planPath = args[1];
  if (!planPath || planPath.startsWith('--')) fail('použití: stories.mjs run <plan.json> [--dry-run]');
  const plan = JSON.parse(readFileSync(planPath, 'utf8'));
  const ch0 = await bufferSetup();
  const articles = await fetchArticles();
  const errs = validatePlan(plan, articles, await storiedIds(ch0.orgId));
  if (errs.length) {
    for (const e of errs) console.log('PLÁN: ' + e);
    out({ ok: false, error: 'neplatný plán — oprav plan.json a spusť znovu', plan_errors: errs }, 1);
  }
  const byId = new Map(articles.map((a) => [String(a.id), a]));
  let ch = null;
  if (!DRY) {
    need('CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET');
    ch = ch0;
    if (TEST) { ch.testTag = await testTagId(ch.orgId); console.log('TEST: story jdou do Bufferu jako koncepty s tagem TEST-HAIKU'); }
    if (!ch.ig && !ch.fb) fail('v Bufferu chybí Instagram i Facebook kanál');
  }
  const now = new Date();
  const today = pragueParts(now).date;
  // Sloty dnes; uplynulé se posunou na zítřek. Seřazeno chronologicky, novější článek do dřívějšího slotu.
  const slots = slotsFor(plan.stories.length).map((hm) => {
    let d = pragueToDate(today, hm);
    if (d <= now) d = pragueToDate(addDays(today, 1), hm);
    return { hm, d };
  }).sort((x, y) => x.d - y.d);

  mkdirSync('/tmp', { recursive: true });
  const workDir = mkdtempSync(DRY ? '/tmp/stories-dry-' : '/tmp/stories-'); // vlastní složka na běh, souběžné běhy si nepřepisují soubory
  const results = [];
  const problems = [];
  const missingChannels = [];
  if (ch && !ch.ig) missingChannels.push('instagram');
  if (ch && !ch.fb) missingChannels.push('facebook');
  for (const m of missingChannels) problems.push(`kanál ${m} v Bufferu chybí nebo je odpojený`);

  for (const [i, s] of plan.stories.entries()) {
    const a = byId.get(String(s.id));
    const slot = slots[i];
    const pub = parsePublished(a.published_at);
    const pm = Number(pragueParts(pub).date.slice(5, 7));
    const datum = `${MESICE[pm - 1]} ${pragueParts(pub).date.slice(0, 4)} · ${s.region}`;
    const kategorie = KATEGORIE[a.category_id] ?? 'ZEMĚDĚLSTVÍ';
    const url = `https://profifarmar.cz/clanek/${a.slug}/`; // s lomítkem, jinak 301
    const short = String(a.id).replace(/[^A-Za-z0-9]/g, '').slice(0, 12);
    const fullId = String(a.id).replace(/[^A-Za-z0-9-]/g, '');
    const publicId = `${TEST ? 'test_' : ''}story_${pragueParts(pub).date.slice(0, 7)}_${fullId}`;
    const r = { slot: slot.hm, due_prague: `${pragueParts(slot.d).date} ${slot.hm}`, id: a.id, slug: a.slug, titulek: s.titulek.trim(), kategorie, datum, url };
    try {
      const cov = await fetch(originalCover(a.cover_image_url), { signal: AbortSignal.timeout(90000) });
      if (!cov.ok) throw new Error(`cover HTTP ${cov.status}`);
      const coverPath = join(workDir, `cover_${short}.bin`);
      writeFileSync(coverPath, Buffer.from(await cov.arrayBuffer()));
      const cfgPath = join(workDir, `story_${short}.json`);
      const png = join(workDir, `story_${short}.png`);
      writeFileSync(cfgPath, JSON.stringify({ titulek: r.titulek, kategorie, datum, coverPath, assetsDir: join(SKILL_DIR, 'assets') }));
      execFileSync('node', [join(SKILL_DIR, 'scripts', 'render-story.mjs'), cfgPath, png], { stdio: 'inherit' });
      const [w, h] = pngSize(png);
      if (w !== 1080 || h !== 1920) throw new Error(`render má ${w}×${h}, čekal jsem 1080×1920`);
      r.png = png;
      if (DRY) { r.status = 'dry-run'; results.push(r); continue; }

      r.image = await cloudinaryUpload(png, publicId);
      for (const [service, chId, offset] of [['instagram', ch.ig, 0], ['facebook', ch.fb, FB_OFFSET_S]]) {
        if (!chId) continue;
        const due = new Date(slot.d.getTime() + offset * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
        const p = await createStory(chId, service, r.image, r.titulek, due, url, ch.testTag ?? null);
        r[service] = p.error ? { error: p.error } : p;
        if (p.error) problems.push(`${service} story „${r.titulek}“ se nenaplánovala: ${p.error}`);
        else if (p.mode.startsWith('shareNow')) problems.push(`${service} story „${r.titulek}“ šla ven ihned (plná fronta), ne v ${slot.hm}`);
      }
      const anyOk = ['instagram', 'facebook'].some((sv) => r[sv] && !r[sv].error);
      r.status = anyOk ? 'ok' : 'failed';
    } catch (e) {
      r.status = 'failed';
      r.error = e.message;
      problems.push(`story „${s.titulek}“ selhala: ${e.message}`);
    }
    results.push(r);
  }

  const ok = results.filter((r) => r.status === 'ok' || r.status === 'dry-run').length;
  if (ok < plan.stories.length) problems.push(`naplněno ${ok} z ${plan.stories.length} slotů`);
  console.log('');
  for (const r of results) {
    console.log(`${r.status === 'failed' ? '✗' : '✓'} ${r.due_prague}  „${r.titulek}“ (${r.kategorie})`);
    if (r.image) console.log(`    obrázek: ${r.image}`);
    if (r.png && DRY) console.log(`    náhled: ${r.png}`);
    for (const sv of ['instagram', 'facebook']) if (r[sv]) console.log(`    ${sv}: ${r[sv].error ? 'CHYBA ' + r[sv].error : r[sv].mode + ' id ' + r[sv].id}`);
    if (r.error) console.log(`    CHYBA: ${r.error}`);
  }
  for (const p of problems) console.log('HLÁSIT: ' + p);
  out({ ok: problems.length === 0, dry_run: DRY, stories: results, problems, test: TEST }, ok === 0 ? 1 : problems.length ? 2 : 0);
}

// Story, které Buffer přijal, ale Meta je v čase slotu odmítla (status error, posledních 36 h).
// list_posts nevrací metadata, story poznáme podle názvu souboru story_*.
async function repair() {
  const ch = await bufferSetup();
  const articles = await fetchArticles();
  const r = await buffer('list_posts', { organizationId: ch.orgId, status: ['error'], first: 100 });
  if (r.error) fail(`Buffer list_posts: ${r.error}`);
  const since = Date.now() - 36 * 3600 * 1000;
  const errs = (r.data.edges ?? []).map((e) => e.node)
    .filter((n) => new Date(n.dueAt).getTime() >= since)
    .filter((n) => /\/story_[^/]+$/.test(n.assets?.[0]?.source ?? ''))
    .filter((n) => ['instagram', 'facebook'].includes(n.channelService));
  const fixed = [];
  const problems = [];
  if (!errs.length) console.log('Žádná story s chybou za posledních 36 h.');
  for (const n of errs) {
    const src = n.assets[0].source;
    const jpg = src.includes('fl_progressive:none') ? src : src.replace('/image/upload/', '/image/upload/f_jpg,q_auto:good,fl_progressive:none/');
    const alt = n.assets[0].image?.altText ?? '';
    const file = src.split('/').pop();
    const aid = /_([0-9a-f]{8}-[0-9a-f-]{27})\.jpg$/.exec(file)?.[1];
    const slug = articles.find((x) => String(x.id) === aid)?.slug;
    const link = slug ? `https://profifarmar.cz/clanek/${slug}/` : null;
    console.log(`♻ ${n.channelService} ${n.dueAt}  ${file}  (${n.error?.message?.slice(0, 60)})`);
    if (DRY || TEST) { fixed.push({ post: n.id, channel: n.channelService, would_fix: true }); continue; }
    const head = await fetch(jpg, { method: 'HEAD' }).catch(() => null);
    if (!head?.ok || !/image\/jpeg/.test(head.headers.get('content-type') ?? '')) {
      problems.push(`story ${file} (${n.channelService}) nejde opravit: obrázek není dostupný jako JPEG`);
      continue;
    }
    const del = await buffer('delete_post', { postId: n.id });
    if (del.error) { problems.push(`smazání vadného postu ${n.id} selhalo: ${del.error}`); continue; }
    const chId = n.channelService === 'instagram' ? ch.ig : ch.fb;
    const p = await createStory(chId, n.channelService, jpg, alt, null, link ?? 'https://profifarmar.cz/');
    if (p.error) problems.push(`znovuodeslání ${file} (${n.channelService}) selhalo: ${p.error}`);
    else fixed.push({ post: p.id, channel: n.channelService, file, original_due: n.dueAt });
  }
  for (const p of problems) console.log('HLÁSIT: ' + p);
  out({ ok: problems.length === 0, dry_run: DRY, fixed, problems }, problems.length ? 2 : 0);
}

const cmds = { 'cleanup-test': cleanupTest, check, candidates, run, repair };
if (!cmds[cmd]) fail('neznámý příkaz — použij check | cleanup-test | repair | candidates | run <plan.json>');
cmds[cmd]().catch((e) => fail(e.stack?.split('\n').slice(0, 3).join(' | ') ?? String(e)));
