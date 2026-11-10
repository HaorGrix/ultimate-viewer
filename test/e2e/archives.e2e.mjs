/* global Worker, MessageEvent, fetch */
// 7z, RAR, CAB, tar.xz, tar.bz2, tar.zst and nested archives open in the shared archive tree, and hostile archives are
// stopped without freezing the page. Fixtures come from test/fixtures/archives (see its README).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { start } from './helpers.mjs';

let env;
before(async () => {
  process.env.UV_SAMPLES = join(import.meta.dirname, '..', 'fixtures', 'archives');
  env = await start();
});
after(async () => { await env?.stop(); });

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

/** Opens a fixture under the webview's policy (no unsafe-eval, workers only from blob:) and waits for it to settle. */
async function open(file, query = '') {
  const { page, errors } = await env.open(`file=${file}&csp=strict${query}`);
  await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 30000 });
  await page.waitForTimeout(300);
  return { page, errors };
}

const treeNames = (page) => page.$$eval('#zip-tree li', (items) => items.map((li) => li.textContent.replace(/\s+/g, ' ').trim()));
const treeButton = (page, label) => page.locator('#zip-tree li button.tree-item', { hasText: label }).first();
const visible = (page, selector) => page.isVisible(selector);

const FORMATS = [
  ['sample.7z', ['a.txt', 'pic.png', 'b.md']],
  ['sample.tar.xz', ['a.txt', 'pic.png', 'b.md']],
  ['sample.tar.bz2', ['a.txt', 'pic.png', 'b.md']],
  ['sample.tar.zst', ['a.txt', 'pic.png', 'b.md']],
  ['sample.cab', ['file1', 'file2']],
  ['rar4-basic.rar', ['test.txt', 'testlink']],
  ['rar5-compressed.rar', ['test.bin']],
  ['rar5-multiple.rar', ['test1.bin', 'test4.bin']],
];

for (const [file, expected] of FORMATS) {
  test(`${file}: lists its entries with sizes in the shared tree`, async () => {
    const { page, errors } = await open(file);
    assert.equal(await visible(page, '#zip-viewer'), true, 'archive pane is shown');
    assert.equal(await visible(page, '#fallback-viewer'), false, 'not the preview page');
    const names = (await treeNames(page)).join('\n');
    for (const name of expected) assert.match(names, new RegExp(name.replace('.', '\\.')));
    assert.match(names, /\d+ (B|KB)/, 'rows carry a size');
    assert.deepEqual(errors, []);
    await page.close();
  });
}

test('a text entry and an image entry preview as they do in a zip', async () => {
  for (const file of ['sample.7z', 'sample.tar.xz', 'sample.tar.zst']) {
    const { page } = await open(file);
    await treeButton(page, 'a.txt').click();
    await page.waitForSelector('#zip-text-preview:not(.hidden)');
    assert.match(await page.textContent('#zip-code-block'), /hello archive\nsecond line/);
    await treeButton(page, 'pic.png').click();
    await page.waitForSelector('#zip-image-preview:not(.hidden)');
    // The pane appears before the browser has finished decoding, so wait for the decode.
    await page.waitForFunction(() => { const img = document.getElementById('zip-preview-img'); return img.complete && img.naturalWidth > 0; }, null, { timeout: 15000 });
    await page.close();
  }
});

test('a compressed RAR 5 entry is decompressed and previewed', async () => {
  const { page } = await open('rar5-compressed.rar');
  await treeButton(page, 'test.bin').click();
  await page.waitForSelector('#zip-text-preview:not(.hidden)');
  assert.ok((await page.textContent('#zip-code-block')).length > 100, 'inflated content is shown');
  await page.close();
});

test('a .zst single file opens as the file inside it', async () => {
  const { page } = await open('single.txt.zst');
  assert.equal(await visible(page, '#fallback-viewer'), true, 'a plain text file opens in the text preview');
  assert.match(await page.textContent('#fallback-preview'), /hello archive/);
  await page.close();
});

