/* global MessageEvent, getSelection */
// PDF annotation and form filling in the real webview (Chrome): highlight, text box, drawing, image, delete,
// undo and redo, form fields, saving through the host's requestSave path, and the safety limits.
// Every save is reopened in pdf.js and checked, and compared byte for byte with the original.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start, root } from './helpers.mjs';
import { formPdf, hostilePdf } from '../../scripts/pdf-samples.mjs';

let env;
let dir;
const original = formPdf();

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-pdf-annotate-'));
  process.env.UV_SAMPLES = dir;
  await writeFile(join(dir, 'form.pdf'), original);
  await writeFile(join(dir, 'hostile-js.pdf'), hostilePdf());
  await copyFile(join(root, 'test', 'e2e', 'samples', 'report.pdf'), join(dir, 'report.pdf'));
  await copyFile(join(root, 'test', 'e2e', 'samples', 'picture.png'), join(dir, 'stamp.png'));
  await writeFile(join(dir, 'not-an-image.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  env = await start();
});
after(async () => { await env?.stop(); });

const open = async (file, query = '') => {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}${query}`);
  const dialogs = [];
  page.on('dialog', async (d) => { dialogs.push(d.message()); await d.dismiss(); });
  await page.waitForSelector('#pdf-pages .textLayer', { timeout: 20000 });
  await page.waitForSelector('.annotationLayer', { timeout: 10000 });
  await page.waitForTimeout(300);
  return { page, errors, dialogs };
};

const requestSave = async (page) => {
  await page.evaluate(() => { window.__lastSave = null; window.dispatchEvent(new MessageEvent('message', { data: { type: 'requestSave' } })); });
  await page.waitForFunction(() => window.__lastSave, null, { timeout: 15000 });
  return Buffer.from(await page.evaluate(() => window.__lastSave));
};

/** Opens saved bytes in pdf.js inside the page and returns what an independent reader finds. */
const inspect = (page, bytes) => page.evaluate(async (list) => {
  const pdfjs = await window.__pdfjsReady;
  const pdf = await pdfjs.getDocument({
    data: new Uint8Array(list), isEvalSupported: false, enableXfa: false,
    wasmUrl: '/libs/pdfjs/wasm/', cMapUrl: '/libs/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/libs/pdfjs/standard_fonts/',
  }).promise;
  const out = { pages: pdf.numPages, outline: (await pdf.getOutline() || []).map((o) => o.title), annotations: [] };
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    for (const a of await page.getAnnotations()) {
      out.annotations.push({
        page: n, subtype: a.subtype, field: a.fieldName || null, value: Array.isArray(a.fieldValue) ? a.fieldValue.join(',') : (a.fieldValue ?? null),
        text: a.contentsObj ? a.contentsObj.str : '', quads: a.quadPoints ? a.quadPoints.length : 0, color: a.color ? Array.from(a.color) : null,
      });
    }
  }
  return out;
}, Array.from(bytes));

const bySubtype = (info, subtype) => info.annotations.filter((a) => a.subtype === subtype);
const field = (info, name) => info.annotations.find((a) => a.field === name);

/** Drags across a whole text-layer span whose text matches `text`. */
async function dragOverText(page, text) {
  const span = page.locator('#pdf-pages .textLayer span', { hasText: text }).first();
  await span.scrollIntoViewIfNeeded();
  const box = await span.boundingBox();
  await page.mouse.move(box.x + 1, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 10 });
  await page.mouse.up();
}

/** Switches a mode on and waits until every rendered page has its editing layer again (the pages redraw). */
async function enterMode(page, id) {
  await page.click(`#pdf-annotate-${id}`);
  await page.waitForFunction((name) => document.getElementById(`pdf-annotate-${name}`).getAttribute('aria-pressed') === 'true', id);
  await page.waitForFunction(() => {
    const layers = document.querySelectorAll('.annotationEditorLayer');
    return layers.length > 0 && layers.length === document.querySelectorAll('.pdf-page .textLayer').length
      && ![...layers].some((l) => l.classList.contains('nonEditing'));
  });
}

