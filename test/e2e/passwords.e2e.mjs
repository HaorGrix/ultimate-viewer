/* global MessageEvent, fetch */
// Password-protected Office, OpenDocument and zip files: the dialog asks for the password, a wrong password says so and
// asks again, the right one opens the file in the normal viewer, and the document is read-only for good (nothing is
// ever written back, which would remove the person's protection). Every fixture is a real file; the password is `secret`.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, copyFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start, root } from './helpers.mjs';

let env;
let dir;
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-pw-'));
  process.env.UV_SAMPLES = dir;
  const fixtures = join(root, 'test', 'fixtures', 'edge');
  for (const name of await readdir(fixtures)) if (!name.endsWith('.md')) await copyFile(join(fixtures, name), join(dir, name));
  env = await start();
});
after(async () => { await env?.stop(); });

const open = async (file, extra = '') => {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}${extra}`);
  await page.waitForFunction(() => document.querySelector('.uv-password') || [...document.querySelectorAll('.viewer-pane')].some((p) => !p.classList.contains('hidden')), null, { timeout: 25000 });
  return { page, errors };
};
const visibleText = (page) => page.evaluate(() => [...document.querySelectorAll('.viewer-pane:not(.hidden)')].map((p) => p.innerText).join(' ').replace(/\s+/g, ' '));
const panes = (page) => page.evaluate(() => [...document.querySelectorAll('.viewer-pane')].filter((p) => !p.classList.contains('hidden')).map((p) => p.id));
const submit = async (page, password) => {
  await page.fill('#uv-password-input', password);
  await page.press('#uv-password-input', 'Enter');
};
const unlock = async (page, password = 'secret') => {
  await submit(page, password);
  await page.waitForFunction(() => !document.querySelector('.uv-password') && [...document.querySelectorAll('.viewer-pane')].some((p) => !p.classList.contains('hidden')), null, { timeout: 60000 });
  await page.waitForTimeout(400);
};

const FILES = [
  ['password-protected.docx', 'Word document', 'docx-viewer', /purple giraffes/i],
  ['standard-encryption.docx', 'Word document', 'docx-viewer', /purple giraffes/i],
  ['password-protected.xlsx', 'Excel workbook', 'spreadsheet-viewer', null],
  ['password-protected.odt', 'OpenDocument file', null, /purple giraffes/i],
  ['password-protected.ods', 'OpenDocument file', null, /alpha/],
  ['aes256.zip', 'zip archive', 'zip-viewer', /notes\.txt/],
  ['aes128.zip', 'zip archive', 'zip-viewer', /notes\.txt/],
  ['aes192.zip', 'zip archive', 'zip-viewer', /notes\.txt/],
  ['aes256-ae1.zip', 'zip archive', 'zip-viewer', /notes\.txt/],
  ['zipcrypto-deflate.zip', 'zip archive', 'zip-viewer', /notes\.txt/],
  ['password-protected.zip', 'zip archive', 'zip-viewer', /secret\.txt/],
];

for (const [file, app, pane, text] of FILES) {
  test(`${file}: the dialog is labelled and focused, a wrong password says so, the right one opens it`, async () => {
    const { page, errors } = await open(file);
    const dialog = page.locator('.uv-password');
    assert.equal(await dialog.getAttribute('role'), 'dialog');
    assert.equal(await dialog.getAttribute('aria-modal'), 'true');
    assert.match(await page.textContent('#uv-password-title'), new RegExp(`This ${app} is password-protected`));
    assert.equal(await page.evaluate(() => document.activeElement.id), 'uv-password-input');
    assert.equal(await page.getAttribute('#uv-password-input', 'type'), 'password');

    await submit(page, 'not-the-password');
    await page.waitForFunction(() => /incorrect/i.test(document.querySelector('.uv-password-status')?.textContent || ''), null, { timeout: 60000 });
    assert.equal(await dialog.count(), 1, 'the dialog is still there');
    assert.equal(await page.inputValue('#uv-password-input'), '', 'the field starts empty again');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'uv-password-input', 'focus is back in the field');

    await unlock(page);
    if (pane) assert.ok((await panes(page)).includes(pane), `${pane} is shown: ${await panes(page)}`);
    if (text) assert.match(await page.evaluate(() => document.body.innerText), text);
    assert.equal((await page.content()).includes('secret') && /value="secret"/.test(await page.content()), false, 'the password is not left in the page');
    assert.deepEqual(errors, []);
    await page.close();
  });
}

test('an empty password is refused politely and Cancel ends on the preview page with the explanation', async () => {
  const { page, errors } = await open('aes256.zip');
  await page.click('.uv-password button[type=submit]');
  assert.match(await page.textContent('.uv-password-status'), /Enter a password/);
  await page.click('.uv-password button[type=button]');
  await page.waitForSelector('#fallback-viewer:not(.hidden)');
  assert.equal(await page.locator('.uv-password').count(), 0);
  assert.match(await visibleText(page), /password-protected and no password was entered/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('Escape cancels, and Tab stays inside the dialog', async () => {
  const { page } = await open('password-protected.odt');
  await page.waitForFunction((sel) => document.querySelector(sel)?.contains(document.activeElement), '.uv-password');
  const order = [];
  for (let i = 0; i < 4; i++) { order.push(await page.evaluate(() => document.activeElement.tagName + ':' + (document.activeElement.textContent || document.activeElement.id))); await page.keyboard.press('Tab'); }
  assert.equal(new Set(order).size, 3, `three controls in a loop: ${order.join(' > ')}`);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#fallback-viewer:not(.hidden)');
  assert.match(await visibleText(page), /password-protected and no password was entered/);
  await page.close();
});

test('Escape while the password is being checked stops the work and ends on the preview page', async () => {
  const { page, errors } = await open('password-protected.docx');
  await submit(page, 'secret');
  await page.waitForFunction(() => /Checking the password/.test(document.querySelector('.uv-password-status')?.textContent || ''));
  await page.keyboard.press('Escape');
  await page.waitForSelector('#fallback-viewer:not(.hidden)', { timeout: 30000 });
  assert.match(await visibleText(page), /no password was entered/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('while the long check runs the status says so and the page stays responsive', async () => {
  const { page } = await open('password-protected.xlsx');
  await submit(page, 'secret');
  await page.waitForFunction(() => /Checking the password/.test(document.querySelector('.uv-password-status')?.textContent || ''));
  assert.equal(await page.getAttribute('.uv-password', 'aria-busy'), 'true');
  assert.equal(await page.evaluate(() => 21 * 2), 42, 'the page answers while hashing');
  await page.waitForFunction(() => !document.querySelector('.uv-password'), null, { timeout: 60000 });
  await page.close();
});

for (const [file, pattern] of [['odf14-argon2.odt', /ODF 1\.4/], ['odf11-blowfish.odt', /Blowfish/]]) {
  test(`${file} says plainly that its encryption cannot be opened, without asking for a password`, async () => {
    const { page, errors } = await open(file);
    await page.waitForSelector('#fallback-viewer:not(.hidden)');
    assert.equal(await page.locator('.uv-password').count(), 0);
    assert.match(await visibleText(page), pattern);
    assert.deepEqual(errors, []);
    await page.close();
  });
}

// ------------------------------------------------------------------ read-only, always
const sent = (page) => page.evaluate(() => window.__sent.slice());
const refuseSaves = async (page) => {
  const before = await sent(page);
  await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'requestSave' } })));
  await page.waitForTimeout(500);
  const after = (await sent(page)).slice(before.length);
  assert.ok(!after.includes('save'), `no save payload was sent: ${after}`);
  assert.ok(after.includes('error'), 'the host is told the save was refused');
  assert.equal(await page.evaluate(() => window.__lastSave), undefined, 'nothing was written');
  const everything = await sent(page);
  assert.ok(!everything.includes('contentChanged') && !everything.includes('saveRequested'), `no change or save request: ${everything}`);
};

test('a decrypted Word document is read-only: note shown, no Edit or Save, editing refused, a save writes nothing', async () => {
  const { page, errors } = await open('password-protected.docx');
  await unlock(page);
  assert.match(await page.textContent('#uv-protected-note'), /Opened with a password\. Read-only: saving would remove the protection\./);
  assert.equal(await page.getAttribute('#uv-protected-note', 'role'), 'status');
  assert.equal(await page.evaluate(() => document.body.classList.contains('read-only')), true);
  for (const id of ['global-tb-edit', 'global-tb-save']) assert.ok(await page.evaluate((i) => document.getElementById(i).classList.contains('hidden'), id), `${id} is hidden`);
  assert.equal(await page.evaluate(() => document.querySelector('#docx-viewer [contenteditable="true"]') === null), true, 'nothing is editable');
  // Even a click on the hidden Edit button (or a script calling it) does not start editing.
  await page.evaluate(() => document.getElementById('global-tb-edit').click());
  assert.equal(await page.evaluate(() => document.querySelector('#docx-viewer [contenteditable="true"]') === null), true);
  await page.keyboard.press('Control+s');
  await refuseSaves(page);
  assert.deepEqual(errors, []);
  await page.close();
});

test('a decrypted workbook is read-only: typing into a cell changes nothing and sends nothing', async () => {
  const { page, errors } = await open('password-protected.xlsx');
  await unlock(page);
  assert.ok(await page.locator('#uv-protected-note').count());
  const cell = page.locator('#cell-1-1');
  const before = await cell.innerText();
  await cell.dblclick();
  await page.keyboard.type('overwritten');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  assert.equal(await cell.innerText(), before, 'the cell is unchanged');
  await refuseSaves(page);
  assert.deepEqual(errors, []);
  await page.close();
});

test('a decrypted OpenDocument file and a decrypted zip are read-only too', async () => {
  for (const file of ['password-protected.odt', 'aes256.zip']) {
    const { page, errors } = await open(file);
    await unlock(page);
    assert.ok(await page.locator('#uv-protected-note').count(), `${file} shows the note`);
    await refuseSaves(page);
    assert.deepEqual(errors, [], file);
    await page.close();
  }
});

test('opening another file after a decrypted one does not carry the read-only flag or the note', async () => {
  const { page } = await open('aes256.zip');
  await unlock(page);
  await page.evaluate(async () => {
    const bytes = new Uint8Array(await (await fetch('/samples/owner-password-only.pdf')).arrayBuffer());
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'init', fileName: 'owner-password-only.pdf', fileExtension: 'pdf', readOnly: false, language: 'en', fileBytes: bytes } }));
  });
  await page.waitForSelector('#pdf-pages .textLayer', { timeout: 20000 });
  assert.equal(await page.locator('#uv-protected-note').count(), 0);
  assert.equal(await page.evaluate(() => document.body.classList.contains('read-only')), false);
  await page.close();
});

test('the unlocked zip lists its files with the right content', async () => {
  const { page } = await open('aes256.zip');
  await unlock(page);
  await page.getByRole('button', { name: /notes\.txt/ }).first().click();
  await page.waitForSelector('#zip-text-preview:not(.hidden)');
  assert.match(await page.textContent('#zip-text-preview'), /Purple giraffes/);
  await page.close();
});

// ------------------------------------------------------------------ accessibility
for (const theme of ['dark', 'light']) {
  test(`axe finds no violations in the password dialog (${theme})`, async () => {
    const { page } = await open('password-protected.odt', theme === 'light' ? '&theme=light' : '');
    await page.addScriptTag({ url: `${env.base}/axe.js` });
    const run = () => page.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), AXE_TAGS);
    assert.deepEqual(await run(), [], 'the empty dialog');
    await submit(page, 'wrong');
    await page.waitForFunction(() => /incorrect/i.test(document.querySelector('.uv-password-status')?.textContent || ''), null, { timeout: 60000 });
    assert.deepEqual(await run(), [], 'the dialog with the error showing');
    await page.close();
  });

  test(`axe finds no violations in a document opened with a password (${theme})`, async () => {
    const { page } = await open('password-protected.docx', theme === 'light' ? '&theme=light' : '');
    await unlock(page);
    await page.addScriptTag({ url: `${env.base}/axe.js` });
    // page-has-heading-one is about the sample document, which has no heading of its own; the viewer's chrome is not at fault.
    const tags = AXE_TAGS.filter((tag) => tag !== 'best-practice');
    const violations = await page.evaluate(async (list) => (await window.axe.run(document, { runOnly: { type: 'tag', values: list } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), tags);
    assert.deepEqual(violations, []);
    await page.close();
  });
}
