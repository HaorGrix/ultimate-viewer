// Rich Markdown in a real browser under the webview's Content Security Policy (harness-csp.html). Checks that
// highlighting, maths, diagrams, the table of contents, front matter and placeholders all render with no page
// errors or policy violations, that colours pass the axe contrast audit on four themes, and that a live theme
// switch redraws the diagrams.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { start, root } from './helpers.mjs';
import { THEMES } from './themes.mjs';

const AUDITED = ['Dark+', 'Light+', 'High Contrast', 'Solarized Light'];
const harness = join(root, 'test', 'e2e', 'harness-csp.html');
const sample = await readFile(join(root, 'test', 'e2e', 'samples', 'rich.md'), 'utf8');
let env;
let browser;

before(async () => {
  env = await start();
  browser = await chromium.launch({ channel: 'chrome', headless: true });
});
after(async () => {
  await browser?.close();
  await env?.stop();
});

async function open(themeName, viewport = { width: 1280, height: 900 }) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route(/\/harness-csp\.html(\?|$)/, async (route) => {
    await route.fulfill({ status: 200, contentType: 'text/html', body: await readFile(harness) });
  });
  await page.addInitScript((text) => { window.__markdown = text; }, sample);
  const query = new URLSearchParams({ themeJson: JSON.stringify(THEMES[themeName]) });
  await page.goto(`${env.base}/harness-csp.html?${query}`);
  await page.waitForFunction(() => window.__rendered === true, null, { timeout: 60000 });
  return { page, errors };
}

async function contrastViolations(page) {
  await page.addScriptTag({ url: `${env.base}/axe.js` });
  return page.evaluate(async () => {
    const result = await window.axe.run(document, { runOnly: { type: 'rule', values: ['color-contrast'] } });
    return result.violations.flatMap((v) => v.nodes.map((n) => ({ target: n.target.join(' '), summary: n.any[0]?.message ?? v.help })));
  });
}

for (const name of AUDITED) {
  test(`${name}: everything renders under the policy and passes the contrast audit`, async () => {
    const { page, errors } = await open(name);

    assert.equal(await page.evaluate(() => window.__evalBlocked), true, 'the policy must forbid eval');
    assert.equal(await page.locator('.uv-mermaid-figure svg').count(), 2, 'both diagrams drawn');
    assert.equal(await page.locator('.uv-mermaid-error').count(), 0);
    assert.equal(await page.locator('.katex').count(), 3, 'inline, display and fenced maths');
    assert.equal(await page.locator('.katex-display').count(), 2);
    assert.equal(await page.locator('.katex-mathml math').count(), 3, 'MathML alongside the visual layer');
    assert.ok(await page.locator('pre code.hljs .hljs-keyword').count() >= 3, 'keywords highlighted');
    assert.ok(await page.locator('pre code.language-python .hljs-comment').count() >= 1);
    assert.ok(await page.locator('pre code.language-css').count() >= 1);
    assert.equal(await page.locator('.uv-image-placeholder .uv-image-path').textContent(), 'images/architecture.png');
    assert.equal(await page.locator('img').count(), 0);
    assert.equal(await page.getAttribute('a.uv-external', 'rel'), 'noopener noreferrer');
    assert.equal(await page.locator('details.uv-frontmatter').evaluate((el) => el.open), false, 'front matter starts collapsed');
    assert.equal(await page.locator('details.uv-frontmatter th').first().textContent(), 'title');
    const headingCount = await page.locator('#markdown-container :is(h1,h2,h3,h4,h5,h6)').count();
    assert.equal(await page.locator('.uv-toc a').count(), headingCount);
    assert.equal(await page.locator('.uv-toc').evaluate((el) => el.open), true, 'sidebar open on a wide window');

    assert.deepEqual(await page.evaluate(() => window.__violations), [], 'no Content Security Policy violations');
    assert.deepEqual(await contrastViolations(page), [], 'axe colour contrast violations');
    assert.deepEqual(errors, []);
    await page.close();
  });
}

test('the table of contents collapses below 900px and marks the heading in view', async () => {
  const { page, errors } = await open('Dark+', { width: 700, height: 600 });
  assert.equal(await page.locator('.uv-toc').evaluate((el) => el.open), false);
  assert.equal(await page.locator('.uv-toc summary').isVisible(), true);
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.waitForFunction(() => document.querySelector('.uv-toc').open === true);

  await page.keyboard.press('Tab');
  await page.focus('.uv-toc a[href="#closing-notes"]');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('.uv-toc a[aria-current="location"]')?.getAttribute('href') === '#closing-notes');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'user-content-closing-notes');
  assert.deepEqual(errors, []);
  await page.close();
});

test('an external link is handed to openLink and the page does not navigate', async () => {
  const { page, errors } = await open('Dark+');
  const before = page.url();
  await page.click('a.uv-external');
  assert.deepEqual(await page.evaluate(() => window.__opened), ['https://example.com/docs']);
  assert.equal(page.url(), before);
  assert.deepEqual(errors, []);
  await page.close();
});

test('switching theme live redraws the diagrams with the new colours', async () => {
  const { page, errors } = await open('Dark+');
  const fills = () => page.evaluate(() => Array.from(document.querySelectorAll('.uv-mermaid-figure')).map((figure) => ({
    svg: figure.querySelector('svg') !== null,
    node: getComputedStyle(figure.querySelector('rect, polygon, path.label-container, .actor')).fill,
    text: getComputedStyle(figure.querySelector('text, tspan')).fill,
  })));
  const dark = await fills();
  const rerenderedBefore = await page.evaluate(() => window.__rerendered);
  await page.evaluate(([cls, vars]) => window.__setTheme(cls, vars), [THEMES['Light+'].cls, THEMES['Light+'].vars]);
  await page.waitForFunction((n) => window.__rerendered > n && document.querySelectorAll('.uv-mermaid-figure svg').length === 2, rerenderedBefore);
  await page.waitForFunction((before) => {
    const now = getComputedStyle(document.querySelector('.uv-mermaid-figure text, .uv-mermaid-figure tspan')).fill;
    return now !== before;
  }, dark[0].text);
  const light = await fills();
  assert.ok(light.every((entry) => entry.svg));
  assert.notDeepEqual(light, dark);
  assert.equal(await page.locator('.uv-mermaid-error').count(), 0);
  assert.deepEqual(await contrastViolations(page), []);
  assert.deepEqual(errors, []);
  await page.close();
});
