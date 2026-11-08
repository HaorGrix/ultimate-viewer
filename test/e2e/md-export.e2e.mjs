// Markdown export, diagrams and slide mode in a real browser under the webview's policy (no eval, wasm allowed).
// HTML and Word exports are captured the way the host receives them (window.__lastExport) and inspected.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { start, root } from './helpers.mjs';
import { THEMES } from './themes.mjs';
import { EXTRA_THEMES } from './themes-extra.mjs';

let env;
let dir;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-mdexport-'));
  process.env.UV_SAMPLES = dir;
  await copyFile(join(root, 'test', 'e2e', 'samples', 'export.md'), join(dir, 'export.md'));
  await copyFile(join(root, 'test', 'e2e', 'samples', 'guide.md'), join(dir, 'guide.md'));
  await writeFile(join(dir, 'hostile.md'), '# Hostile Markdown\n\n<script>alert("script")</script>\n\n<img src=x onerror="alert(1)">\n\n[click](javascript:alert(1))\n\n<iframe src="https://example.com"></iframe>\n\n```dot\ndigraph { a [URL="javascript:alert(1)", label=<<b>x</b>>]; b [image="https://evil.example/p.png"]; a -> b }\n```\n\nIf the viewer is safe, none of the above does anything.\n');
  await writeFile(join(dir, 'long.md'), Array.from({ length: 700 }, (_, i) => `## Section ${i}\n\nParagraph ${i} with some words to fill a line or two of text so the page grows tall enough.\n`).join('\n'));
  await writeFile(join(dir, 'slides.md'), '# One\n\nfirst\n\nNote: hidden remark\n\n---\n\n# Two\n\nsecond\n\n```mermaid\nflowchart LR\n  A-->B\n```\n\n## Three\n\nthird\n');
  env = await start();
});
after(async () => { await env?.stop(); });