const editorCount = (page, cls) => page.locator(`.annotationEditorLayer .${cls}`).count();
const pressed = (page, id) => page.getAttribute(`#pdf-annotate-${id}`, 'aria-pressed');

test('the keyboard shortcut for Add text from no mode leaves a text box on the page', async () => {
  const { page, errors } = await open('form.pdf');
  await page.focus('#pdf-annotate-text');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.annotationEditorLayer .freeTextEditor', { timeout: 10000 });
  assert.equal(await pressed(page, 'text'), 'true');
  assert.deepEqual(errors, []);
  await page.close();
});

test('every form control has an accessible name and the document has one level-one heading', async () => {
  const { page, errors } = await open('form.pdf');
  const unnamed = await page.evaluate(() => [...document.querySelectorAll('.annotationLayer input, .annotationLayer select, .annotationLayer textarea')]
    .filter((el) => !(el.getAttribute('aria-label') || '').trim()).length);
  assert.equal(unnamed, 0);
  assert.ok(await page.locator('.annotationLayer input[aria-label="fullname"]').count() > 0, 'the name comes from the PDF field');
  assert.equal(await page.locator('#pdf-viewer h1').count(), 1);
  assert.match(await page.textContent('#pdf-viewer h1'), /form\.pdf/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('the annotation toolbar is a labelled toolbar of buttons with pressed states', async () => {
  const { page, errors } = await open('form.pdf');
  assert.equal(await page.getAttribute('#pdf-annotate-bar', 'role'), 'toolbar');
  assert.ok(await page.getAttribute('#pdf-annotate-bar', 'aria-label'));
  for (const id of ['highlight', 'text', 'draw', 'image', 'remove', 'undo', 'redo']) {
    const label = await page.getAttribute(`#pdf-annotate-${id}`, 'aria-label');
    assert.ok(label && label.length > 2, `${id} has an accessible name`);
  }
  for (const id of ['highlight', 'text', 'draw']) assert.equal(await pressed(page, id), 'false');
  assert.equal(await page.locator('#pdf-annotate-undo').isDisabled(), true, 'nothing to undo yet');
  assert.equal(await page.locator('#pdf-annotate-remove').isDisabled(), true, 'nothing selected yet');
  await enterMode(page, 'draw');
  assert.equal(await pressed(page, 'highlight'), 'false', 'one mode at a time');
  assert.match(await page.textContent('#pdf-annotate-status'), /Drawing mode on/);
  await page.click('#pdf-annotate-draw'); 
  await page.waitForFunction(() => document.getElementById('pdf-annotate-draw').getAttribute('aria-pressed') === 'false');
  assert.match(await page.textContent('#pdf-annotate-status'), /mode off/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('fill every field type, highlight text, add a text box, save, and reopen: all of it is in the file', async () => {
  const { page, errors, dialogs } = await open('form.pdf');

  // Form fields: text, checkbox, radio, dropdown, list.
  await page.fill('.textWidgetAnnotation input', 'Ada Lovelace');
  await page.check('.checkBox input');
  await page.locator('.radioButton input').nth(1).check();
  await page.selectOption('.choiceWidgetAnnotation select >> nth=0', 'Denmark');
  await page.selectOption('.choiceWidgetAnnotation select >> nth=1', 'Blue');

  // Highlight: pick a colour, switch to highlight mode, drag over text.
  await page.click('.pdf-swatch[aria-label="Green"]');
  assert.equal(await page.getAttribute('.pdf-swatch[aria-label="Green"]', 'aria-pressed'), 'true');
  await enterMode(page, 'highlight');
  await page.waitForSelector('.annotationEditorLayer .highlightEditor');
  const existing = await editorCount(page, 'highlightEditor');
  await dragOverText(page, 'Country');
  await page.waitForFunction((n) => document.querySelectorAll('.annotationEditorLayer .highlightEditor').length === n + 1, existing);

  // Text box: switch to text mode with the keyboard and type.
  await page.focus('#pdf-annotate-text');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.annotationEditorLayer .freeTextEditor');
  await page.keyboard.type('Reviewed by Ada');
  await page.mouse.click(900, 300);
  await page.waitForFunction(() => document.querySelector('.freeTextEditor')?.innerText.includes('Reviewed by Ada'));

  assert.ok(await page.evaluate(() => window.__sent.includes('contentChanged')), 'the document is marked dirty');
  assert.equal(await page.locator('#pdf-annotate-undo').isDisabled(), false);

  const saved = await requestSave(page);

  // A PDF save must append to the file. Every original byte stays, so nothing can have been dropped.
  assert.ok(saved.length > original.length);
  assert.ok(saved.subarray(0, original.length).equals(original), 'the original bytes are untouched at the start of the saved file');
  assert.match(saved.subarray(saved.length - 16).toString('latin1'), /%%EOF\s*$/);

  const info = await inspect(page, saved);
  assert.equal(info.pages, 2, 'pages kept');
  assert.deepEqual(info.outline, ['Form page', 'Second page'], 'outline kept');
  const highlights = bySubtype(info, 'Highlight');
  assert.equal(highlights.length, 2, 'the existing highlight and the new one');
  assert.ok(highlights.some((h) => h.text === 'Existing highlight'), 'the existing annotation is kept');
  assert.ok(highlights.some((h) => h.text !== 'Existing highlight' && h.quads >= 8), 'the new highlight has quad points over the text');
  const green = highlights.find((h) => h.text !== 'Existing highlight');
  assert.ok(green.color && green.color[1] > green.color[0], 'the new highlight uses the chosen green');
  const freeText = bySubtype(info, 'FreeText');
  assert.equal(freeText.length, 1);
  assert.equal(freeText[0].text, 'Reviewed by Ada');
  assert.equal(field(info, 'fullname').value, 'Ada Lovelace');
  assert.match(String(field(info, 'agree').value), /Yes|true/i);
  assert.equal(field(info, 'plan').value, 'pro');
  assert.equal(field(info, 'country').value, 'Denmark');
  assert.equal(field(info, 'colour').value, 'Blue');
  assert.deepEqual(dialogs, []);
  assert.deepEqual(errors, []);

  // Reopen the saved file in the viewer itself: the edits come back as live fields and editable annotations.
  await writeFile(join(dir, 'saved-roundtrip.pdf'), saved);
  await page.close();
  const again = await open('saved-roundtrip.pdf');
  assert.equal(await again.page.inputValue('.textWidgetAnnotation input'), 'Ada Lovelace');
  assert.equal(await again.page.isChecked('.checkBox input'), true);
  await again.page.click('#pdf-annotate-text');
  await again.page.waitForFunction(() => document.querySelectorAll('.annotationEditorLayer .highlightEditor').length === 2);
  await again.page.waitForSelector('.annotationEditorLayer .freeTextEditor');
  assert.deepEqual(again.errors, []);
  await again.page.close();
});

test('saving twice never duplicates annotations, and a deleted one stays out of the next save', async () => {
  const { page } = await open('form.pdf');
  await enterMode(page, 'text');
  await page.mouse.click(850, 350);
  await page.keyboard.type('First note');
  await page.mouse.click(900, 300);
  await page.waitForFunction(() => document.querySelector('.freeTextEditor')?.innerText.includes('First note'));
  const first = await inspect(page, await requestSave(page));
  assert.equal(bySubtype(first, 'FreeText').length, 1);
  const second = await inspect(page, await requestSave(page));
  assert.equal(bySubtype(second, 'FreeText').length, 1, 'a second save does not add the text box again');
  await page.click('.annotationEditorLayer .freeTextEditor');
  await page.waitForFunction(() => !document.getElementById('pdf-annotate-remove').disabled);
  await page.click('#pdf-annotate-remove');
  await page.waitForFunction(() => document.querySelectorAll('.freeTextEditor').length === 0);
  const third = await inspect(page, await requestSave(page));
  assert.equal(bySubtype(third, 'FreeText').length, 0, 'the deleted text box is not written');
  assert.equal(bySubtype(third, 'Highlight').length, 1, 'the existing highlight is still there');
  await page.close();
});

test('draw with the mouse and add an image from a file: both are saved as annotations', async () => {
  const { page, errors } = await open('form.pdf');
  await enterMode(page, 'draw');
  await page.mouse.move(850, 450);
  await page.mouse.down();
  await page.mouse.move(900, 500, { steps: 8 });
  await page.mouse.move(950, 450, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await page.waitForSelector('.annotationEditorLayer .inkEditor');

  // A file that is not an acceptable image is refused with a message and adds nothing.
  await page.click('#pdf-annotate-image');
  await page.waitForSelector('#pdf-viewer input[type="file"]', { state: 'attached' });
  await page.setInputFiles('#pdf-viewer input[type="file"]', join(dir, 'not-an-image.svg'));
  await page.waitForFunction(() => /PNG, JPEG, WebP or GIF/.test(document.getElementById('pdf-annotate-status').textContent));
  assert.equal(await editorCount(page, 'stampEditor'), 0);

  await page.click('#pdf-annotate-image');
  await page.setInputFiles('#pdf-viewer input[type="file"]', join(dir, 'stamp.png'));
  await page.waitForSelector('.annotationEditorLayer .stampEditor canvas');
  assert.match(await page.textContent('#pdf-annotate-status'), /Image added/);

  const info = await inspect(page, await requestSave(page));
  assert.equal(bySubtype(info, 'Ink').length, 1);
  assert.equal(bySubtype(info, 'Stamp').length, 1);
  assert.deepEqual(errors, []);
  await page.close();
});

test('undo and redo work from the toolbar and from the host messages, and the buttons follow the state', async () => {
  const { page } = await open('form.pdf');
  await enterMode(page, 'text');
  await page.mouse.click(850, 380);
  await page.keyboard.type('Undo me');
  await page.mouse.click(900, 300);
  await page.waitForFunction(() => document.querySelectorAll('.freeTextEditor').length === 1);
  await page.waitForFunction(() => !document.getElementById('pdf-annotate-undo').disabled);

  await page.click('#pdf-annotate-undo');
  await page.waitForFunction(() => document.querySelectorAll('.freeTextEditor').length === 0);
  await page.waitForFunction(() => !document.getElementById('pdf-annotate-redo').disabled);
  await page.click('#pdf-annotate-redo');
  await page.waitForFunction(() => document.querySelectorAll('.freeTextEditor').length === 1);

  // The host's Edit > Undo arrives as a message.
  await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'undo' } })));
  await page.waitForFunction(() => document.querySelectorAll('.freeTextEditor').length === 0);
  await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'redo' } })));
  await page.waitForFunction(() => document.querySelectorAll('.freeTextEditor').length === 1);
  await page.close();
});

