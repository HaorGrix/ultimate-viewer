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
    const page = UVTheme.over(UVTheme.readToken(document, '--uv-bg'), UVTheme.WHITE);
    const f = UVTheme.readToken(document, fg);
    // A background may name layers, top first, joined by "+" (a tint over another tint).
    const b = bg.split('+').reduceRight((under, layer) => UVTheme.over(UVTheme.readToken(document, layer), under), page);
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

// A toolbar button must stay readable while the pointer is over it, in every theme (the hover colour is opaque or translucent depending on the theme).
test('toolbar button text keeps 4.5:1 contrast on hover in every theme', async () => {
  const { EXTRA_THEMES } = await import('./themes-extra.mjs');
  const failures = [];
  for (const [name, def] of Object.entries({ ...THEMES, ...EXTRA_THEMES })) {
    if (name.startsWith('Pathological')) continue;
    const { page } = await env.open(`file=guide.md&themeJson=${encodeURIComponent(JSON.stringify(def))}`, { width: 1280, height: 800 });
    await page.waitForFunction(() => window.__sent && window.__sent.includes('rendered'), null, { timeout: 30000 });
    const button = page.locator('.tb-btn:visible').first();
    await button.hover();
    await page.waitForTimeout(250);
    const ratio = await button.evaluate((el) => {
      const parse = (c) => {
        const rgb = c.match(/rgba?\(([^)]+)\)/);
        if (rgb) { const p = rgb[1].split(/[ ,/]+/).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; }
        const srgb = c.match(/color\(srgb ([^)]+)\)/);
        if (srgb) { const p = srgb[1].split(/[ /]+/).map(Number); return { r: p[0] * 255, g: p[1] * 255, b: p[2] * 255, a: p.length > 3 ? p[3] : 1 }; }
        return { r: 0, g: 0, b: 0, a: 0 };
      };
      const lum = (c) => { const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
      const stack = [];
      for (let n = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c.a > 0) { stack.push(c); if (c.a === 1) break; } }
      let base = stack.pop() ?? { r: 255, g: 255, b: 255, a: 1 };
      while (stack.length) { const t = stack.pop(); base = { r: t.r * t.a + base.r * (1 - t.a), g: t.g * t.a + base.g * (1 - t.a), b: t.b * t.a + base.b * (1 - t.a), a: 1 }; }
      const l1 = lum(parse(getComputedStyle(el).color)); const l2 = lum(base);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    });
    if (ratio < 4.5) failures.push(`${name}: ${ratio.toFixed(2)}`);
    await page.close();
  }
  assert.deepEqual(failures, []);
});
