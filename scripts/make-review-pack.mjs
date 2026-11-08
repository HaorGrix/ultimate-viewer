// Builds the review pack: every kind of sample file with a self-explaining name, and screenshots of how the
// extension shows each one (all themes, password flows, damaged files). Output: <repo>/review-pack (git-ignored).
// Usage: node scripts/make-review-pack.mjs [--files-only] [--shots-only]
// Sources: ~/Desktop/UltimateViewer-Review/{samples,edge} and test/fixtures/edge.
import { mkdirSync, readdirSync, copyFileSync, existsSync, writeFileSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const pack = join(repo, 'review-pack');
const samples = join(homedir(), 'Desktop', 'UltimateViewer-Review', 'samples');
const edge = join(homedir(), 'Desktop', 'UltimateViewer-Review', 'edge');
const fixtures = join(repo, 'test', 'fixtures', 'edge');
const dirs = {
  valid: '1-valid-files',
  password: '2-password-protected-password-is-secret',
  damaged: '3-damaged-5-ways',
  special: '4-hostile-and-special-cases',
};
const KIND = { truncated: 'cut-in-half', stub: 'only-first-12-bytes', garbage: 'random-bytes', zeros: 'all-zero-bytes', bitrot: 'random-bits-flipped' };
const SPECIAL = /^(hidden-content-(?!clean)|hostile|broken|truncated|garbage|corrupt|bomb|fake|empty|too-many|header-only|deep|damaged|bad-magic|encrypted|merge-bomb|many-tables|pdf-renamed|spreadsheet-renamed|renamed|random|unknown|large|tall|million)/i;
const extOf = (f) => extname(f).slice(1).toLowerCase();

const manifest = [];
function put(group, name, from, note) {
  mkdirSync(join(pack, 'files', dirs[group]), { recursive: true });
  copyFileSync(from, join(pack, 'files', dirs[group], name));
  manifest.push({ group, name, note });
}

function buildFiles() {
  for (const f of readdirSync(samples).sort()) {
    if (f.startsWith('.')) continue;
    const e = extOf(f) || 'file';
    if (SPECIAL.test(f)) put('special', `${e}__SPECIAL-${f}`, join(samples, f), 'hostile, broken, renamed or oversized on purpose');
    else put('valid', `${e}__valid__${f}`, join(samples, f), 'a good file of this type');
  }
  // password-protected: validated fixtures first, then the few the fixtures do not have
  const have = new Set();
  const lock = (src, e, label, f, note) => { put('password', `${e}__${label}__${f}`, src, note); have.add(f); };
  for (const f of readdirSync(fixtures).sort()) {
    if (f.endsWith('.md') || /__truncated/.test(f)) continue;
    const e = extOf(f);
    if (f === 'owner-password-only.pdf') lock(join(fixtures, f), e, 'OWNER-PASSWORD-only-opens-without-asking', f, 'only editing is restricted, so it opens freely');
    else if (/odf14/.test(f)) lock(join(fixtures, f), e, 'PASSWORD-secret-NEWEST-LibreOffice-format-not-supported', f, 'shows a clear message, cannot be opened');
    else if (/blowfish/.test(f)) lock(join(fixtures, f), e, 'PASSWORD-secret-OLD-Blowfish-format-not-supported', f, 'shows a clear message, cannot be opened');
    else lock(join(fixtures, f), e, 'PASSWORD-secret', f, 'asks for the password, then opens read-only');
  }
  for (const f of ['password-protected.pptx', 'password-protected.odp']) if (existsSync(join(edge, f)) && !have.has(f)) put('password', `${extOf(f)}__PASSWORD-secret__${f}`, join(edge, f), 'asks for the password, then opens read-only');
  for (const [f, note] of [['password-protected-encrypted.7z', '7z passwords cannot be read by the library: clear message'], ['password-protected-rar5-encrypted.rar', 'RAR passwords cannot be read by the library: clear message'], ['encrypted-like-sqlcipher.sqlite', 'encrypted database looks like random bytes: clear message']]) {
    if (existsSync(join(edge, f))) put('password', `${extOf(f)}__ENCRYPTED__${f}`, join(edge, f), note);
  }
  // damaged in five ways, one good file per type
  for (const f of readdirSync(edge).sort()) {
    const m = /^(.*)__(truncated|stub|garbage|zeros|bitrot)\.(.+)$/.exec(f);
    if (!m) continue;
    put('damaged', `${m[3].toLowerCase()}__DAMAGED-${KIND[m[2]]}__${m[1]}.${m[3]}`, join(edge, f), `${m[1]}.${m[3]} made unreadable: ${KIND[m[2]]}`);
  }
}

async function buildShots() {
  const { start } = await import(join(repo, 'test', 'e2e', 'helpers.mjs'));
  const { THEMES } = await import(join(repo, 'test', 'e2e', 'themes.mjs'));
  const { EXTRA_THEMES } = await import(join(repo, 'test', 'e2e', 'themes-extra.mjs'));
  process.env.UV_SAMPLES = join(pack, 'files');
  const env = await start();
  const all = Object.entries({ ...THEMES, ...EXTRA_THEMES }).filter(([n]) => !n.startsWith('Pathological'));
  const dark = THEMES['Dark+'];
  const light = THEMES['Light+'];
  const slug = (s) => s.replace(/[^A-Za-z0-9+]+/g, '-').replace(/^-|-$/g, '');
  const wait = (f) => (/\.md/.test(f) ? 3200 : /\.pdf/.test(f) ? 2200 : /\.(pptx|parquet|arrow|avro|feather)/.test(f) ? 2200 : 1500);
  const shots = [];
  const only = process.env.PACK_GROUPS ? new Set(process.env.PACK_GROUPS.split('')) : null;

  async function shoot(group, file, theme, def, out, steps) {
    if (only && !only.has(group)) return;
    const { page } = await env.open(`file=${encodeURIComponent(file)}&themeJson=${encodeURIComponent(JSON.stringify(def))}`, { width: 1280, height: 800 }, 2);
    try {
      await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed') || document.querySelector('.uv-password')), null, { timeout: 40000 }).catch(() => {});
      await page.waitForTimeout(wait(file));
      mkdirSync(dirname(out), { recursive: true });
      if (steps) await steps(page, out);
      else await page.screenshot({ path: out });
      shots.push({ group, file, theme, out });
    } catch (error) {
      console.log('failed', file, theme, String(error.message).split('\n')[0]);
    } finally { await page.close(); }
  }

  const jobs = [];
  const files = (group) => readdirSync(join(pack, 'files', dirs[group])).sort().map((f) => `${dirs[group]}/${f}`);
  const shotRoot = join(pack, 'screenshots');
  // A. every theme x one file per major type
  const picks = ['pdf__valid__report.pdf', 'docx__valid__report.docx', 'xlsx__valid__sales.xlsx', 'pptx__valid__deck.pptx', 'md__valid__guide.md', 'jpg__valid__photo.jpg', 'sqlite__valid__shop.sqlite', 'parquet__valid__data.parquet', 'zip__valid__project.zip', 'ttf__valid__sample.ttf', 'drawio__valid__flow.drawio', 'ipynb__valid__all-outputs.ipynb', 'csv__valid__table.csv', 'log__valid__app.log', 'json__valid__config.json', 'html__valid__page.html', 'svg__valid__vector.svg', 'mp4__valid__clip.mp4', 'psd__valid__layers.psd', '7z__valid__' + 'bundle.7z', 'eml__valid__mail.eml', 'epub__valid__book.epub'];
  const valid = new Set(files('valid').map((f) => f.split('/')[1]));
  for (const [theme, def] of all) for (const p of picks) if (valid.has(p)) jobs.push(() => shoot('A', `${dirs.valid}/${p}`, theme, def, join(shotRoot, 'A-every-theme', slug(theme), `${p.replace(/\.[^.]+$/, '')}.png`)));
  // B. every valid and special file in a dark and a light theme
  for (const [label, def] of [['dark', dark], ['light', light]]) {
    for (const f of [...files('valid'), ...files('special')]) jobs.push(() => shoot('B', f, label, def, join(shotRoot, 'B-every-file', label, `${f.split('/')[1]}.png`)));
  }
  // D. damaged files, dark theme
  for (const f of files('damaged')) jobs.push(() => shoot('D', f, 'dark', dark, join(shotRoot, 'D-damaged', `${f.split('/')[1]}.png`)));
  // C. password flow: prompt, wrong password, unlocked
  for (const f of files('password')) {
    for (const [label, def] of [['dark', dark], ['light', light]]) {
      const base = f.split('/')[1];
      jobs.push(() => shoot('C', f, label, def, join(shotRoot, 'C-password', label, `${base}.png`), async (page, out) => {
        const stem = out.replace(/\.png$/, '');
        const dialog = await page.waitForSelector('input[type=password]', { timeout: 8000 }).catch(() => null);
        if (!dialog) { await page.screenshot({ path: `${stem}--1-no-password-dialog-shown.png` }); return; }
        await page.screenshot({ path: `${stem}--1-asks-for-password.png` });
        await page.fill('input[type=password]', 'wrong-password');
        await page.press('input[type=password]', 'Enter');
        await page.waitForTimeout(3000);
        await page.screenshot({ path: `${stem}--2-wrong-password.png` });
        await page.fill('input[type=password]', 'secret');
        await page.press('input[type=password]', 'Enter');
        await page.waitForTimeout(wait(f) + 2500);
        await page.screenshot({ path: `${stem}--3-opened-read-only.png` });
        await page.goto('about:blank');
      }));
    }
  }
  let next = 0;
  let done = 0;
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (next < jobs.length) {
      await jobs[next++]();
      if (++done % 100 === 0) console.log(`${done} of ${jobs.length} screenshots`);
    }
  }));
  await env.stop();
  return shots;
}

