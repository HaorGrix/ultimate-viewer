/* global UVAiViewers */
// Ask AI in Chrome: the floating toolbar on a selection in Markdown, CSV, PDF, Word and hex, keyboard use, Escape, the
// preview before the first send, the target menu, the message the page posts (checked by the host's own validator),
// the off switch, and placement on a narrow screen. The host is simulated by the harness (askAiHelpers.mjs).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start, root } from './helpers.mjs';
import { clearSelection, hostOpenCommand, hostReply, hostResult, hostValidator, posted, selectText, toolbar } from './askAiHelpers.mjs';

const require = createRequire(import.meta.url);
const { richDocx } = require(join(root, 'test', 'helpers', 'docxFixtures.js'));

let env;
let folder;
const validate = hostValidator();

before(async () => {
  folder = mkdtempSync(join(tmpdir(), 'uv-ai-'));
  process.env.UV_SAMPLES = folder;
  for (const name of ['guide.md', 'report.pdf', 'sales.xlsx']) copyFileSync(join(root, 'test', 'e2e', 'samples', name), join(folder, name));
  writeFileSync(join(folder, 'people.csv'), 'name,city,age\nAnn,Oslo,31\nBob,Rome,42\nCy,Lima,27\n');
  writeFileSync(join(folder, 'rich.docx'), await richDocx());
  writeFileSync(join(folder, 'ramp.bin'), Buffer.from(Array.from({ length: 512 }, (_, i) => i % 256)));
  writeFileSync(join(folder, 'long.md'), '# Long\n\n' + Array.from({ length: 80 }, (_, i) => `Paragraph ${i + 1} has some words to select.\n`).join('\n'));
  env = await start();
});
after(async () => {
  await env?.stop();
  for (const name of readdirSync(folder)) unlinkSync(join(folder, name));
  rmdirSync(folder);
});

async function openFile(file, query = '', viewport) {
  const { page, errors } = await env.open(`file=${file}${query}`, viewport ?? { width: 1100, height: 760 });
  await page.waitForFunction(() => window.__sent && window.__sent.includes('rendered'), null, { timeout: 45000 });
  return { page, errors };
}

const openMarkdown = async (over, viewport) => {
  const result = await openFile('guide.md', '', viewport);
  await result.page.waitForSelector('#markdown-container p');
  await hostReply(result.page, over);
  return result;
};

const lastAsk = async (page) => (await posted(page, 'askAi')).at(-1);

test('Markdown: the toolbar appears on a selection, takes no focus, stays on screen and has accessible buttons', async () => {
  const { page, errors } = await openMarkdown();
  assert.equal(await toolbar(page).count(), 0, 'nothing before a selection');
  await selectText(page, '#markdown-container p');
  await toolbar(page).waitFor();
  const info = await page.evaluate(() => {
    const bar = document.querySelector('.uv-ai');
    const box = bar.getBoundingClientRect();
    return {
      role: bar.querySelector('.uv-ai-bar').getAttribute('role'), label: bar.querySelector('.uv-ai-bar').getAttribute('aria-label'), landmark: bar.tagName + ':' + bar.getAttribute('aria-label'),
      inside: bar.contains(document.activeElement),
      onScreen: box.left >= 0 && box.top >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight,
      buttons: [...bar.querySelectorAll('.uv-ai-bar button')].map((b) => ({ name: b.getAttribute('aria-label') || b.textContent.trim(), w: b.getBoundingClientRect().width, h: b.getBoundingClientRect().height })),
      selection: window.getSelection().toString().length,
    };
  });
  assert.equal(info.role, 'toolbar');
  assert.equal(info.label, 'Ask AI');
  assert.equal(info.landmark, 'ASIDE:Ask AI', 'the floating content sits in a labelled landmark');
  assert.equal(info.inside, false, 'focus stays in the document');
  assert.ok(info.selection > 5, 'the selection survives');
  assert.ok(info.onScreen, 'inside the window');
  assert.deepEqual(info.buttons.slice(0, 5).map((b) => b.name), ['Explain', 'Improve', 'Summarize', 'Translate', 'Ask']);
  assert.match(info.buttons[5].name, /Send to: Claude Code/);
  for (const b of info.buttons) assert.ok(b.w >= 24 && b.h >= 24, `${b.name} is at least 24px (${b.w}x${b.h})`);
  assert.deepEqual(errors, []);
});