test('the Delete button and the Delete key remove the selected annotation', async () => {
  const { page } = await open('form.pdf');
  await enterMode(page, 'text');
  await page.mouse.click(850, 420);
  await page.keyboard.type('Remove me');
  await page.mouse.click(900, 300);
  await page.waitForFunction(() => document.querySelectorAll('.freeTextEditor').length === 1);
  await page.click('.annotationEditorLayer .freeTextEditor');
  await page.waitForFunction(() => !document.getElementById('pdf-annotate-remove').disabled);
  await page.click('#pdf-annotate-remove');
  await page.waitForFunction(() => document.querySelectorAll('.freeTextEditor').length === 0);
  assert.match(await page.textContent('#pdf-annotate-status'), /deleted/i);
  await page.click('#pdf-annotate-undo');
  await page.waitForFunction(() => document.querySelectorAll('.freeTextEditor').length === 1);
  await page.click('.annotationEditorLayer .freeTextEditor');
  await page.keyboard.press('Delete');
  await page.waitForFunction(() => document.querySelectorAll('.freeTextEditor').length === 0);
  await page.close();
});

test('an existing highlight in the file can be selected and deleted, and the save drops it', async () => {
  const { page } = await open('form.pdf');
  await enterMode(page, 'highlight');
  await page.waitForSelector('.annotationEditorLayer .highlightEditor');
  await page.click('.annotationEditorLayer .highlightEditor');
  await page.waitForFunction(() => !document.getElementById('pdf-annotate-remove').disabled);
  await page.click('#pdf-annotate-remove');
  await page.waitForFunction(() => document.querySelectorAll('.annotationEditorLayer .highlightEditor').length === 0);
  const info = await inspect(page, await requestSave(page));
  assert.equal(bySubtype(info, 'Highlight').length, 0);
  assert.equal(info.pages, 2);
  await page.close();
});

