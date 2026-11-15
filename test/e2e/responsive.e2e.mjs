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
      if (state.wide) assert.ok(state.marked, 'a wide table is marked');
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });
}

test('a wide table gets a scrollbar pinned to the bottom of the window while its own end is off screen', async () => {
  const { page, errors } = await env.open('file=wide-table.md', { width: 520, height: 600 });
  try {
    await page.waitForSelector('#markdown-container table.uv-table-wide');
    const rail = page.locator('.uv-table-rail');
    await page.waitForFunction(() => document.querySelector('.uv-table-rail') && !document.querySelector('.uv-table-rail').hidden);
    const room = await page.evaluate(() => {
      const wrapper = document.getElementById('markdown-body-wrapper').getBoundingClientRect();
      const bar = document.querySelector('.uv-table-rail').getBoundingClientRect();
      const table = document.querySelector('#markdown-container table');
      return { barBottom: Math.round(bar.bottom), barTop: Math.round(bar.top), barHeight: Math.round(bar.height), wrapperBottom: Math.round(wrapper.bottom), reach: table.scrollWidth - table.clientWidth };
    });
    assert.ok(Math.abs(room.barBottom - room.wrapperBottom) <= 1, `the bar is at ${room.barBottom}px, the window ends at ${room.wrapperBottom}px`);
    assert.ok(room.barHeight >= 12, `the bar is ${room.barHeight}px tall`);
    assert.ok(room.barTop < room.wrapperBottom - 8, 'the bar is inside the window, not below it');
    assert.ok(room.reach > 100, 'the table has sideways room to scroll');

    await rail.evaluate((el) => { el.scrollLeft = 220; });
    await page.waitForFunction(() => document.querySelector('#markdown-container table').scrollLeft >= 200);

    await page.evaluate(() => { const table = document.querySelector('#markdown-container table'); table.scrollLeft = 0; });
    await page.waitForFunction(() => document.querySelector('.uv-table-rail').scrollLeft === 0);

    await page.evaluate(() => { const w = document.getElementById('markdown-body-wrapper'); w.scrollTop = w.scrollHeight; });
    await page.waitForFunction(() => document.querySelector('.uv-table-rail').hidden);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});

test('a wide table can be scrolled from the keyboard', async () => {
  const { page } = await env.open('file=wide-table.md', { width: 520, height: 600 });
  try {
    await page.waitForSelector('#markdown-container table.uv-table-wide');
    assert.equal(await page.locator('#markdown-container table').getAttribute('tabindex'), '0');
  } finally {
    await page.close();
  }
});
