// Jupyter notebooks in Chrome: every output type, ANSI colour contrast, the outline, collapsing, truncation,
// nbformat 3, a hostile notebook that must stay inert, a deeply nested one, and an axe pass on three themes.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from './helpers.mjs';
import { THEMES } from './themes.mjs';
import { allOutputsNotebook, legacyNotebook, hostileNotebook, deepNestingNotebookText, toText } from '../../scripts/notebook-samples.mjs';

let env;
let folder;
before(async () => {
  // The harness serves /samples/ from UV_SAMPLES. This run writes its own files there and removes them afterwards.
  folder = mkdtempSync(join(tmpdir(), 'uv-nb-'));
  process.env.UV_SAMPLES = folder;
  writeFileSync(join(folder, 'all-outputs.ipynb'), toText(allOutputsNotebook()));
  writeFileSync(join(folder, 'legacy-v3.ipynb'), toText(legacyNotebook()));
  writeFileSync(join(folder, 'hostile.ipynb'), JSON.stringify(hostileNotebook({ oversize: true })));
  writeFileSync(join(folder, 'deep-nesting.ipynb'), deepNestingNotebookText());
  writeFileSync(join(folder, 'broken.ipynb'), '{ this is not json');
  env = await start();
});
after(async () => {
  await env?.stop();
  for (const name of readdirSync(folder)) unlinkSync(join(folder, name));
  rmdirSync(folder);
});

async function openNotebook(file, { theme, lang, viewport } = {}) {
  const query = `file=${file}${lang ? '&lang=' + lang : ''}${theme ? '&themeJson=' + encodeURIComponent(JSON.stringify(theme)) : ''}`;
  const { page, errors } = await env.open(query, viewport ?? { width: 1280, height: 900 });
  const dialogs = [];
  page.on('dialog', async (d) => { dialogs.push(d.message()); await d.dismiss(); });
  await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 60000 });
  return { page, errors, dialogs };
}

test('a notebook with every output type is drawn, nothing is run, and nothing breaks', async () => {
  const { page, errors, dialogs } = await openNotebook('all-outputs.ipynb');
  assert.equal(await page.locator('#nb-cells .nb-cell').count(), 11);
  assert.ok(await page.isVisible('#notebook-viewer'));
  assert.match(await page.textContent('#nb-summary'), /^11 cells, 6 code, python, nbformat 4$/);
  // Markdown cell with maths, bold and a list.
  assert.equal(await page.textContent('#nb-cell-1 h1'), 'Every output type');
  assert.ok((await page.locator('#nb-cell-1 .katex').count()) > 0, 'inline maths rendered by KaTeX');
  assert.equal(await page.locator('#nb-cell-1 li').count(), 2);
  // Code is highlighted with the notebook language.
  assert.ok((await page.locator('#nb-cell-2 code.language-python .hljs-built_in, #nb-cell-2 code.language-python .hljs-string, #nb-cell-2 code.language-python .hljs-keyword').count()) > 0);
  // Streams: stdout and stderr look different.
  const border = (selector) => page.evaluate((sel) => getComputedStyle(document.querySelector(sel)).borderLeftWidth, selector);
  assert.equal(await border('.nb-stderr .nb-text'), '4px');
  assert.equal(await border('.nb-stdout .nb-text'), '0px');
  // HTML table, images, SVG.
  assert.equal(await page.textContent('#nb-cell-4 .nb-html td:not([aria-hidden])'), '1');
  const loaded = await page.evaluate(() => [...document.querySelectorAll('#nb-cells img.nb-img')].map((i) => ({ src: i.getAttribute('src').slice(0, 22), ok: i.complete && i.naturalWidth > 0 })));
  for (const kind of ['data:image/png;base64,', 'data:image/gif;base64,', 'data:image/svg+xml;']) {
    assert.ok(loaded.some((i) => i.src.startsWith(kind) && i.ok), `${kind} image loads`);
  }
  // Markdown, LaTeX and JSON outputs.
  assert.equal(await page.textContent('#nb-cell-5 .nb-md h3'), 'Markdown output');
  assert.ok((await page.locator('#nb-cell-5 .nb-md .katex').count()) >= 1, 'LaTeX output rendered by KaTeX');
  assert.equal(await page.textContent('#nb-cell-5 .nb-json summary'), '3 keys');
  assert.equal(await page.locator('#nb-cell-5 .nb-json details').count() > 1, true);
  // Error output with a coloured traceback.
  assert.equal(await page.textContent('#nb-cell-6 .nb-error-title'), 'ZeroDivisionError: division by zero');
  assert.match(await page.textContent('#nb-cell-6 .nb-error'), /Traceback \(most recent call last\)/);
  // JavaScript and widgets are not run.
  assert.equal(await page.locator('#nb-cell-8 .nb-note', { hasText: 'not run' }).count(), 2);
  assert.equal(await page.evaluate(() => window.__ranScript), undefined);
  assert.deepEqual(dialogs, []);
  assert.deepEqual(errors, []);
});

