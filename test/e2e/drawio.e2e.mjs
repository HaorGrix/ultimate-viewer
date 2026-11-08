// Draw.io viewer in a real browser: plain and compressed files, pages, zoom, search, SVG export through the host,
// detection of .drawio.xml by content, hostile files (entity expansion, a 1 GB deflate stream), the strict page
// policy and an axe pass in two themes.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as S from '../../scripts/format-samples.mjs';

const dir = mkdtempSync(join(tmpdir(), 'uv-drawio-'));
const files = {
  'flow.drawio': S.drawioPlain(), 'packed.dio': S.drawioCompressed(), 'detected.drawio.xml': S.drawioPlain(),
  'plain.xml': '<?xml version="1.0"?>\n<library><book id="1"/></library>\n',
  'entities.drawio': S.drawioEntities(), 'bomb.drawio': await S.drawioInflateBomb(1024),
};
for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
process.env.UV_SAMPLES = dir;

const { start } = await import('./helpers.mjs');
const { THEMES } = await import('./themes.mjs');
let env;
before(async () => { env = await start(); });
after(async () => { await env?.stop(); });

const open = (name, extra = '') => env.open(`file=${encodeURIComponent(name)}${extra}`);
const pane = (page) => page.evaluate(() => [...document.querySelectorAll('.viewer-pane')].filter((p) => !p.classList.contains('hidden')).map((p) => p.id).join('+'));
const drawn = (page) => page.waitForSelector('#drawio-stage svg [data-cell]', { timeout: 20000 });