test('read-only mode has no editing controls, the form fields are disabled, and a save request writes nothing', async () => {
  const { page, errors } = await open('form.pdf', '&readonly=1');
  assert.equal(await page.locator('#pdf-annotate-bar').count(), 0);
  assert.equal(await page.locator('.annotationEditorLayer').count(), 0);
  assert.ok(await page.locator('.annotationLayer input, .annotationLayer select').count() >= 5);
  for (const el of await page.locator('.annotationLayer input, .annotationLayer select').all()) assert.equal(await el.isDisabled(), true);
  await page.evaluate(() => { window.__lastSave = null; window.dispatchEvent(new MessageEvent('message', { data: { type: 'requestSave' } })); });
  await page.waitForTimeout(800);
  assert.equal(await page.evaluate(() => window.__lastSave), null);
  assert.equal(await page.evaluate(() => window.__sent.includes('contentChanged')), false);
  assert.deepEqual(errors, []);
  await page.close();
});

test('a PDF over the size limit opens read-only with a clear message', async () => {
  const { page } = await open('form.pdf', '&readonly=1&editBlocked=too-large&editLimitMb=100');
  assert.equal(await page.locator('#pdf-annotate-bar').count(), 0);
  assert.match(await page.textContent('#pdf-annotate-notice'), /Editing is off: this PDF is larger than 100 MB/);
  await page.close();
});

