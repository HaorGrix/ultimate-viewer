// Responsive audit of every file type: opens each file of a sample folder in the real viewer at narrow, medium and wide
// windows and reports what does not follow the window: header buttons off the screen, a page that scrolls sideways,
// tables wider than their box, and content cut off without a way to reach it.
// Usage: UV_SAMPLES=<folder of sample files> node test/e2e/responsive-audit.mjs [--json out.json]
// Optional filters: UV_FILES="a.docx|b.csv"  UV_WIDTHS="360|600|1000"  UV_WORKERS=4
// Exits 1 when anything is reported.
import { readdir, writeFile } from 'node:fs/promises';
import { start } from './helpers.mjs';

const jsonOut = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null;
const only = (name) => (process.env[name] ? process.env[name].split('|') : null);
const widths = (only('UV_WIDTHS') || ['360', '600', '1000']).map(Number);
const onlyFiles = only('UV_FILES');
const workers = Number(process.env.UV_WORKERS || 4);
const files = (await readdir(process.env.UV_SAMPLES)).filter((f) => !f.startsWith('.') && (!onlyFiles || onlyFiles.includes(f))).sort();
const settle = (f) => (/\.(parquet|arrow|feather|arrows|avro)$/.test(f) ? 2200 : /\.(md|pptx|pdf|docx|odt|epub|rtf)$/.test(f) ? 3000 : 1500);

/** Runs in the page: what in this window does not follow the window's width. */
function inspectPage() {
  const width = window.innerWidth;
  const found = [];
  const describe = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };

  const off = [...document.querySelectorAll('#viewer-header .tb-btn, #viewer-header h3')].filter((b) => visible(b) && (b.getBoundingClientRect().right > width + 1 || b.getBoundingClientRect().left < -1));
  if (off.length) found.push({ kind: 'header', detail: off.map((b) => b.id || b.tagName).slice(0, 4).join(',') });

  const sideways = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - width;
  if (sideways > 1) found.push({ kind: 'page-scroll', detail: '+' + sideways + 'px' });

  // Only tables of text documents count. The hex inspector is a fixed layout, and the data and package listings hold very long names and values that wrap by design.
  const tables = [...document.querySelectorAll('table:not(#hex-inspector-table, .misc-table, .sq-table, .dv-table, .dp-table)')].filter(visible);
  for (const table of tables) {
    const over = table.scrollWidth - table.clientWidth;
    const box = table.getBoundingClientRect();
    if (over > 1 || box.right > width + 1) found.push({ kind: 'table', detail: describe(table) + ' +' + Math.max(over, Math.round(box.right - width)) + 'px' });
  }

  // Words that a table breaks inside, which makes a narrow column unreadable.
  const broken = new Set();
  let checked = 0;
  for (const table of tables) {
    for (const cell of table.querySelectorAll('td, th')) {
      if (checked > 2500) break;
      const walker = document.createTreeWalker(cell, window.NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const word of node.data.matchAll(/[A-Za-z]{4,}/g)) {
          checked++;
          const range = document.createRange();
          range.setStart(node, word.index);
          range.setEnd(node, word.index + word[0].length);
          if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) broken.add(word[0]);
        }
      }
    }
  }
  if (broken.size) found.push({ kind: 'table-broken', detail: broken.size + ' words, e.g. ' + [...broken].slice(0, 4).join(',') });

  // Controls and text that a parent clips without letting anyone scroll to them.
  const clipped = [];
  for (const el of document.querySelectorAll('#app-container *')) {
    if (el.scrollWidth <= el.clientWidth + 2 || el.clientWidth === 0 || !visible(el)) continue;
    const style = getComputedStyle(el);
    if (style.overflowX !== 'hidden' && style.overflowX !== 'clip') continue;
    if (style.textOverflow === 'ellipsis') continue;
    if (['svg', 'canvas', 'img', 'video', 'audio'].includes(el.tagName.toLowerCase())) continue;
    // Parts that are meant to be cut off: screen-reader text, hidden maths markup, the spreadsheet's scrolling grid and the image pan area.
    if (el.closest('.textLayer, .annotationLayer, canvas, svg, [aria-hidden="true"], .uv-visually-hidden, .dv-live, .dv-clip, .katex-mathml, .sg-head, .sg-frozen, .sg-body, #img-stage')) continue;
    const hasControls = el.querySelector('button, input, select, a, [role="button"], [tabindex]');
    const text = (el.textContent || '').trim().length;
    if (hasControls || text > 20) clipped.push(describe(el) + ' +' + (el.scrollWidth - el.clientWidth) + 'px');
  }
  if (clipped.length) found.push({ kind: 'clipped', detail: clipped.slice(0, 3).join(' | ') + (clipped.length > 3 ? ' (+' + (clipped.length - 3) + ' more)' : '') });
  return found;
}

const env = await start();
const jobs = files.flatMap((file) => widths.map((width) => ({ file, width })));
const results = [];
let next = 0;
await Promise.all(Array.from({ length: workers }, async () => {
  for (let i = next++; i < jobs.length; i = next++) {
    const { file, width } = jobs[i];
    let page;
    try {
      ({ page } = await env.open('file=' + encodeURIComponent(file), { width, height: 800 }));
      await page.waitForTimeout(settle(file));
      const found = await page.evaluate(inspectPage);
      if (found.length) results.push({ file, width, found });
    } catch (error) {
      results.push({ file, width, found: [{ kind: 'error', detail: String(error.message || error).slice(0, 120) }] });
    } finally {
      if (page) await page.close().catch(() => undefined);
    }
  }
}));
await env.stop();

results.sort((a, b) => a.file.localeCompare(b.file) || a.width - b.width);
if (jsonOut) await writeFile(jsonOut, JSON.stringify(results, null, 1));
const byKind = {};
for (const r of results) for (const f of r.found) byKind[f.kind] = (byKind[f.kind] || 0) + 1;
console.log(`checked ${files.length} files at ${widths.join(', ')}px: ${results.length} of ${jobs.length} views report something`, JSON.stringify(byKind));
for (const r of results) console.log(`${r.file} @${r.width}: ` + r.found.map((f) => `${f.kind} ${f.detail}`).join(' ; '));
process.exitCode = results.length ? 1 : 0;
