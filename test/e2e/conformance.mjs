// Conformance runner: every registered extension x valid / empty / truncated / corrupt / hostile fixture, opened in the viewer page.
// Optional UV_SHARD=i/n runs every nth extension. Usage: UV_SAMPLES=<conformance folder> UV_OUT=<results.json> [UV_FAMILIES=a,b] [UV_EXTS=x,y] [UV_FIXTURES=valid,hostile] [UV_WORKERS=2] node test/e2e/conformance.mjs
// Results are written even when cases fail; the exit code is 1 when any case fails.
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { start, root } from './helpers.mjs';
import { THEMES } from './themes.mjs';
import { ALLOWED } from './conformanceAllow.mjs';
import { judge } from './conformanceJudge.mjs';

const corpus = resolve(process.env.UV_SAMPLES || '');
const out = process.env.UV_OUT;
if (!process.env.UV_SAMPLES || !out) { console.error('Set UV_SAMPLES (the conformance folder) and UV_OUT (the results file).'); process.exit(2); }
const list = (name) => (process.env[name] ? new Set(process.env[name].split(',').filter(Boolean)) : null);
const onlyFamilies = list('UV_FAMILIES');
const onlyExts = list('UV_EXTS');
const onlyFixtures = list('UV_FIXTURES');
const workers = Number(process.env.UV_WORKERS || 2);
const DONE_MS = 20000;
const THEME = THEMES['Dark+'];

const manifest = JSON.parse(await readFile(join(corpus, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const textExts = new Set(pkg.contributes.customEditors.filter((e) => e.viewType === 'ultimateViewer.text')
  .flatMap((e) => e.selector.map((s) => /^\*\.(.+)$/.exec(s.filenamePattern)?.[1]).filter(Boolean)));

const shard = process.env.UV_SHARD ? process.env.UV_SHARD.split('/').map(Number) : null; // "2/3": the second of three equal parts of the extensions
const jobs = [];
for (const [index, [ext, info]] of Object.entries(manifest.extensions).entries()) {
  if ((shard && index % shard[1] !== shard[0] - 1) || (onlyFamilies && !onlyFamilies.has(info.family)) || (onlyExts && !onlyExts.has(ext))) continue;
  for (const fixture of ['valid', 'empty', 'truncated', 'corrupt', 'hostile']) {
    if (onlyFixtures && !onlyFixtures.has(fixture)) continue;
    const rel = `${ext}/${fixture}.${ext}`;
    if (!existsSync(join(corpus, rel))) continue;
    jobs.push({ ext, fixture, rel, family: info.family, source: info.source, viewer: textExts.has(ext) ? 'text' : 'preview' });
  }
}
const total = jobs.length;
const results = [];

const env = await start();

async function runCase(job) {
  const record = { ext: job.ext, fixture: job.fixture, family: job.family, source: job.source, viewer: job.viewer, ok: true, problems: [] };
  const { page } = await env.open(`file=${encodeURIComponent(job.rel).replace(/%2F/g, '/')}&themeJson=${encodeURIComponent(JSON.stringify(THEME))}`, { width: 1280, height: 800 });
  const consoleErrors = [];
  const external = [];
  const navigations = [];
  let crashed = false;
  let dialog = false;
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300)); });
  page.on('pageerror', (e) => consoleErrors.push(`uncaught: ${e.message.slice(0, 300)}`));
  page.on('crash', () => { crashed = true; });
  page.on('dialog', (d) => { dialog = true; d.dismiss().catch(() => {}); });
  page.on('popup', (p) => { navigations.push('popup'); p.close().catch(() => {}); });
  page.on('request', (r) => { const u = r.url(); if (!u.startsWith(env.base) && !/^(data|blob|about):/.test(u)) external.push(u.slice(0, 120)); });
  page.on('framenavigated', (f) => { if (f === page.mainFrame() && !f.url().startsWith(`${env.base}/harness.html`)) navigations.push(f.url().slice(0, 120)); });
  await page.route((url) => !url.href.startsWith(env.base) && !/^(data|blob|about):/.test(url.href), (route) => route.abort());
  await page.addInitScript(() => { window.alert = () => { window.__pwned = true; }; window.confirm = window.prompt = window.alert; });
  await page.reload();
  try {
    const finished = await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: DONE_MS }).then(() => true, () => false);
    await page.waitForTimeout(600);
    const state = await Promise.race([
      page.evaluate(() => {
        const visible = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
        const panes = [...document.querySelectorAll('.viewer-pane')].filter((e) => !e.classList.contains('hidden') && visible(e));
        const media = panes.some((p) => [...p.querySelectorAll('canvas,img,video,audio,svg,iframe')].some(visible));
        const text = panes.map((p) => p.innerText || '').join(' ').trim();
        const fb = document.getElementById('fallback-viewer');
        const onFallback = Boolean(fb && !fb.classList.contains('hidden') && visible(fb));
        const spinner = [...document.querySelectorAll('.spinner,.loading,[aria-busy="true"],progress:not([value])')].some(visible);
        return {
          sent: window.__sent, panes: panes.map((p) => p.id), onFallback, textLength: text.length, media, spinner,
          reason: onFallback ? (document.getElementById('fallback-message') || {}).textContent || '' : '',
          pwned: window.__pwned === true, url: window.location.href.split('?')[0],
        };
      }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('the page did not answer within 8 s')), 8000)),
    ]).catch((error) => ({ unresponsive: String(error.message) }));
    let violations = [];
    if (job.fixture === 'valid' && !state.unresponsive) {
      violations = await Promise.race([
        (async () => {
          await page.addScriptTag({ url: `${env.base}/axe.js` });
          return page.evaluate(async () => {
            const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } });
            return r.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious').map((v) => `${v.id} (${v.impact}): ${v.nodes[0] ? v.nodes[0].target.join(' ').slice(0, 80) : ''}`);
          });
        })(),
        new Promise((resolveTimeout) => setTimeout(() => resolveTimeout(['axe did not finish in 20 s']), 20000)),
      ]).catch((error) => [`axe failed: ${String(error.message).split('\n')[0]}`]);
    }
    Object.assign(record, { finished, state, consoleErrors: consoleErrors.slice(0, 5), external: external.slice(0, 5), navigations, crashed, dialog, axe: violations });
    record.problems = judge(job, record);
  } finally { await page.close().catch(() => {}); }
  const allowed = ALLOWED[`${job.ext}/${job.fixture}`];
  record.ok = record.problems.length === 0;
  if (!record.ok && allowed) { record.allowed = allowed; record.ok = true; }
  return record;
}

async function worker() {
  while (jobs.length) {
    const job = jobs.shift();
    try { results.push(await runCase(job)); } catch (error) {
      results.push({ ext: job.ext, fixture: job.fixture, family: job.family, source: job.source, viewer: job.viewer, ok: false, problems: [`runner error: ${String(error.message).split('\n')[0]}`] });
    }
    if (results.length % 25 === 0) console.log(`${results.length}/${total}`);
  }
}
await Promise.all(Array.from({ length: workers }, () => worker()));
await env.stop();
results.sort((a, b) => (a.ext + a.fixture).localeCompare(b.ext + b.fixture));
await writeFile(out, JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`${results.length} cases, ${failed.length} failed.`);
for (const r of failed.slice(0, 80)) console.log(`  ${r.ext}/${r.fixture}: ${r.problems.join('; ')}`.slice(0, 220));
process.exit(failed.length ? 1 : 0);
