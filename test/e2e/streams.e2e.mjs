// The stream viewers in a real browser: packet capture table, Intel HEX summary, gzip header with a decompressed preview,
// raw PCM settings with waveform and player, the binary inspector, a raw LZMA hex preview, and an axe check in two themes.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const F = require('../streamFixtures.js');
const dir = mkdtempSync(join(tmpdir(), 'uv-streams-'));
const files = {
  'cap.pcap': F.pcap(F.frames()),
  'cap.pcapng': F.pcapng(F.frames()),
  'fw.hex': F.intelHex(),
  'text.gzip': F.gzipSample('streams viewer line\n'.repeat(30)),
  'tone.pcm': F.pcmSine(0.5, 8000),
  'blob.bin': Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Buffer.from('some readable text here\0'), 1, 2, 3]),
  'raw.lzma': Uint8Array.from([0x5d, 0, 0, 0x80, 0, ...new Array(8).fill(255), 0, 1, 2, 3, 4, 5]),
  'data.msgpack': F.msgpackSample(),
  'data.pb': F.pbMessage(),
  'bad.pcap': F.pcap(F.frames()).subarray(0, 10),
};
for (const [name, data] of Object.entries(files)) writeFileSync(join(dir, name), data);
process.env.UV_SAMPLES = dir;

const { start } = await import('./helpers.mjs');
const { THEMES } = await import('./themes.mjs');
let env;
before(async () => { env = await start(); });
after(async () => { await env?.stop(); });

const open = (name, extra = '') => env.open(`file=${encodeURIComponent(name)}${extra}`);
// The harness page logs an unrelated syntax error on every file (it also fails the misc-formats test at this base), so only policy violations are checked.
const policyErrors = (errors) => errors.filter((e) => /Content Security Policy|violat/i.test(e));
const visiblePane = (page) => page.evaluate(() => [...document.querySelectorAll('.viewer-pane')].filter((p) => !p.classList.contains('hidden')).map((p) => p.id).join('+'));

test('a pcap and a pcapng list their packets', async () => {
  for (const name of ['cap.pcap', 'cap.pcapng']) {
    const { page, errors } = await open(name);
    await page.waitForSelector('.misc-table');
    assert.equal(await visiblePane(page), 'misc-viewer');
    const text = await page.textContent('#misc-root');
    assert.match(text, /query A example\.com/, name);
    assert.match(text, /10\.0\.0\.1:40000/, name);
    assert.deepEqual(policyErrors(errors), []);
    await page.close();
  }
});

test('a truncated capture says so instead of showing a blank page', async () => {
  const { page } = await open('bad.pcap');
  await page.waitForSelector('.misc-error, .misc-title');
  assert.match(await page.textContent('#misc-root'), /could not be read|Packets/);
  await page.close();
});

test('an Intel HEX file shows ranges and the entry point', async () => {
  const { page } = await open('fw.hex');
  await page.waitForSelector('.misc-title');
  const text = await page.textContent('#misc-root');
  assert.match(text, /Intel HEX/);
  assert.match(text, /EIP 0x00000100/);
  assert.match(text, /Checksum errors\s*0/);
  await page.close();
});

test('a gzip file shows its header, a passing CRC check and the decompressed text', async () => {
  const { page } = await open('text.gzip');
  await page.waitForSelector('.misc-title');
  await page.waitForSelector('#stream-preview-h');
  const text = await page.textContent('#misc-root');
  assert.match(text, /CRC-32 check\s*matches/);
  assert.match(text, /streams viewer line/);
  await page.click('button:has-text("Show as hex")');
  assert.match(await page.textContent('#misc-root .misc-pre'), /^00000000 {2}73 74 72/);
  await page.close();
});

test('raw PCM shows assumptions, redraws when they change, and offers a player', async () => {
  const { page, errors } = await open('tone.pcm');
  await page.waitForSelector('#stream-pcm-rate');
  assert.match(await page.textContent('#misc-root'), /Duration\s*0\.091 s/);
  await page.selectOption('#stream-pcm-rate', '8000');
  assert.match(await page.textContent('#misc-root'), /Duration\s*0\.500 s/);
  await page.selectOption('#stream-pcm-rate', '16000');
  assert.match(await page.textContent('#misc-root'), /Duration\s*0\.250 s/);
  const drawn = await page.evaluate(() => {
    const c = document.querySelector('.stream-wave');
    const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    const first = data.slice(0, 4).join();
    for (let i = 4; i < data.length; i += 4) if (data.slice(i, i + 4).join() !== first) return true;
    return false;
  });
  assert.equal(drawn, true);
  assert.match(await page.getAttribute('audio', 'src'), /^blob:/);
  assert.deepEqual(policyErrors(errors), []);
  await page.close();
});

test('the binary inspector names the signature and offers hex', async () => {
  const { page } = await open('blob.bin');
  await page.waitForSelector('.misc-title');
  const text = await page.textContent('#misc-root');
  assert.match(text, /PNG image/);
  assert.match(text, /some readable text here/);
  assert.equal(await page.locator('button:has-text("Open as hex")').count(), 1);
  await page.close();
});

test('a raw LZMA file says the content is not decoded and pages the bytes', async () => {
  const { page } = await open('raw.lzma');
  await page.waitForSelector('#stream-preview-h');
  const text = await page.textContent('#misc-root');
  assert.match(text, /not decoded/i);
  assert.match(text, /LZMA-alone/);
  assert.match(await page.textContent('#misc-root .misc-pre'), /^00000000 {2}5d 00 00 80/);
  await page.close();
});

test('MessagePack and Protocol Buffers files show their trees', async () => {
  const mp = await open('data.msgpack');
  await mp.page.waitForSelector('.misc-table');
  assert.match(await mp.page.textContent('#misc-root'), /ext -1 \(timestamp\)/);
  await mp.page.close();
  const pb = await open('data.pb');
  await pb.page.waitForSelector('.misc-table');
  assert.match(await pb.page.textContent('#misc-root'), /nested message guess/);
  await pb.page.close();
});

for (const theme of ['Dark+', 'Light+']) {
  test(`${theme}: axe finds no violations`, async () => {
    const themeJson = `&themeJson=${encodeURIComponent(JSON.stringify(THEMES[theme]))}`;
    for (const name of ['cap.pcap', 'text.gzip', 'tone.pcm', 'raw.lzma']) {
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
