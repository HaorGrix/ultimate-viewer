// Shared by the browser tests: a static server for the webview files and a Chrome launcher.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, posix, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { renderHarness } from './harnessHtml.mjs';

export const root = join(fileURLToPath(new URL('../..', import.meta.url)));
const web = join(root, 'src', 'webview');
const e2e = join(root, 'test', 'e2e');
const types = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.css': 'text/css', '.html': 'text/html', '.pdf': 'application/pdf', '.png': 'image/png', '.svg': 'image/svg+xml', '.mp4': 'video/mp4' };

export async function start() {
  const samples = process.env.UV_SAMPLES ? resolve(process.env.UV_SAMPLES) : null;
  const server = createServer(async (req, res) => {
    const path = posix.normalize(new URL(req.url, 'http://x').pathname);
    let file;
    if (path === '/harness.html') file = join(e2e, 'harness.html');
    else if (path.startsWith('/samples/')) file = samples ? join(samples, path.slice('/samples/'.length)) : join(e2e, path);
    else if (path === '/axe.js') file = join(root, 'node_modules', 'axe-core', 'axe.min.js');
    else file = join(web, path);
    if (!file.startsWith(root) && !(samples && file.startsWith(samples + sep))) { res.writeHead(403).end(); return; }
    let content;
    try {
      content = await readFile(file);
      if (path === '/harness.html') content = renderHarness(content.toString('utf8'));
    } catch {
      res.writeHead(404).end();
      return;
    }
    const headers = { 'content-type': types[extname(file)] ?? 'application/octet-stream' };
    // ?csp=strict serves the page under a policy without 'unsafe-eval', like the real webview for a PDF.
    if (path === '/harness.html' && new URL(req.url, 'http://x').searchParams.get('csp') === 'strict') {
      headers['content-security-policy'] = "default-src 'none'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self' data: blob:";
    }
    // The editor serves a streamed file in ranges, and the video player and the video cutter both depend on that.
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    if (range && content.length > 0) {
      const start = Number(range[1]);
      // UV_TEST_RANGE_CAP makes the server answer with at most that many bytes, as the real editor sometimes does for a long range.
      const cap = Number(process.env.UV_TEST_RANGE_CAP || 0);
      let end = Math.min(content.length - 1, range[2] === '' ? content.length - 1 : Number(range[2]));
      if (cap > 0) end = Math.min(end, start + cap - 1);
      if (start > end) { res.writeHead(416, { 'content-range': `bytes */${content.length}` }).end(); return; }
      res.writeHead(206, { ...headers, 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${content.length}`, 'content-length': end - start + 1 }).end(content.subarray(start, end + 1));
      return;
    }
    res.writeHead(200, { ...headers, 'accept-ranges': 'bytes' }).end(content);
  }).listen(0);
  const base = `http://localhost:${server.address().port}`;
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  return {
    base,
    async open(query, viewport = { width: 1280, height: 760 }, deviceScaleFactor = 1) {
      const page = await browser.newPage({ viewport, deviceScaleFactor });
      // The viewer loads well over the default 250 resource timing entries; without room the later requests (fonts) are never recorded.
      await page.addInitScript(() => performance.setResourceTimingBufferSize(5000));
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy|violat/i.test(m.text())) errors.push(m.text()); });
      await page.goto(`${base}/harness.html?${query}`);
      return { page, errors };
    },
    async stop() { await browser.close(); server.close(); },
  };
}