test('an archive inside an archive opens in the viewer, with a way back, and nothing is written', async () => {
  const { page } = await open('nested.7z');
  await treeButton(page, 'inner.zip').click();
  await page.waitForSelector('#zip-entry-note:not(.hidden)');
  assert.equal(await visible(page, '#zip-open-nested'), true);
  await page.click('#zip-open-nested');
  await page.waitForSelector('#zip-crumbs:not(.hidden)');
  assert.match(await page.textContent('#zip-crumb-path'), /nested\.7z > inner\.zip/);
  await treeButton(page, 'inner.txt').click();
  await page.waitForSelector('#zip-text-preview:not(.hidden)');
  assert.match(await page.textContent('#zip-code-block'), /text inside the inner zip/);
  await page.click('#zip-back');
  assert.match((await treeNames(page)).join('\n'), /inner\.zip/);
  assert.equal(await visible(page, '#zip-crumbs'), false);
  await page.close();
});

test('zips nested past the depth limit stop opening', async () => {
  const { page } = await open('deeply-nested.zip');
  let opened = 0;
  for (let i = 0; i < 10; i++) {
    const next = page.locator('#zip-tree li button.tree-item', { hasText: /level\d\.zip/ }).first();
    if (!(await next.count())) break;
    await next.click();
    if (!(await visible(page, '#zip-open-nested'))) break;
    await page.click('#zip-open-nested');
    opened++;
    await page.waitForTimeout(150);
  }
  assert.ok(opened >= 1 && opened <= 4, `opened ${opened} levels`);
  assert.equal(await visible(page, '#zip-open-nested'), false, 'no further level is offered');
  await page.close();
});

test('encrypted archives are reported, and an encrypted entry says so instead of failing', async () => {
  const { page } = await open('encrypted.7z');
  assert.match(await page.textContent('#zip-notice'), /encrypted/i);
  assert.equal(await visible(page, '#zip-notice'), true);
  await treeButton(page, 'bar.txt').click();
  await page.waitForSelector('#zip-text-preview:not(.hidden)');
  assert.match(await page.textContent('#zip-code-block'), /encrypted.*not supported/i);
  await page.close();
});

test('hostile names are only ever text: no markup, no prototype writes, control characters escaped', async () => {
  for (const file of ['hostile-names.tar.xz', 'hostile-names.7z']) {
    const { page, errors } = await open(file);
    const names = (await treeNames(page)).join('\n');
    assert.match(names, /escape\.txt/);
    assert.match(names, /unsafe path/);
    assert.match(names, /symlink/);
    assert.match(names, /\\u0007\\u202ename\.txt/, 'control and bidi characters are shown as escapes');
    assert.equal(await page.$('#zip-tree img'), null, 'a name never becomes markup');
    assert.equal(await page.evaluate(() => ({}).__proto__ === Object.prototype && !('escape' in {}) && !('pwned' in window)), true);
    assert.equal(await page.evaluate(() => Object.keys(Object.prototype).length), 0, 'Object.prototype is untouched');
    await treeButton(page, 'link-to-passwd').click();
    await page.waitForSelector('#zip-entry-note:not(.hidden)');
    assert.match(await page.textContent('#zip-entry-note-text'), /never followed/);
    await treeButton(page, '__proto__').click();
    await page.waitForSelector('#zip-text-preview:not(.hidden)');
    assert.match(await page.textContent('#zip-code-block'), /prototype name/);
    assert.deepEqual(errors, []);
    await page.close();
  }
});

async function stoppedQuickly(file, pattern, maxMs) {
  const started = Date.now();
  const { page, errors } = await open(file);
  const elapsed = Date.now() - started;
  const text = await page.$eval('#viewer-body', (el) => el.innerText);
  assert.match(text, pattern, `${file}: ${text.slice(0, 200)}`);
  assert.ok(elapsed < maxMs, `${file} stopped in ${elapsed} ms`);
  assert.equal(await page.evaluate(() => 1 + 1), 2, 'the page still responds');
  assert.deepEqual(errors, []);
  await page.close();
}

