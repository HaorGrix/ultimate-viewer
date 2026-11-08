/* global PerformanceObserver, navigator, MessageEvent */
// The hidden-content inspector in a real browser: the toolbar badge, the panel, the setting, the report export, the keyboard, Bengali, a hostile file and a big one.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp, copyFile, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start, root } from './helpers.mjs';

let env;
let dir;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-hiddene2e-'));
  process.env.UV_SAMPLES = dir;
  const fixtures = join(root, 'test', 'fixtures', 'hidden');
  for (const name of await readdir(fixtures)) await copyFile(join(fixtures, name), join(dir, name));
  for (const name of ['report.pdf', 'photo.jpg', 'guide.md', 'sales.xlsx']) await copyFile(join(root, 'test', 'e2e', 'samples', name), join(dir, name));
  const lines = Array.from({ length: 700 }, (_, i) => `row ${i} marker\u200B\u200B end`);
  await writeFile(join(dir, 'flood.txt'), lines.join('\n') + '\n');
  const filler = 'The quarterly report shows revenue growth in every region and the team agreed on the plan.\n';
  await writeFile(join(dir, 'huge.txt'), filler.repeat(Math.ceil(24 * 1024 * 1024 / filler.length)) + 'end\u200B\u200Bmarker\n');
  env = await start();
});
after(async () => { await env?.stop(); });