test('ANSI colours reach WCAG AA on the page colour, in a dark, a light and a high-contrast theme', async () => {
  for (const name of ['Dark+', 'Light+', 'High Contrast']) {
    const { page } = await openNotebook('all-outputs.ipynb', { theme: THEMES[name] });
    const worst = await page.evaluate(() => {
      const parse = (c) => (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
      const lum = ([r, g, b]) => [r, g, b].map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
      const ratio = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      const opaque = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/rgba\(.*, 0\)|transparent/.test(c)) return parse(c); } return [255, 255, 255]; };
      const spans = [...document.querySelectorAll('.nb-a')];
      return { count: spans.length, min: Math.min(...spans.map((s) => ratio(parse(getComputedStyle(s).color), opaque(s)))) };
    });
    assert.ok(worst.count >= 8, `${name}: coloured spans drawn (${worst.count})`);
    assert.ok(worst.min >= 4.5, `${name}: lowest contrast ${worst.min.toFixed(2)}`);
    await page.close();
  }
});

test('the outline lists the headings and jumps to them', async () => {
  const { page } = await openNotebook('all-outputs.ipynb');
  const entries = await page.locator('#nb-outline .nb-outline-link').allTextContents();
  assert.deepEqual(entries, ['Every output type', 'Streams and errors', 'Results', 'Not run', 'Long output']);
  await page.click('#nb-outline .nb-outline-link:text-is("Long output")');
  await page.waitForFunction(() => document.activeElement && document.activeElement.tagName === 'H2' && document.activeElement.textContent === 'Long output');
  const visible = await page.evaluate(() => {
    const box = document.activeElement.getBoundingClientRect();
    const scroller = document.getElementById('nb-scroll').getBoundingClientRect();
    return box.top >= scroller.top - 1 && box.bottom <= scroller.bottom;
  });
  assert.equal(visible, true, 'the heading is scrolled into view');
  // The outline can be hidden and shown.
  await page.click('#nb-outline-toggle');
  assert.equal(await page.isVisible('#nb-outline'), false);
  assert.equal(await page.getAttribute('#nb-outline-toggle', 'aria-pressed'), 'false');
  await page.click('#nb-outline-toggle');
  assert.equal(await page.isVisible('#nb-outline'), true);
});

test('outputs collapse and expand by mouse and keyboard, one at a time and all at once', async () => {
  const { page } = await openNotebook('all-outputs.ipynb');
  const toggle = page.locator('#nb-cell-2 .nb-toggle');
  const body = page.locator('#nb-cell-2 .nb-outs-body');
  assert.equal(await body.isVisible(), true);
  await toggle.focus();
  await page.keyboard.press('Enter');
  assert.equal(await body.isVisible(), false);
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  assert.equal((await toggle.textContent()).trim(), 'Show output');
  await page.keyboard.press('Space');
  assert.equal(await body.isVisible(), true);
  await page.click('#nb-collapse-all');
  assert.equal(await page.locator('.nb-outs-body:visible').count(), 0);
  await page.click('#nb-expand-all');
  assert.equal(await page.locator('.nb-outs-body:visible').count(), 6);
});

test('a long output is cut and expands on request', async () => {
  const { page } = await openNotebook('all-outputs.ipynb');
  const text = page.locator('#nb-cell-10 .nb-text');
  const before = (await text.textContent()).length;
  assert.ok(before <= 20000 && before > 1000);
  await page.click('#nb-cell-10 button.nb-more');
  assert.ok((await text.textContent()).includes('line 2999 of a long output'));
  assert.equal(await page.locator('#nb-cell-10 button.nb-more').count(), 0);
});

test('an nbformat 3 notebook opens', async () => {
  const { page, errors } = await openNotebook('legacy-v3.ipynb');
  assert.equal(await page.textContent('#nb-cell-1 h2'), 'Legacy notebook');
  assert.equal(await page.locator('#nb-cell-3 img.nb-img').count(), 1);
  assert.equal(await page.evaluate(() => document.querySelector('#nb-cell-3 img.nb-img').naturalWidth), 1);
  assert.equal(await page.locator('.nb-error').count(), 1);
  assert.match(await page.textContent('#nb-summary'), /nbformat 3/);
  assert.deepEqual(errors, []);
});

test('a file that is not a notebook shows the preview page with the reason', async () => {
  const { page } = await openNotebook('broken.ipynb');
  assert.ok(await page.isVisible('#fallback-viewer'));
  assert.match(await page.textContent('#fallback-message'), /not valid JSON/);
});