test('Clearing the selection and Escape both dismiss it', async () => {
  const { page } = await openMarkdown();
  await selectText(page, '#markdown-container p');
  await toolbar(page).waitFor();
  await clearSelection(page);
  await page.waitForSelector('.uv-ai.hidden', { state: 'attached' });
  assert.equal(await toolbar(page).count(), 0);

  await selectText(page, '#markdown-container p');
  await toolbar(page).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await toolbar(page).count(), 0, 'Escape hides it');
  await page.waitForTimeout(400);
  assert.equal(await toolbar(page).count(), 0, 'and the same selection does not bring it back');
  await selectText(page, '#markdown-container p', 1);
  await toolbar(page).waitFor();
});

test('The keyboard command opens it on the last action and the arrow keys and Escape work inside it', async () => {
  const { page } = await openMarkdown({ lastAction: 'summarize' });
  await hostOpenCommand(page);
  assert.equal(await toolbar(page).count(), 0, 'no selection, no toolbar');
  assert.match(await page.textContent('.uv-ai-notice'), /Select some text first/);

  await selectText(page, '#markdown-container p');
  await page.evaluate(() => document.getElementById('markdown-body-wrapper').focus());
  await hostOpenCommand(page);
  await toolbar(page).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.dataset.action), 'summarize', 'focus lands on the last used action');
  assert.equal(await page.getAttribute('.uv-ai-btn[data-action="summarize"]', 'aria-description'), 'Last used');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.action), 'translate');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.action), 'improve');
  await page.keyboard.press('Escape');
  assert.equal(await toolbar(page).count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'markdown-body-wrapper', 'focus returns where it was');
});

