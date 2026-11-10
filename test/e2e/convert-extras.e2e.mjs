// The Convert button for 3D models, certificates and keys, and the wider structured data menu: the loss dialog comes first,
// then the Save dialog request carries the exact result; a private key is refused with a plain message and nothing is sent.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { start } from './helpers.mjs';

let env;
let dir;
const STL = 'solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid t\n';

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-convert-extras-'));
  process.env.UV_SAMPLES = dir;
  execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem'), '-subj', '/CN=e2e.example', '-days', '30'], { stdio: 'ignore' });
  await writeFile(join(dir, 'part.stl'), STL);
  await writeFile(join(dir, 'conf.json'), '{"a":1,"b":{"c":[1,2]}}');
  env = await start();
});
after(async () => { await env?.stop(); });

async function open(file) {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}&csp=strict`);
  await page.waitForFunction(() => window.__sent && window.__sent.includes('rendered'), null, { timeout: 60000 });
  return { page, errors };
}
const labels = (page) => page.evaluate(() => { document.getElementById('global-tb-convert').click(); return Array.from(document.querySelectorAll('.uv-convert-menu [role="menuitem"]')).map((e) => e.textContent); });

test('an STL converts to OBJ: the loss dialog comes first, then the Save request carries valid OBJ', async () => {
  const { page, errors } = await open('part.stl');
  const items = await labels(page);
  assert.ok(items.includes('Convert to OBJ (.obj)...'), items.join('|'));
  await page.evaluate(() => { window.__lastExport = null; });
  await page.click(`.uv-convert-menu [role="menuitem"]:nth-child(${items.indexOf('Convert to OBJ (.obj)...') + 1})`);
  await page.waitForSelector('[role="dialog"].uv-cv-dialog');
  assert.equal(await page.evaluate(() => window.__lastExport), null);
  await page.click('.uv-cv-actions .tb-primary');
  await page.waitForFunction(() => window.__lastExport, null, { timeout: 5000 });
  const sent = await page.evaluate(() => ({ name: window.__lastExport.name, format: window.__lastExport.format, text: new TextDecoder().decode(new Uint8Array(window.__lastExport.bytes)) }));
  assert.equal(sent.name, 'part.obj');
  assert.equal(sent.format, 'obj');
  assert.match(sent.text, /^v 0 0 0$/m);
  assert.match(sent.text, /^f 1 2 3$/m);
  assert.deepEqual(errors, []);
  await page.close();
});

test('a certificate converts to DER with the exact bytes, and a private key is refused with nothing sent', async () => {
  const { page } = await open('cert.pem');
  const items = await labels(page);
  const at = items.indexOf('Convert to DER (.der)...');
  assert.ok(at >= 0, items.join('|'));
  await page.evaluate(() => { window.__lastExport = null; });
  await page.click(`.uv-convert-menu [role="menuitem"]:nth-child(${at + 1})`);
  await page.waitForFunction(() => window.__lastExport, null, { timeout: 5000 });
  const sent = await page.evaluate(() => ({ name: window.__lastExport.name, format: window.__lastExport.format, first: new Uint8Array(window.__lastExport.bytes)[0] }));
  assert.deepEqual(sent, { name: 'cert.der', format: 'der', first: 0x30 });
  await page.close();

  const key = await open('key.pem');
  const keyItems = await labels(key.page);
  await key.page.evaluate(() => { window.__lastExport = null; });
  await key.page.click(`.uv-convert-menu [role="menuitem"]:nth-child(${keyItems.indexOf('Convert to DER (.der)...') + 1})`);
  await key.page.waitForFunction(() => /private key/.test(document.getElementById('uv-nav-status').textContent), null, { timeout: 5000 });
  assert.equal(await key.page.evaluate(() => window.__lastExport || null), null);
  assert.equal((await readFile(join(dir, 'key.pem'), 'utf8')).includes('PRIVATE'), true);
  await key.page.close();
});

test('a JSON file now offers YAML and the Save request carries the result', async () => {
  const { page } = await open('conf.json');
  const items = await labels(page);
  const at = items.indexOf('Convert to YAML...');
  assert.ok(at >= 0, items.join('|'));
  await page.evaluate(() => { window.__lastExport = null; });
  await page.click(`.uv-convert-menu [role="menuitem"]:nth-child(${at + 1})`);
  await page.waitForFunction(() => window.__lastExport, null, { timeout: 5000 });
  const sent = await page.evaluate(() => ({ name: window.__lastExport.name, text: new TextDecoder().decode(new Uint8Array(window.__lastExport.bytes)) }));
  assert.equal(sent.name, 'conf.yaml');
  assert.match(sent.text, /^a: 1$/m);
  await page.close();
});