const filesOnly = process.argv.includes('--files-only');
const shotsOnly = process.argv.includes('--shots-only');
if (!shotsOnly) buildFiles();
if (!filesOnly) await buildShots();
if (!shotsOnly) {
  const rows = manifest.map((m) => `| ${dirs[m.group]} | ${m.name} | ${m.note} |`).join('\n');
  writeFileSync(join(pack, 'README.md'), `# Ultimate Viewer review pack\n\nPassword for every protected file: \`secret\`\n\n- \`files/${dirs.valid}\`: good files, one or more per type. Name = type__valid__original-name.\n- \`files/${dirs.password}\`: real password-protected files (password \`secret\`), plus the ones the viewer cannot open on purpose.\n- \`files/${dirs.damaged}\`: each type broken five ways (cut in half, first 12 bytes only, random bytes, all zero bytes, random bits flipped).\n- \`files/${dirs.special}\`: hostile, oversized, renamed and empty files that test the safety limits.\n- \`screenshots/A-every-theme\`: 22 file types in every theme.\n- \`screenshots/B-every-file\`: every file in a dark and a light theme.\n- \`screenshots/C-password\`: the password dialog, a wrong password, and the opened read-only document.\n- \`screenshots/D-damaged\`: how each damaged file is shown.\n- Open \`screenshots/gallery.html\` in a browser to browse the screenshots.\n\n| Folder | File | What it is |\n|---|---|---|\n${rows}\n`);
}
if (!filesOnly) {
  const { readdirSync: rd, statSync } = await import('node:fs');
  const walk = (d) => rd(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : n.endsWith('.png') ? [join(d, n)] : []));
  const root = join(pack, 'screenshots');
  const list = walk(root).sort().map((p) => p.slice(root.length + 1));
  const sections = new Map();
  for (const p of list) { const k = p.split('/').slice(0, -1).join(' / '); if (!sections.has(k)) sections.set(k, []); sections.get(k).push(p); }
  const body = [...sections].map(([k, ps]) => `<h2>${k}</h2><div class="g">${ps.map((p) => `<figure><a href="${encodeURI(p)}"><img loading="lazy" src="${encodeURI(p)}"></a><figcaption>${p.split('/').pop()}</figcaption></figure>`).join('')}</div>`).join('\n');
  writeFileSync(join(root, 'gallery.html'), `<!doctype html><meta charset="utf-8"><title>Ultimate Viewer screenshots</title><style>body{font:14px system-ui;margin:16px;background:#fafafa;color:#222}.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(420px,1fr));gap:10px}figure{margin:0}img{width:100%;border:1px solid #ccc}figcaption{font-size:11px;word-break:break-all}</style><h1>Ultimate Viewer screenshots</h1>${body}`);
  console.log(`${list.length} screenshots, gallery at ${join(root, 'gallery.html')}`);
}
