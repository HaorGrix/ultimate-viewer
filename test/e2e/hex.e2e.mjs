/* global MutationObserver, setInterval, clearInterval, navigator, MessageEvent */
// The hex view in Chrome: windowed rendering of a large file, scaled scrolling, selection, search, the inspector,
// go to offset, copy, bytes per row, keyboard use and an axe pass.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start, root } from './helpers.mjs';
import { THEMES } from './themes.mjs';

const SIZE = 64 * 1024 * 1024;
const MARKER = 'NEEDLE-AT-48MB';
const MARKER_AT = 48 * 1024 * 1024 + 5;

/** 64 MB of pseudo-random bytes with known markers. Built once and served from memory. */
function bigFile() {
  const data = Buffer.alloc(SIZE);
  let state = 0x9e3779b9;
  for (let i = 0; i < data.length; i++) { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; data[i] = state >>> 24; }
  data.write('HEAD-OF-FILE', 0, 'latin1');
  data.write(MARKER, MARKER_AT, 'latin1');
  data.write('TAIL-OF-FILE', SIZE - 12, 'latin1');
  return data;
}

let env;
let folder;
before(async () => {
  // The harness serves /samples/ from UV_SAMPLES. This run writes its own files there and removes them afterwards.
  folder = mkdtempSync(join(tmpdir(), 'uv-hex-'));
  process.env.UV_SAMPLES = folder;
  writeFileSync(join(folder, 'large.xyz'), bigFile());
  writeFileSync(join(folder, 'ramp.xyz'), Buffer.from(Array.from({ length: 4096 }, (_, i) => i % 256)));
  const typed = Buffer.alloc(64);
  typed.writeUInt32LE(1700000000, 0);
  typed.writeFloatLE(1.5, 8);
  writeFileSync(join(folder, 'typed.xyz'), typed);
  writeFileSync(join(folder, 'small.xyz'), Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7) % 256)));
  for (const name of ['report.pdf', 'guide.md']) copyFileSync(join(root, 'test', 'e2e', 'samples', name), join(folder, name));
  env = await start();
});
after(async () => {
  await env?.stop();
  for (const name of readdirSync(folder)) unlinkSync(join(folder, name));
  rmdirSync(folder);
});

async function openHex(file = 'large.xyz', theme, query = '') {
  const { page, errors } = await env.open(`file=${file}${query}${theme ? '&themeJson=' + encodeURIComponent(JSON.stringify(theme)) : ''}`, { width: 1280, height: 800 });
  await page.waitForSelector('#fb-open-hex:not(.hidden)', { timeout: 60000 });
  await page.click('#fb-open-hex');
  await page.waitForSelector('#hex-grid .hex-rows .hex-row');
  return { page, errors };
}

const status = (page) => page.textContent('#hex-status');
const gridRows = (page) => page.locator('#hex-grid .hex-rows .hex-row').count();

test('a 64 MB file shows only the visible rows and the grid is described for screen readers', async () => {
  const { page, errors } = await openHex();
  const rows = await gridRows(page);
  assert.ok(rows > 10 && rows < 60, `only the visible rows are in the page (${rows})`);
  assert.ok((await page.locator('#hex-grid *').count()) < 4000, 'a small number of nodes for a 64 MB file');
  assert.equal(await page.getAttribute('#hex-grid', 'role'), 'grid');
  assert.equal(await page.getAttribute('#hex-grid', 'aria-rowcount'), String(SIZE / 16 + 1));
  assert.equal(await page.getAttribute('#hex-grid', 'aria-colcount'), '18');
  assert.equal(await page.textContent('#hex-grid .hex-rows .hex-row .hex-off'), '00000000');
  assert.equal(await page.textContent('#hex-grid .hex-rows .hex-row .hex-txt'), 'HEAD-OF-FILE' + (await page.textContent('#hex-grid .hex-rows .hex-row .hex-txt')).slice(12));
  assert.deepEqual(errors, []);
});