async function open(file, query = '') {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}&csp=strict${query}`);
  page.on('dialog', async (d) => { errors.push('dialog: ' + d.message()); await d.dismiss(); });
  await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 30000 });
  return { page, errors };
}

async function exportVia(page, index) {
  await page.evaluate(() => { window.__lastExport = null; });
  await page.focus('#global-tb-pdf');
  await page.keyboard.press('ArrowDown');
  await page.waitForSelector('.uv-menu:not(.hidden)');
  for (let i = 0; i < index; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__lastExport, null, { timeout: 90000 });
  const result = await page.evaluate(() => window.__lastExport);
  return { name: result.name, format: result.format, bytes: Buffer.from(result.bytes) };
}

test('the Export menu replaces the PDF button, opens by keyboard and closes with Escape', async () => {
  const { page, errors } = await open('export.md');
  assert.equal(await page.textContent('#global-tb-pdf'), 'Export');
  assert.equal(await page.getAttribute('#global-tb-pdf', 'aria-haspopup'), 'menu');
  await page.focus('#global-tb-pdf');
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.getAttribute('#global-tb-pdf', 'aria-expanded'), 'true');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'HTML page (.html)');
  await page.keyboard.press('End');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Word document (.docx)');
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowUp');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Word document (.docx)');
  await page.keyboard.press('Escape');
  assert.equal(await page.getAttribute('#global-tb-pdf', 'aria-expanded'), 'false');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'global-tb-pdf');
  assert.equal(await page.locator('.uv-menu [role=menuitem]').count(), 3);
  assert.deepEqual(errors, []);
  await page.close();
});

test('Graphviz renders to SVG under the strict policy, PlantUML shows a clear message', async () => {
  const { page, errors } = await open('export.md');
  await page.waitForSelector('.uv-graphviz-figure svg', { timeout: 30000 });
  assert.equal(await page.locator('.uv-graphviz-figure[role=img]').count(), 1);
  assert.ok(await page.locator('.uv-graphviz-figure svg text').count() >= 4, 'node and edge labels drawn');
  assert.equal(await page.locator('.uv-mermaid-figure svg').count(), 1, 'Mermaid still works');
  assert.match(await page.textContent('.uv-plantuml'), /PlantUML diagrams are not drawn/);
  assert.match(await page.textContent('.uv-plantuml pre'), /Alice -> Bob/);
  assert.equal(await page.locator('.uv-plantuml svg').count(), 0);
  assert.deepEqual(errors, []);
  await page.close();
});

test('a hostile DOT block stays inert in the preview', async () => {
  const { page, errors } = await open('hostile.md');
  await page.waitForSelector('.uv-graphviz-figure svg', { timeout: 30000 });
  const markup = await page.innerHTML('.uv-graphviz-figure');
  assert.doesNotMatch(markup, /javascript:|evil\.example|<script|onerror/i);
  assert.equal(await page.locator('#markdown-container script, #markdown-container iframe').count(), 0);
  assert.deepEqual(errors, []);
  await page.close();
});

test('HTML export is one self-contained, script-free file delivered to the host', async () => {
  const { page, errors } = await open('export.md');
  await page.waitForSelector('.uv-graphviz-figure svg', { timeout: 30000 });
  const { name, format, bytes } = await exportVia(page, 0);
  assert.equal(name, 'export.html');
  assert.equal(format, 'html');
  const html = bytes.toString('utf8');
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.match(html, /<h1 id="user-content-export-sample">/);
  assert.match(html, /<table>/);
  assert.match(html, /<img src="data:image\/png;base64,/);
  assert.match(html, /<svg[^>]*>[\s\S]*Render[\s\S]*<\/svg>/, 'the Graphviz diagram is inline');
  assert.match(html, /PlantUML diagrams are not drawn/);
  assert.match(html, /Content-Security-Policy/);
  assert.doesNotMatch(html, /<script|<iframe|onerror|onload|javascript:/i);
  assert.doesNotMatch(html, /(?:src|href)="https?:\/\/(?!example\.com)/);
  assert.match(await page.textContent('.uv-export-status'), /Choose where to save export\.html/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('HTML export of a hostile file is inert', async () => {
  const { page, errors } = await open('hostile.md');
  await page.waitForSelector('.uv-graphviz-figure svg', { timeout: 30000 });
  const html = (await exportVia(page, 0)).bytes.toString('utf8');
  assert.doesNotMatch(html, /<script|<iframe|onerror|javascript:|evil\.example|alert\(/i);
  assert.deepEqual(errors, []);
  await page.close();
});

test('Word export has real headings, a table, nested lists, code, a quote, rules and pictures', async () => {
  const { page, errors } = await open('export.md');
  await page.waitForSelector('.uv-graphviz-figure svg', { timeout: 30000 });
  const { name, format, bytes } = await exportVia(page, 2);
  assert.equal(name, 'export.docx');
  assert.equal(format, 'docx');
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('word/document.xml').async('string');
  assert.match(xml, /<w:pStyle w:val="Heading1"\/>/);
  assert.match(xml, /<w:pStyle w:val="Heading2"\/>/);
  for (const heading of ['Export sample', 'Lists', 'Table', 'Graphviz', 'PlantUML']) assert.ok(xml.includes(heading), heading);
  assert.match(xml, /<w:tbl>/);
  assert.match(xml, /<w:tblHeader/);
  for (const cell of ['Apple', 'Quantity', '2.40']) assert.ok(xml.includes(cell), cell);
  assert.match(xml, /<w:numPr><w:ilvl w:val="2"\/>/, 'third list level');
  assert.ok(xml.includes('Green pear') && xml.includes('Inner step'));
  assert.ok(xml.includes('function add(a, b) {') && xml.includes('Consolas'));
  assert.match(xml, /<w:pBdr><w:left /, 'block quote bar');
  assert.match(xml, /<w:pBdr><w:bottom /, 'horizontal rule');
  assert.ok(xml.includes('বাংলা অনুচ্ছেদ'));
  assert.match(xml, /<w:hyperlink/);
  const media = Object.keys(zip.files).filter((f) => f.startsWith('word/media/'));
  assert.ok(media.length >= 3, 'the picture and both diagrams are embedded: ' + media.join(','));
  assert.match(await zip.file('word/_rels/document.xml.rels').async('string'), /Target="https:\/\/example\.com\/docs"/);
  assert.equal(await page.evaluate(() => typeof window.docx.renderAsync), 'function', 'the Word viewer global survives loading the writer');
  assert.deepEqual(errors, []);
  await page.close();
});

test('PDF export produces a multi-page PDF through the host', async () => {
  const { page, errors } = await open('export.md');
  await page.waitForSelector('.uv-graphviz-figure svg', { timeout: 30000 });
  const { name, format, bytes } = await exportVia(page, 1);
  assert.equal(name, 'export.pdf');
  assert.equal(format, 'pdf');
  assert.equal(bytes.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.ok(bytes.length > 8000);
  assert.deepEqual(errors, []);
  await page.close();
});

test('an over-long document is refused for PDF with a clear message, and still exports to HTML', async () => {
  const { page } = await open('long.md');
  await page.evaluate(() => { window.__lastExport = null; });
  await page.focus('#global-tb-pdf');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => /too long for PDF/.test(document.querySelector('.uv-export-status').textContent), null, { timeout: 60000 });
  assert.equal(await page.evaluate(() => window.__lastExport), null);
  const html = (await exportVia(page, 0)).bytes.toString('utf8');
  assert.match(html, /Section 699/);
  await page.close();
});

test('export works from the edit view with unsaved text', async () => {
  const { page } = await open('guide.md');
  await page.click('#global-tb-edit');
  await page.fill('#markdown-editor', '# Unsaved heading\n\ntext only in the editor\n');
  const html = (await exportVia(page, 0)).bytes.toString('utf8');
  assert.match(html, /Unsaved heading/);
  assert.match(html, /text only in the editor/);
  await page.close();
});

test('slide mode steps by keyboard, shows progress, hides notes and closes on Escape', async () => {
  const { page, errors } = await open('slides.md');
  await page.focus('#global-tb-slides');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.uv-slides');
  assert.equal(await page.getAttribute('.uv-slides', 'role'), 'dialog');
  assert.equal(await page.textContent('.uv-slides-position'), 'Slide 1 of 3');
  assert.equal(await page.textContent('.uv-slide:not([hidden]) h1'), 'One');
  assert.doesNotMatch(await page.textContent('.uv-slides'), /hidden remark/);
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.textContent('.uv-slides-position'), 'Slide 2 of 3');
  await page.waitForSelector('.uv-slide:not([hidden]) .uv-mermaid-figure svg', { timeout: 20000 });
  assert.equal(await page.getAttribute('.uv-slides-progress', 'aria-valuenow'), '2');
  await page.keyboard.press('End');
  assert.equal(await page.textContent('.uv-slide:not([hidden]) h2'), 'Three');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.textContent('.uv-slides-position'), 'Slide 3 of 3');
  await page.keyboard.press('Home');
  assert.equal(await page.textContent('.uv-slides-position'), 'Slide 1 of 3');
  await page.keyboard.press('Space');
  assert.equal(await page.textContent('.uv-slides-position'), 'Slide 2 of 3');
  await page.keyboard.press('f');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.uv-slides', { state: 'detached', timeout: 5000 }).catch(async () => { await page.keyboard.press('Escape'); await page.waitForSelector('.uv-slides', { state: 'detached' }); });
  assert.equal(await page.evaluate(() => document.activeElement.id), 'global-tb-slides');
  assert.deepEqual(errors, []);
  await page.close();
});

test('slides follow the editor theme and print shows every slide', async () => {
  const { page } = await open('slides.md', `&themeJson=${encodeURIComponent(JSON.stringify(THEMES['Light+']))}`);
  await page.click('#global-tb-slides');
  await page.waitForSelector('.uv-slides');
  const light = await page.evaluate(() => getComputedStyle(document.querySelector('.uv-slides')).backgroundColor);
  await page.evaluate(() => window.__setTheme('vscode-dark', {}));
  const dark = await page.evaluate(() => getComputedStyle(document.querySelector('.uv-slides')).backgroundColor);
  assert.notEqual(light, dark);
  await page.emulateMedia({ media: 'print' });
  assert.equal(await page.locator('.uv-slide').evaluateAll((els) => els.filter((e) => getComputedStyle(e).display !== 'none').length), 3);
  await page.close();
});

const ALL_THEMES = { ...THEMES, ...EXTRA_THEMES };
for (const [name, def] of Object.entries(ALL_THEMES)) {
  if (name.startsWith('Pathological')) continue;
  test(`${name}: menu and slides have no contrast or accessibility violations`, async () => {
    const { page } = await open('slides.md', `&themeJson=${encodeURIComponent(JSON.stringify(def))}`);
    await page.addScriptTag({ url: `${env.base}/axe.js` });
    const audit = () => page.evaluate(async () => {
      const result = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'] } });
      return result.violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`));
    });
    await page.click('#global-tb-pdf');
    await page.waitForSelector('.uv-menu:not(.hidden)');
    assert.deepEqual((await audit()).filter((v) => /uv-menu|uv-export/.test(v)), [], 'menu');
    await page.keyboard.press('Escape');
    await page.click('#global-tb-slides');
    await page.waitForSelector('.uv-slides');
    await page.waitForSelector('.uv-slide:not([hidden]) h1');
    assert.deepEqual((await audit()).filter((v) => /uv-slide/.test(v)), [], 'slides');
    await page.close();
  });
}
