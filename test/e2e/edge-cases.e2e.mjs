// Locked and damaged files. A password-protected file asks for the password, a damaged file ends on
// the preview page with a reason, and nothing ends in a blank tab, a page error or a viewer showing nonsense.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, copyFile, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start, root } from './helpers.mjs';

let env;
let dir;
const fixtures = join(root, 'test', 'fixtures', 'edge');
const samples = join(root, 'test', 'e2e', 'samples');

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-edge-'));
  process.env.UV_SAMPLES = dir;
  for (const name of await readdir(fixtures)) if (!name.endsWith('.md')) await copyFile(join(fixtures, name), join(dir, name));
  const noise = Buffer.alloc(8192);
  for (let i = 0; i < noise.length; i++) noise[i] = (i * 131 + (i >> 5) * 7) % 256;
  await writeFile(join(dir, 'encrypted-like.sqlite'), noise);
  await writeFile(join(dir, 'real.sqlite'), Buffer.concat([Buffer.from('SQLite format 3\0'), Buffer.alloc(4080)]));
  // Truncated, garbage and zero-filled copies of the stock samples.
  for (const name of ['report.pdf', 'sales.xlsx', 'colours.xlsx', 'deck.pptx', 'project.zip', 'photo.jpg', 'picture.png']) {
    const bytes = await readFile(join(samples, name));
    const [base, ext] = [name.slice(0, name.lastIndexOf('.')), name.slice(name.lastIndexOf('.'))];
    const garbage = Buffer.alloc(bytes.length);
    for (let i = 0; i < garbage.length; i++) garbage[i] = (i * 197 + 13 + (i >> 3)) % 256;
    await writeFile(join(dir, `${base}__truncated${ext}`), bytes.subarray(0, Math.floor(bytes.length / 2)));
    await writeFile(join(dir, `${base}__garbage${ext}`), garbage);
    await writeFile(join(dir, `${base}__zeros${ext}`), Buffer.alloc(bytes.length));
  }
  env = await start();
});
after(async () => { await env?.stop(); });