test('scaled scrolling reaches the end, the middle and the start of the file', async () => {
  const { page } = await openHex();
  await page.evaluate(() => { const s = document.getElementById('hex-scroll'); s.scrollTop = s.scrollHeight; });
  await page.waitForFunction(() => document.querySelector('#hex-grid .hex-rows .hex-row:last-child .hex-txt')?.textContent.includes('TAIL-OF-FILE'));
  const last = await page.locator('#hex-grid .hex-rows .hex-row').last().locator('.hex-off').textContent();
  assert.equal(last, ((SIZE / 16 - 1) * 16).toString(16).toUpperCase().padStart(8, '0'));
  await page.evaluate(() => { const s = document.getElementById('hex-scroll'); s.scrollTop = (s.scrollHeight - s.clientHeight) / 2; });
  await page.waitForFunction(({ half, size }) => {
    const first = document.querySelector('#hex-grid .hex-rows .hex-row .hex-off');
    return first && Math.abs(parseInt(first.textContent, 16) - half) < size * 0.01;
  }, { half: SIZE / 2, size: SIZE });
  await page.evaluate(() => { document.getElementById('hex-scroll').scrollTop = 0; });
  await page.waitForFunction(() => document.querySelector('#hex-grid .hex-rows .hex-row .hex-off')?.textContent === '00000000');
});

test('go to offset takes hex and decimal and puts the byte in view', async () => {
  const { page } = await openHex();
  await page.fill('#hex-goto', '0x2000000');
  await page.press('#hex-goto', 'Enter');
  await page.waitForFunction(() => document.getElementById('hex-status').textContent.includes('0x02000000'));
  const cursor = page.locator('#hex-grid .hex-b.hex-cur');
  assert.equal(await cursor.count(), 1);
  assert.equal(await page.getAttribute('#hex-grid', 'aria-activedescendant'), 'hexb-' + 0x2000000);
  await page.fill('#hex-goto', '1000');
  await page.click('#hex-goto-btn');
  await page.waitForFunction(() => document.getElementById('hex-status').textContent.includes('0x000003E8'));
  await page.fill('#hex-goto', String(SIZE));
  await page.click('#hex-goto-btn');
  assert.equal(await page.getAttribute('#hex-goto', 'aria-invalid'), 'true');
  assert.match(await status(page), /Enter an offset from 0 to 67,108,863/);
});

test('search counts matches in slices with progress, jumps next and previous, and handles text, UTF-16 and case', async () => {
  const { page } = await openHex();
  await page.selectOption('#hex-search-mode', 'ascii');
  await page.fill('#hex-search', MARKER.toLowerCase());
  await page.check('#hex-case').catch(() => {});
  await page.uncheck('#hex-case');
  await page.press('#hex-search', 'Enter');
  await page.waitForFunction(() => document.getElementById('hex-search-status').textContent === 'Match 1 of 1', null, { timeout: 60000 });
  assert.match(await status(page), new RegExp(`Offset 0x${(MARKER_AT + MARKER.length - 1).toString(16).toUpperCase().padStart(8, '0')}, ${MARKER.length} selected`));
  assert.equal(await page.locator('#hex-grid .hex-hit-cur').count() > 0, true, 'the match is highlighted');
  // Match case: the lower-case text does not match.
  await page.check('#hex-case');
  await page.waitForFunction(() => document.getElementById('hex-search-status').textContent === 'No matches', null, { timeout: 60000 });
  await page.fill('#hex-search', MARKER);
  await page.press('#hex-search', 'Enter');
  await page.waitForFunction(() => document.getElementById('hex-search-status').textContent === 'Match 1 of 1', null, { timeout: 60000 });
  // Next wraps to the same single match; previous too.
  await page.click('#hex-search-next');
  await page.waitForFunction(() => document.getElementById('hex-search-status').textContent === 'Match 1 of 1');
  await page.click('#hex-search-prev');
  await page.waitForFunction(() => document.getElementById('hex-search-status').textContent === 'Match 1 of 1');
});

test('a search over 64 MB keeps the page responsive and shows progress', async () => {
  const { page } = await openHex();
  // A case-folded text search cannot use the browser's native byte scan, so it takes long enough to need several slices.
  await page.selectOption('#hex-search-mode', 'ascii');
  const longest = await page.evaluate(async () => {
    const input = document.getElementById('hex-search');
    const seen = new Set();
    const observer = new MutationObserver(() => { seen.add(document.getElementById('hex-search-status').textContent.replace(/\d+/g, 'N')); });
    observer.observe(document.getElementById('hex-search-status'), { childList: true, characterData: true, subtree: true });
    let worst = 0;
    let last = performance.now();
    const timer = setInterval(() => { const now = performance.now(); worst = Math.max(worst, now - last); last = now; }, 10);
    input.value = 'zq';
    document.getElementById('hex-search-next').click();
    await new Promise((resolve) => {
      const poll = setInterval(() => { if (/matches?$|No matches|Match \d+ of [\d,]+$/.test(document.getElementById('hex-search-status').textContent)) { clearInterval(poll); resolve(); } }, 50);
    });
    clearInterval(timer);
    observer.disconnect();
    return { worst, progress: [...seen].some((s) => /scanning/i.test(s)) };
  });
  assert.ok(longest.progress, 'progress was shown while scanning');
  assert.ok(longest.worst < 400, `the page stayed responsive (longest gap ${Math.round(longest.worst)} ms)`);
});

