// The Convert button for a code file: a Go file becomes a highlighted HTML page, and a .po file becomes JSON. The loss dialog comes
// first, then the Save request carries the exact bytes, and hostile source stays inert in the page.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from './helpers.mjs';

let env;
let dir;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-convert-code-'));
  process.env.UV_SAMPLES = dir;
  await writeFile(join(dir, 'main.go'), 'package main\n// </code><script>alert(1)</script>\nfunc main() {}\n');
  await writeFile(join(dir, 'app.po'), 'msgid ""\nmsgstr ""\n\nmsgid "Open"\nmsgstr "Kholo"\n');
  env = await start();
});
after(async () => { await env?.stop(); });

async function open(file) {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}&csp=strict`);
  await page.waitForFunction(() => window.__sent && window.__sent.includes('rendered'), null, { timeout: 60000 });
  return { page, errors };
}

async function convertWith(page, label) {
  const items = await page.evaluate(() => { document.getElementById('global-tb-convert').click(); return Array.from(document.querySelectorAll('.uv-convert-menu [role="menuitem"]')).map((e) => e.textContent); });
  const at = items.indexOf(label);
  assert.ok(at >= 0, items.join('|'));
  await page.evaluate(() => { window.__lastExport = null; });
  await page.evaluate((k) => document.querySelectorAll('.uv-convert-menu [role="menuitem"]')[k].click(), at);
  await page.waitForSelector('[role="dialog"].uv-cv-dialog');
  assert.equal(await page.evaluate(() => window.__lastExport), null);
  await page.click('.uv-cv-actions .tb-primary');
  await page.waitForFunction(() => window.__lastExport, null, { timeout: 5000 });
  return page.evaluate(() => ({ name: window.__lastExport.name, format: window.__lastExport.format, text: new TextDecoder().decode(new Uint8Array(window.__lastExport.bytes)) }));
}

test('a Go file converts to a highlighted, inert HTML page', async () => {
  const { page, errors } = await open('main.go');
  const sent = await convertWith(page, 'Convert to Syntax-highlighted HTML page (.html)...');
  assert.equal(sent.name, 'main.html');
  assert.equal(sent.format, 'html');
  assert.match(sent.text, /hljs-keyword/);
  assert.match(sent.text, /default-src 'none'/);
  assert.doesNotMatch(sent.text, /<script/i);
  assert.deepEqual(errors, []);
  await page.close();
});

test('a PO file converts to JSON messages', async () => {
  const { page, errors } = await open('app.po');
  const sent = await convertWith(page, 'Convert to JSON of messages (.json)...');
  assert.equal(sent.name, 'app.json');
  assert.deepEqual(JSON.parse(sent.text).map((r) => [r.msgid, r.msgstr]), [['Open', 'Kholo']]);
  assert.deepEqual(errors, []);
  await page.close();
});