test('a hostile notebook stays inert: no script, handler, javascript link, remote load, frame or form runs or remains', async () => {
  const blocked = [];
  const { page, errors, dialogs } = await (async () => {
    const result = await env.open('file=hostile.ipynb', { width: 1280, height: 900 });
    return { ...result, dialogs: [] };
  })();
  await page.route(/evil\.example/, (route) => { blocked.push(route.request().url()); return route.abort(); });
  page.on('dialog', async (d) => { dialogs.push(d.message()); await d.dismiss(); });
  await page.reload();
  await page.waitForFunction(() => window.__sent && window.__sent.includes('rendered'), null, { timeout: 90000 });
  await page.waitForTimeout(500);
  assert.ok(await page.isVisible('#notebook-viewer'));
  // Interact with everything: click every link, hover and click every element.
  for (const link of await page.locator('#nb-cells a').all()) await link.click({ trial: false, noWaitAfter: true }).catch(() => {});
  for (const el of await page.locator('#nb-cells p, #nb-cells img, #nb-cells summary').all()) { await el.hover({ timeout: 500 }).catch(() => {}); await el.click({ timeout: 500, noWaitAfter: true }).catch(() => {}); }
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => window.__pwned), undefined, 'no attempt ran');
  assert.deepEqual(dialogs, []);
  assert.deepEqual(blocked, [], 'nothing was requested from a remote host');
  const found = await page.evaluate(() => {
    const root = document.getElementById('notebook-viewer');
    const bad = [];
    root.querySelectorAll('script, iframe, object, embed, form, input:not(#unused), style, link, foreignObject, video, audio').forEach((n) => bad.push(n.tagName));
    root.querySelectorAll('*').forEach((n) => n.getAttributeNames().forEach((a) => { if (a.startsWith('on')) bad.push(n.tagName + '@' + a); }));
    root.querySelectorAll('[href], [src], [action], [srcset]').forEach((n) => {
      const value = (n.getAttribute('href') || n.getAttribute('src') || '').trim().toLowerCase();
      if (value.startsWith('javascript:') || /^(https?:)?\/\//.test(value) && n.tagName === 'IMG') bad.push(n.tagName + ' ' + value.slice(0, 40));
    });
    return bad;
  });
  assert.deepEqual(found, []);
  const text = await page.textContent('#nb-cell-2');
  assert.match(text, /claims more pixels/);
  assert.match(text, /Image not shown: it is larger than 10 MB/);
  assert.match(text, /<b>not bold<\/b>/);
  assert.equal(await page.locator('#nb-cell-2 .nb-json').count(), 1);
  assert.deepEqual(errors, []);
});

test('a deeply nested notebook does not freeze or crash the page', async () => {
  const { page, errors } = await openNotebook('deep-nesting.ipynb');
  const shown = await page.evaluate(() => [...document.querySelectorAll('.viewer-pane')].filter((p) => !p.classList.contains('hidden')).map((p) => p.id));
  assert.equal(shown.length, 1);
  assert.ok(['notebook-viewer', 'fallback-viewer'].includes(shown[0]));
  const pending = await page.evaluate(() => new Promise((resolve) => { const t = performance.now(); setTimeout(() => resolve(performance.now() - t), 0); }));
  assert.ok(pending < 500, `the page still answers (${Math.round(pending)} ms)`);
  assert.deepEqual(errors, []);
});

test('the notebook has no accessibility violations on three themes, and with outputs collapsed', async () => {
  const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
  for (const name of ['Dark+', 'Light+', 'High Contrast']) {
    const { page } = await openNotebook('all-outputs.ipynb', { theme: THEMES[name] });
    for (const state of ['expanded', 'collapsed']) {
      if (state === 'collapsed') await page.click('#nb-collapse-all');
      await page.addScriptTag({ url: `${env.base}/axe.js` });
      const violations = await page.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags } })).violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ') + ' ' + ((n.any[0] || n.all[0] || n.none[0] || {}).message || '')).join(' | ')}`), TAGS);
      assert.deepEqual(violations, [], `${name} ${state}: ${violations.join('; ')}`);
    }
    await page.close();
  }
});

test('Bengali labels', async () => {
  const { page } = await openNotebook('all-outputs.ipynb', { lang: 'bn' });
  assert.equal((await page.textContent('#nb-collapse-all')).trim(), 'সব আউটপুট গুটান');
  assert.equal(await page.getAttribute('#nb-cell-2', 'aria-label'), 'কোড সেল 2');
  assert.equal((await page.textContent('#nb-cell-2 .nb-toggle')).trim(), 'আউটপুট লুকান');
  assert.equal(await page.getAttribute('#notebook-viewer', 'aria-label'), 'নোটবুক');
});

test('a narrow window keeps the notebook usable', async () => {
  const { page } = await openNotebook('all-outputs.ipynb', { viewport: { width: 420, height: 800 } });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `no page-level horizontal scroll (${overflow}px)`);
  assert.ok(await page.isVisible('#nb-cells'));
});