test('plain file: pages, shapes, tabs, zoom and fit', async () => {
  const { page, errors } = await open('flow.drawio');
  await drawn(page);
  assert.equal(await pane(page), 'drawio-viewer');
  assert.deepEqual(await page.$$eval('[role=tab]', (t) => t.map((x) => x.textContent)), ['Flow', 'Notes']);
  for (const id of ['start', 'step', 'decide', 'db', 'lane', 'child', 'cloud', 'e1', 'e3']) assert.ok(await page.$(`#drawio-stage svg [data-cell="${id}"]`), id);
  assert.match(await page.textContent('#drawio-stage'), /Inside the lane/);
  const before = await page.textContent('#drawio-zoom-level');
  await page.click('#drawio-zoom-in');
  assert.notEqual(await page.textContent('#drawio-zoom-level'), before);
  await page.click('#drawio-actual');
  assert.equal(await page.textContent('#drawio-zoom-level'), '100%');
  await page.click('#drawio-fit');
  await page.click('[role=tab]:nth-child(2)');
  await page.waitForSelector('#drawio-stage svg [data-cell="n1"]');
  assert.equal(await page.$('#drawio-stage svg [data-cell="start"]'), null);
  assert.match(await page.textContent('#drawio-stage'), /Second page/);
  assert.match(await page.textContent('#drawio-stage'), /Line one\s*Line two/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('tabs work from the keyboard', async () => {
  const { page } = await open('flow.drawio');
  await drawn(page);
  await page.focus('[role=tab][aria-selected=true]');
  await page.keyboard.press('ArrowRight');
  await page.waitForSelector('#drawio-stage svg [data-cell="n1"]');
  assert.equal(await page.getAttribute('[role=tab]:nth-child(2)', 'aria-selected'), 'true');
  await page.close();
});

test('compressed file draws the same page as the plain one', async () => {
  const plain = await open('flow.drawio');
  await drawn(plain.page);
  const a = await plain.page.$eval('#drawio-stage svg', (s) => s.innerHTML);
  await plain.page.close();
  const { page, errors } = await open('packed.dio');
  await drawn(page);
  assert.equal(await page.$eval('#drawio-stage svg', (s) => s.innerHTML), a);
  assert.deepEqual(errors, []);
  await page.close();
});

test('approximated styles are listed', async () => {
  const { page } = await open('flow.drawio');
  await drawn(page);
  await page.click('.drawio-notes summary');
  const text = await page.textContent('.drawio-notes');
  assert.match(text, /Orthogonal and elbow edge routing is approximated/);
  assert.match(text, /Stencil shapes/);
  await page.close();
});

test('search finds labels, steps through matches and reports none', async () => {
  const { page } = await open('flow.drawio');
  await drawn(page);
  await page.fill('#drawio-search', 'e');
  const first = await page.textContent('#drawio-count');
  assert.match(first, /^1 of \d+$/);
  await page.click('#drawio-next');
  assert.match(await page.textContent('#drawio-count'), /^2 of /);
  assert.ok(await page.$('.drawio-hit.current'));
  await page.fill('#drawio-search', 'database');
  assert.equal(await page.textContent('#drawio-count'), '1 of 1');
  await page.fill('#drawio-search', 'zzzz');
  assert.equal(await page.textContent('#drawio-count'), 'No matches');
  assert.equal(await page.$('.drawio-hit'), null);
  await page.close();
});

test('export sends the current page as a clean SVG through the host', async () => {
  const { page } = await open('flow.drawio');
  await drawn(page);
  await page.click('#drawio-export');
  await page.waitForFunction(() => window.__lastExport);
  const out = await page.evaluate(() => ({ name: window.__lastExport.name, format: window.__lastExport.format, text: new TextDecoder().decode(new Uint8Array(window.__lastExport.bytes)) }));
  assert.equal(out.format, 'svg');
  assert.equal(out.name, 'flow-Flow.svg');
  assert.match(out.text, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
  assert.match(out.text, /data-cell="start"/);
  assert.doesNotMatch(out.text, /<script|onload|javascript:/i);
  await page.close();
});

test('.drawio.xml is recognised by content, other XML is not', async () => {
  const yes = await open('detected.drawio.xml');
  await drawn(yes.page);
  assert.equal(await pane(yes.page), 'drawio-viewer');
  await yes.page.close();
  const no = await open('plain.xml');
  await no.page.waitForFunction(() => [...document.querySelectorAll('.viewer-pane')].some((p) => !p.classList.contains('hidden')));
  assert.notEqual(await pane(no.page), 'drawio-viewer');
  await no.page.close();
});

test('hostile: entity expansion is refused with a message', async () => {
  const { page, errors } = await open('entities.drawio');
  await page.waitForSelector('.drawio-messages p');
  assert.match(await page.textContent('.drawio-messages'), /DTD or XML entities/);
  assert.equal(await page.$('#drawio-stage svg'), null);
  assert.deepEqual(errors, []);
  await page.close();
});

test('hostile: a deflate stream that inflates to 1 GB stops at the cap without freezing the page', async () => {
  const { page } = await open('bomb.drawio');
  const started = Date.now();
  await page.waitForSelector('.drawio-messages p', { timeout: 20000 });
  assert.match(await page.textContent('.drawio-messages'), /expands to more than 32 MB/);
  assert.ok(Date.now() - started < 15000);
  assert.equal(await page.evaluate(() => 1 + 1), 2, 'page still responds');
  await page.close();
});

test('strict page policy: draws a compressed file without unsafe-eval', async () => {
  const { page, errors } = await open('packed.dio', '&csp=strict');
  await drawn(page);
  assert.deepEqual(errors, []);
  await page.close();
});

for (const theme of ['Dark+', 'Light+']) {
  test(`${theme}: axe finds no violations with search results and the notes open`, async () => {
    const themeJson = `&themeJson=${encodeURIComponent(JSON.stringify(THEMES[theme]))}`;
    const { page } = await open('flow.drawio', themeJson);
    await drawn(page);
    await page.fill('#drawio-search', 'start');
    await page.click('.drawio-notes summary');
    await page.waitForTimeout(500);
    await page.addScriptTag({ url: `${env.base}/axe.js` });
    const violations = await page.evaluate(async () => {
      const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'] } });
      return r.violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`));
    });
    assert.deepEqual(violations, []);
    await page.close();
  });
}
