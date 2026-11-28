// A table with many columns inside a text document (Markdown, Word, e-book) must fit the window at every width, with no
// scrollbar, keep its heading words whole, and break fewer words as the window widens.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start, root } from './helpers.mjs';
import { writeWideTableSamples } from './wideTableSamples.mjs';

const WIDTHS = [600, 1000, 1400];
const FILES = ['wide-table.md', 'wide-table.docx', 'wide-table.epub'];
let env;

before(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'uv-wide-'));
  await writeWideTableSamples(dir);
  await copyFile(join(root, 'test', 'e2e', 'samples', 'wide-table.md'), join(dir, 'wide-table.md'));
  // The same table with 1600 rows, more than the viewer fits to the window.
  const lines = (await readFile(join(root, 'test', 'e2e', 'samples', 'wide-table.md'), 'utf8')).split('\n');
  const rows = lines.filter((line) => /^\| \d+ \|/.test(line));
  const head = lines.filter((line) => line.startsWith('|') && !/^\| \d+ \|/.test(line));
  await writeFile(join(dir, 'long-table.md'), ['# Long', '', ...head, ...Array.from({ length: 160 }, () => rows).flat()].join('\n') + '\n');
  process.env.UV_SAMPLES = dir;
  env = await start();
});
after(async () => { await env?.stop(); });

/** Runs in the page: how the first table sits in its window. */
function measure() {
  const table = document.querySelector('table');
  const room = table.parentElement.clientWidth - parseFloat(getComputedStyle(table.parentElement).paddingLeft) - parseFloat(getComputedStyle(table.parentElement).paddingRight);
  const broken = (cells) => {
    const words = new Set();
    for (const cell of cells) {
      const walker = document.createTreeWalker(cell, window.NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const word of node.data.matchAll(/[A-Za-z]{4,}/g)) {
          const range = document.createRange();
          range.setStart(node, word.index);
          range.setEnd(node, word.index + word[0].length);
          if (new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top))).size > 1) words.add(word[0]);
        }
      }
    }
    return [...words];
  };
  return {
    overflow: Math.max(table.scrollWidth - table.clientWidth, Math.round(table.getBoundingClientRect().width - room)),
    pageScroll: document.documentElement.scrollWidth - window.innerWidth,
    headingBroken: broken(Array.from(table.rows[0].cells)),
    bodyBroken: broken(table.querySelectorAll('td')).length,
  };
}

for (const file of FILES) {
  test(`${file}: the table fits at every width, keeps its heading words whole and breaks fewer words as the window widens`, async () => {
    const broken = [];
    for (const width of WIDTHS) {
      const { page, errors } = await env.open('file=' + file, { width, height: 800 });
      try {
        await page.waitForSelector('table');
        await page.waitForTimeout(1500);
        const state = await page.evaluate(measure);
        assert.ok(state.overflow <= 1, `${file} @${width}: the table is ${state.overflow}px wider than its room`);
        assert.ok(state.pageScroll <= 1, `${file} @${width}: the page scrolls sideways by ${state.pageScroll}px`);
        assert.deepEqual(state.headingBroken, [], `${file} @${width}: heading words are broken`);
        assert.deepEqual(errors, []);
        broken.push(state.bodyBroken);
      } finally {
        await page.close();
      }
    }
    assert.ok(broken[2] <= broken[0], `broken words ${broken.join(', ')} at ${WIDTHS.join(', ')}px should not grow with the window`);
    assert.ok(broken[2] <= 4, `${broken[2]} words are still broken at ${WIDTHS[2]}px`);
  });
}

test('a table with very many rows is left as it is, and does not hold the page up', async () => {
  const { page } = await env.open('file=long-table.md', { width: 600, height: 800 });
  try {
    await page.waitForSelector('table', { timeout: 60000 });
    await page.waitForTimeout(1500);
    const state = await page.evaluate(() => ({ rows: document.querySelectorAll('table tr').length, dense: !!document.querySelector('table.uv-table-dense') }));
    assert.ok(state.rows > 1500, `${state.rows} rows`);
    assert.equal(state.dense, false);
    const blocked = await page.evaluate(async () => {
      const start = performance.now();
      await new Promise((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)));
      return performance.now() - start;
    });
    assert.ok(blocked < 1000, `the page took ${Math.round(blocked)}ms to draw two frames`);
  } finally {
    await page.close();
  }
});