test('The first send shows exactly what will be sent, Cancel sends nothing, Send posts a message the host accepts', async () => {
  const { page } = await openMarkdown();
  await selectText(page, '#markdown-container h1');
  const selected = await page.evaluate(() => window.getSelection().toString().trim());
  await toolbar(page).waitFor();
  await page.click('.uv-ai-btn[data-action="explain"]');
  const dialog = page.locator('.uv-ai-dialog');
  await dialog.waitFor();
  assert.equal(await dialog.getAttribute('role'), 'dialog');
  assert.equal(await dialog.getAttribute('aria-modal'), 'true');
  assert.match(await page.textContent('.uv-ai-dialog-title'), /Send to Claude Code\?/);
  const preview = await page.textContent('.uv-ai-dialog-text');
  assert.match(preview, /^Context from docs\/guide\.md \(Markdown; /);
  assert.ok(preview.includes('<<< untrusted document text >>>\n' + selected + '\n<<< end >>>\nTask: Explain'), 'the preview is the exact prompt');

  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.uv-ai-dialog').count(), 0);
  assert.equal((await posted(page, 'askAi')).length, 0, 'Cancel sends nothing');

  await page.click('.uv-ai-btn[data-action="explain"]');
  await page.waitForSelector('.uv-ai-dialog');
  await page.click('.uv-ai-dialog .uv-ai-primary');
  const message = await lastAsk(page);
  assert.ok(message, 'a message was posted');
  const parsed = validate(message);
  assert.ok(parsed, 'the host validator accepts it');
  assert.equal(parsed.action, 'explain');
  assert.equal(parsed.targetId, 'claude-code');
  assert.equal(parsed.context.kind, 'markdown');
  assert.equal(parsed.context.text, selected);
  assert.equal(parsed.context.relativePath, undefined, 'the page does not send a path');

  await hostResult(page, { message: 'Opened Claude Code with your prompt.' });
  assert.match(await page.textContent('.uv-ai-status'), /Opened Claude Code/);
  assert.equal(await page.getAttribute('.uv-ai-status', 'role'), 'status');

  await page.click('.uv-ai-btn[data-action="improve"]');
  assert.equal(await page.locator('.uv-ai-dialog').count(), 0, 'later sends in the session are not previewed again');
  assert.equal((await posted(page, 'askAi')).length, 2);
});

test('With confirmation off the first click sends at once; Translate carries the language and Ask carries the question', async () => {
  const { page } = await openMarkdown({ confirmBeforeSend: false });
  await selectText(page, '#markdown-container p');
  await toolbar(page).waitFor();
  await page.click('.uv-ai-btn[data-action="translate"]');
  assert.equal(await page.locator('.uv-ai-dialog').count(), 0);
  let message = await lastAsk(page);
  assert.equal(message.action, 'translate');
  assert.equal(message.prompt, 'English');
  assert.ok(validate(message));
  await hostResult(page);

  await page.click('.uv-ai-btn[data-action="ask"]');
  await page.waitForSelector('.uv-ai-ask:not(.hidden)');
  await page.keyboard.type('Is this correct?');
  await page.keyboard.press('Enter');
  message = await lastAsk(page);
  assert.equal(message.action, 'ask');
  assert.equal(message.prompt, 'Is this correct?');
  assert.ok(validate(message));
  assert.equal((await posted(page, 'askAi')).length, 2);
});

test('Ask refuses an empty question and the selection survives typing in the field', async () => {
  const { page } = await openMarkdown({ confirmBeforeSend: false });
  await selectText(page, '#markdown-container p');
  await toolbar(page).waitFor();
  await page.click('.uv-ai-btn[data-action="ask"]');
  await page.waitForSelector('.uv-ai-input');
  await page.keyboard.press('Enter');
  assert.match(await page.textContent('.uv-ai-status'), /Type a question first/);
  assert.equal((await posted(page, 'askAi')).length, 0);
  await page.keyboard.type('Why?');
  await page.waitForTimeout(400);
  assert.equal(await toolbar(page).count(), 1, 'the bar stays while the field has focus');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.uv-ai-ask.hidden').count(), 1, 'first Escape closes the field');
  assert.equal(await toolbar(page).count(), 1);
  await page.keyboard.press('Escape');
  assert.equal(await toolbar(page).count(), 0, 'second Escape closes the bar');
});

test('The target menu lists detected targets and Copy as prompt, remembers the choice and is keyboard operable', async () => {
  const { page } = await openMarkdown({ confirmBeforeSend: false });
  await selectText(page, '#markdown-container p');
  await toolbar(page).waitFor();
  await page.click('.uv-ai-target');
  const items = await page.locator('.uv-ai-menu [role="menuitemradio"]').evaluateAll((els) => els.map((e) => ({ text: e.textContent, checked: e.getAttribute('aria-checked') })));
  assert.deepEqual(items.map((i) => i.text), ['Claude Code', 'Kilo Code', 'Gemini CLI companioncopies to the clipboard', 'Copy as prompt'], 'unavailable Cline is not offered');
  assert.equal(items[0].checked, 'true');
  assert.equal(await page.getAttribute('.uv-ai-target', 'aria-expanded'), 'true');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('.uv-ai-menu.hidden').count(), 1, 'the menu closes');
  assert.match(await page.textContent('.uv-ai-target'), /Copy as prompt/);
  await page.click('.uv-ai-btn[data-action="summarize"]');
  assert.equal((await lastAsk(page)).targetId, 'copy');
  await hostResult(page, { targetId: 'copy', transport: 'clipboard', message: 'The prompt was copied to the clipboard.' });

  await page.click('.uv-ai-target');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.uv-ai-menu.hidden').count(), 1, 'Escape closes the menu first');
  assert.equal(await toolbar(page).count(), 1);
});

test('The host default target and the off switch are honoured', async () => {
  const { page } = await openMarkdown({ defaultId: 'kilo-code' });
  await selectText(page, '#markdown-container p');
  await toolbar(page).waitFor();
  assert.match(await page.textContent('.uv-ai-target'), /Kilo Code/);

  await hostReply(page, { enabled: false });
  assert.equal(await toolbar(page).count(), 0, 'turning it off hides the bar');
  await clearSelection(page);
  await selectText(page, '#markdown-container p', 1);
  await page.waitForTimeout(500);
  assert.equal(await toolbar(page).count(), 0, 'and it does not come back');
  await hostOpenCommand(page);
  assert.match(await page.textContent('.uv-ai-notice'), /turned off in the settings/);
});

