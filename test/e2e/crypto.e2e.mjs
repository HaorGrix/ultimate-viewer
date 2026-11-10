// Certificates and keys viewer in a real browser: a certificate with a private key in the same file, a key store, a token,
// the secret never reaching the page, and an axe pass in two themes.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { generateKeyPairSync } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const fixtures = join(import.meta.dirname, '..', 'fixtures', 'crypto');
const dir = mkdtempSync(join(tmpdir(), 'uv-crypto-'));
const keyPem = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
const keyBody = keyPem.split('\n').filter((l) => l && !l.startsWith('-----')).join('');
writeFileSync(join(dir, 'bundle.pem'), readFileSync(join(fixtures, 'ec.crt'), 'utf8') + keyPem);
writeFileSync(join(dir, 'store.jks'), readFileSync(join(fixtures, 'test.jks')));
writeFileSync(join(dir, 'request.csr'), readFileSync(join(fixtures, 'ec.csr')));
process.env.UV_SAMPLES = dir;

const { start } = await import('./helpers.mjs');
const { THEMES } = await import('./themes.mjs');
let env;
before(async () => { env = await start(); });
after(async () => { await env?.stop(); });

const open = (name, extra = '') => env.open(`file=${encodeURIComponent(name)}${extra}`);
const visiblePane = (page) => page.evaluate(() => [...document.querySelectorAll('.viewer-pane')].filter((p) => !p.classList.contains('hidden')).map((p) => p.id).join('+'));

test('a PEM bundle shows the certificate and the key without the key material', async () => {
  const { page, errors } = await open('bundle.pem');
  await page.waitForSelector('.crypto-item');
  assert.equal(await visiblePane(page), 'crypto-viewer');
  const text = await page.textContent('#crypto-root');
  assert.match(text, /CN=ec\.test, O=Test Org/);
  assert.match(text, /SHA-256 fingerprint/);
  assert.match(text, /private key present \(not shown\)/);
  assert.match(text, /2048 bits/);
  const html = await page.content();
  for (let i = 0; i + 24 <= keyBody.length; i += 24) assert.ok(!html.includes(keyBody.slice(i, i + 24)), 'key material must not reach the page');
  assert.deepEqual(errors, []);
  await page.close();
});

test('a Java key store lists its entry and certificate', async () => {
  const { page, errors } = await open('store.jks');
  await page.waitForSelector('.crypto-item');
  assert.match(await page.textContent('#crypto-root'), /CN=jks\.test/);
  assert.deepEqual(errors, []);
  await page.close();
});

for (const theme of ['Dark+', 'Light+']) {
  test(`${theme}: axe finds no violations in the certificates and keys view`, async () => {
    const themeJson = `&themeJson=${encodeURIComponent(JSON.stringify(THEMES[theme]))}`;
    for (const name of ['bundle.pem', 'store.jks', 'request.csr']) {
      const { page } = await open(name, themeJson);
      await page.waitForSelector('.crypto-item');
      await page.waitForTimeout(500);
      await page.addScriptTag({ url: `${env.base}/axe.js` });
      const violations = await page.evaluate(async () => {
        const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'] } });
        return r.violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`));
      });
      assert.deepEqual(violations, [], name);
      await page.close();
    }
  });
}
