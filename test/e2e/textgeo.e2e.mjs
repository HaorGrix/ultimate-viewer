/* global MessageEvent */
// Text and geo editors in a real browser: notebook, diagram, calendar and GPX edits saved in place, and a mesh saved as a new file.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'uv-textgeo-'));
writeFileSync(join(dir, 'book.ipynb'), JSON.stringify({ cells: [{ cell_type: 'code', source: ['print(1)'], outputs: [{ name: 'stdout' }], execution_count: 1, metadata: {} }], metadata: { extra: 1 }, nbformat: 4, nbformat_minor: 4 }, null, 1) + '\n');
writeFileSync(join(dir, 'flow.mmd'), 'flowchart TD\n  A --> B\n');
writeFileSync(join(dir, 'plan.ics'), 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:1\r\nSUMMARY:Old\r\nDTSTART:20260101\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n');
writeFileSync(join(dir, 'trip.gpx'), '<?xml version="1.0"?>\n<gpx version="1.1">\n  <wpt lat="1" lon="2"><name>Home</name></wpt>\n</gpx>\n');
const stl = Buffer.alloc(84 + 50);
stl.writeUInt32LE(1, 80);
[0, 0, 0, 1, 0, 0, 0, 1, 0].forEach((v, i) => stl.writeFloatLE(v, 96 + i * 4));
writeFileSync(join(dir, 'tri.stl'), stl);
process.env.UV_SAMPLES = dir;

const { start } = await import('./helpers.mjs');
let env;
before(async () => { env = await start(); });
after(async () => { await env?.stop(); });

async function open(query, viewport) {
  const { page, errors } = await env.open(query, viewport);
  await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 30000 });
  await page.waitForTimeout(200);
  return { page, errors };
}
const saved = (page) => page.waitForFunction(() => window.__lastSave, null, { timeout: 15000 }).then(() => page.evaluate(() => window.__lastSave)).then((bytes) => Buffer.from(bytes).toString('utf8'));
const hostSays = (page, data) => page.evaluate((message) => window.dispatchEvent(new MessageEvent('message', { data: message })), data);

test('notebook: edit a cell, clear outputs, preview the diff, save in place, Reset', async () => {
  const { page, errors } = await open('file=book.ipynb', { width: 320, height: 640 });
  await page.click('#tge-toggle');
  await page.waitForSelector('#tge-panel textarea');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 321), 'no horizontal scroll at 320 px');
  const area = page.locator('#tge-panel textarea').first();
  await area.fill('print(2)');
  await area.dispatchEvent('change');
  await page.getByRole('button', { name: 'Clear output' }).click();
  await page.click('#tge-diff');
  assert.match(await page.textContent('.tge-diff'), /print\(2\)/);
  await page.click('#tge-reset');
  assert.equal(await page.locator('#tge-panel textarea').first().inputValue(), 'print(1)');
  await page.locator('#tge-panel textarea').first().fill('print(3)');
  await page.locator('#tge-panel textarea').first().dispatchEvent('change');
  await page.click('#tge-save');
  const out = JSON.parse(await saved(page));
  assert.deepEqual(out.cells[0].source, ['print(3)']);
  assert.equal(out.cells[0].outputs.length, 1, 'outputs kept when not cleared');
  assert.equal(out.metadata.extra, 1);
  assert.equal(out.nbformat_minor, 4);
  assert.deepEqual(errors, []);
  await page.close();
});

test('read-only keeps the plain viewer: no Edit button', async () => {
  const { page } = await open('file=book.ipynb&readonly=1');
  assert.equal(await page.locator('#tge-toggle').count(), 0);
  await page.close();
});

test('diagram: code with line numbers, live problem list, save', async () => {
  const { page, errors } = await open('file=flow.mmd');
  await page.click('#tge-toggle');
  await page.waitForSelector('#tge-code');
  await page.fill('#tge-code', 'graphh TD\n');
  await page.waitForFunction(() => /Line 1/.test(document.querySelector('.tge-diag').textContent));
  await page.fill('#tge-code', 'flowchart LR\n  A --> C\n');
  await page.waitForFunction(() => /No problems/.test(document.querySelector('.tge-diag').textContent));
  await page.click('#tge-save');
  assert.equal(await saved(page), 'flowchart LR\n  A --> C\n');
  assert.deepEqual(errors, []);
  await page.close();
});

test('calendar and GPX: edits splice only the changed lines', async () => {
  let { page } = await open('file=plan.ics');
  await page.click('#tge-toggle');
  const summary = page.getByRole('textbox', { name: 'Summary', exact: true });
  await summary.fill('New, title');
  await summary.dispatchEvent('change');
  await page.click('#tge-save');
  assert.equal(await saved(page), 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:1\r\nSUMMARY:New\\, title\r\nDTSTART:20260101\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n');
  await page.close();
  ({ page } = await open('file=trip.gpx'));
  await page.click('#tge-toggle');
  const lat = page.getByRole('textbox', { name: 'Latitude', exact: true });
  await lat.fill('95');
  await lat.dispatchEvent('change');
  assert.match(await page.textContent('#tge-status'), /between -90 and 90/);
  await page.getByRole('textbox', { name: 'Latitude', exact: true }).fill('45.5');
  await page.getByRole('textbox', { name: 'Latitude', exact: true }).dispatchEvent('change');
  await page.click('#tge-save');
  assert.equal(await saved(page), '<?xml version="1.0"?>\n<gpx version="1.1">\n  <wpt lat="45.5" lon="2"><name>Home</name></wpt>\n</gpx>\n');
  await page.close();
});

test('mesh: rotate and save as a new OBJ; the original is never saved over', async () => {
  const { page, errors } = await open('file=tri.stl&copyEditing=1');
  await page.click('#tge-toggle');
  await page.waitForSelector('#tge-mesh-stats');
  assert.match(await page.textContent('#tge-mesh-stats'), /1 triangles, 3 vertices, 0 duplicate/);
  await page.getByRole('button', { name: 'Rotate Z +90' }).click();
  await page.selectOption('#tge-format', 'obj');
  await page.click('#tge-save');
  const out = await page.waitForFunction(() => window.__lastExport, null, { timeout: 15000 }).then(() => page.evaluate(() => window.__lastExport));
  assert.equal(out.name, 'tri-edited.obj');
  assert.equal(out.format, 'obj');
  assert.match(Buffer.from(out.bytes).toString('utf8'), /v 0 1 0/);
  assert.equal(await page.evaluate(() => window.__lastSave), undefined);
  await hostSays(page, { type: 'exported', ok: true });
  assert.deepEqual(errors, []);
  await page.close();
});