test('mouse and keyboard selection feed the inspector and the copy buttons', async () => {
  const { page } = await openHex('ramp.xyz');
  const cell = (n) => page.locator(`#hex-grid .hex-b[data-o="${n}"]`);
  await cell(2).click();
  await cell(5).click({ modifiers: ['Shift'] });
  assert.match(await status(page), /Offset 0x00000005, 4 selected, value 0x05/);
  assert.equal(await page.locator('#hex-grid .hex-b.hex-sel').count(), 4);
  // Drag selection.
  const from = await cell(20).boundingBox();
  const to = await cell(26).boundingBox();
  await page.mouse.move(from.x + 5, from.y + 5);
  await page.mouse.down();
  await page.mouse.move(to.x + 5, to.y + 5, { steps: 4 });
  await page.mouse.up();
  assert.match(await status(page), /7 selected/);
  // Keyboard.
  await page.focus('#hex-grid');
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  assert.match(await status(page), /Offset 0x00000011, 1 selected/);
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  assert.match(await status(page), /3 selected/);
  // The inspector decodes the byte under the cursor in both orders.
  const row = (label) => page.locator('#hex-inspector-table tbody tr', { has: page.locator(`th:text-is("${label}")`) }).locator('td').allTextContents();
  assert.deepEqual(await row('uint8'), ['19']);
  assert.deepEqual(await row('uint16'), [String(0x1413), String(0x1314)]);
  assert.deepEqual(await row('int32'), [String(0x16151413), String(0x13141516)]);
  assert.deepEqual(await row('Bits'), ['0001 0011']);
  // Copy.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  await page.evaluate(() => { window.__copied = []; navigator.clipboard.writeText = async (text) => { window.__copied.push(text); }; });
  await page.click('#hex-copy-hex');
  await page.click('#hex-copy-text');
  await page.click('#hex-copy-c');
  const copied = await page.evaluate(() => window.__copied);
  assert.equal(copied[0], '11 12 13');
  assert.equal(copied[1], '...');
  assert.match(copied[2], /^const unsigned char ramp\[\] = \{\n {4}0x11, 0x12, 0x13\n\};/);
});

test('bytes per row can be 8, 16 or 32 and the view keeps its place', async () => {
  const { page } = await openHex();
  await page.fill('#hex-goto', '0x800000');
  await page.press('#hex-goto', 'Enter');
  await page.waitForFunction(() => document.getElementById('hex-status').textContent.includes('0x00800000'));
  for (const size of [32, 8, 16]) {
    await page.selectOption('#hex-bpr', String(size));
    await page.waitForFunction((n) => document.querySelector('#hex-grid .hex-rows .hex-row')?.querySelectorAll('.hex-b').length === n, size);
    assert.equal(await page.getAttribute('#hex-grid', 'aria-colcount'), String(size + 2));
    assert.equal(await page.locator('#hex-grid .hex-b.hex-cur').count(), 1, 'the selected byte stays in view');
  }
});

test('the inspector shows a Unix date and floats', async () => {
  const { page } = await openHex('typed.xyz');
  const row = (label) => page.locator('#hex-inspector-table tbody tr', { has: page.locator(`th:text-is("${label}")`) }).locator('td').allTextContents();
  assert.equal((await row('Unix time (UTC)'))[0], '2023-11-14T22:13:20Z');
  await page.click('#hex-grid .hex-b[data-o="8"]');
  assert.equal((await row('float32'))[0], '1.5');
});