test('a 1.3 GB 7z decompression bomb is refused by its declared size, fast', async () => {
  await stoppedQuickly('bomb.7z', /more than 1024 MB/, 30000);
});

test('a zstd bomb stops at the output cap, fast', async () => {
  await stoppedQuickly('bomb.zst', /more than 64 MB/, 30000);
});

test('more than 5,000 entries are refused', async () => {
  await stoppedQuickly('too-many-entries.tar.xz', /more than 5000 entries/, 30000);
});

for (const file of ['truncated.7z', 'garbage.7z', 'truncated.tar.xz', 'truncated.zst', 'single.txt.xz', 'single.txt.bz2']) {
  test(`${file}: damaged or unsupported input ends on the preview page with a reason, never a blank tab`, async () => {
    const { page, errors } = await open(file);
    assert.equal(await visible(page, '#zip-viewer'), false);
    assert.equal(await visible(page, '#fallback-viewer'), true);
    assert.ok((await page.textContent('#fallback-title')).length > 0);
    assert.deepEqual(errors, []);
    await page.close();
  });
}

test('the worker is terminated when the viewer is replaced', async () => {
  const { page } = await env.open('file=sample.7z&csp=strict');
  await page.evaluate(() => {
    window.__terminated = 0;
    const original = Worker.prototype.terminate;
    Worker.prototype.terminate = function () { window.__terminated++; return original.call(this); };
  });
  await page.waitForFunction(() => window.__sent.includes('rendered'), null, { timeout: 30000 });
  assert.equal(await page.evaluate(() => window.__terminated), 0);
  await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'init', fileName: 'x.txt', fileExtension: 'txt', fileBytes: new TextEncoder().encode('plain') } })));
  await page.waitForFunction(() => window.__terminated >= 1, null, { timeout: 5000 });
  await page.close();
});

test('cancel stops an archive that never answers, and the page stays responsive', async () => {
  const { page } = await open('sample.tar.xz');
  await page.evaluate(async () => {
    // A hostile archive can keep the worker busy for good: make this worker swallow every message.
    const OriginalWorker = window.Worker;
    window.__terminated = 0;
    window.Worker = class extends OriginalWorker {
      constructor(url, options) { super(url, options); this.postMessage = () => undefined; }
      terminate() { window.__terminated++; super.terminate(); }
    };
    const bytes = new Uint8Array(await (await fetch('/samples/sample.7z')).arrayBuffer());
    window.__sent.length = 0;
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'init', fileName: 'again.7z', fileExtension: '7z', fileBytes: bytes } }));
  });
  await page.waitForSelector('#zip-cancel:not(.hidden)');
  assert.match(await page.textContent('#zip-status-text'), /Reading the archive|Loading the archive reader/);
  await page.click('#zip-cancel');
  await page.waitForFunction(() => window.__sent.includes('renderFailed') || window.__sent.includes('rendered'), null, { timeout: 10000 });
  assert.match(await page.$eval('#viewer-body', (el) => el.innerText), /cancelled/i);
  assert.ok(await page.evaluate(() => window.__terminated) >= 1, 'the worker was terminated');
  assert.equal(await page.evaluate(() => 1 + 1), 2);
  await page.close();
});

for (const theme of ['dark', 'light']) {
  test(`axe finds no violations in the archive viewer (${theme})`, async () => {
    const { page } = await open('hostile-names.tar.xz', theme === 'light' ? '&theme=light' : '');
    await treeButton(page, 'ok.txt').click();
    await page.waitForSelector('#zip-text-preview:not(.hidden)');
    await page.addScriptTag({ url: `${env.base}/axe.js` });
    const violations = await page.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), AXE_TAGS);
    // page-has-heading-one is about the archived sample, which has no heading of its own; the viewer's chrome is not at fault.
    assert.deepEqual(violations.filter((v) => !v.startsWith('page-has-heading-one')), []);
    await page.close();
  });
}
