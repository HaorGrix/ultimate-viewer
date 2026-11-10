// Special text views in a real browser: HTML preview (sandbox, no scripts, no network), diff, log, subtitles, HTTP files and profiles.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'uv-views-'));
const logLines = [];
for (let i = 0; i < 6000; i++) logLines.push(`2024-05-01T10:${String(Math.floor(i / 60) % 60).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}Z ${i % 1000 === 999 ? 'ERROR failure number ' + i : 'INFO tick ' + i}`);
const frame = (functionName, lineNumber = 0) => ({ functionName, url: 'file:///app/main.js', lineNumber, columnNumber: 0 });
const files = {
  'page.html': '<h1 id="heading">Hello page</h1><script>window.parent.postMessage("pwned","*")</script><img src="https://example.invalid/x.png" alt="remote"><form action="https://example.invalid"><input name="a"></form><a href="https://example.invalid">out</a><p onclick="alert(1)">text</p>',
  'change.diff': 'diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1,2 +1,2 @@\n keep\n-old\n+new\n@@ -20,1 +20,2 @@\n x\n+more\ndiff --git a/b.txt b/b.txt\n--- a/b.txt\n+++ b/b.txt\n@@ -1 +1 @@\n-b\n+c\n',
  'app.log': logLines.join('\n') + '\n',
  'movie.srt': '1\n00:00:01,000 --> 00:00:02,500\nHello\n\n2\n00:00:02,000 --> 00:00:01,000\nBroken\n\n3\n00:00:06,000 --> 00:00:07,000\nFine\n',
  'api.http': '### List\nGET https://example.com/items\nAccept: application/json\n\n### Create\nPOST {{host}}/items\nContent-Type: application/json\n\n{"a": 1}\n',
  'run.cpuprofile': JSON.stringify({ nodes: [{ id: 1, callFrame: frame('(root)'), children: [2] }, { id: 2, callFrame: frame('hotLoop', 4), children: [] }], samples: [2, 2, 2], timeDeltas: [0, 1000, 1000] }),
  'bad.cpuprofile': '{ not json',
};
for (const [name, data] of Object.entries(files)) writeFileSync(join(dir, name), data);
process.env.UV_SAMPLES = dir;

const { start } = await import('./helpers.mjs');
let env;
before(async () => { env = await start(); });
after(async () => { await env?.stop(); });

const visiblePane = (page) => page.evaluate(() => [...document.querySelectorAll('.viewer-pane')].filter((p) => !p.classList.contains('hidden')).map((p) => p.id).join('+'));
async function open(name, extra = '') {
  const { page, errors } = await env.open(`file=${encodeURIComponent(name)}${extra}`);
  return { page, errors };
}

test('HTML preview: sandboxed frame without scripts, forms, remote images or links; Source toggle shows the text', async () => {
  const { page, errors } = await open('page.html', '&csp=strict');
  await page.waitForSelector('#html-root iframe');
  assert.equal(await visiblePane(page), 'html-viewer');
  assert.equal(await page.getAttribute('#html-root iframe', 'sandbox'), '');
  const handle = await page.$('#html-root iframe');
  const inner = await handle.contentFrame();
  await inner.waitForSelector('#heading');
  assert.equal(await inner.textContent('#heading'), 'Hello page');
  const html = await inner.content();
  assert.doesNotMatch(html, /<script|<form|<input|example\.invalid|onclick/);
  assert.match(await page.textContent('#html-root .views-note'), /nothing is loaded from the network/);
  await page.click('#html-root button:has-text("Source")');
  assert.match(await page.textContent('#html-root pre.views-source'), /<h1 id="heading">/);
  assert.equal(await page.$('#html-root iframe'), null);
  assert.deepEqual(errors.filter((e) => !/example\.invalid/.test(e)), []);
  await page.close();
});