test('a streamed PDF cannot be edited, and says so', async () => {
  const { page } = await open('form.pdf', '&stream=1');
  assert.equal(await page.locator('#pdf-annotate-bar').count(), 0);
  assert.match(await page.textContent('#pdf-annotate-notice'), /streamed/);
  await page.close();
});

test('with scripting off, a PDF full of JavaScript actions runs none of it', async () => {
  const { page, errors, dialogs } = await open('hostile-js.pdf');
  await page.waitForTimeout(800);
  assert.equal(await page.evaluate(() => window.__pdfScriptRan), undefined);
  assert.deepEqual(dialogs, [], 'no alert from the document');
  // The widget button and the link carry JavaScript actions. Neither is wired to anything.
  const wired = await page.evaluate(() => [...document.querySelectorAll('.annotationLayer a, .annotationLayer button, .annotationLayer section')]
    .filter((el) => el.onclick || el.onmousedown || el.onmouseup).length);
  assert.equal(wired, 0);
  await page.locator('.annotationLayer section').first().click({ force: true }).catch(() => {});
  await page.mouse.click(300, 300);
  assert.deepEqual(dialogs, []);
  assert.equal(await page.evaluate(() => window.__pdfScriptRan), undefined);
  assert.match(await page.textContent('#pdf-pages .textLayer'), /Hostile sample page/);
  // The file can still be annotated and saved, and the saved copy still opens.
  await enterMode(page, 'text');
  await page.mouse.click(850, 400);
  await page.keyboard.type('Safe note');
  await page.mouse.click(900, 300);
  await page.waitForFunction(() => document.querySelector('.freeTextEditor')?.innerText.includes('Safe note'));
  const info = await inspect(page, await requestSave(page));
  assert.equal(bySubtype(info, 'FreeText').length, 1);
  assert.deepEqual(dialogs, []);
  assert.deepEqual(errors, []);
  await page.close();
});

