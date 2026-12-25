#!/usr/bin/env node
// Profi Farmář — hlídač běhů. `kontrola` jen čte (Buffer, web) a vypíše, co spadlo nebo chybí.
// `oprav` navíc znovu pošle spadlé story, feed posty a reely. Nic nemaže a nic nepublikuje na web.
//
//   node scripts/hlidac.mjs kontrola
//   node scripts/hlidac.mjs oprav [--dry-run]
//
// Konec výstupu: `RESULT {json}`. Exit 0 = vše v pořádku, 2 = je co hlásit, 1 = kontrola nešla udělat.

const API = 'https://profifarmar.cz/api/webhook.php';
const TICKER = 'https://profifarmar.cz/api/aktuality.php';
const BUFFER = 'https://mcp.buffer.com/mcp';
const TZ = 'Europe/Prague';
const cmd = process.argv[2];
const DRY = process.argv.includes('--dry-run') || process.env.PF_DRY_RUN === '1';

const out = (r, code) => { console.log('RESULT ' + JSON.stringify(r)); process.exit(code); };
const fail = (m) => { console.log('CHYBA: ' + m); out({ ok: false, error: m }, 1); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function buffer(name, args) {
  for (let attempt = 1; ; attempt++) {
    let text = '';
    try {
      const r = await fetch(BUFFER, { method: 'POST', signal: AbortSignal.timeout(90000),
        headers: { Authorization: `Bearer ${process.env.BUFFER_API_KEY}`, 'Content-Type': 'application/json', Accept: 'text/event-stream, application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
      const raw = await r.text();
      if (r.status === 429 && attempt < 3) { await sleep(75000); continue; }
      const line = raw.split('\n').filter((l) => l.startsWith('data: ')).pop();
      const j = JSON.parse(line ? line.slice(6) : raw);
      if (j.error) return { error: JSON.stringify(j.error).slice(0, 300) };
      text = j.result?.content?.[0]?.text ?? '';
      if (j.result?.isError) return { error: text.slice(0, 300) };
      return { data: JSON.parse(text) };
    } catch (e) {
      // Zápis se naslepo neopakuje, post mohl vzniknout.
      return { error: text.slice(0, 300) || `síť: ${e.message}` };
    }
  }
}

const parts = (d) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, weekday: p.weekday };
};
// Na "RRRR-MM-DD HH:MM" v pražském čase. Web posílá "… 18:26:11+02", bez zóny se bere jako pražský.
const stamp = (s) => {
  const t = String(s || '').replace(' ', 'T');
  const zone = /(Z|[+-]\d\d(:?\d\d)?)$/.exec(t)?.[1];
  if (!zone) return t.replace('T', ' ').slice(0, 16);
  const p = parts(new Date(/^[+-]\d\d$/.test(zone) ? t + ':00' : t));
  return `${p.date} ${p.time}`;
};
const addDays = (date, n) => new Date(Date.parse(date + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const UUID = /_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.[a-z0-9]+$/;

function describe(n) {
  const src = n.assets?.[0]?.source ?? '';
  const file = src.split('?')[0].split('/').pop();
  const kampan = src.includes('/KAMPAN/');
  const kind = kampan ? 'kampan' : /^(story|social|reel)_/.exec(file)?.[1];
  return { n, src, file, kind, id: UUID.exec(file)?.[1], service: n.channelService, when: new Date(n.sentAt || n.dueAt || n.createdAt) };
}

async function load() {
  for (const v of ['AI_API_KEY', 'BUFFER_API_KEY']) if (!process.env[v]) fail(`chybí proměnná ${v}`);
  const acc = await buffer('get_account', {});
  if (acc.error) fail('Buffer get_account: ' + acc.error);
  const orgId = acc.data.organizations?.[0]?.organizationId;
  const ch = await buffer('list_channels', { organizationId: orgId });
  if (ch.error) fail('Buffer list_channels: ' + ch.error);
  const list = Array.isArray(ch.data) ? ch.data : ch.data.channels ?? [];
  const channels = Object.fromEntries(list.filter((c) => !c.isDisconnected).map((c) => [c.service, c.id]));
  const since = new Date(Date.now() - 14 * 864e5).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const posts = [];
  let after;
  for (let page = 0; page < 10; page++) {
    const r = await buffer('list_posts', { organizationId: orgId, status: ['sent', 'sending', 'scheduled', 'error'], createdAt: { start: since }, first: 100, ...(after ? { after } : {}) });
    if (r.error || !r.data.edges) fail('Buffer list_posts: ' + (r.error || 'bez seznamu'));
    posts.push(...r.data.edges.map((e) => describe(e.node)));
    after = r.data.pageInfo?.hasNextPage ? r.data.pageInfo.endCursor : null;
    if (!after) break;
  }
  const a = await fetch(`${API}?limit=10000`, { headers: { Authorization: `Bearer ${process.env.AI_API_KEY}` }, signal: AbortSignal.timeout(60000) });
  if (!a.ok) fail(`Profifarmar API HTTP ${a.status}`);
  const j = await a.json();
  return { channels, posts, articles: j.data ?? j };
}

// Spadlé = chyba za posledních 36 h, ke které na stejném kanálu není jiný pokus se stejným souborem.
function failed(posts) {
  const since = Date.now() - 36 * 3600 * 1000;
  return posts.filter((p) => p.n.status === 'error' && p.when.getTime() >= since
    && !posts.some((o) => o !== p && o.service === p.service && o.file === p.file && o.n.status !== 'error'));
}

// Proč se post neopravuje sám (null = smí se poslat znovu).
function blocker(p, posts) {
  if (p.kind === 'kampan') return 'kampaň: pusť pf-kampan run s ID kusu';
  if (!['story', 'social', 'reel'].includes(p.kind)) return 'neznámý typ postu';
  if (/daily posting limit/i.test(p.n.error?.message ?? '')) return 'denní limit kanálu, teď by spadl znovu';
  if (posts.filter((o) => o.service === p.service && o.file === p.file && o.n.status === 'error').length > 1) return 'spadl už dvakrát';
  return null;
}

// Úlohu s články zkontrolovat nejde: web u draftů nevrací datum vzniku. Hlídá se jen počet draftů.
function missing({ posts, articles }, now) {
  const today = parts(now).date;
  const time = parts(now).time;
  const yesterday = addDays(today, -1);
  const pub = articles.filter((a) => a.status === 'published' && a.cover_image_url);
  const res = [];
  const has = (kind, f) => posts.some((p) => p.kind === kind && f(p));
  const postedToday = (p) => parts(new Date(p.n.dueAt || p.n.createdAt)).date === today;
  if (time >= '07:30') {
    for (const a of pub) {
      const t = stamp(a.published_at);
      if (t >= `${yesterday} 00:00` && t < `${today} 05:20` && !has('story', (p) => p.id === String(a.id))) res.push({ kind: 'stories', note: `bez story: ${a.title}` });
    }
    if (pub.some((a) => stamp(a.published_at) >= `${yesterday} 18:00` && stamp(a.published_at) < `${today} 06:00`)) {
      if (!has('social', postedToday)) res.push({ kind: 'posts', note: 'dnes chybí feed post' });
      if (!has('reel', postedToday)) res.push({ kind: 'reels', note: 'dnes chybí reel' });
    }
  }
  const wd = parts(now).weekday;
  if ((wd === 'Sun' || wd === 'Wed') && time >= '13:00' && !has('kampan', postedToday)) res.push({ kind: 'kampan', note: 'dnes chybí kus kampaně (nejčtenější / půda)' });
  return res;
}

async function ticker(now) {
  if (parts(now).weekday !== 'Mon' || parts(now).time < '07:30') return [];
  try {
    const r = await fetch(TICKER, { signal: AbortSignal.timeout(30000) });
    const j = await r.json();
    const items = Array.isArray(j) ? j : j.data ?? j.items ?? [];
    if (!items.some((i) => stamp(i.created_at).startsWith(parts(now).date))) return [{ kind: 'aktuality', note: 'pásek se v pondělí neobnovil' }];
  } catch (e) { return [{ kind: 'aktuality', note: 'pásek nejde načíst: ' + e.message }]; }
  return [];
}

async function resend(p, channels, articles) {
  const channelId = channels[p.service];
  if (!channelId) return { error: `kanál ${p.service} není připojený` };
  const asset = p.n.assets[0];
  const video = p.kind === 'reel';
  const title = asset.video?.title || p.n.text.slice(0, 95);
  let metadata;
  if (p.service === 'instagram') {
    const slug = articles.find((a) => String(a.id) === p.id)?.slug;
    metadata = { instagram: p.kind === 'story' ? { type: 'story', shouldShareToFeed: false, link: slug ? `https://profifarmar.cz/clanek/${slug}/` : 'https://profifarmar.cz/', isAiGenerated: true }
      : p.kind === 'social' ? { type: 'post', shouldShareToFeed: true, isAiGenerated: true } : { type: 'reel', shouldShareToFeed: false, isAiGenerated: true } };
  } else if (p.service === 'facebook') metadata = { facebook: { type: p.kind === 'social' ? 'post' : p.kind === 'story' ? 'story' : 'reel' } };
  else metadata = { youtube: { type: 'short', title, categoryId: '22', notifySubscribers: false, isAiGenerated: true } };
  const assets = video ? [{ video: { url: p.src, metadata: { title, thumbnailOffset: 1000 } } }]
    : [{ image: { url: p.src, metadata: { altText: asset.image?.altText ?? '' } } }];
  const r = await buffer('create_post', { channelId, text: p.n.text ?? '', assets, metadata, schedulingType: 'automatic', mode: 'shareNow' });
  return r.error ? { error: r.error } : { id: r.data.id ?? r.data.post?.id ?? null };
}

async function main() {
  if (!['kontrola', 'oprav'].includes(cmd)) fail('použij kontrola | oprav [--dry-run]');
  const data = await load();
  const now = new Date();
  const problems = [];
  const fixed = [];
  for (const s of ['instagram', 'facebook', 'youtube']) if (!data.channels[s]) problems.push(`kanál ${s} v Bufferu je odpojený`);
  for (const p of failed(data.posts)) {
    const label = `${p.kind} ${p.service} ${p.file}`;
    const why = blocker(p, data.posts);
    if (why) { problems.push(`spadlo: ${label} (${why}; ${(p.n.error?.message ?? '').slice(0, 80)})`); continue; }
    if (cmd !== 'oprav' || DRY) { problems.push(`spadlo: ${label} (jde poslat znovu)`); continue; }
    const r = await resend(p, data.channels, data.articles);
    if (r.error) problems.push(`znovuodeslání selhalo: ${label}: ${r.error}`);
    else fixed.push(`${label} odesláno znovu (${r.id})`);
  }
  const miss = [...missing(data, now), ...await ticker(now)];
  const drafts = data.articles.filter((a) => a.status === 'draft');
  const info = { drafts: drafts.length, drafts_bez_obrazku: drafts.filter((a) => !a.cover_image_url).length };
  for (const x of fixed) console.log('OPRAVENO: ' + x);
  for (const x of miss) console.log(`CHYBÍ [${x.kind}]: ${x.note}`);
  for (const x of problems) console.log('HLÁSIT: ' + x);
  console.log(`Drafty čekající na schválení: ${info.drafts}, z toho bez obrázku: ${info.drafts_bez_obrazku}`);
  const ok = !problems.length && !miss.length;
  out({ ok, dry_run: DRY, fixed, missing: miss, problems, ...info }, ok ? 0 : 2);
}
main().catch((e) => fail(e.message));