const open = async (file) => {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}`);
  await page.waitForFunction(() => document.querySelector('.uv-password') || [...document.querySelectorAll('.viewer-pane')].some((p) => !p.classList.contains('hidden')), null, { timeout: 25000 });
  await page.waitForTimeout(500);
  return { page, errors };
};
const visibleText = (page) => page.evaluate(() => [...document.querySelectorAll('.viewer-pane:not(.hidden)')].map((p) => p.innerText).join(' ').replace(/\s+/g, ' '));
const panes = (page) => page.evaluate(() => [...document.querySelectorAll('.viewer-pane')].filter((p) => !p.classList.contains('hidden')).map((p) => p.id));

// ------------------------------------------------------------------ PDF passwords
test('a password-protected PDF asks for the password, as a labelled dialog with the field focused', async () => {
  const { page, errors } = await open('password-protected.pdf');
  const dialog = page.locator('.uv-pdf-password');
  assert.equal(await dialog.getAttribute('role'), 'dialog');
  assert.equal(await dialog.getAttribute('aria-modal'), 'true');
  assert.match(await page.textContent('#uv-pdf-password-title'), /password-protected/);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'uv-pdf-password-input');
  assert.equal(await page.getAttribute('#uv-pdf-password-input', 'type'), 'password');
  assert.deepEqual(errors, []);
  await page.close();
});

test('an empty password is refused politely, and a wrong one says so and asks again', async () => {
  const { page } = await open('password-protected.pdf');
  await page.click('.uv-pdf-password button[type=submit]');
  assert.match(await page.textContent('.uv-pdf-password-status'), /Enter a password/);
  await page.fill('#uv-pdf-password-input', 'not-the-password');
  await page.press('#uv-pdf-password-input', 'Enter');
  await page.waitForFunction(() => /incorrect/i.test(document.querySelector('.uv-pdf-password-status')?.textContent || ''));
  assert.equal(await page.locator('.uv-pdf-password').count(), 1, 'the dialog is still there');
  assert.equal(await page.inputValue('#uv-pdf-password-input'), '', 'the field starts empty again');
  await page.close();
});

test('the right password opens the PDF, and the password is gone from the page', async () => {
  const { page, errors } = await open('password-protected.pdf');
  await page.fill('#uv-pdf-password-input', 'secret');
  await page.press('#uv-pdf-password-input', 'Enter');
  await page.waitForSelector('#pdf-pages .textLayer', { timeout: 20000 });
  assert.equal(await page.locator('.uv-pdf-password').count(), 0);
  assert.equal((await page.content()).includes('secret'), false, 'the password is not left in the page');
  assert.deepEqual(errors, []);
  await page.close();
});

test('Escape cancels the prompt and ends on the preview page with the reason', async () => {
  const { page, errors } = await open('password-protected.pdf');
  await page.waitForSelector('.uv-pdf-password');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#fallback-viewer:not(.hidden)');
  assert.match(await visibleText(page), /password-protected and no password was entered/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('Tab stays inside the dialog', async () => {
  const { page } = await open('password-protected.pdf');
  await page.waitForFunction((sel) => document.querySelector(sel)?.contains(document.activeElement), '.uv-pdf-password');
  const order = [];
  for (let i = 0; i < 4; i++) { order.push(await page.evaluate(() => document.activeElement.tagName + ':' + (document.activeElement.textContent || document.activeElement.id))); await page.keyboard.press('Tab'); }
  assert.equal(new Set(order).size, 3, `three controls in a loop: ${order.join(' > ')}`);
  await page.close();
});

test('a PDF that only has an owner password opens without a prompt', async () => {
  const { page } = await open('owner-password-only.pdf');
  await page.waitForSelector('#pdf-pages .textLayer');
  assert.equal(await page.locator('.uv-pdf-password').count(), 0);
  await page.close();
});

test('a damaged PDF ends on the preview page with a reason and no page error', async () => {
  const { page, errors } = await open('document__truncated.pdf');
  await page.waitForSelector('#fallback-viewer:not(.hidden)');
  assert.deepEqual(await panes(page), ['fallback-viewer']);
  assert.match(await visibleText(page), /could not be opened as PDF/);
  assert.deepEqual(errors, []);
  await page.close();
});

// ------------------------------------------------------------------ other locked files
// Office, OpenDocument and zip files ask for the password (see passwords.e2e.mjs). Cancelling ends on the preview page
// with the explanation, and nothing shows an empty document.
for (const [file, app] of [['password-protected.docx', 'Word document'], ['password-protected.xlsx', 'Excel workbook'], ['password-protected.odt', 'OpenDocument file'], ['password-protected.zip', 'zip archive']]) {
  test(`${file} asks for the password, and cancelling says it is password-protected instead of showing nothing or the wrong thing`, async () => {
    const { page, errors } = await open(file);
    await page.waitForSelector('.uv-password');
    assert.equal(await page.locator('.uv-password').count(), 1, 'the password dialog is up');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#fallback-viewer:not(.hidden)');
    assert.deepEqual(await panes(page), ['fallback-viewer']);
    const text = await visibleText(page);
    assert.match(text, /password-protected and no password was entered/);
    assert.ok(text.includes(app), `names the file as ${app}: ${text.slice(0, 120)}`);
    assert.doesNotMatch(text, /no text|Legacy Office|no dedicated viewer/i);
    assert.deepEqual(errors, []);
    await page.close();
  });
}

test('an encrypted-looking database says so, and a file with a valid header is not called encrypted', async () => {
  let { page } = await open('encrypted-like.sqlite');
  assert.match(await visibleText(page), /does not start with the SQLite header.*SQLCipher/);
  await page.close();
  // A header followed by nothing is a damaged database, which the SQLite viewer refuses on its own terms.
  ({ page } = await open('real.sqlite'));
  assert.doesNotMatch(await visibleText(page), /SQLCipher/);
  await page.close();
});

// ------------------------------------------------------------------ damage matrix
const damaged = [];
for (const name of ['report.pdf', 'sales.xlsx', 'colours.xlsx', 'deck.pptx', 'project.zip', 'photo.jpg', 'picture.png']) {
  const base = name.slice(0, name.lastIndexOf('.'));
  const ext = name.slice(name.lastIndexOf('.'));
  for (const kind of ['truncated', 'garbage', 'zeros']) damaged.push(`${base}__${kind}${ext}`);
}
for (const file of damaged) {
  test(`${file}: no page error, no blank tab, and nonsense never shows as a document`, async () => {
    const { page, errors } = await open(file);
    assert.deepEqual(errors, [], 'no page error');
    const shown = await panes(page);
    assert.equal(shown.length, 1, `one pane: ${shown}`);
    const text = await visibleText(page);
    const drawn = await page.evaluate(() => [...document.querySelectorAll('.viewer-pane:not(.hidden) img, .viewer-pane:not(.hidden) canvas')].some((n) => (n.naturalWidth || n.width) > 0));
    assert.ok(text.trim().length > 0 || drawn, `something is shown: ${shown}`);
    if (/__(garbage|zeros)\./.test(file)) assert.equal(shown[0], 'fallback-viewer', `${file} is not a valid file, so it must not open in ${shown[0]}`);
    await page.close();
  });
}
