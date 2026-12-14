#!/usr/bin/env node
// Profi Farmář kampaň: jeden vstupní bod pro celý běh, aby ho model (i Haiku) jen spouštěl.
// Model dělá jen to, co skript neumí: přepíše krátké titulky (top5), přečte graf a mapu sucha (půda)
// a napíše popisky. Vše ostatní (slot, podklady, render, upload, manifest, vydání, commit) dělá skript.
//
//   node kampan.js check
//   node kampan.js today [--date YYYY-MM-DD] [--slot 12:00|17:00]
//   node kampan.js run <ID> [--dry-run]
//
// Spouštěj z kořene repa Claude-Code-Skills. Pracovní složka kusu: /tmp/kampan/<ID>/.
// Konec výstupu: řádek `RESULT {json}`. Exit 0 OK, 1 chyba, 2 část selhala (řádky HLÁSIT:).
const fs = require('fs');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');
const { expand } = require('./recurring');

const SK = path.dirname(__dirname);
const MANIFEST = path.join(SK, 'manifest.json');
const LOG = 'posted-kampan-log.json';
const args = process.argv.slice(2);
const cmd = args[0];
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const DRY = args.includes('--dry-run') || process.env.PF_DRY_RUN === '1';
const UA = { 'User-Agent': 'Mozilla/5.0' };

