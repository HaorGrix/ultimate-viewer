// The Convert button for Markdown, tables and mail: the loss dialog comes first, then the Save request carries the converted file,
// and a script in the Markdown arrives inert (escaped) in the HTML page.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from './helpers.mjs';

let env;
let dir;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-convert-docs-'));
  process.env.UV_SAMPLES = dir;
  await writeFile(join(dir, 'note.md'), '# Hello\n\nSome **bold** text <script>alert(1)</script>\n\n- one\n- two\n');
  await writeFile(join(dir, 'rows.csv'), 'name,qty\napple,3\npear,5\n');
  env = await start();
});
after(async () => { await env?.stop(); });

async function open(file) {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}&csp=strict`);
  await page.waitForFunction(() => window.__sent && window.__sent.includes('rendered'), null, { timeout: 60000 });
  return { page, errors };
}
const labels = (page) => page.evaluate(() => { document.getElementById('global-tb-convert').click(); return Array.from(document.querySelectorAll('.uv-convert-menu [role="menuitem"]')).map((e) => e.textContent); });

async function convertAndRead(page, label) {
  const items = await labels(page);
  const at = items.indexOf(label);
  assert.ok(at >= 0, items.join('|'));
  await page.evaluate(() => { window.__lastExport = null; });
  await page.click(`.uv-convert-menu [role="menuitem"]:nth-child(${at + 1})`);
  await page.waitForSelector('[role="dialog"].uv-cv-dialog');
  assert.equal(await page.evaluate(() => window.__lastExport), null);
  await page.click('.uv-cv-actions .tb-primary');
  await page.waitForFunction(() => window.__lastExport, null, { timeout: 8000 });
  return page.evaluate(() => ({ name: window.__lastExport.name, format: window.__lastExport.format, text: new TextDecoder().decode(new Uint8Array(window.__lastExport.bytes)) }));
}

test('Markdown converts to an HTML page with the script escaped, after the loss dialog', async () => {
  const { page, errors } = await open('note.md');
  const sent = await convertAndRead(page, 'Convert to HTML page (.html)...');
  assert.equal(sent.name, 'note.html');
  assert.equal(sent.format, 'html');
  assert.match(sent.text, /<h1>Hello<\/h1>/);
  assert.match(sent.text, /&lt;script&gt;alert\(1\)/);
  assert.doesNotMatch(sent.text, /<script/i);
  assert.deepEqual(errors, []);
  await page.close();
});

test('Markdown converts to a Word file and a CSV converts to a Markdown table', async () => {
  const a = await open('note.md');
  const docx = await a.page.evaluate(async () => {
    const r = await window.UVDocConvert.convert('md', 'docx', new TextEncoder().encode('# T\n\ntext'));
    return { ok: r.ok, zip: r.ok ? Array.from(r.data.subarray(0, 2)) : null };
  });
  assert.deepEqual(docx, { ok: true, zip: [0x50, 0x4b] });
  await a.page.close();
  const b = await open('rows.csv');
  const sent = await convertAndRead(b.page, 'Convert to Markdown table (.md)...');
  assert.equal(sent.name, 'rows.md');
  assert.match(sent.text, /\| name \| qty \|/);
  assert.match(sent.text, /\| apple \| 3 \|/);
  await b.page.close();
});
