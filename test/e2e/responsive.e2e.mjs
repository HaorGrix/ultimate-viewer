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

test('a wide table gets a visible scrollbar pinned to the bottom of the window that moves the table', async () => {
  const { page, errors } = await env.open('file=wide-table.md', { width: 520, height: 600 });
  try {
    await page.waitForSelector('#markdown-container table.uv-table-wide');
    await page.waitForFunction(() => document.querySelector('.uv-table-rail') && !document.querySelector('.uv-table-rail').hidden);
    const boxes = () => page.evaluate(() => {
      const wrapper = document.getElementById('markdown-body-wrapper').getBoundingClientRect();
      const rail = document.querySelector('.uv-table-rail').getBoundingClientRect();
      const thumb = document.querySelector('.uv-table-thumb').getBoundingClientRect();
      const table = document.querySelector('#markdown-container table');
      return {
        wrapperBottom: Math.round(wrapper.bottom), railTop: Math.round(rail.top), railBottom: Math.round(rail.bottom), railWidth: Math.round(rail.width),
        thumbLeft: Math.round(thumb.left), thumbWidth: Math.round(thumb.width), thumbHeight: Math.round(thumb.height), railLeft: Math.round(rail.left),
        tableLeft: table.scrollLeft, reach: table.scrollWidth - table.clientWidth, tableWidth: table.clientWidth,
      };
    });
    const first = await boxes();
    assert.ok(Math.abs(first.railBottom - first.wrapperBottom) <= 1, `the bar ends at ${first.railBottom}px, the window ends at ${first.wrapperBottom}px`);
    assert.ok(first.railTop < first.wrapperBottom - 8, 'the bar is inside the window');
    assert.ok(first.thumbHeight >= 6 && first.thumbWidth >= 32, `the thumb is ${first.thumbWidth} by ${first.thumbHeight}px`);
    assert.ok(first.thumbWidth < first.railWidth, 'the thumb is shorter than its track, so the table has room to move');
    assert.ok(first.reach > 100, 'the table has sideways room to scroll');
    assert.equal(first.tableLeft, 0);

    const grabY = first.railTop + 7;
    await page.mouse.move(first.thumbLeft + first.thumbWidth / 2, grabY);
    await page.mouse.down();
    await page.mouse.move(first.thumbLeft + first.thumbWidth / 2 + 60, grabY, { steps: 6 });
    await page.mouse.up();
    const dragged = await boxes();
    const expected = 60 * dragged.reach / (dragged.railWidth - dragged.thumbWidth);
    assert.ok(Math.abs(dragged.tableLeft - expected) <= 6, `dragging the thumb 60px moved the table ${dragged.tableLeft}px, expected about ${Math.round(expected)}px`);
    assert.ok(dragged.thumbLeft > first.thumbLeft + 40, 'the thumb moved with the drag');

    await page.evaluate(() => { document.querySelector('#markdown-container table').scrollLeft = 0; });
    await page.waitForFunction(() => document.querySelector('.uv-table-thumb').getBoundingClientRect().left <= document.querySelector('.uv-table-rail').getBoundingClientRect().left + 1);

    await page.mouse.click(first.railLeft + first.railWidth - 4, grabY);
    await page.waitForFunction(() => document.querySelector('#markdown-container table').scrollLeft > 100);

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
