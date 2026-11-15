// A Markdown table with many columns must keep every word whole: a narrow column makes the table scroll sideways
// and a wider window gives the table more room, instead of breaking words letter by letter.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { start, root } from './helpers.mjs';
import { THEMES } from './themes.mjs';

const harness = join(root, 'test', 'e2e', 'harness-csp.html');
const HEADERS = ['#', 'Alias', 'Provider / plan', 'Specs', 'Location', 'IPv4', 'Login / key', 'Domains', 'Apps & services', 'Ports', 'Est. price'];
const ROW = ['1', 'vt', 'Hetzner Cloud, CPX-class instance 116519159', '2 vCPU, 4 GB, 80 GB NVMe, 20 TB traffic', 'Nuremberg (nbg1-dc3)', '46.224.92.166', 'root, mac_main_id_ed25519',
  'violencetracker.org, www', 'Next.js political-violence-tracker + backlog-pipeline (PM2 as app), Postgres 16, nginx, certbot, daily DB backup + off-site copy', '22, 80, 443, 3000', '~EUR 5-8/mo'];
const markdown = `# Servers\n\n| ${HEADERS.join(' | ')} |\n| ${HEADERS.map(() => '---').join(' | ')} |\n| ${ROW.join(' | ')} |\n`;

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

async function open(width) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  await page.route(/\/harness-csp\.html(\?|$)/, async (route) => {
    await route.fulfill({ status: 200, contentType: 'text/html', body: await readFile(harness) });
  });
  await page.addInitScript((text) => { window.__markdown = text; }, markdown);
  const query = new URLSearchParams({ themeJson: JSON.stringify(THEMES['Dark+']) });
  await page.goto(`${env.base}/harness-csp.html?${query}`);
  await page.waitForFunction(() => window.__rendered === true, null, { timeout: 60000 });
  return page;
}

/** For each header cell, the number of lines its longest word is drawn on: more than one means the word was broken. */
const brokenWords = (page) => page.evaluate(() => {
  const broken = [];
  for (const cell of document.querySelectorAll('#markdown-container table th, #markdown-container table td')) {
    for (const word of cell.textContent.split(/[\s\-/]+/).filter(Boolean)) {
      const walker = document.createTreeWalker(cell, window.NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const at = node.data.indexOf(word);
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + word.length);
        const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
        if (lines.size > 1) broken.push(word);
        break;
      }
    }
  }
  return broken;
});

for (const width of [900, 1280, 1800]) {
  test(`an 11-column table keeps every word whole in a ${width}px window`, async () => {
    const page = await open(width);
    try {
      assert.deepEqual(await brokenWords(page), []);
    } finally {
      await page.close();
    }
  });
}

test('a wider window gives the table more room', async () => {
  const widths = [];
  for (const width of [900, 1800]) {
    const page = await open(width);
    try {
      widths.push(await page.evaluate(() => document.querySelector('#markdown-container table').getBoundingClientRect().width));
    } finally {
      await page.close();
    }
  }
  assert.ok(widths[1] > widths[0] + 200, `table widths ${widths.join(' then ')} px`);
});

test('hiding the outline gives the table the room and the choice is remembered', async () => {
  const page = await open(1400);
  try {
    const width = () => page.evaluate(() => document.querySelector('#markdown-container table').getBoundingClientRect().width);
    const before = await width();
    const toggle = page.locator('.uv-toc-collapse');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('.uv-toc nav').isVisible(), false);
    assert.ok((await width()) > before + 100, `table went from ${before} px to ${await width()} px`);
    assert.deepEqual(await brokenWords(page), []);
    await page.reload();
    await page.waitForFunction(() => window.__rendered === true, null, { timeout: 60000 });
    assert.equal(await page.locator('.uv-toc-collapse').getAttribute('aria-expanded'), 'false');
    await page.locator('.uv-toc-collapse').click();
    assert.equal(await page.locator('.uv-toc nav').isVisible(), true);
  } finally {
    await page.close();
  }
});

test('a table wider than its column scrolls and has a styled, always-drawn scrollbar', async () => {
  const page = await open(900);
  try {
    const bar = await page.evaluate(() => {
      const table = document.querySelector('#markdown-container table');
      return { scrolls: table.scrollWidth > table.clientWidth, barHeight: getComputedStyle(table, '::-webkit-scrollbar').height };
    });
    assert.ok(bar.scrolls, 'the 11-column table should be wider than a 900px window allows');
    assert.equal(bar.barHeight, '10px');
  } finally {
    await page.close();
  }
});
