// The pack converters in the Convert menu: a zip repacked to tar and tgz (names cleaned, loss dialog first), and a file turned into
// Base64 text. The Save request must carry the exact result bytes.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from './helpers.mjs';

const JSZip = createRequire(import.meta.url)('../../src/webview/libs/jszip.min.js');
let env;
let dir;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-convert-pack-'));
  process.env.UV_SAMPLES = dir;
  const zip = new JSZip();
  zip.file('docs/readme.txt', 'hello pack', { createFolders: false });
  zip.file('../escape.txt', 'must not survive', { createFolders: false });
  await writeFile(join(dir, 'bundle.zip'), await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }));
  await writeFile(join(dir, 'blob.bin'), Buffer.from([1, 2, 3, 4, 5, 250]));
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

test('a zip repacks to tar: the loss dialog names the dropped name, then the Save request carries a valid tar', async () => {
  const { page, errors } = await open('bundle.zip');
  await run(page, 'Convert to TAR (.tar)...');
  await page.waitForSelector('[role="dialog"].uv-cv-dialog');
  assert.match(await page.evaluate(() => document.querySelector('[role="dialog"].uv-cv-dialog').textContent), /\.\./);
  assert.equal(await page.evaluate(() => window.__lastExport), null);
  await page.click('.uv-cv-actions .tb-primary');
  await page.waitForFunction(() => window.__lastExport, null, { timeout: 5000 });
  const sent = await page.evaluate(() => {
    const b = new Uint8Array(window.__lastExport.bytes);
    return { name: window.__lastExport.name, format: window.__lastExport.format, magic: String.fromCharCode(...b.subarray(257, 262)), first: String.fromCharCode(...b.subarray(0, 16)).replace(/\0/g, '') };
  });
  assert.deepEqual(sent, { name: 'bundle.tar', format: 'tar', magic: 'ustar', first: 'docs/readme.txt' });
  assert.deepEqual(errors, []);
  await page.close();
});

test('a binary file converts to Base64 text', async () => {
  const { page } = await open('blob.bin');
  await run(page, 'Convert to Base64 text (.txt)...');
  await page.waitForSelector('[role="dialog"].uv-cv-dialog');
  await page.click('.uv-cv-actions .tb-primary');
  await page.waitForFunction(() => window.__lastExport, null, { timeout: 5000 });
  const sent = await page.evaluate(() => ({ format: window.__lastExport.format, text: new TextDecoder().decode(new Uint8Array(window.__lastExport.bytes)) }));
  assert.deepEqual(sent, { format: 'txt', text: 'AQIDBAX6\n' });
  await page.close();
});
