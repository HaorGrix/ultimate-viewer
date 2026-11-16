// The Markdown page must follow the window: the header buttons wrap instead of running off the screen, nothing makes the
// page scroll sideways, and a table with many columns fits the window at every width, with text that grows as the window does.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './helpers.mjs';

let env;
before(async () => { env = await start(); });
after(async () => { await env?.stop(); });

const WIDTHS = [360, 520, 800, 1200, 1800];
const sizes = [];

for (const width of WIDTHS) {
  test(`Markdown in a ${width}px window: buttons on screen, no sideways scroll anywhere, the table fits`, async () => {
    const { page, errors } = await env.open('file=wide-table.md', { width, height: 800 });
    try {
      await page.waitForSelector('#markdown-container table');
      await page.waitForFunction(() => document.querySelectorAll('#toolbar-actions .tb-btn:not(.hidden)').length >= 3);
      await page.waitForTimeout(800);
      const state = await page.evaluate(() => {
        const visible = [...document.querySelectorAll('#toolbar-actions .tb-btn')].filter((b) => b.offsetParent !== null);
        const off = visible.filter((b) => { const r = b.getBoundingClientRect(); return r.left < -1 || r.right > window.innerWidth + 1; }).map((b) => b.id);
        const table = document.querySelector('#markdown-container table');
        const box = table.getBoundingClientRect();
        const cellsOver = [...table.querySelectorAll('th, td')].filter((c) => c.scrollWidth > c.clientWidth + 1).length;
        return {
          buttons: visible.length,
          off,
          pageScroll: document.documentElement.scrollWidth - window.innerWidth,
          tableScroll: table.scrollWidth - table.clientWidth,
          tableRight: box.right,
          font: parseFloat(getComputedStyle(table).fontSize),
          cellsOver,
          scrollbar: !!document.querySelector('.uv-table-rail'),
        };
      });
      sizes.push([width, state.font]);
      assert.ok(state.buttons >= 3, 'the header shows its buttons');
      assert.deepEqual(state.off, [], 'no header button is off the screen');
      assert.ok(state.pageScroll <= 1, `the page scrolls sideways by ${state.pageScroll}px`);
      assert.ok(state.tableScroll <= 1, `the table is ${state.tableScroll}px wider than its box, so it needs a scrollbar`);
      assert.ok(state.tableRight <= width + 1, `the table ends at ${state.tableRight}px in a ${width}px window`);
      assert.ok(state.font >= 6, `the table text is ${state.font}px`);
      assert.equal(state.scrollbar, false, 'there is no table scrollbar');
      assert.ok(state.cellsOver <= 2, `${state.cellsOver} cells have content wider than the cell`);
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });
}

test('the table text grows as the window widens, and a wide window shows the normal size', () => {
  const byWidth = new Map(sizes);
  for (let i = 1; i < WIDTHS.length; i++) {
    assert.ok(byWidth.get(WIDTHS[i]) >= byWidth.get(WIDTHS[i - 1]) - 0.01, `text at ${WIDTHS[i]}px (${byWidth.get(WIDTHS[i])}) is smaller than at ${WIDTHS[i - 1]}px (${byWidth.get(WIDTHS[i - 1])})`);
  }
  assert.ok(byWidth.get(1800) > byWidth.get(360) + 3, 'a wide window gives clearly larger text than a narrow one');
});

test('a table that already fits keeps its normal size and layout', async () => {
  const { page } = await env.open('file=guide.md', { width: 520, height: 800 });
  try {
    await page.waitForSelector('#markdown-container');
    const small = await page.evaluate(() => document.querySelectorAll('#markdown-container table.uv-table-dense').length);
    assert.equal(small, 0);
  } finally {
    await page.close();
  }
});
