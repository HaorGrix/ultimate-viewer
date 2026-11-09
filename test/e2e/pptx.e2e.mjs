// PowerPoint viewer in a real browser: slides render, notes expand, and colour contrast passes in every theme.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './helpers.mjs';
import { THEMES } from './themes.mjs';

let env;
before(async () => { env = await start(); });
after(async () => { await env?.stop(); });

const NAMES = ['Dark+', 'Light+', 'High Contrast'];

for (const name of NAMES) {
  test(`${name}: deck renders and passes the colour contrast audit`, async () => {
    const theme = encodeURIComponent(JSON.stringify(THEMES[name]));
    const { page, errors } = await env.open(`file=deck.pptx&pptx=1&themeJson=${theme}`);
    await page.waitForFunction(() => window.__pptx || window.__pptxError);
    assert.equal(await page.evaluate(() => window.__pptxError ?? null), null);
    assert.equal(await page.evaluate(() => window.__pptx.slideCount), 4);
    await page.waitForFunction(() => Array.from(document.images).every((i) => i.complete));

    const labels = await page.$$eval('.uv-pptx-slide', (els) => els.map((e) => e.getAttribute('aria-label')));
    assert.deepEqual(labels, ['Slide 1 of 4', 'Slide 2 of 4', 'Slide 3 of 4', 'Slide 4 of 4']);
    assert.match(await page.textContent('.uv-pptx-slide'), /Quarterly Review/);

    await page.click('.uv-pptx-notes summary');
    assert.equal(await page.$eval('.uv-pptx-notes', (el) => el.open), true);
    assert.match(await page.textContent('.uv-pptx-notes'), /churn improvement/);

    await page.addScriptTag({ url: `${env.base}/axe.js` });
    const violations = await page.evaluate(async () => {
      const r = await window.axe.run(document, { runOnly: { type: 'rule', values: ['color-contrast'] } });
      return r.violations.flatMap((v) => v.nodes.map((n) => ({ target: n.target.join(' '), summary: n.any[0]?.message ?? v.help })));
    });
    assert.deepEqual(violations, [], 'axe colour contrast violations');
    assert.deepEqual(errors, []);
    await page.close();
  });
}

test('slide navigation: buttons, jump box, keys and zoom work in the full viewer', async () => {
  const { page, errors } = await env.open('file=deck.pptx');
  await page.waitForSelector('.uv-pptx-nav');
  assert.equal(await page.getAttribute('.uv-pptx-nav', 'role'), 'toolbar');
  const current = () => page.evaluate(() => Number(document.getElementById('uv-pptx-jump').value));
  await page.click('.uv-pptx-nav button:text-is("Next slide")');
  assert.equal(await current(), 2);
  await page.fill('#uv-pptx-jump', '4');
  await page.press('#uv-pptx-jump', 'Enter');
  assert.equal(await current(), 4);
  await page.fill('#uv-pptx-jump', '99');
  await page.press('#uv-pptx-jump', 'Enter');
  assert.equal(await current(), 4, 'a number past the end stops at the last slide');
  await page.focus('#pptx-viewer');
  await page.keyboard.press('Home');
  assert.equal(await current(), 1);
  await page.keyboard.press('End');
  assert.equal(await current(), 4);
  await page.click('.uv-pptx-nav button:text-is("Zoom in")');
  assert.equal(await page.textContent('#uv-pptx-zoom-level'), '125%');
  assert.equal(await page.$eval('.uv-pptx-item', (el) => el.style.maxWidth), '1200px');
  await page.click('#uv-pptx-zoom-level');
  assert.equal(await page.textContent('#uv-pptx-zoom-level'), '100%');
  await page.addScriptTag({ url: `${env.base}/axe.js` });
  const violations = await page.evaluate(async () => {
    const r = await window.axe.run(document.getElementById('pptx-viewer'), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
    return r.violations.map((v) => v.id);
  });
  assert.deepEqual(violations, []);
  assert.deepEqual(errors, []);
  await page.close();
});
