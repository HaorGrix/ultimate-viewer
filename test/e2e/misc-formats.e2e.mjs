// The small-format viewer in a real browser: it opens by extension, shows the summary and tables, filters rows, says so
// when a file is damaged, hands an embedded OpenType font to the font viewer, and passes an axe check in two themes.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'uv-misc-'));
const fixtures = join(import.meta.dirname, '..', 'fixtures', 'misc');
const bstr = (s) => `${s.length}:${s}`;
const info = `d${bstr('length')}i11e${bstr('name')}${bstr('sample.txt')}${bstr('piece length')}i16384e${bstr('pieces')}20:${'a'.repeat(20)}e`;
const tiktoken = Array.from({ length: 1200 }, (_, i) => `${Buffer.from('tok' + i).toString('base64')} ${i}`).join('\n');
const sfnt = Buffer.concat([Buffer.from('OTTO'), Buffer.alloc(40)]);
function eot(flags) {
  const nameBytes = Buffer.concat(['Fam', 'Reg', 'v1', 'Fam Reg'].map((n) => { const b = Buffer.from(n, 'utf16le'); const size = Buffer.alloc(2); size.writeUInt16LE(b.length); return Buffer.concat([size, b, Buffer.alloc(2)]); }));
  const header = Buffer.alloc(82);
  header.writeUInt32LE(0x00020001, 8); header.writeUInt32LE(flags, 12); header.writeUInt16LE(0x504c, 34); header.writeUInt32LE(400, 28);
  const out = Buffer.concat([header, nameBytes.subarray(0, -2), Buffer.alloc(4), sfnt]);
  out.writeUInt32LE(out.length, 0); out.writeUInt32LE(sfnt.length, 4);
  return out;
}
const files = {
  'sample.torrent': `d8:announce${bstr('http://tracker.example/announce')}4:info${info}e`,
  'sample.url': '[InternetShortcut]\r\nURL=javascript:alert(1)\r\n',
  'sample.atom': '<feed xmlns="http://www.w3.org/2005/Atom"><title>News</title><entry><title>One</title><link href="https://x/1"/></entry></feed>',
  'ranks.tiktoken': tiktoken,
  'sample.db-wal': readFileSync(join(fixtures, 'sample.db-wal')),
  'sample.db-shm': readFileSync(join(fixtures, 'sample.db-shm')),
  'broken.torrent': 'd4:infod',
  'plain.eot': eot(0),
  'packed.eot': eot(4),
};
for (const [name, data] of Object.entries(files)) writeFileSync(join(dir, name), data);
process.env.UV_SAMPLES = dir;

const { start } = await import('./helpers.mjs');
const { THEMES } = await import('./themes.mjs');
let env;
before(async () => { env = await start(); });
after(async () => { await env?.stop(); });

const open = (name, extra = '') => env.open(`file=${encodeURIComponent(name)}${extra}`);
const visiblePane = (page) => page.evaluate(() => [...document.querySelectorAll('.viewer-pane')].filter((p) => !p.classList.contains('hidden')).map((p) => p.id).join('+'));

test('a torrent shows its summary and never links anything', async () => {
  const { page, errors } = await open('sample.torrent');
  await page.waitForSelector('.misc-title');
  assert.equal(await visiblePane(page), 'misc-viewer');
  const text = await page.textContent('#misc-root');
  assert.match(text, /BitTorrent file/);
  assert.match(text, /sample\.txt/);
  assert.match(text, /magnet:\?xt=urn:btih:[0-9a-f]{40}/);
  assert.equal(await page.$('#misc-root a'), null);
  assert.deepEqual(errors, []);
  await page.close();
});

test('an Internet shortcut with a script address is flagged and not followed', async () => {
  const { page } = await open('sample.url');
  await page.waitForSelector('.misc-title');
  assert.match(await page.textContent('#misc-root'), /can run code/);
  assert.equal(await page.$('#misc-root a'), null);
  await page.close();
});

test('a feed lists its entries', async () => {
  const { page } = await open('sample.atom');
  await page.waitForSelector('.misc-table');
  assert.match(await page.textContent('.misc-table'), /One/);
  await page.close();
});

test('a long table is paged and its filter works from the keyboard', async () => {
  const { page } = await open('ranks.tiktoken');
  await page.waitForSelector('.misc-table');
  assert.equal(await page.$$eval('.misc-table tbody tr', (r) => r.length), 500);
  await page.fill('.misc-filter', 'tok1199');
  await page.waitForFunction(() => document.querySelectorAll('.misc-table tbody tr').length === 1);
  assert.match(await page.textContent('.misc-status'), /Showing 1 of 1 matching rows \(1200 in the file\)/);
  await page.fill('.misc-filter', '');
  await page.click('.misc-more');
  assert.equal(await page.$$eval('.misc-table tbody tr', (r) => r.length), 1000);
  await page.close();
});

test('SQLite log and index files open by extension', async () => {
  for (const [name, expected] of [['sample.db-wal', /Valid frames/], ['sample.db-shm', /Last valid frame/]]) {
    const { page } = await open(name);
    await page.waitForSelector('.misc-title');
    assert.match(await page.textContent('#misc-root'), expected, name);
    await page.close();
  }
});

test('a damaged file says what is wrong and stays in the viewer', async () => {
  const { page } = await open('broken.torrent');
  await page.waitForSelector('.misc-error');
  assert.equal(await visiblePane(page), 'misc-viewer');
  assert.match(await page.textContent('.misc-error'), /could not be read as BitTorrent file/);
  await page.close();
});

test('an uncompressed EOT goes to the font viewer, a compressed one stays in the details', async () => {
  const plain = await open('plain.eot');
  await plain.page.waitForSelector('.misc-eot', { timeout: 20000 });
  assert.equal(await visiblePane(plain.page), 'font-viewer');
  assert.match(await plain.page.textContent('.misc-eot'), /Family name/);
  await plain.page.close();
  const packed = await open('packed.eot');
  await packed.page.waitForSelector('.misc-title');
  assert.equal(await visiblePane(packed.page), 'misc-viewer');
  assert.match(await packed.page.textContent('#misc-root'), /MicroType Express/);
  await packed.page.close();
});

for (const theme of ['Dark+', 'Light+']) {
  test(`${theme}: axe finds no violations`, async () => {
    const themeJson = `&themeJson=${encodeURIComponent(JSON.stringify(THEMES[theme]))}`;
    for (const name of ['sample.torrent', 'ranks.tiktoken', 'broken.torrent']) {
      const { page } = await open(name, themeJson);
      await page.waitForSelector('.misc-title');
      await page.waitForTimeout(300);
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
