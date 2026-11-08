// Opens every file in a sample folder and reports which pane showed it. Fails on an error page, a
// "Failed to load" message, a page error, a script dialog (hostile samples must not run code) or a crash.
// Usage: UV_SAMPLES=<folder> node test/e2e/smoke-samples.mjs
import { readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import process from 'node:process';
import { start } from './helpers.mjs';

if (!process.env.UV_SAMPLES) {
  console.error('Set UV_SAMPLES to the sample folder.');
  process.exit(2);
}
const folder = resolve(process.env.UV_SAMPLES);
const files = (await readdir(folder)).filter((f) => !f.startsWith('.')).sort();
const env = await start();
const rows = [];
let failures = 0;

for (const file of files) {
  const started = Date.now();
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}`);
  let dialog = false;
  page.on('dialog', async (d) => { dialog = true; await d.dismiss(); });
  let pane = 'none';
  let problem = '';
  let detail = '';
  try {
    await page.waitForFunction(
      () => [...document.querySelectorAll('.viewer-pane')].some((p) => !p.classList.contains('hidden')),
      null,
      { timeout: 25000 },
    );
    await page.waitForTimeout(400);
    pane = await page.evaluate(() => [...document.querySelectorAll('.viewer-pane')].filter((p) => !p.classList.contains('hidden')).map((p) => p.id).join('+'));
    const text = await page.evaluate(() => document.body.innerText);
    detail = await page.evaluate(() => {
      const note = document.querySelector('#fallback-message, #zip-notice, #error-message, .zip-notice, #zip-status');
      return note && note.innerText ? note.innerText.replace(/\s+/g, ' ').trim().slice(0, 110) : '';
    });
    if (pane.includes('error-pane')) problem = 'error pane: ' + text.slice(0, 80).replace(/\s+/g, ' ');
    else if (/failed to load/i.test(text)) problem = 'says "Failed to load"';
  } catch (error) {
    problem = String(error.message).split('\n')[0];
  }
  if (!problem && errors.length) problem = 'page error: ' + errors[0].slice(0, 80);
  if (!problem && dialog) problem = 'a script dialog opened (hostile content ran)';
  if (problem) failures += 1;
  rows.push(`${problem ? 'FAIL' : 'ok  '} ${file.padEnd(28)} ${pane.padEnd(24)} ${String(Date.now() - started).padStart(5)} ms ${problem || detail}`);
  await page.close().catch(() => {});
}

await env.stop();
console.log(rows.join('\n'));
console.log(`\n${files.length - failures} of ${files.length} opened cleanly.`);
process.exit(failures ? 1 : 0);