test('Diff: files, hunks and navigation', async () => {
  const { page, errors } = await open('change.diff');
  await page.waitForSelector('#diff-root .diff-file');
  assert.equal(await visiblePane(page), 'diff-viewer');
  assert.equal(await page.$$eval('#diff-root .diff-file', (b) => b.length), 2);
  assert.match(await page.textContent('#diff-root .views-bar'), /2 files, 3 added, 2 removed/);
  assert.ok((await page.$$eval('#diff-root .diff-r-add', (r) => r.length)) >= 1);
  await page.click('#diff-root button:has-text("Next hunk")');
  assert.match(await page.textContent('#diff-root .views-bar'), /Hunk 1 of 3/);
  await page.click('#diff-root button:has-text("Next hunk")');
  assert.match(await page.textContent('#diff-root .views-bar'), /Hunk 2 of 3/);
  await page.click('#diff-root .diff-file:nth-of-type(2)');
  assert.equal(await page.getAttribute('#diff-root .diff-file:nth-of-type(2)', 'aria-current'), 'true');
  assert.deepEqual(errors, []);
  await page.close();
});

test('Log: windowed list, level filter, search and next error', async () => {
  const { page, errors } = await open('app.log');
  await page.waitForSelector('#log-root .log-row');
  assert.equal(await visiblePane(page), 'log-viewer');
  assert.ok((await page.$$eval('#log-root .log-row', (r) => r.length)) < 150, 'only the visible rows are in the page');
  assert.match(await page.textContent('#log-root .views-bar'), /6000 of 6000 lines/);
  assert.match(await page.textContent('#log-root .views-foot'), /6 errors/);
  await page.click('#log-root button:has-text("Next error")');
  await page.waitForSelector('#log-root .log-current');
  assert.match(await page.textContent('#log-root .log-current'), /failure number 999/);
  await page.click('#log-root button:has-text("Info")');
  await page.waitForFunction(() => /6 of 6000 lines/.test(document.querySelector('#log-root .views-bar').textContent));
  await page.click('#log-root button:has-text("Info")');
  await page.fill('#log-root .views-search', 'tick 5998');
  await page.waitForFunction(() => /1 of 6000 lines/.test(document.querySelector('#log-root .views-bar').textContent));
  assert.deepEqual(errors, []);
  await page.close();
});

test('Subtitles: cue table and timing check', async () => {
  const { page, errors } = await open('movie.srt');
  await page.waitForSelector('#subtitle-root .sub-row');
  assert.equal(await visiblePane(page), 'subtitle-viewer');
  assert.equal(await page.$$eval('#subtitle-root .sub-row', (r) => r.length), 3);
  assert.match(await page.textContent('#subtitle-root .views-foot'), /3 cues.*1 with a timing problem/);
  await page.click('#subtitle-root button:has-text("Timing problems only")');
  await page.waitForFunction(() => document.querySelectorAll('#subtitle-root .sub-row').length === 1);
  assert.match(await page.textContent('#subtitle-root .sub-row'), /Ends before it starts/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('HTTP file: requests listed, nothing sent', async () => {
  const { page, errors } = await open('api.http');
  await page.waitForSelector('#http-root .http-card');
  assert.equal(await visiblePane(page), 'http-viewer');
  assert.deepEqual(await page.$$eval('#http-root .http-method', (m) => m.map((x) => x.textContent)), ['GET', 'POST']);
  assert.match(await page.textContent('#http-root .http-body'), /"a": 1/);
  assert.match(await page.textContent('#http-root'), /Variables used \(not filled in\): host/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('Profile: top functions table, and a plain message for a damaged file', async () => {
  const { page, errors } = await open('run.cpuprofile');
  await page.waitForSelector('#profile-root table');
  assert.equal(await visiblePane(page), 'profile-viewer');
  assert.match(await page.textContent('#profile-root tbody tr'), /hotLoop/);
  assert.deepEqual(errors, []);
  await page.close();
  const bad = await open('bad.cpuprofile');
  await bad.page.waitForSelector('#profile-root [role=alert]');
  assert.match(await bad.page.textContent('#profile-root [role=alert]'), /not valid JSON/);
  await bad.page.close();
});
