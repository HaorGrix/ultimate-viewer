// Accessibility audit of every file type in every theme, with the main interactive states open.
// Usage: UV_SAMPLES=<folder of sample files> node test/e2e/audit-all.mjs [--json out.json]
// Optional filters: UV_THEMES="Dark+|Light+"  UV_FILES="a.pdf|b.xlsx"  UV_WORKERS=4
// Exits 1 when any WCAG 2.2 A/AA or best-practice rule is violated, or a file opens in the wrong viewer.
import { readdir, writeFile } from 'node:fs/promises';
import { start } from './helpers.mjs';
import { THEMES } from './themes.mjs';
import { EXTRA_THEMES } from './themes-extra.mjs';
import { auditStates } from './askAiHelpers.mjs';
import { reviewImageStates, reviewTextStates } from './reviewHelpers.mjs';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
const ALL = { ...THEMES, ...EXTRA_THEMES };
const jsonOut = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null;
const only = (name) => (process.env[name] ? new Set(process.env[name].split('|')) : null);
const onlyThemes = only('UV_THEMES');
const onlyFiles = only('UV_FILES');
const workers = Number(process.env.UV_WORKERS || 4);
const files = (await readdir(process.env.UV_SAMPLES)).filter((f) => !f.startsWith('.') && (!onlyFiles || onlyFiles.has(f))).sort();
const wait = (f) => /\.(parquet|arrow|feather|arrows|avro)$/.test(f) ? 1800 : /\.md$/.test(f) ? 3200 : /\.pptx$/.test(f) ? 2200 : /\.pdf$/.test(f) ? 2000 : /\.docx$/.test(f) ? 1800 : /\.(mp4|mov|webm|mp3|wav)$/.test(f) ? 1500 : /\.(xlsx|xls|ods|csv|tsv)$/.test(f) ? 1000 : /\.(db|sqlite|dat)$/.test(f) ? 2500 : /\.(tif|tiff|psd|icns|drawio|dio|xml)$/.test(f) ? 1400 : /\.(ttf|otf|woff|woff2)$/.test(f) ? 1000 : 800;

// Files that are meant to show the preview page. Any other file showing it means the viewer failed.
const EXPECTED_FALLBACK = new Set([
  'app.ts', 'config.json', 'data.xml', 'notes.txt', 'hidden-content-page.html', 'script.py', 'settings.yaml', 'unknown.xyz',
  'random.xyz', 'empty.txt', 'empty.pdf', 'fake.xlsx', 'truncated.xlsx', 'broken.docx', 'broken.pdf', 'broken.png', 'log.gz',
  'corrupt.db', 'garbage-after-header.sqlite', 'header-only.db', 'truncated.sqlite',
  // Archives the viewer refuses (decompression bomb, too many entries, damaged) or that hold one plain file.
  'bomb.7z', 'bomb.zst', 'too-many-entries.tar.xz', 'truncated.7z', 'notes.txt.zst',
  // Single compressed streams that hold one plain file (or nothing), not an archive: the preview is the intended result.
  'a-sample-gz.gz', 'a-sample-bz2.bz2', 'a-sample-xz.xz', 'a-sample-tzst.tzst',
  // Not valid for their viewer: a Vitest snapshot text file named .snap, an FBX with no Connections section, and AIFF audio the editor's player cannot decode.
  'a-sample-snap.snap', 'a-sample-fbx.fbx', 'a-sample-aiff.aiff',
  'random.xyz', 'large.xyz', 'empty.txt', 'empty.pdf', 'fake.xlsx', 'truncated.xlsx', 'broken.docx', 'broken.pdf', 'broken.png', 'log.gz',
]);

