// The Markdown page must follow the window: the header buttons wrap instead of running off the screen, nothing makes the
// page scroll sideways, and a table wider than its column scrolls inside itself with its scrollbar on screen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './helpers.mjs';

let env;
before(async () => { env = await start(); });
after(async () => { await env?.stop(); });

for (const width of [360, 520, 800, 1200]) {
  test(`Markdown in a ${width}px window: buttons on screen, no sideways page scroll, wide table scrolls inside itself`, async () => {
    const { page, errors } = await env.open('file=wide-table.md', { width, height: 800 });
    try {
      await page.waitForSelector('#markdown-container table');
      await page.waitForFunction(() => document.querySelectorAll('#toolbar-actions .tb-btn:not(.hidden)').length >= 3);
      const state = await page.evaluate(() => {
        const visible = [...document.querySelectorAll('#toolbar-actions .tb-btn')].filter((b) => b.offsetParent !== null);
        const off = visible.filter((b) => { const r = b.getBoundingClientRect(); return r.left < -1 || r.right > window.innerWidth + 1; }).map((b) => b.id);
        const table = document.querySelector('#markdown-container table');
        const box = table.getBoundingClientRect();
        return {
          buttons: visible.length,
          off,
          pageScroll: document.documentElement.scrollWidth - window.innerWidth,
          wide: table.scrollWidth > table.clientWidth + 1,
          marked: table.classList.contains('uv-table-wide'),
          tableHeight: box.height,
          viewport: window.innerHeight,
          tableRight: box.right,
        };
      });
      assert.ok(state.buttons >= 3, 'the header shows its buttons');
      assert.deepEqual(state.off, [], 'no header button is off the screen');
      assert.ok(state.pageScroll <= 1, `the page scrolls sideways by ${state.pageScroll}px`);
      assert.ok(state.tableRight <= width + 1, `the table ends at ${state.tableRight}px in a ${width}px window`);
      if (state.wide) {
        assert.ok(state.marked, 'a wide table is marked');
        assert.ok(state.tableHeight <= state.viewport * 0.8, `the wide table is ${state.tableHeight}px tall in a ${state.viewport}px window`);
      }
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });
}
