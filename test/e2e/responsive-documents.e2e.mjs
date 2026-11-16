// A table with many columns inside a text document (Markdown, Word, e-book) must fit the window at every width, with no
// scrollbar, keep its heading words whole, and break fewer words as the window widens.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdtemp } from 'node:fs/promises';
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