/** Interactions that open the parts of the interface a plain load does not show. */
const STATES = {
  'report.pdf': [['thumbnails+outline+search', async (p) => {
    await p.click('#pdf-thumbs-toggle');
    if (await p.isVisible('#pdf-outline-toggle')) await p.click('#pdf-outline-toggle');
    await p.fill('#pdf-search-input', 'revenue'); await p.press('#pdf-search-input', 'Enter'); await p.waitForTimeout(800);
  }], ['link to a place that does not exist (status message), outlined box', async (p) => {
    await p.evaluate(() => window.dispatchEvent(new window.MessageEvent('message', { data: { type: 'goTo', location: { page: 1, rect: [0.1, 0.1, 0.3, 0.05] }, id: 1 } })));
    await p.waitForSelector('.uv-cite-rect');
    await p.evaluate(() => window.dispatchEvent(new window.MessageEvent('message', { data: { type: 'goTo', location: { page: 99 }, id: 2 } })));
    await p.waitForSelector('#uv-nav-status:not(.hidden)');
  }]],
  'form.pdf': [['annotation mode, text box added', async (p) => {
    await p.waitForSelector('#pdf-annotate-bar');
    await p.press('#pdf-annotate-text', 'Enter');
    await p.waitForSelector('.freeTextEditor');
    await p.waitForTimeout(500);
  }]],
  'hostile-js.pdf': [['annotation toolbar', async (p) => { await p.waitForSelector('#pdf-annotate-bar'); await p.click('#pdf-annotate-highlight'); await p.waitForTimeout(400); }]],
  'photo.png': reviewImageStates,
  'photo.jpg': [['details panel', async (p) => { await p.click('#img-details-toggle'); await p.waitForTimeout(400); }]],
  'sales.xlsx': [['filter and sort', async (p) => { await p.click('#cell-2-3'); await p.fill('#tb-filter-input', 'a'); await p.click('#tb-sort-desc'); await p.waitForTimeout(300); }]],
  'report.docx': [['edit mode, read-only hint and disabled commands', async (p) => { await p.click('#global-tb-edit'); await p.waitForTimeout(400); }]],
  'guide.md': [['edit mode', async (p) => { await p.click('#global-tb-edit'); await p.waitForTimeout(400); }],
    ['heading marked by a link', async (p) => {
      await p.evaluate(() => window.dispatchEvent(new window.MessageEvent('message', { data: { type: 'goTo', location: { heading: 'Roadmap' }, id: 3 } })));
      await p.waitForSelector('.uv-cite-flash');
    }],
    ...auditStates('#markdown-container p'), ...reviewTextStates],
  'export.md': [
    ['export menu open', async (p) => { await p.click('#global-tb-pdf'); await p.mouse.move(0, 500); await p.waitForTimeout(300); }],
    ['slide mode', async (p) => { await p.click('#global-tb-slides'); await p.waitForTimeout(800); }],
  ],
  'shop.sqlite': [
    ['cell detail open', async (p) => { await p.click('.sq-item[data-name="files"]'); await p.waitForSelector('#sq-data-grid [data-r="0"] [data-c="2"]'); await p.click('#sq-data-grid [data-r="0"] [data-c="2"]'); await p.waitForSelector('#sq-detail img'); }],
    ['schema tab', async (p) => { await p.click('#sq-tab-schema'); await p.waitForSelector('#sq-panel-schema table'); }],
    ['SQL result and refused statement', async (p) => { await p.click('#sq-tab-sql'); await p.fill('#sq-sql', 'SELECT * FROM orders LIMIT 20'); await p.click('#sq-run'); await p.waitForFunction(() => /20 rows/.test(document.querySelector('#sq-sql-message').textContent)); await p.fill('#sq-sql', 'DELETE FROM orders'); await p.click('#sq-run'); await p.waitForFunction(() => /DELETE/.test(document.querySelector('#sq-sql-message').textContent)); }],
  ],
  'many-tables.db': [['object search', async (p) => { await p.fill('#sq-object-filter', 't0100'); await p.waitForTimeout(300); }]],
  'damaged-pages.sqlite': [['damage reported in the grid', async (p) => { await p.waitForSelector('#sq-data-note:not(.hidden)'); }]],
  'pages.tiff': [['page 4 and details panel', async (p) => { await p.selectOption('#raster-picker', '3'); await p.click('#img-details-toggle'); await p.waitForTimeout(600); }]],
  'layers.psd': [['layer list', async (p) => { await p.click('#img-details-toggle'); await p.waitForSelector('.raster-layers'); }]],
  'app.icns': [['unsupported size message', async (p) => { await p.selectOption('#raster-picker', '0'); await p.waitForSelector('#raster-message'); }]],
  'sample.otf': [['glyph grid', async (p) => { await p.click('#font-tab-glyphs'); await p.waitForTimeout(400); }], ['character map', async (p) => { await p.click('#font-tab-characters'); await p.waitForTimeout(400); }], ['details', async (p) => { await p.click('#font-tab-details'); }]],
  'katex-main.woff2': [['character map by block', async (p) => { await p.click('#font-tab-characters'); await p.waitForTimeout(400); }]],
  'flow.drawio': [['search and approximations', async (p) => { await p.fill('#drawio-search', 'start'); await p.click('.drawio-notes summary'); await p.waitForTimeout(500); }]],
  'data.parquet': [['schema panel and row detail', async (p) => {
    await p.waitForSelector('.dv-scroller');
    await p.click('button[aria-controls="dv-schema"]');
    await p.focus('.dv-scroller'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter');
    await p.waitForSelector('#dv-detail .dv-tree'); await p.waitForTimeout(300);
  }]],
  'random.xyz': [['hex view', async (p) => { await p.click('#fb-open-hex'); await p.waitForSelector('#hex-grid .hex-row'); await p.waitForTimeout(300); }]],
  'large.xyz': [['hex view, scaled scrolling', async (p) => { await p.click('#fb-open-hex'); await p.waitForSelector('#hex-grid .hex-row'); await p.waitForTimeout(300); }]],
  'all-outputs.ipynb': [['outputs collapsed', async (p) => { await p.waitForSelector('.nb-cell'); await p.click('#nb-collapse-all'); await p.waitForTimeout(200); }]],
  'hidden-content-agent.docx': [['hidden content panel open with findings', async (p) => {
    await p.waitForFunction(() => /found/.test(document.querySelector('#global-tb-hidden-name').textContent), null, { timeout: 30000 });
    await p.click('#global-tb-hidden'); await p.waitForSelector('#uv-hidden-panel:not(.hidden) .uv-hidden-item'); await p.click('.uv-hidden-detail summary'); await p.waitForTimeout(300);
  }]],
  'hidden-content-clean.zip': [['hidden content panel, empty state and coverage', async (p) => {
    await p.waitForFunction(() => /none found/.test(document.querySelector('#global-tb-hidden-name').textContent), null, { timeout: 30000 });
    await p.click('#global-tb-hidden'); await p.waitForSelector('.uv-hidden-empty'); await p.click('#uv-hidden-coverage summary'); await p.waitForTimeout(300);
  }]],
  'hidden-content-doc.pdf': [['hidden content panel on a PDF', async (p) => {
    await p.waitForFunction(() => /found/.test(document.querySelector('#global-tb-hidden-name').textContent), null, { timeout: 30000 });
    await p.click('#global-tb-hidden'); await p.waitForSelector('#uv-hidden-panel:not(.hidden) .uv-hidden-item'); await p.waitForTimeout(300);
  }]],
  'deck.pptx': [['match theme', async (p) => { await p.click('#global-tb-appearance').catch(() => {}); await p.waitForTimeout(300); }]],
};

const env = await start();
const findings = new Map();
const note = (id, impact, help, theme, file, state, why) => {
  if (!findings.has(id)) findings.set(id, { id, impact, help, cases: [] });
  findings.get(id).cases.push({ theme, file, state, nodes: [{ target: file, why }] });
};

const jobs = [];
for (const [theme, def] of Object.entries(ALL)) {
  if (theme.startsWith('Pathological') || (onlyThemes && !onlyThemes.has(theme))) continue;
  for (const file of files) {
    jobs.push({ theme, def, file, state: 'loaded', act: null });
    for (const [state, act] of STATES[file] || []) jobs.push({ theme, def, file, state, act });
  }
}
const total = jobs.length;
let done = 0;

async function worker() {
  while (jobs.length) {
    const job = jobs.shift();
    const { page } = await env.open(`file=${job.file}&themeJson=${encodeURIComponent(JSON.stringify(job.def))}`, { width: 1280, height: 800 });
    try {
      // Wait for the viewer to report that it finished, then let animations and diagrams settle.
      await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 45000 }).catch(() => {});
      await page.waitForTimeout(wait(job.file) / 2);
      const onFallback = await page.isVisible('#fallback-viewer');
      if (onFallback !== EXPECTED_FALLBACK.has(job.file)) {
        note('unexpected-view', 'critical', 'The file did not open in the expected viewer', job.theme, job.file, job.state, onFallback ? 'showed the preview page' : 'was expected to show the preview page');
        continue;
      }
      if (job.act) {
        try { await job.act(page); } catch (error) {
          const where = await page.evaluate(() => JSON.stringify({ sent: window.__sent, panes: [...document.querySelectorAll('.viewer-pane')].filter((e) => !e.classList.contains('hidden')).map((e) => e.id) })).catch(() => 'page gone');
          note('state-unreachable', 'serious', 'An interactive state could not be opened', job.theme, job.file, job.state, `${where} ${String(error.message).split('\n')[0]}`);
          continue;
        }
      }
      await page.addScriptTag({ url: `${env.base}/axe.js` });
      const violations = await page.evaluate(async (tags) => {
        const r = await window.axe.run(document, { runOnly: { type: 'tag', values: tags } });
        return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 3).map((n) => ({ target: n.target.join(' '), html: n.html.slice(0, 140), why: (n.any[0] || n.all[0] || n.none[0] || {}).message })) }));
      }, TAGS);
      for (const v of violations) {
        if (!findings.has(v.id)) findings.set(v.id, { id: v.id, impact: v.impact, help: v.help, cases: [] });
        findings.get(v.id).cases.push({ theme: job.theme, file: job.file, state: job.state, nodes: v.nodes });
      }
    } finally { await page.close(); }
    if (++done % 50 === 0) console.log(`${done} pages audited`);
  }
}
await Promise.all(Array.from({ length: workers }, () => worker()));
await env.stop();

const list = [...findings.values()];
console.log(`\nAudited ${total} pages (${onlyThemes ? onlyThemes.size : Object.keys(ALL).length - 1} themes x ${files.length} files plus states).`);
if (list.length === 0) console.log('GREEN: no accessibility violations.');
for (const f of list) {
  console.log(`\n[${f.impact}] ${f.id}: ${f.help} (${f.cases.length} pages)`);
  for (const c of f.cases.slice(0, 4)) console.log(`   ${c.theme} / ${c.file} / ${c.state}: ${c.nodes[0].target}  ${c.nodes[0].why || ''}`.slice(0, 240));
}
if (jsonOut) await writeFile(jsonOut, JSON.stringify(list, null, 2));
process.exit(list.length === 0 ? 0 : 1);