async function open(file, query = '', viewport) {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}&csp=strict${query}`, viewport);
  const requests = [];
  page.on('request', (r) => { if (!/^(?:http:\/\/localhost|data:|blob:)/.test(r.url())) requests.push(r.url()); });
  await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 30000 });
  return { page, errors, requests };
}

// The button's accessible name is its own text: the word "Hidden" plus a spoken count that only assistive technology reads.
const scanned = (page) => page.waitForFunction(() => /found/.test(document.querySelector('#global-tb-hidden-name').textContent), null, { timeout: 60000 });
const label = (page) => page.locator('#global-tb-hidden').evaluate((el) => [...el.childNodes].filter((n) => !(n.nodeType === 1 && n.getAttribute('aria-hidden') === 'true')).map((n) => n.textContent).join(' ').trim());

test('the button shows with a count whose accessible name includes the number, for several kinds of file', async () => {
  const cases = { 'hidden-content-agent.docx': 'word', 'hidden-content-sheet.xlsx': 'excel', 'hidden-content-deck.pptx': 'pptx', 'hidden-content-doc.pdf': 'pdf', 'hidden-content-notes.md': 'md', 'hidden-content-page.html': 'html', 'hidden-content-traversal.zip': 'zip', 'hidden-content-text.png': 'png', 'hidden-content-triggers.db': 'db' };
  for (const file of Object.keys(cases)) {
    const { page, errors, requests } = await open(file);
    await scanned(page);
    assert.equal(await page.locator('#global-tb-hidden').isVisible(), true, file);
    const text = await page.textContent('#global-tb-hidden-count');
    assert.match(text, /^\d+\+?$/, file);
    assert.match(await label(page), new RegExp(`^Hidden ${text.replace('+', '\\+')} found, \\d+ suspicious$`), file);
    assert.equal(await page.getByRole('button', { name: new RegExp(`^Hidden ${text.replace('+', '\\+')} found, \\d+ suspicious$`) }).count(), 1, 'the accessible name of ' + file);
    assert.equal(await page.getAttribute('#global-tb-hidden', 'aria-haspopup'), 'dialog');
    assert.deepEqual(errors, [], file);
    assert.deepEqual(requests, [], 'no network request for ' + file);
    await page.close();
  }
});

test('a clean file shows no count, says none found, and the panel explains what was checked', async () => {
  const { page } = await open('hidden-content-clean.zip');
  await scanned(page);
  assert.equal(await page.locator('#global-tb-hidden-count').isVisible(), false);
  assert.equal(await label(page), 'Hidden none found');
  assert.equal(await page.getByRole('button', { name: 'Hidden none found' }).count(), 1);
  await page.click('#global-tb-hidden');
  await page.waitForSelector('#uv-hidden-panel:not(.hidden)');
  assert.match(await page.textContent('.uv-hidden-empty'), /No hidden content found\./);
  assert.match(await page.textContent('.uv-hidden-empty'), /This check covers:/);
  assert.match(await page.textContent('.uv-hidden-empty'), /not proof that a file is safe/);
  assert.equal(await page.locator('#uv-hidden-coverage summary').isVisible(), true);
  await page.close();
});

test('the panel is a dialog with findings grouped by severity and category, and moves focus to its title', async () => {
  const { page } = await open('hidden-content-agent.docx');
  await scanned(page);
  await page.click('#global-tb-hidden');
  await page.waitForSelector('#uv-hidden-panel:not(.hidden) .uv-hidden-item');
  assert.equal(await page.getAttribute('#uv-hidden-panel', 'role'), 'dialog');
  assert.equal(await page.getAttribute('#uv-hidden-panel', 'aria-labelledby'), 'uv-hidden-title');
  assert.equal(await page.getAttribute('#global-tb-hidden', 'aria-expanded'), 'true');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'uv-hidden-title');
  const groups = await page.$$eval('.uv-hidden-group > h3', (hs) => hs.map((h) => h.textContent));
  assert.match(groups[0], /^Suspicious \(\d+\)$/);
  assert.match(groups[1], /^Warning \(\d+\)$/);
  assert.match(groups[2], /^Information \(\d+\)$/);
  const categories = await page.$$eval('.uv-hidden-group.sev-suspicious h4', (hs) => hs.map((h) => h.textContent));
  assert.ok(categories.some((c) => /^Text aimed at AI agents \(\d+\)$/.test(c)), categories.join('|'));
  assert.match(await page.textContent('#uv-hidden-status'), /\d+ suspicious, \d+ warnings, \d+ information/);
  const first = page.locator('.uv-hidden-item').first();
  assert.ok((await first.locator('.uv-hidden-where').textContent()).length > 0);
  assert.ok((await first.locator('code.uv-hidden-excerpt').textContent()).length > 0);
  assert.ok(await page.locator('.uv-hidden-item button', { hasText: 'Go to' }).count() > 0, 'the Markdown viewer can go to a place, so findings with a place offer Go to');
  await page.close();
});

test('copy and save the report as Markdown through the existing export message', async () => {
  const { page } = await open('hidden-content-notes.md');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  await scanned(page);
  await page.click('#global-tb-hidden');
  await page.waitForSelector('.uv-hidden-item');
  await page.click('#uv-hidden-copy-report');
  await page.waitForFunction(() => /Report copied as Markdown\.|Could not copy/.test(document.querySelector('#uv-hidden-status').textContent));
  assert.match(await page.textContent('#uv-hidden-status'), /Report copied as Markdown\./);
  const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => null);
  if (clip !== null) assert.match(clip, /^# Hidden content report: hidden-content-notes\.md/);
  await page.evaluate(() => { window.__lastExport = null; });
  await page.click('#uv-hidden-save-report');
  await page.waitForFunction(() => window.__lastExport);
  const saved = await page.evaluate(() => ({ name: window.__lastExport.name, format: window.__lastExport.format, text: new TextDecoder().decode(new Uint8Array(window.__lastExport.bytes)) }));
  assert.equal(saved.name, 'hidden-content-notes-md-hidden-content.md');
  assert.equal(saved.format, 'md');
  assert.match(saved.text, /^# Hidden content report: hidden-content-notes\.md/);
  assert.match(saved.text, /## Suspicious \(\d+\)/);
  assert.match(saved.text, /## Coverage/);
  assert.match(saved.text, /Nothing was uploaded/);
  await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'exportSaved', name: 'report.md' } })));
  assert.match(await page.textContent('#uv-hidden-status'), /Saved report\.md/);
  await page.close();
});

test('a single finding can be copied', async () => {
  const { page } = await open('hidden-content-page.html');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  await scanned(page);
  await page.click('#global-tb-hidden');
  await page.waitForSelector('.uv-hidden-item');
  await page.locator('.uv-hidden-item button', { hasText: 'Copy' }).first().click();
  await page.waitForFunction(() => /Copied|Could not copy/.test(document.querySelector('#uv-hidden-status').textContent));
  assert.equal(await page.textContent('#uv-hidden-status'), 'Copied');
  await page.close();
});

test('keyboard: Enter opens the panel, Tab stays inside the page order, Escape closes it and returns focus to the button', async () => {
  const { page } = await open('hidden-content-agent.docx');
  await scanned(page);
  await page.focus('#global-tb-hidden');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#uv-hidden-panel:not(.hidden)');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'uv-hidden-title');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'uv-hidden-close');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'uv-hidden-copy-report');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#uv-hidden-panel.hidden', { state: 'attached' });
  assert.equal(await page.evaluate(() => document.activeElement.id), 'global-tb-hidden');
  assert.equal(await page.getAttribute('#global-tb-hidden', 'aria-expanded'), 'false');
  await page.keyboard.press('Space');
  await page.waitForSelector('#uv-hidden-panel:not(.hidden)');
  await page.keyboard.press('Shift+Tab');
  await page.close();
});

test('every control of the panel has an accessible name and a target of at least 24 px', async () => {
  const { page } = await open('hidden-content-agent.docx');
  await scanned(page);
  await page.click('#global-tb-hidden');
  await page.waitForSelector('.uv-hidden-item');
  const bad = await page.$$eval('#uv-hidden-panel button, #global-tb-hidden', (buttons) => buttons.filter((b) => b.offsetParent !== null).filter((b) => !(b.getAttribute('aria-label') || b.textContent || '').trim() || b.getBoundingClientRect().height < 24 || b.getBoundingClientRect().width < 24).map((b) => b.id || b.textContent));
  assert.deepEqual(bad, []);
  await page.close();
});

test('Bengali: the button, the group headings, the actions and the summary are translated', async () => {
  const { page } = await open('hidden-content-agent.docx', '&lang=bn');
  await page.waitForFunction(() => /পাওয়া গেছে/.test(document.querySelector('#global-tb-hidden-name').textContent), null, { timeout: 60000 });
  assert.equal(await page.textContent('.uv-hidden-label'), 'লুকানো');
  assert.match(await label(page), /^লুকানো \d+টি পাওয়া গেছে, \d+টি সন্দেহজনক$/);
  await page.click('#global-tb-hidden');
  await page.waitForSelector('.uv-hidden-item');
  assert.equal(await page.textContent('#uv-hidden-copy-report'), 'রিপোর্ট Markdown হিসেবে কপি করুন');
  assert.equal(await page.textContent('#uv-hidden-save-report'), 'রিপোর্ট সংরক্ষণ করুন');
  const groups = await page.$$eval('.uv-hidden-group > h3', (hs) => hs.map((h) => h.textContent));
  assert.match(groups[0], /^সন্দেহজনক \(\d+\)$/);
  assert.match(await page.textContent('#uv-hidden-status'), /টি সন্দেহজনক/);
  assert.equal(await page.textContent('.uv-hidden-group.sev-suspicious h4'), 'AI এজেন্টের উদ্দেশ্যে লেখা (' + (await page.$$eval('.uv-hidden-group.sev-suspicious ul', (u) => u[0].children.length)) + ')');
  const clean = await open('hidden-content-clean.zip', '&lang=bn');
  await clean.page.waitForFunction(() => /কিছু পাওয়া যায়নি/.test(document.querySelector('#global-tb-hidden-name').textContent), null, { timeout: 30000 });
  await clean.page.click('#global-tb-hidden');
  assert.match(await clean.page.textContent('.uv-hidden-empty'), /কোনো লুকানো বিষয়বস্তু পাওয়া যায়নি/);
  await clean.page.close();
  await page.close();
});

test('setting: off scans nothing until asked, badge never shows the banner, banner shows it for suspicious findings only', async () => {
  const off = await open('hidden-content-agent.docx', '&autoscan=off');
  await off.page.waitForSelector('#global-tb-hidden:not(.hidden)');
  await off.page.waitForTimeout(600);
  assert.equal(await label(off.page), 'Hidden');
  assert.equal(await off.page.locator('#global-tb-hidden-count').isVisible(), false);
  await off.page.click('#global-tb-hidden');
  assert.match(await off.page.textContent('#uv-hidden-status'), /Automatic scanning is off/);
  assert.equal(await off.page.textContent('#uv-hidden-scan'), 'Scan this file');
  await off.page.click('#uv-hidden-scan');
  await scanned(off.page);
  await off.page.waitForSelector('.uv-hidden-item');
  assert.equal(await off.page.locator('#uv-hidden-banner').isVisible(), false);
  await off.page.close();

  const badge = await open('hidden-content-agent.docx', '&autoscan=badge');
  await scanned(badge.page);
  assert.equal(await badge.page.locator('#uv-hidden-banner').isVisible(), false);
  await badge.page.close();

  const banner = await open('hidden-content-agent.docx', '&autoscan=banner');
  await scanned(banner.page);
  await banner.page.waitForSelector('#uv-hidden-banner:not(.hidden)');
  assert.match(await banner.page.textContent('#uv-hidden-banner-text'), /suspicious hidden items/);
  assert.equal(await banner.page.getAttribute('#uv-hidden-banner', 'role'), 'alert');
  await banner.page.click('#uv-hidden-banner-open');
  await banner.page.waitForSelector('#uv-hidden-panel:not(.hidden) .uv-hidden-item');
  await banner.page.click('#uv-hidden-close');
  await banner.page.click('#uv-hidden-banner-dismiss');
  assert.equal(await banner.page.locator('#uv-hidden-banner').isVisible(), false);
  await banner.page.close();

  const clean = await open('hidden-content-clean.docx', '&autoscan=banner');
  await scanned(clean.page);
  assert.equal(await clean.page.locator('#uv-hidden-banner').isVisible(), false);
  await clean.page.close();
});

test('a PDF is scanned, and the sample PDF has nothing suspicious', async () => {
  const { page } = await open('hidden-content-doc.pdf');
  await scanned(page);
  assert.match(await label(page), /found/);
  await page.click('#global-tb-hidden');
  await page.waitForSelector('.uv-hidden-item');
  const text = await page.textContent('#uv-hidden-list');
  assert.match(text, /Secret layer/);
  assert.match(text, /payload\.exe/);
  const sample = await open('report.pdf');
  await scanned(sample.page);
  assert.equal(await sample.page.evaluate(() => document.querySelector('.uv-hidden-badge.sev-suspicious') !== null), false);
  await sample.page.close();
  await page.close();
});

test('Go to uses the registry hook when a viewer provides one, and the finding location is passed along', async () => {
  const { page } = await open('hidden-content-doc.pdf');
  await scanned(page);
  await page.evaluate(() => { window.__goto = []; window.UVRegistry.goTo = (ctx, location) => { window.__goto.push(location); return Promise.resolve(true); }; });
  await page.click('#global-tb-hidden');
  await page.waitForSelector('.uv-hidden-item');
  const goButtons = page.locator('.uv-hidden-item button', { hasText: 'Go to' });
  assert.ok((await goButtons.count()) > 3);
  const item = page.locator('.uv-hidden-item', { has: page.locator('.uv-hidden-where', { hasText: 'Page 1' }) }).first();
  await item.locator('button', { hasText: 'Go to' }).click();
  assert.deepEqual(await page.evaluate(() => window.__goto), [{ page: 1 }]);
  await page.close();
});

test('findings are capped at 500 and the panel says so', async () => {
  const { page } = await open('flood.txt');
  await scanned(page);
  assert.match(await label(page), /^Hidden 500\+ found/);
  await page.click('#global-tb-hidden');
  await page.waitForSelector('.uv-hidden-item');
  assert.match(await page.textContent('#uv-hidden-status'), /The list shows the first 500 findings\. At least \d+ more were not listed\./);
  assert.equal(await page.locator('.uv-hidden-item').count(), 500);
  await page.close();
});

test('a streamed file is not scanned and the panel says why', async () => {
  const { page } = await open('photo.jpg', '&stream=1');
  await page.waitForSelector('#global-tb-hidden:not(.hidden)');
  await page.click('#global-tb-hidden');
  assert.match(await page.textContent('#uv-hidden-status'), /streamed from disk, so it was not scanned/);
  await page.close();
});

test('a big file is scanned in slices without freezing the page, and the scan can be cancelled', async () => {
  const { page } = await open('huge.txt', '&autoscan=off');
  await page.waitForSelector('#global-tb-hidden:not(.hidden)');
  await page.evaluate(() => {
    window.__long = [];
    new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__long.push(e.duration); }).observe({ entryTypes: ['longtask'] });
  });
  await page.click('#global-tb-hidden');
  assert.match(await page.textContent('#uv-hidden-status'), /larger than 32 MB|Automatic scanning is off/);
  await page.click('#uv-hidden-scan');
  await page.waitForSelector('#uv-hidden-cancel:not(.hidden)');
  assert.equal(await label(page), 'Hidden scanning');
  const started = await page.evaluate(() => performance.now());
  await scanned(page);
  const took = (await page.evaluate(() => performance.now())) - started;
  const long = await page.evaluate(() => window.__long);
  assert.ok(Math.max(0, ...long) < 600, `longest task ${Math.max(0, ...long)} ms`);
  console.log(`24 MB text: scan ${Math.round(took)} ms, ${long.length} long tasks, longest ${Math.round(Math.max(0, ...long))} ms`);
  await page.click('#uv-hidden-scan');
  await page.waitForSelector('#uv-hidden-cancel:not(.hidden)');
  await page.click('#uv-hidden-cancel');
  await page.waitForFunction(() => /cancelled/.test(document.querySelector('#uv-hidden-status').textContent), null, { timeout: 30000 });
  assert.match(await page.textContent('#uv-hidden-status'), /The scan was cancelled, so the list is incomplete\./);
  await page.close();
});

test('the panel works from 320 px wide and does not scroll the page sideways', async () => {
  const { page } = await open('hidden-content-agent.docx', '', { width: 320, height: 640 });
  await scanned(page);
  await page.click('#global-tb-hidden');
  await page.waitForSelector('.uv-hidden-item');
  const box = await page.locator('#uv-hidden-panel').boundingBox();
  assert.ok(box.width <= 320 + 0.5 && box.x >= -0.5, JSON.stringify(box));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
  assert.equal(await page.evaluate(() => document.querySelector('#uv-hidden-panel').scrollWidth <= document.querySelector('#uv-hidden-panel').clientWidth + 1), true);
  await page.close();
});

test('opening another file clears the last result', async () => {
  const { page } = await open('hidden-content-agent.docx');
  await scanned(page);
  await page.click('#global-tb-hidden');
  await page.waitForSelector('.uv-hidden-item');
  const bytes = await readFile(join(dir, 'hidden-content-clean.zip'));
  await page.evaluate((b) => window.dispatchEvent(new MessageEvent('message', { data: { type: 'init', fileName: 'next.zip', fileExtension: 'zip', readOnly: true, language: 'en', fileBytes: new Uint8Array(b) } })), [...bytes]);
  await page.waitForFunction(() => /none found/.test(document.querySelector('#global-tb-hidden-name').textContent), null, { timeout: 30000 });
  assert.equal(await page.locator('#uv-hidden-panel').isVisible(), false);
  await page.close();
});
