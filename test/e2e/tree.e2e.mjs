// Tree mode of the text viewer in Chrome: the Code | Tree toggle, windowed rows for a big tree, search, expand and collapse,
// keyboard use, path copy, the source map and lockfile views, and an axe pass.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from './helpers.mjs';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
let env;
let folder;

before(async () => {
  folder = mkdtempSync(join(tmpdir(), 'uv-tree-'));
  process.env.UV_SAMPLES = folder;
  const big = Array.from({ length: 6000 }, (_, i) => ({ id: i, name: 'item-' + i, tags: ['a', 'b'] }));
  big[4321].name = 'NEEDLE-IN-TREE';
  writeFileSync(join(folder, 'big.json'), JSON.stringify(big));
  writeFileSync(join(folder, 'small.json'), JSON.stringify({ server: { host: 'h', ports: [80, 443] }, ok: true }));
  writeFileSync(join(folder, 'bad.json'), '{"a":1,"b":[1,2,');
  writeFileSync(join(folder, 'app.js.map'), JSON.stringify({ version: 3, file: 'app.js', sources: ['a.ts', 'b.ts'], names: ['x'], mappings: 'AAAA,CAAC;AACD' }));
  writeFileSync(join(folder, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: { '': {}, 'node_modules/left-pad': { version: '1.3.0' } } }));
  writeFileSync(join(folder, 'conf.yaml'), 'a: 1\nb:\n  - x\n  - y\n');
  env = await start();
});
after(async () => {
  await env?.stop();
  for (const name of readdirSync(folder)) unlinkSync(join(folder, name));
  rmdirSync(folder);
});

async function openTree(file) {
  const { page, errors } = await env.open(`file=${file}`, { width: 1280, height: 800 });
  await page.waitForSelector('#code-root .code-modes:not(.hidden)', { timeout: 60000 });
  await page.click('#code-root .code-modes button:nth-child(2)');
  await page.waitForSelector('#code-root .tree-row');
  return { page, errors };
}
const rowTexts = (page) => page.locator('#code-root .tree-row').allTextContents();

test('the toggle switches between code and tree and the edit button follows the mode', async () => {
  const { page, errors } = await openTree('small.json');
  assert.equal(await page.getAttribute('#code-root .code-modes button:nth-child(2)', 'aria-pressed'), 'true');
  assert.equal(await page.locator('#code-root .code-scroll').isVisible(), false);
  assert.equal(await page.locator('#global-tb-edit').isDisabled(), true);
  await page.click('#code-root .code-modes button:nth-child(1)');
  assert.equal(await page.locator('#code-root .code-scroll').isVisible(), true);
  assert.equal(await page.locator('#global-tb-edit').isDisabled(), false);
  assert.deepEqual(errors, []);
});

test('a big tree keeps only the visible rows in the page and search finds a deep value', async () => {
  const { page } = await openTree('big.json');
  const rows = await page.locator('#code-root .tree-row').count();
  assert.ok(rows > 5 && rows < 140, `windowed (${rows})`);
  await page.fill('#code-root .tree-find', 'NEEDLE-IN-TREE');
  await page.waitForFunction(() => /1 of 1/.test(document.querySelector('#code-root .tree-bar .code-count')?.textContent || ''));
  assert.ok((await rowTexts(page)).some((t) => t.includes('NEEDLE-IN-TREE')), 'the match is scrolled into view');
  assert.match(await page.textContent('#code-root .tree-path'), /^\$\[4321\]\.name$/);
});

test('keyboard moves, opens and closes rows; expand all and collapse all work; the path can be copied', async () => {
  const { page } = await openTree('small.json');
  await page.locator('#code-root .tree-scroll').focus();
  const before = (await rowTexts(page)).length;
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowLeft');
  assert.ok((await rowTexts(page)).length <= before);
  await page.click('#code-root .tree-bar button:has-text("Collapse all")');
  assert.equal((await rowTexts(page)).length, 3, 'the root and its two children stay in view');
  await page.click('#code-root .tree-bar button:has-text("Expand all")');
  assert.ok((await rowTexts(page)).some((t) => t.includes('443')));
  await page.click('#code-root .tree-row:has-text("443")');
  await page.click('#code-root .tree-bar button:has-text("Copy path")');
  assert.match(await page.textContent('#code-root .tree-path'), /^\$\.server\.ports\[1\]$/);
  await page.waitForFunction(() => /Cop/.test(document.querySelector('#code-root .tree-note')?.textContent || ''));
});

test('a damaged file shows the part before the problem and says so', async () => {
  const { page } = await openTree('bad.json');
  assert.ok((await rowTexts(page)).some((t) => t.includes('"a"') || t.includes('a')));
  assert.match(await page.textContent('#code-root .tree-note'), /not valid/);
});

test('source map and lockfile views list sources and packages', async () => {
  let o = await openTree('app.js.map');
  let texts = (await rowTexts(o.page)).join('|');
  assert.match(texts, /3 segments on 2 generated lines/);
  assert.match(texts, /a\.ts/);
  o = await openTree('package-lock.json');
  texts = (await rowTexts(o.page)).join('|');
  assert.match(texts, /left-pad/);
  assert.match(texts, /1\.3\.0/);
});

test('YAML opens as a tree', async () => {
  const { page } = await openTree('conf.yaml');
  const texts = (await rowTexts(page)).join('|');
  assert.match(texts, /"x"/);
});

test('axe finds no accessibility violations in tree mode', async () => {
  const { page } = await openTree('small.json');
  await page.addScriptTag({ url: `${env.base}/axe.js` });
  const violations = await page.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags } })).violations.map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`), TAGS);
  assert.deepEqual(violations, [], violations.join('; '));
});