test('resizing the window while the table is open refits it both ways', async () => {
  const { page } = await env.open('file=wide-table.md', { width: 1400, height: 800 });
  try {
    await page.waitForSelector('table');
    await page.waitForTimeout(1000);
    const read = () => page.evaluate(measure);
    const sizeOf = () => page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('table')).fontSize));
    const wide = { size: await sizeOf(), state: await read() };
    assert.ok(wide.state.overflow <= 1);
    await page.setViewportSize({ width: 600, height: 800 });
    await page.waitForTimeout(1000);
    const narrow = { size: await sizeOf(), state: await read() };
    assert.ok(narrow.state.overflow <= 1, `narrow: ${narrow.state.overflow}px too wide`);
    assert.deepEqual(narrow.state.headingBroken, []);
    assert.ok(narrow.size < wide.size - 2, `text ${narrow.size}px narrow, ${wide.size}px wide`);
    await page.setViewportSize({ width: 1400, height: 800 });
    await page.waitForTimeout(1000);
    const again = { size: await sizeOf(), state: await read() };
    assert.ok(again.state.overflow <= 1, `wide again: ${again.state.overflow}px too wide`);
    assert.ok(Math.abs(again.size - wide.size) < 0.6, `text came back to ${again.size}px, was ${wide.size}px`);
    assert.ok(again.state.bodyBroken <= wide.state.bodyBroken + 1);
  } finally {
    await page.close();
  }
});

test('a table added later is fitted, and a table whose text changes is fitted again', async () => {
  const { page } = await env.open('file=wide-table.md', { width: 700, height: 800 });
  try {
    await page.waitForSelector('table');
    await page.waitForTimeout(1200);
    const overflow = (index) => page.evaluate((i) => { const t = document.querySelectorAll('#markdown-container table')[i]; const room = t.parentElement.clientWidth - parseFloat(getComputedStyle(t.parentElement).paddingLeft) - parseFloat(getComputedStyle(t.parentElement).paddingRight); return Math.round(t.getBoundingClientRect().width - room); }, index);
    assert.ok((await overflow(0)) <= 1, 'the first table fits');
    // A copy of the table added after the page was drawn.
    await page.evaluate(() => { const t = document.querySelector('#markdown-container table'); const copy = t.cloneNode(true); copy.classList.remove('uv-table-dense', 'uv-table-crush'); copy.removeAttribute('style'); copy.querySelectorAll('[style]').forEach((el) => el.removeAttribute('style')); copy.querySelectorAll('.uv-cell-break').forEach((el) => el.classList.remove('uv-cell-break')); t.parentElement.appendChild(copy); });
    await page.waitForTimeout(1200);
    const count = await page.evaluate(() => document.querySelectorAll('#markdown-container table').length);
    assert.ok((await overflow(count - 1)) <= 1, `a table added later fits (${await overflow(count - 1)}px over, ${count} tables)`);
    // The text of a fitted table changes: a very long word must not push the table out of its room.
    await page.evaluate(() => { const cell = document.querySelector('#markdown-container table td'); cell.textContent = 'Supercalifragilisticexpialidocious'.repeat(2); });
    await page.waitForTimeout(1200);
    assert.ok((await overflow(0)) <= 1, 'the changed table fits again');
  } finally {
    await page.close();
  }
});

for (const [file, selector] of [['wide-table.docx', '#docx-container-wrapper'], ['wide-table.epub', '#doc-viewer']]) {
  test(`${file}: the scrolling area can be reached and scrolled from the keyboard`, async () => {
    const { page } = await env.open('file=' + file, { width: 600, height: 400 });
    try {
      await page.waitForSelector('table');
      await page.waitForTimeout(1500);
      const attributes = await page.evaluate((css) => { const el = document.querySelector(css); return { tabindex: el.getAttribute('tabindex'), role: el.getAttribute('role'), label: !!el.getAttribute('aria-label'), scrolls: el.scrollHeight > el.clientHeight }; }, selector);
      assert.deepEqual({ tabindex: attributes.tabindex, role: attributes.role, label: attributes.label }, { tabindex: '0', role: 'region', label: true });
      assert.ok(attributes.scrolls, 'the sample is long enough to scroll');
      await page.focus(selector);
      await page.keyboard.press('PageDown');
      await page.waitForTimeout(400);
      assert.ok((await page.evaluate((css) => document.querySelector(css).scrollTop, selector)) > 50, 'PageDown scrolls the document');
    } finally {
      await page.close();
    }
  });
}
