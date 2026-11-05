// Accessibility audit across editor themes. Every theme is applied the way an editor applies it (CSS
// variables plus a body class), then axe-core checks colour contrast on the rendered page and the viewer's
// own token pairs are measured. Switching theme while a document is open must repaint correctly.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './helpers.mjs';
import { THEMES } from './themes.mjs';

let env;
before(async () => { env = await start(); });
after(async () => { await env?.stop(); });

const FILES = ['sales.xlsx', 'colours.xlsx', 'guide.md', 'report.pdf', 'project.zip'];

async function audit(page) {
  await page.addScriptTag({ url: `${env.base}/axe.js` });
  const result = await page.evaluate(async () => {
    const r = await window.axe.run(document, { runOnly: { type: 'rule', values: ['color-contrast'] } });
    return r.violations.flatMap((v) => v.nodes.map((n) => ({ target: n.target.join(' '), summary: n.any[0]?.message ?? v.help })));
  });
  return result;
}

async function pairs(page) {
  return page.evaluate(() => UVTheme.PAIRS.map(([fg, bg, min]) => {
    const f = UVTheme.readToken(document, fg), b = UVTheme.over(UVTheme.readToken(document, bg), UVTheme.over(UVTheme.readToken(document, '--uv-bg'), UVTheme.WHITE));
    return { fg, bg, min, ratio: UVTheme.contrast(f, b) };
  }));
}

for (const [name, theme] of Object.entries(THEMES)) {
  for (const file of FILES) {
    test(`${name}: ${file} passes the colour contrast audit`, async () => {
      const { page, errors } = await env.open(`file=${file}&themeJson=${encodeURIComponent(JSON.stringify(theme))}`);
      await page.waitForFunction(() => document.body.dataset.uvScheme);
      await page.waitForTimeout(file.endsWith('.pdf') ? 1500 : 700);
      const failures = await pairs(page).then((p) => p.filter((x) => x.ratio + 0.01 < x.min));
      assert.deepEqual(failures, [], 'token pairs below the WCAG minimum');
      const violations = await audit(page);
      assert.deepEqual(violations, [], 'axe colour contrast violations');
      assert.deepEqual(errors, []);
      await page.close();
    });
  }
}

test('switching theme while a document is open repaints everything', async () => {
  const { page } = await env.open(`file=colours.xlsx&themeJson=${encodeURIComponent(JSON.stringify(THEMES['Dark+']))}`);
  await page.waitForSelector('#cell-2-1');
  assert.equal(await page.getAttribute('body', 'data-uv-scheme'), 'dark');
  // "Black text, no fill" must be readable on the dark theme: the viewer lifts it to light text.
  const darkColor = await page.$eval('#cell-2-1', (el) => getComputedStyle(el).color);
  assert.notEqual(darkColor, 'rgb(0, 0, 0)');

  await page.evaluate(([cls, vars]) => window.__setTheme(cls, vars), [THEMES['Light+'].cls, THEMES['Light+'].vars]);
  await page.waitForFunction(() => document.body.dataset.uvScheme === 'light');
  const lightColor = await page.$eval('#cell-2-1', (el) => getComputedStyle(el).color);
  assert.equal(lightColor, 'rgb(0, 0, 0)', 'author black text is kept where it is readable');
  // "White text, no fill" is the mirror case.
  const whiteOnLight = await page.$eval('#cell-3-1', (el) => getComputedStyle(el).color);
  assert.notEqual(whiteOnLight, 'rgb(255, 255, 255)');

  const violations = await audit(page);
  assert.deepEqual(violations, []);
});

test('cells with a fill and no text colour get readable text', async () => {
  const { page } = await env.open(`file=colours.xlsx&themeJson=${encodeURIComponent(JSON.stringify(THEMES['Light+']))}`);
  await page.waitForSelector('#cell-5-1');
  const dark = await page.$eval('#cell-5-1', (el) => getComputedStyle(el).color); // dark fill 1F2933
  const light = await page.$eval('#cell-6-1', (el) => getComputedStyle(el).color); // light fill FFF3B0
  assert.equal(dark, 'rgb(255, 255, 255)');
  assert.equal(light, 'rgb(0, 0, 0)');
});

test('page appearance can follow a dark theme', async () => {
  const { page } = await env.open(`file=report.pdf&themeJson=${encodeURIComponent(JSON.stringify(THEMES['Dark+']))}`);
  await page.waitForSelector('#pdf-pages canvas');
  assert.equal(await page.isVisible('#global-tb-appearance'), true);
  await page.click('#global-tb-appearance');
  assert.equal(await page.getAttribute('#global-tb-appearance', 'aria-pressed'), 'true');
  const filter = await page.$eval('.pdf-page canvas', (el) => getComputedStyle(el).filter);
  assert.match(filter, /invert/);
  await page.click('#global-tb-appearance');
  assert.equal(await page.$eval('.pdf-page canvas', (el) => getComputedStyle(el).filter), 'none');
});