function out(res, code) { console.log('RESULT ' + JSON.stringify(res)); process.exit(code); }
function fail(msg) { console.log('CHYBA: ' + msg); out({ ok: false, error: msg }, 1); }
const prague = (d = new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour === '24' ? '00' : p.hour}:${p.minute}` };
};
const work = (id) => { const d = path.join('/tmp/kampan', id); fs.mkdirSync(d, { recursive: true }); return d; };
const node = (script, a, quiet = false) => spawnSync('node', [path.join(__dirname, script), ...a], { encoding: 'utf8', stdio: quiet ? 'pipe' : 'inherit' });

// Kusy k vydání pro datum (stejná logika jako today.js).
function due(m, date) {
  const list = m.items.filter((x) => x.date === date && !['manual', 'waiting', 'done', 'skip'].includes(x.status || ''));
  for (const r of expand(m, date)) {
    if (list.some((x) => x.id === r.id || (x.generate === r.generate && x.date === r.date))) continue;
    const saved = m.items.find((x) => x.id === r.id);
    if (saved && ['done', 'skip'].includes(saved.status || '')) continue;
    list.push(saved && saved.images && saved.images.length ? saved : r);
  }
  return list;
}
function findItem(m, id) {
  const it = m.items.find((x) => x.id === id);
  if (it) return it;
  return require('./recurring').byId(m, id);
}

function check() {
  const vars = ['BUFFER_API_KEY', 'CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'];
  for (const v of vars) console.log(`${v} ${process.env[v] ? 'OK' : 'CHYBI'}`);
  if (!fs.existsSync(LOG)) fail(`${LOG} nenalezen, spouštěj z kořene repa Claude-Code-Skills`);
  if (!process.env.BUFFER_API_KEY) fail('chybí BUFFER_API_KEY (doplň v Environment úlohy)');
  const miss = vars.slice(1).filter((v) => !process.env[v]);
  if (miss.length) console.log(`HLÁSIT: chybí ${miss.join(', ')}, kusy generate=top5|puda nepůjde nahrát`);
  out({ ok: true, cloudinary: !miss.length }, 0);
}

// ---------- podklady ----------
function prepTop5(id, date) {
  const dir = work(id);
  const r = node('top5.js', [path.join(dir, 'top5.json'), date]);
  if (r.status !== 0) throw new Error('top5.js selhal (API nejčtenějších)');
  return [
    `Podklady: ${dir}/top5.json`,
    `ÚKOL: v top5.json přepiš u všech 5 položek "short" (max 60 znaků, celá myšlenka, bez "…" a bez "—").`,
    `ÚKOL: napiš ${dir}/ig.txt a ${dir}/fb.txt podle vzoru top5 ve SKILL.md.`,
  ];
}

async function get(url, file) {
  const r = await fetch(url, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(120000) });
  if (!r.ok) throw new Error(`${url} vrátil HTTP ${r.status}`);
  const b = Buffer.from(await r.arrayBuffer());
  if (file) fs.writeFileSync(file, b);
  return b.toString('utf8');
}
const strip = (h) => h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

async function prepPuda(id) {
  const dir = work(id);
  const home = await get('https://www.intersucho.cz/cs/');
  const weeks = [...new Set(home.match(/tydenni-aktuality-c-\d+-\d{4}/g) || [])]
    .sort((a, b) => { const [, na, ya] = /c-(\d+)-(\d{4})/.exec(a); const [, nb, yb] = /c-(\d+)-(\d{4})/.exec(b); return (ya - yb) || (na - nb); });
  const w = weeks.pop();
  if (!w) throw new Error('na intersucho.cz jsem nenašel týdenní aktuality');
  const tyden = await get(`https://www.intersucho.cz/cs/${w}/`, path.join(dir, 'tyden.html'));
  const text = strip(tyden);
  const i = text.search(/Týdenní aktuality č\./);
  fs.writeFileSync(path.join(dir, 'perex.txt'), i >= 0 ? text.slice(i, i + 2500) : text.slice(0, 2500));
  const pdf = (tyden.match(/\/runtime\/cache\/files\/original\/[^"]*\.pdf/) || [])[0];
  let pdfNote = 'PDF nenalezeno, použij jen perex';
  if (pdf) {
    await get(`https://www.intersucho.cz${pdf}`, path.join(dir, 'tyden.pdf'));
    const t = spawnSync('pdftotext', ['-enc', 'UTF-8', '-layout', path.join(dir, 'tyden.pdf'), path.join(dir, 'tyden.txt')]);
    if (t.status !== 0) spawnSync('python3', ['-c', "import pypdf,sys;open(sys.argv[2],'w').write('\\n'.join(p.extract_text() or '' for p in pypdf.PdfReader(sys.argv[1]).pages))", path.join(dir, 'tyden.pdf'), path.join(dir, 'tyden.txt')]);
    pdfNote = fs.existsSync(path.join(dir, 'tyden.txt')) ? `${dir}/tyden.txt` : 'PDF text nejde přečíst, použij jen perex';
  }
  await get('https://www.intersucho.cz/runtime/cache/maps/cz/awp/graf_AWP.png', path.join(dir, 'graf.png'));
  const y = new Date(Date.now() - 864e5).toISOString().slice(0, 10).replace(/-/g, '_');
  let mapa = `${dir}/mapa.png`;
  try { await get(`https://www.intersucho.cz/runtime/cache/maps/cz/awp/${y}/awp_${y}_CZ_country.png`, mapa); } catch { mapa = 'mapa nedostupná'; }
  return [
    `Podklady (${w}): perex ${dir}/perex.txt, text PDF ${pdfNote}`,
    `Obrázky (otevři přes Read): graf ${dir}/graf.png, mapa ${mapa}`,
    `ÚKOL: napiš ${dir}/puda.json (přesně 4 řádky, vzor ve SKILL.md), ${dir}/ig.txt a ${dir}/fb.txt.`,
  ];
}

async function today() {
  const m = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  const now = prague();
  const date = opt('--date') || now.date;
  const slot = opt('--slot') || (now.hm < '14:00' ? '12:00' : '17:00');
  const all = due(m, date);
  const mine = all.filter((x) => x.time === slot);
  console.log(`Dnes ${date}, slot ${slot}. Kusů na dnešek celkem ${all.length}, v tomhle slotu ${mine.length}.`);
  if (!mine.length) { console.log('→ NIC: v tomhle slotu se nic nevydává. Konec běhu, bez notifikace.'); out({ ok: true, date, slot, items: [] }, 0); }
  const items = [];
  for (const x of mine) {
    const gen = x.generate && !(x.images && x.images.length) ? x.generate : null;
    console.log(`\n${x.id}  ${x.time}  ${gen ? 'generate=' + gen : 'ready'}  ${x.name}`);
    let steps = [];
    try {
      if (gen === 'top5') steps = prepTop5(x.id, date);
      else if (gen === 'puda') steps = await prepPuda(x.id);
      else if (gen) throw new Error(`neznámý generate=${gen}`);
    } catch (e) { console.log(`HLÁSIT: podklady pro ${x.id} selhaly: ${e.message}`); items.push({ id: x.id, error: e.message }); continue; }
    for (const s of steps) console.log('  ' + s);
    console.log(`  → pak spusť: node ${path.relative(process.cwd(), __filename)} run ${x.id}`);
    items.push({ id: x.id, generate: gen, workdir: gen ? work(x.id) : null });
  }
  out({ ok: !items.some((i) => i.error), date, slot, items }, items.some((i) => i.error) ? 2 : 0);
}

// ---------- kontrola výstupu modelu ----------
function readText(dir, f, errs) {
  const p = path.join(dir, f);
  if (!fs.existsSync(p)) { errs.push(`chybí ${p}`); return ''; }
  const t = fs.readFileSync(p, 'utf8').trim();
  if (!t) errs.push(`${p} je prázdný`);
  return t;
}
function validate(gen, dir) {
  const errs = [];
  const ig = readText(dir, 'ig.txt', errs);
  const fb = readText(dir, 'fb.txt', errs);
  if (/https?:\/\//.test(ig)) errs.push('ig.txt nesmí mít https:// odkaz (jen "profifarmar.cz (odkaz v biu)")');
  if (fb && !/https:\/\/profifarmar\.cz\//.test(fb)) errs.push('fb.txt musí obsahovat čistý odkaz https://profifarmar.cz/...');
  if (/[—–]/.test(ig + fb)) errs.push('v popiscích nahraď dlouhé pomlčky "—"/"–" čárkou nebo dvojtečkou');
  if (gen === 'top5') {
    const j = JSON.parse(fs.readFileSync(path.join(dir, 'top5.json'), 'utf8'));
    j.items.forEach((x, i) => {
      if ([...x.short].length > 60) errs.push(`top5 položka ${i + 1}: short má ${[...x.short].length} znaků, max 60`);
      if (/…|\.\.\.$/.test(x.short)) errs.push(`top5 položka ${i + 1}: short nesmí končit výpustkou`);
      if (/[—–]/.test(x.short)) errs.push(`top5 položka ${i + 1}: short bez dlouhé pomlčky`);
    });
  }
  if (gen === 'puda') {
    const p = path.join(dir, 'puda.json');
    if (!fs.existsSync(p)) { errs.push(`chybí ${p}`); return errs; }
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    for (const k of ['chip', 'eyebrow', 'title', 'photo_post', 'photo_story', 'acc', 'rows', 'foot_l', 'foot_r']) if (!(k in j)) errs.push(`puda.json: chybí "${k}"`);
    if (!Array.isArray(j.rows) || j.rows.length !== 4) errs.push('puda.json: rows musí mít přesně 4 řádky');
    for (const [i, r] of (j.rows || []).entries()) {
      if ([...(r.n || '')].length > 20) errs.push(`puda řádek ${i + 1}: n max 20 znaků`);
      if ([...(r.v || '')].length > 18) errs.push(`puda řádek ${i + 1}: v max 18 znaků`);
      if (!['▼', '✓'].includes(r.d)) errs.push(`puda řádek ${i + 1}: d musí být ▼ nebo ✓`);
      if (!['up', 'down'].includes(r.dir)) errs.push(`puda řádek ${i + 1}: dir musí být up nebo down`);
    }
    if ([...(j.title || '')].length > 60) errs.push('puda title max ~50 znaků (2 řádky)');
  }
  return errs;
}

// ---------- render, upload, vydání ----------
function upload(file, publicId) {
  const r = node('upload.js', [file, publicId], true);
  if (r.status !== 0) throw new Error(`upload ${path.basename(file)} selhal: ${(r.stderr || '').slice(-300)}`);
  return r.stdout.trim().split('\n').pop();
}
function build(kind, tpl, data, dst, ...rest) {
  const r = node('build.js', [kind, path.join(SK, 'templates', tpl), data, dst, ...rest]);
  if (r.status !== 0) throw new Error(`render ${path.basename(dst)} selhal`);
}

function commitState(id) {
  const g = (...a) => spawnSync('git', a, { encoding: 'utf8' });
  g('add', LOG, MANIFEST);
  if (g('diff', '--cached', '--quiet').status === 0) return 'beze změny';
  g('commit', '-m', `profifarmar-kampan: ${id} vydán ${prague().date}`);
  for (let i = 1; i <= 3; i++) {
    if (g('pull', '--rebase', 'origin', 'main').status === 0 && g('push', 'origin', 'HEAD:main').status === 0) return 'main';
  }
  return null;
}

async function run() {
  const id = args[1];
  if (!id || id.startsWith('--')) fail('použití: kampan.js run <ID> [--dry-run]');
  const m = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  const it = findItem(m, id);
  if (!it) fail(`kus ${id} není v manifestu ani v pravidlech`);
  const gen = it.generate && !(it.images && it.images.length) ? it.generate : null;
  const problems = [];
  if (gen) {
    const dir = work(id);
    const errs = validate(gen, dir);
    if (errs.length) { for (const e of errs) console.log('OPRAV: ' + e); out({ ok: false, error: 'oprav soubory v pracovní složce a spusť run znovu', fix: errs }, 1); }
    try {
      let files;
      if (gen === 'top5') {
        build('carousel', 'top5-carousel.html', path.join(dir, 'top5.json'), path.join(dir, 'top5-carousel'));
        build('story', 'top5-story.html', path.join(dir, 'top5.json'), path.join(dir, 'top5-story.png'));
        const slides = fs.readdirSync(dir).filter((f) => /^top5-carousel-\d+\.png$/.test(f)).sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/)));
        if (slides.length !== 6) throw new Error(`carousel má ${slides.length} slidů, čekal jsem 6`);
        files = { images: slides.map((f) => path.join(dir, f)), story: path.join(dir, 'top5-story.png') };
      } else {
        process.env.FFMPEG = process.env.FFMPEG || execFileSync('bash', [path.join(__dirname, 'ensure-ffmpeg.sh')], { encoding: 'utf8' }).trim().split('\n').pop();
        const data = path.join(dir, 'puda.json');
        build('post', 'monitor-post.html', data, path.join(dir, 'puda-post.png'));
        build('story', 'monitor-story.html', data, path.join(dir, 'puda-story.png'));
        build('reel', 'monitor-reel.html', data, path.join(dir, 'puda-reel.mp4'), '8', '30');
        files = { images: [path.join(dir, 'puda-post.png')], story: path.join(dir, 'puda-story.png'), reel: path.join(dir, 'puda-reel.mp4') };
      }
      if (DRY) {
        console.log('DRY-RUN: vyrenderováno, nic se nenahrálo ani nevydalo. Náhledy:');
        for (const f of [...files.images, files.story, files.reel].filter(Boolean)) console.log('  ' + f);
        out({ ok: true, dry_run: true, id, files }, 0);
      }
      const name = (f) => `${id}_${path.basename(f).replace(/\.(png|mp4)$/, '')}`;
      const images = files.images.map((f) => upload(f, name(f)));
      const story = upload(files.story, name(files.story));
      const reel = files.reel ? upload(files.reel, name(files.reel)) : null;
      const s = node('set-item.js', [MANIFEST, id, '--images', images.join(','), '--story', story, ...(reel ? ['--reel', reel] : []), '--ig', path.join(dir, 'ig.txt'), '--fb', path.join(dir, 'fb.txt')]);
      if (s.status !== 0) throw new Error('zápis do manifestu selhal');
    } catch (e) { fail(`${id}: ${e.message}`); }
  }
  const pub = node('publish.js', [MANIFEST, LOG, id, ...(DRY ? ['--dry'] : [])]);
  if (pub.status === 1) problems.push('publish.js skončil chybou, nic se nevydalo');
  if (pub.status === 2) problems.push('část formátů se nevydala, viz výpis publish.js výše; pusť run znovu, hotové sloty se přeskočí');
  let saved = 'dry-run';
  if (!DRY) {
    saved = commitState(id);
    if (!saved) problems.push('CHYBA BĚHU: log a manifest se nepodařilo pushnout do main, hrozí dvojí vydání');
  }
  for (const p of problems) console.log('HLÁSIT: ' + p);
  out({ ok: !problems.length, id, dry_run: DRY, state: saved, notify: it.notify || null, problems }, pub.status === 1 ? 1 : problems.length ? 2 : 0);
}

const cmds = { check, today, run };
if (!cmds[cmd]) fail('neznámý příkaz: check | today | run <ID>');
Promise.resolve(cmds[cmd]()).catch((e) => fail(e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : String(e)));
