// The report converters in the Convert menu: a 3-D NumPy array flattens to CSV (the loss dialog names the shape, then the Save request
// carries the exact CSV), and a DXF drawing converts to SVG with its layers.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from './helpers.mjs';

let env;
let dir;

function npy() {
  let header = "{'descr': '<f4', 'fortran_order': False, 'shape': (2, 2, 2), }";
  while ((10 + header.length + 1) % 64 !== 0) header += ' ';
  header += '\n';
  const data = Buffer.alloc(32);
  for (let i = 0; i < 8; i++) data.writeFloatLE(i + 1, i * 4);
  return Buffer.concat([Buffer.from([0x93]), Buffer.from('NUMPY'), Buffer.from([1, 0, header.length, 0]), Buffer.from(header, 'latin1'), data]);
}

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-convert-reports-'));
  process.env.UV_SAMPLES = dir;
  await writeFile(join(dir, 'cube.npy'), npy());
  await writeFile(join(dir, 'plan.dxf'), ['0', 'SECTION', '2', 'ENTITIES', '0', 'LINE', '8', 'WALLS', '10', '0', '20', '0', '11', '10', '21', '5', '0', 'ENDSEC', '0', 'EOF'].join('\n'));
  env = await start();
});
after(async () => { await env?.stop(); });

async function open(file) {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}&csp=strict`);
  await page.waitForFunction(() => window.__sent && window.__sent.includes('rendered'), null, { timeout: 60000 });
  return { page, errors };
}
const labels = (page) => page.evaluate(() => { document.getElementById('global-tb-convert').click(); return Array.from(document.querySelectorAll('.uv-convert-menu [role="menuitem"]')).map((e) => e.textContent); });

async function run(page, label) {
  const items = await labels(page);
  const at = items.indexOf(label);
  assert.ok(at >= 0, items.join('|'));
  await page.evaluate(() => { window.__lastExport = null; });
  await page.click(`.uv-convert-menu [role="menuitem"]:nth-child(${at + 1})`);
}
const sent = (page) => page.evaluate(() => ({ name: window.__lastExport.name, format: window.__lastExport.format, text: new TextDecoder().decode(new Uint8Array(window.__lastExport.bytes)) }));

test('a 3-D NumPy array converts to CSV after the loss dialog names the shape', async () => {
  const { page, errors } = await open('cube.npy');
  await run(page, 'Convert to CSV (.csv)...');
  await page.waitForSelector('[role="dialog"].uv-cv-dialog');
  assert.match(await page.evaluate(() => document.querySelector('[role="dialog"].uv-cv-dialog').textContent), /2 x 2 x 2/);
  await page.click('.uv-cv-actions .tb-primary');
  await page.waitForFunction(() => window.__lastExport, null, { timeout: 5000 });
  const out = await sent(page);
  assert.equal(out.name, 'cube.csv');
  assert.equal(out.format, 'csv');
  assert.equal(out.text.split('\r\n')[1], '1,2,3,4');
  assert.deepEqual(errors, []);
  await page.close();
});

test('a DXF drawing converts to SVG with its layer', async () => {
  const { page, errors } = await open('plan.dxf');
  await run(page, 'Convert to SVG drawing (.svg)...');
  await page.waitForFunction(() => window.__lastExport || document.querySelector('[role="dialog"].uv-cv-dialog'), null, { timeout: 5000 });
  if (await page.$('[role="dialog"].uv-cv-dialog')) await page.click('.uv-cv-actions .tb-primary');
  await page.waitForFunction(() => window.__lastExport, null, { timeout: 5000 });
  const out = await sent(page);
  assert.equal(out.format, 'svg');
  assert.match(out.text, /data-layer="WALLS"/);
  assert.deepEqual(errors, []);
  await page.close();
});