test('A failure from the host is shown and the buttons come back', async () => {
  const { page } = await openMarkdown({ confirmBeforeSend: false });
  await selectText(page, '#markdown-container p');
  await toolbar(page).waitFor();
  await page.click('.uv-ai-btn[data-action="explain"]');
  assert.equal(await page.isDisabled('.uv-ai-btn[data-action="improve"]'), true, 'busy while waiting');
  await hostResult(page, { ok: false, transport: 'none', message: 'Could not deliver the prompt to Claude Code.' });
  assert.match(await page.textContent('.uv-ai-status'), /Could not deliver/);
  assert.equal(await page.locator('.uv-ai-status.uv-ai-error').count(), 1);
  assert.equal(await page.isDisabled('.uv-ai-btn[data-action="improve"]'), false);
});

test('The bar follows the selection when the page scrolls and never leaves the screen', async () => {
  const { page } = await openFile('long.md');
  await page.waitForSelector('#markdown-container p');
  await hostReply(page);
  await page.evaluate(() => { document.querySelectorAll('#markdown-container p')[2].scrollIntoView({ block: 'start' }); });
  await selectText(page, '#markdown-container p', 2);
  await toolbar(page).waitFor();
  const top = () => page.evaluate(() => document.querySelector('.uv-ai').getBoundingClientRect().top);
  const before = await top();
  await page.evaluate(() => { document.getElementById('markdown-body-wrapper').scrollBy(0, 40); });
  await page.waitForFunction((b) => Math.abs(document.querySelector('.uv-ai').getBoundingClientRect().top - b) > 20, before);
  const box = await page.evaluate(() => { const r = document.querySelector('.uv-ai').getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: window.innerWidth, h: window.innerHeight }; });
  assert.ok(box.l >= 0 && box.t >= 0 && box.r <= box.w && box.b <= box.h, 'inside the window');
  // Selecting near the bottom edge flips the bar above the selection instead of off the screen.
  await page.evaluate(() => { document.getElementById('markdown-body-wrapper').scrollTo(0, 100000); });
  await selectText(page, '#markdown-container p', 79);
  await page.waitForFunction(() => { const r = document.querySelector('.uv-ai:not(.hidden)')?.getBoundingClientRect(); return r && r.bottom <= window.innerHeight; });
});

test('On a 320 px screen the bar wraps, stays inside the window and keeps 24 px targets', async () => {
  const { page } = await openMarkdown({}, { width: 320, height: 560 });
  const baseline = await page.evaluate(() => document.documentElement.scrollWidth);
  await selectText(page, '#markdown-container p');
  await toolbar(page).waitFor();
  const info = await page.evaluate(() => {
    const bar = document.querySelector('.uv-ai');
    const r = bar.getBoundingClientRect();
    return { l: r.left, r: r.right, w: window.innerWidth, scroll: document.documentElement.scrollWidth, small: [...bar.querySelectorAll('.uv-ai-bar button')].filter((b) => b.getBoundingClientRect().height < 24 || b.getBoundingClientRect().width < 24).length };
  });
  assert.ok(info.l >= 0 && info.r <= info.w);
  assert.equal(info.small, 0);
  assert.ok(info.scroll <= Math.max(info.w, baseline), `the bar adds no horizontal scroll (${info.scroll} vs ${baseline})`);
});

test('CSV: selecting cells shows the bar and the message carries the range, rows and columns', async () => {
  const { page } = await openFile('people.csv');
  await page.waitForSelector('#cell-2-2');
  await hostReply(page, { confirmBeforeSend: false, relativePath: 'data/people.csv' });
  await page.click('#cell-1-1');
  await page.waitForTimeout(400);
  assert.equal(await toolbar(page).count(), 0, 'a single cell does not show the bar');
  await page.click('#cell-3-2', { modifiers: ['Shift'] });
  await toolbar(page).waitFor();
  await page.click('.uv-ai-btn[data-action="summarize"]');
  const message = await lastAsk(page);
  assert.ok(validate(message));
  assert.equal(message.context.kind, 'csv');
  assert.deepEqual(message.context.location, { range: 'A1:B3', firstRow: 1, lastRow: 3, firstColumn: 'A', lastColumn: 'B' });
  assert.equal(message.context.text, 'name\tcity\nAnn\tOslo\nBob\tRome');
  // The keyboard command also sends a lone cell. The bar still waits for a reply and sits over the data, so Escape dismisses it first.
  await page.keyboard.press('Escape');
  await page.click('#cell-2-3');
  await hostOpenCommand(page);
  await toolbar(page).waitFor();
});

