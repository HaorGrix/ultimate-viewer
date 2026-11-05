// Shared by the browser tests: a static server for the webview files and a Chrome launcher.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

export const root = join(fileURLToPath(new URL('../..', import.meta.url)));
const web = join(root, 'src', 'webview');
const e2e = join(root, 'test', 'e2e');
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.pdf': 'application/pdf', '.png': 'image/png', '.mp4': 'video/mp4' };

export async function start() {
  const samples = process.env.UV_SAMPLES ? resolve(process.env.UV_SAMPLES) : null;
  const server = createServer(async (req, res) => {
    const path = normalize(new URL(req.url, 'http://x').pathname);
    let file;
    if (path === '/harness.html') file = join(e2e, 'harness.html');
    else if (path.startsWith('/samples/')) file = samples ? join(samples, path.slice('/samples/'.length)) : join(e2e, path);
    else if (path === '/axe.js') file = join(root, 'node_modules', 'axe-core', 'axe.min.js');
    else file = join(web, path);
    if (!file.startsWith(root) && !(samples && file.startsWith(samples + '/'))) { res.writeHead(403).end(); return; }
    let content;
    try {
      content = await readFile(file);
    } catch {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(content);
  }).listen(0);
  const base = `http://localhost:${server.address().port}`;
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  return {
    base,
    async open(query, viewport = { width: 1280, height: 760 }) {
      const page = await browser.newPage({ viewport });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`${base}/harness.html?${query}`);
      return { page, errors };
    },
    async stop() { await browser.close(); server.close(); },
  };
}