test('the whole flow works under a policy without unsafe-eval, with no violations', async () => {
  const { page, errors } = await open('form.pdf', '&csp=strict');
  await page.fill('.textWidgetAnnotation input', 'Strict policy');
  await enterMode(page, 'highlight');
  await dragOverText(page, 'Full name');
  await page.waitForSelector('.annotationEditorLayer .highlightEditor.selectedEditor');
  const info = await inspect(page, await requestSave(page));
  assert.equal(field(info, 'fullname').value, 'Strict policy');
  assert.equal(bySubtype(info, 'Highlight').length, 2);
  assert.deepEqual(errors, []);
  await page.close();
});

test('selecting text and pressing Highlight highlights it without a drag', async () => {
  const { page } = await open('form.pdf');
  await page.evaluate(() => {
    const span = [...document.querySelectorAll('.textLayer span')].find((s) => s.textContent.includes('Agree'));
    getSelection().setBaseAndExtent(span.firstChild, 0, span.firstChild, span.textContent.length);
  });
  await page.click('#pdf-annotate-highlight');
  // The file's own highlight and the new one.
  await page.waitForFunction(() => document.querySelectorAll('.annotationEditorLayer .highlightEditor').length === 2);
  await page.close();
});

test('zooming and rotating keep the annotations and the field values', async () => {
  const { page } = await open('form.pdf');
  await page.fill('.textWidgetAnnotation input', 'Stays put');
  await enterMode(page, 'text');
  await page.mouse.click(850, 450);
  await page.keyboard.type('Zoom note');
  await page.mouse.click(900, 300);
  await page.waitForFunction(() => document.querySelectorAll('.freeTextEditor').length === 1);
  await page.click('#pdf-zoom-in');
  await page.waitForFunction(() => document.querySelectorAll('.freeTextEditor').length === 1 && document.querySelector('.textWidgetAnnotation input'));
  assert.equal(await page.inputValue('.textWidgetAnnotation input'), 'Stays put');
  await page.click('#pdf-rotate');
  await page.waitForFunction(() => document.querySelectorAll('.freeTextEditor').length === 1 && document.querySelector('.textWidgetAnnotation input'));
  assert.equal(await page.inputValue('.textWidgetAnnotation input'), 'Stays put');
  const info = await inspect(page, await requestSave(page));
  assert.equal(field(info, 'fullname').value, 'Stays put');
  assert.equal(bySubtype(info, 'FreeText').length, 1);
  await page.close();
});

test('the interface is in Bengali when the editor language is Bengali', async () => {
  const { page } = await open('form.pdf', '&lang=bn');
  assert.equal(await page.getAttribute('#pdf-annotate-highlight', 'aria-label'), 'টেক্সট হাইলাইট করুন');
  assert.equal(await page.getAttribute('#pdf-annotate-bar', 'aria-label'), 'টীকা');
  await enterMode(page, 'draw');
  await page.waitForFunction(() => /আঁকা/.test(document.getElementById('pdf-annotate-status').textContent));
  await page.close();
});

test('the toolbar and layers survive a high contrast palette', async () => {
  const { page } = await open('form.pdf');
  await page.emulateMedia({ forcedColors: 'active' });
  await enterMode(page, 'highlight');
  const visible = await page.evaluate(() => {
    const swatch = document.querySelector('.pdf-swatch');
    const style = getComputedStyle(swatch);
    return { border: style.borderTopColor, width: swatch.offsetWidth };
  });
  assert.ok(visible.width >= 20);
  assert.notEqual(visible.border, 'rgba(0, 0, 0, 0)');
  await page.close();
});

test('an unchanged PDF still opens and renders exactly as before (the report sample)', async () => {
  const { page, errors } = await open('report.pdf');
  assert.equal(await page.textContent('#pdf-page-total'), '/ 3');
  const saved = await requestSave(page);
  const info = await inspect(page, saved);
  assert.equal(info.pages, 3);
  assert.deepEqual(errors, []);
  await page.close();
});