test('Open as Hex from the host switches a file that is already shown, and Normal view returns', async () => {
  const { page } = await env.open('file=report.pdf', { width: 1280, height: 800 });
  await page.waitForSelector('#pdf-pages .textLayer');
  // What the host's "Open as Hex" does: remember the mode, then tell the page. pdf.js has taken the bytes, so the page asks again.
  await page.evaluate(() => { window.__hostViewer = 'hex'; window.dispatchEvent(new MessageEvent('message', { data: { type: 'setViewer', viewer: 'hex' } })); });
  await page.waitForSelector('#hex-grid .hex-rows .hex-row');
  assert.equal(await page.isVisible('#pdf-viewer'), false);
  assert.match(await page.textContent('#hex-grid .hex-rows .hex-txt'), /^%PDF-/);
  assert.ok((await page.evaluate(() => window.__sent)).includes('viewMode'));
  await page.click('#hex-normal');
  await page.waitForSelector('#pdf-pages .textLayer');
  assert.equal(await page.isVisible('#hex-viewer'), false);
});

test('a file the host opens in the hex view starts there, whatever its type', async () => {
  const { page } = await env.open('file=guide.md&viewer=hex', { width: 1280, height: 800 });
  await page.waitForSelector('#hex-viewer:not(.hidden) #hex-grid .hex-rows .hex-row');
  assert.equal(await page.isVisible('#markdown-viewer'), false);
  assert.match(await page.textContent('#hex-grid .hex-rows .hex-txt'), /^# /);
});

test('the hex view has no accessibility violations on three themes, with a selection and a search open', async () => {
  const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
  for (const name of ['Dark+', 'Light+', 'High Contrast']) {
    const { page } = await openHex('large.xyz', THEMES[name]);
    await page.fill('#hex-search', 'HEAD');
    await page.selectOption('#hex-search-mode', 'ascii');
    await page.press('#hex-search', 'Enter');
    await page.waitForFunction(() => /^Match 1 of [\d,]+$/.test(document.getElementById('hex-search-status').textContent), null, { timeout: 60000 });
    await page.click('#hex-grid .hex-b[data-o="3"]');
    await page.keyboard.press('Shift+ArrowRight');
    await page.addScriptTag({ url: `${env.base}/axe.js` });
    const violations = await page.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags } })).violations.map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`), TAGS);
    assert.deepEqual(violations, [], `${name}: ${violations.join('; ')}`);
    await page.close();
  }
});

test('Bengali labels', async () => {
  const { page } = await env.open('file=small.xyz&lang=bn', { width: 1280, height: 800 });
  await page.waitForSelector('#fb-open-hex:not(.hidden)');
  assert.equal((await page.textContent('#fb-open-hex')).trim(), 'হেক্স ভিউতে খুলুন');
  await page.click('#fb-open-hex');
  await page.waitForSelector('#hex-grid .hex-row');
  assert.equal((await page.textContent('#hex-goto-btn')).trim(), 'যান');
  assert.equal(await page.getAttribute('#hex-toolbar', 'aria-label'), 'হেক্স ভিউয়ের নিয়ন্ত্রণ');
});

test('the extra copy formats and the wider inspector work in the browser', async () => {
  const { page } = await openHex('ramp.xyz');
  await page.click('#hex-grid .hex-b[data-o="0"]');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await page.evaluate(() => { window.__copied = []; navigator.clipboard.writeText = async (text) => { window.__copied.push(text); }; });
  for (const id of ['base64', 'go', 'java', 'json', 'literal', 'intelhex']) {
    await page.selectOption('#hex-copy-as', id);
    await page.click('#hex-copy-more');
  }
  await page.waitForFunction(() => window.__copied.length === 6);
  const copied = await page.evaluate(() => window.__copied);
  assert.equal(copied[0], 'AAEC\n');
  assert.match(copied[1], /^\[\]byte\{\n\t0x00, 0x01, 0x02,\n\}/);
  assert.match(copied[2], /^byte\[\] data = \{\n {4}0x00, 0x01, 0x02\n\};/);
  assert.equal(copied[3], '[0,1,2]\n');
  assert.equal(copied[4], '"\\x00\\x01\\x02"\n');
  assert.equal(copied[5], ':020000040000FA\n:03000000000102FA\n:00000001FF\n');
  assert.match(await status(page), /Copied 3 bytes as Intel HEX\./);
  const row = (label) => page.locator('#hex-inspector-table tbody tr', { has: page.locator(`th:text-is("${label}")`) }).locator('td').allTextContents();
  assert.deepEqual(await row('uint24'), [String(0x040302), String(0x020304)]);
  assert.deepEqual(await row('Octal'), ['0o002']);
  assert.match((await row('GUID'))[0], /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  const width = await page.evaluate(() => document.getElementById('hex-inspector').getBoundingClientRect().width);
  assert.ok(width >= 370, `the inspector is wide enough for the new rows (${width}px)`);
});
