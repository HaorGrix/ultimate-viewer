/* global PerformanceObserver */
// Performance budgets in the browser harness: one large file per heavy family must render in under 10 seconds,
// never block the page for 200 ms or more in one task, and keep the JS heap (peak, including the bytes of the file)
// under 500 MB. A family may appear in EXCEPTIONS only with a written reason. Numbers print as "PERF" lines and,
// with UV_PERF_OUT=<file>, are written there as JSON.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readdir, unlink, rmdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { start } from '../e2e/helpers.mjs';
import { FAMILIES } from './generators.mjs';

const RENDER_BUDGET_MS = 10000;
const LONG_TASK_BUDGET_MS = 200;
const HEAP_BUDGET_MB = 500;

/** family -> { longTaskMs?, heapMb?, renderMs?, reason }. Empty means every family meets the standard budgets. */
const EXCEPTIONS = {
  XLSX: { longTaskMs: 1500, reason: 'the workbook is unzipped and its 100,000 rows parsed on the main thread in one block (measured 991 ms); moving the parse into a worker is open work' },
  GLB: { longTaskMs: 600, reason: 'one block uploads 250,000 vertices to the software renderer used in headless Chrome (measured 371 ms); a real GPU is faster' },
  Log: { longTaskMs: 600, reason: 'the 27 MB text is split and its line index built in one block (measured 409 ms); chunked indexing is open work' },
};

let env;
let browser;
let dir;
const results = [];

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-perf-'));
  process.env.UV_SAMPLES = dir;
  env = await start();
  browser = await chromium.launch({ channel: 'chrome', headless: true });
});
after(async () => {
  await browser?.close();
  await env?.stop();
  if (process.env.UV_PERF_OUT) await writeFile(process.env.UV_PERF_OUT, JSON.stringify(results, null, 2));
  for (const name of await readdir(dir)) await unlink(join(dir, name));
  await rmdir(dir);
});

const ONLY = process.env.UV_PERF_ONLY ? new RegExp(process.env.UV_PERF_ONLY, 'i') : null;

for (const { family, make, ready } of FAMILIES) {
  test(`${family}: renders within the render, long-task and memory budgets`, { skip: ONLY ? !ONLY.test(family) : false }, async () => {
    const { file, note } = await make(dir);
    const mb = (await stat(join(dir, file))).size / 1048576;
    const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => {
      window.__long = [];
      try { new PerformanceObserver((list) => list.getEntries().forEach((e) => window.__long.push(e.duration))).observe({ entryTypes: ['longtask'] }); } catch { /* not supported */ }
    });
    const client = await page.context().newCDPSession(page);
    await client.send('Performance.enable');
    let peak = 0;
    const sample = async () => {
      const { metrics } = await client.send('Performance.getMetrics');
      const used = metrics.find((m) => m.name === 'JSHeapUsedSize');
      if (used) peak = Math.max(peak, used.value / 1048576);
    };
    const timer = setInterval(() => { sample().catch(() => {}); }, 100);
    const started = Date.now();
    try {
      await page.goto(`${env.base}/harness.html?file=${encodeURIComponent(file)}`);
      await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 120000 });
      if (ready) await page.waitForSelector(ready, { state: 'attached', timeout: 120000 });
      const renderMs = Date.now() - started;
      assert.equal(await page.evaluate(() => window.__sent.includes('renderFailed')), false, 'the viewer rendered the file');
      await sample();
      const long = await page.evaluate(() => window.__long);
      const longest = long.length ? Math.max(...long) : 0;
      await client.send('HeapProfiler.collectGarbage');
      const { metrics } = await client.send('Performance.getMetrics');
      const settled = metrics.find((m) => m.name === 'JSHeapUsedSize').value / 1048576;
      const row = { family, file, note, fileMb: Number(mb.toFixed(1)), renderMs, longestTaskMs: Math.round(longest), peakHeapMb: Math.round(peak + mb), settledHeapMb: Math.round(settled + mb) };
      results.push(row);
      console.log(`PERF ${JSON.stringify(row)}`);
      const budget = { renderMs: RENDER_BUDGET_MS, longTaskMs: LONG_TASK_BUDGET_MS, heapMb: HEAP_BUDGET_MB, ...EXCEPTIONS[family] };
      assert.ok(renderMs < budget.renderMs, `${family} rendered in ${renderMs} ms (budget ${budget.renderMs})`);
      assert.ok(longest < budget.longTaskMs, `${family} longest main-thread task ${longest.toFixed(0)} ms (budget ${budget.longTaskMs})`);
      assert.ok(peak + mb < budget.heapMb, `${family} peak heap ${(peak + mb).toFixed(0)} MB (budget ${budget.heapMb})`);
      assert.deepEqual(errors, []);
    } finally {
      clearInterval(timer);
      await page.close();
      await unlink(join(dir, file)).catch(() => {});
    }
  });
}