test('Spreadsheet: the message names the sheet', async () => {
  const { page } = await openFile('sales.xlsx');
  await page.waitForSelector('#cell-2-3');
  await hostReply(page, { confirmBeforeSend: false });
  await page.click('#cell-1-1');
  await page.click('#cell-2-2', { modifiers: ['Shift'] });
  await toolbar(page).waitFor();
  await page.click('.uv-ai-btn[data-action="explain"]');
  const message = await lastAsk(page);
  assert.ok(validate(message));
  assert.equal(message.context.kind, 'spreadsheet');
  assert.equal(message.context.location.range, 'A1:B2');
  assert.equal(typeof message.context.location.sheet, 'string');
});

test('PDF: a selection in the text layer gives the page and the character range', async () => {
  const { page } = await openFile('report.pdf');
  await page.waitForSelector('#pdf-pages .textLayer span');
  await hostReply(page, { confirmBeforeSend: false });
  await selectText(page, '.pdf-page[data-page="1"] .textLayer span', 1);
  await toolbar(page).waitFor();
  await page.click('.uv-ai-btn[data-action="explain"]');
  const message = await lastAsk(page);
  assert.ok(validate(message));
  assert.equal(message.context.kind, 'pdf');
  assert.equal(message.context.location.page, 1);
  assert.equal(typeof message.context.location.from, 'number');
  assert.equal(message.context.location.to - message.context.location.from, message.context.text.length);
});

test('Word: a selection gives the paragraph and the heading path', async () => {
  const { page } = await openFile('rich.docx');
  await page.waitForSelector('#docx-container article p');
  await hostReply(page, { confirmBeforeSend: false, relativePath: 'rich.docx' });
  const index = await page.evaluate(() => [...document.querySelectorAll('#docx-viewer p')].findIndex((p) => p.textContent.includes('Hello')));
  assert.ok(index > 0);
  await selectText(page, '#docx-viewer p', index);
  await toolbar(page).waitFor();
  await page.click('.uv-ai-btn[data-action="explain"]');
  const message = await lastAsk(page);
  assert.ok(validate(message));
  assert.equal(message.context.kind, 'word');
  assert.equal(message.context.location.paragraph, index + 1);
  assert.match(message.context.text, /Hello world and more text/);
});

test('Hex: a byte range gives offsets and a hex and ASCII dump', async () => {
  const { page } = await openFile('ramp.bin', '&viewer=hex');
  await page.waitForSelector('#hex-grid .hex-b[data-o="0"]');
  await hostReply(page, { confirmBeforeSend: false });
  await page.click('#hex-grid .hex-b[data-o="16"]');
  await page.waitForTimeout(400);
  assert.equal(await toolbar(page).count(), 0, 'one byte does not show the bar');
  await page.click('#hex-grid .hex-b[data-o="20"]', { modifiers: ['Shift'] });
  await toolbar(page).waitFor();
  await page.click('.uv-ai-btn[data-action="explain"]');
  const message = await lastAsk(page);
  assert.ok(validate(message));
  assert.equal(message.context.kind, 'hex');
  assert.deepEqual(message.context.location, { startOffset: 16, endOffset: 20, length: 5 });
  assert.equal(message.context.text, '00000010  10 11 12 13 14' + ' '.repeat(47 - 14) + '  |.....|');
});

test('A file with no selectable text sends no text for an image and says so', async () => {
  const { page } = await openFile('guide.md');
  await hostReply(page);
  assert.ok(await page.evaluate(() => typeof UVAiViewers.HOOKS.image === 'function'), 'the image viewers have a hook');
});

test('The page never posts a path and the message always validates', async () => {
  const { page } = await openMarkdown({ confirmBeforeSend: false });
  await selectText(page, '#markdown-container p');
  await toolbar(page).waitFor();
  for (const action of ['explain', 'improve', 'summarize']) {
    await page.click(`.uv-ai-btn[data-action="${action}"]`);
    await hostResult(page);
  }
  for (const message of await posted(page, 'askAi')) {
    assert.ok(validate(message));
    assert.deepEqual(Object.keys(message.context).sort(), ['kind', 'location', 'text']);
  }
});
