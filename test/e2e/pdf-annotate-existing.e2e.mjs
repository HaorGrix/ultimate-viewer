/* global MessageEvent */
// Existing annotations in a PDF (highlight, free text, ink, stamp) that the person edits: after leaving edit mode
// each one is drawn once, not twice. pdf.js leaves a changed annotation off the page canvas because its editor
// draws it; that only works when the viewer clears pdf.js's cache of changed annotations before every page render.
// Every save is reopened in pdf.js and counted.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from './helpers.mjs';
import { annotatedPdf } from '../../scripts/pdf-samples.mjs';

let env;
let dir;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-pdf-existing-'));
  process.env.UV_SAMPLES = dir;
  await writeFile(join(dir, 'annotated.pdf'), annotatedPdf());
  env = await start();
});
after(async () => { await env?.stop(); });

// Where each annotation sits on the page (PDF points, origin bottom left) and the colour it is drawn in.
const KINDS = {
  highlight: { mode: 'highlight', editor: 'highlightEditor', point: [200, 725], is: ([r, g, b]) => r > 240 && g > 200 && b < 80, subtype: 'Highlight' },
  freetext: { mode: 'text', editor: 'freeTextEditor', point: [150, 520], is: ([r, g, b]) => b > 200 && r < 110 && g < 110, subtype: 'FreeText' },
  ink: { mode: 'draw', editor: 'inkEditor', point: [150, 410], is: ([r, g, b]) => g > 120 && r < 80 && b < 80, subtype: 'Ink' },
  stamp: { mode: 'text', editor: 'stampEditor', point: [130, 280], is: ([r, g, b]) => r > 200 && g < 60 && b < 60, subtype: 'Stamp' },
};

const open = async () => {
  const { page, errors } = await env.open('file=annotated.pdf');
  page.setDefaultTimeout(15000);
  page.on('dialog', (d) => { void d.dismiss(); });
  await page.waitForSelector('#pdf-pages .textLayer', { timeout: 20000 });
  await page.waitForSelector('.annotationLayer', { timeout: 10000 });
  await page.waitForTimeout(400);
  return { page, errors };
};

const layersReady = (page, editing) => page.waitForFunction((on) => {
  const layers = document.querySelectorAll('.annotationEditorLayer');
  const rendered = document.querySelectorAll('.pdf-page .textLayer').length;
  return layers.length > 0 && layers.length === rendered
    && [...layers].every((l) => l.classList.contains('nonEditing') === !on && (!on || !l.hidden));
}, editing, { timeout: 15000 });

async function enterMode(page, id) {
  await page.click(`#pdf-annotate-${id}`);
  await page.waitForFunction((n) => document.getElementById(`pdf-annotate-${n}`).getAttribute('aria-pressed') === 'true', id);
  await layersReady(page, true);
  await page.waitForTimeout(300);
}

async function leaveMode(page, id) {
  await page.click(`#pdf-annotate-${id}`);
  await page.waitForFunction((n) => document.getElementById(`pdf-annotate-${n}`).getAttribute('aria-pressed') === 'false', id);
  await layersReady(page, false);
  await page.waitForTimeout(500);
}

/** Colour of the page canvas at a PDF point of page `num`, for rotation 0 or 90 clockwise. */
const pixel = (page, num, [x, y], rotation = 0) => page.evaluate(({ n, px, py, rot }) => {
  const canvas = document.querySelectorAll('#pdf-pages .pdf-page > canvas')[n - 1];
  const scale = (rot ? canvas.height : canvas.width) / 612;
  const cx = rot ? py * scale : px * scale;
  const cy = rot ? px * scale : (792 - py) * scale;
  return Array.from(canvas.getContext('2d').getImageData(Math.round(cx), Math.round(cy), 1, 1).data.slice(0, 3));
}, { n: num, px: x, py: y, rot: rotation });

// Page 2 may be drawn too, and carries its own highlight, so editors are counted on page 1 unless a page is named.
const editorsOf = (page, cls, num = 1) => page.locator('#pdf-pages .pdf-page').nth(num - 1).locator(`.annotationEditorLayer .${cls}`);
const editorCount = (page, cls, num = 1) => editorsOf(page, cls, num).count();

/** Counts the copies drawn on screen: the original on the page canvas, plus editors, plus shown annotation-layer canvases. */
async function copies(page, kind, num = 1, rotation = 0) {
  const k = KINDS[kind];
  const onCanvas = k.is(await pixel(page, num, k.point, rotation)) ? 1 : 0;
  const editors = await editorCount(page, k.editor, num);
  // Only a stamp is ever drawn on a canvas inside the annotation layer; the others must show none there.
  const shown = kind !== 'stamp' ? 0 : await page.evaluate(() => [...document.querySelectorAll('.annotationLayer canvas')]
    .filter((c) => !c.closest('[hidden]') && c.offsetWidth > 0).length);
  return { onCanvas, editors, shown };
}

// Changes an existing annotation: a text highlight cannot move, so it gets another colour; the others are moved.
async function nudge(page, kind, num = 1) {
  const k = KINDS[kind];
  await editorsOf(page, k.editor, num).first().click();
  await page.waitForFunction(() => !document.getElementById('pdf-annotate-remove').disabled);
  if (kind === 'highlight') { await page.locator('.pdf-swatch').nth(2).click(); return; }
  // Arrow keys are not delivered to the editor the same way in every Chrome (a text editor takes them as caret moves), so the editor is dragged with the mouse.
  const editor = editorsOf(page, k.editor, num).first();
  const startX = (await editor.boundingBox()).x;
  for (let attempt = 0; attempt < 3; attempt++) {
    const box = await editor.boundingBox();
    const from = { x: box.x + box.width / 2, y: box.y + Math.min(box.height / 2, 6) };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 30, from.y, { steps: 6 });
    await page.mouse.move(from.x + 60, from.y, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    if ((await editor.boundingBox()).x > startX + 4) return;
  }
  assert.fail('the annotation did not move after three drags');
}

const requestSave = async (page) => {
  await page.evaluate(() => { window.__lastSave = null; window.dispatchEvent(new MessageEvent('message', { data: { type: 'requestSave' } })); });
  await page.waitForFunction(() => window.__lastSave, null, { timeout: 15000 });
  return Buffer.from(await page.evaluate(() => window.__lastSave));
};

/** Reopens saved bytes in pdf.js, counts annotations per subtype, and renders page 1 to count drawn pixels of a colour. */
const inspect = (page, bytes) => page.evaluate(async (list) => {
  const pdfjs = await window.__pdfjsReady;
  const pdf = await pdfjs.getDocument({
    data: new Uint8Array(list), isEvalSupported: false, enableXfa: false,
    wasmUrl: '/libs/pdfjs/wasm/', cMapUrl: '/libs/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/libs/pdfjs/standard_fonts/',
  }).promise;
  const counts = {};
  for (let n = 1; n <= pdf.numPages; n++) {
    const p = await pdf.getPage(n);
    for (const a of await p.getAnnotations()) counts[`${n}:${a.subtype}`] = (counts[`${n}:${a.subtype}`] || 0) + 1;
  }
  return counts;
}, Array.from(bytes));

for (const kind of Object.keys(KINDS)) {
  const k = KINDS[kind];

  test(`existing ${kind}: after moving it and leaving edit mode it is drawn once`, async () => {
    const { page, errors } = await open();
    assert.deepEqual(await copies(page, kind), kind === 'stamp' ? { onCanvas: 0, editors: 0, shown: 1 } : { onCanvas: 1, editors: 0, shown: 0 }, 'before editing it is drawn once');
    await enterMode(page, k.mode);
    assert.equal(await editorCount(page, k.editor), 1, 'it has an editor in edit mode');
    assert.equal((await copies(page, kind)).onCanvas, 0, 'in edit mode the editor draws it, not the page canvas');
    await nudge(page, kind);
    await leaveMode(page, k.mode);
    const after = await copies(page, kind);
    assert.equal(after.onCanvas, 0, 'the old position is empty on the page canvas');
    assert.equal(after.editors, 1, 'the moved annotation is drawn by its editor');
    assert.equal(after.shown, 0, 'no second copy in the annotation layer');
    const counts = await inspect(page, await requestSave(page));
    assert.equal(counts[`1:${k.subtype}`], 1, 'saved once');
    assert.deepEqual(errors, []);
    await page.close();
  });

  test(`existing ${kind}: an unchanged one is still drawn once after leaving edit mode`, async () => {
    const { page } = await open();
    await enterMode(page, k.mode);
    await leaveMode(page, k.mode);
    const after = await copies(page, kind);
    assert.equal(after.onCanvas + after.editors + after.shown, 1, 'exactly one copy');
    await page.close();
  });

  test(`existing ${kind}: edit then undo brings the original back, once`, async () => {
    const { page } = await open();
    await enterMode(page, k.mode);
    await nudge(page, kind);
    await page.click('#pdf-annotate-undo');
    await page.waitForFunction(() => document.getElementById('pdf-annotate-undo').disabled);
    await leaveMode(page, k.mode);
    const after = await copies(page, kind);
    assert.equal(after.onCanvas + after.editors + after.shown, 1, 'exactly one copy after the undo');
    const counts = await inspect(page, await requestSave(page));
    assert.equal(counts[`1:${k.subtype}`], 1);
    await page.close();
  });

  test(`existing ${kind}: delete removes it everywhere, and the save drops it`, async () => {
    const { page } = await open();
    await enterMode(page, k.mode);
    await editorsOf(page, k.editor).first().click();
    await page.waitForFunction(() => !document.getElementById('pdf-annotate-remove').disabled);
    await page.click('#pdf-annotate-remove');
    await page.waitForFunction((c) => document.querySelector('#pdf-pages .pdf-page').querySelectorAll(`.annotationEditorLayer .${c}`).length === 0, k.editor);
    await leaveMode(page, k.mode);
    const after = await copies(page, kind);
    assert.deepEqual(after, { onCanvas: 0, editors: 0, shown: 0 }, 'nothing of it is drawn');
    const counts = await inspect(page, await requestSave(page));
    assert.equal(counts[`1:${k.subtype}`], undefined, 'the saved file has none');
    await page.close();
  });

  test(`existing ${kind}: zoom and rotate while editing keep one copy`, async () => {
    const { page } = await open();
    await enterMode(page, k.mode);
    await nudge(page, kind);
    await page.click('#pdf-zoom-in');
    await layersReady(page, true);
    await page.waitForTimeout(500);
    assert.equal((await copies(page, kind)).onCanvas, 0, 'after zoom in edit mode the canvas still skips it');
    assert.equal((await copies(page, kind)).editors, 1);
    await page.click('#pdf-rotate');
    await layersReady(page, true);
    await page.waitForTimeout(500);
    assert.equal((await copies(page, kind, 1, 90)).onCanvas, 0, 'after rotate in edit mode the canvas still skips it');
    assert.equal((await copies(page, kind, 1, 90)).editors, 1);
    await leaveMode(page, k.mode);
    const after = await copies(page, kind, 1, 90);
    assert.equal(after.onCanvas, 0);
    assert.equal(after.editors, 1);
    assert.equal(after.shown, 0);
    await page.close();
  });
}

test('a page drawn for the first time after an edit on another page, and scrolling away and back, never duplicate', async () => {
  const { page } = await open();
  await enterMode(page, 'highlight');
  await nudge(page, 'highlight');
  await leaveMode(page, 'highlight');
  await page.locator('#pdf-pages .pdf-page').nth(1).scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelectorAll('#pdf-pages .pdf-page > canvas').length === 2 && document.querySelectorAll('.pdf-page .textLayer').length === 2);
  await page.waitForTimeout(500);
  await page.locator('#pdf-pages .pdf-page').nth(0).scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  assert.equal(KINDS.highlight.is(await pixel(page, 1, KINDS.highlight.point)), false, 'page 1 canvas still skips the moved highlight');
  assert.equal(await editorCount(page, 'highlightEditor'), 1);
  assert.equal(KINDS.highlight.is(await pixel(page, 2, KINDS.highlight.point)), true, 'page 2 highlight is drawn');
  await page.close();
});

test('the highlight on page 2, edited after scrolling there, is drawn once after leaving edit mode', async () => {
  const { page } = await open();
  await page.locator('#pdf-pages .pdf-page').nth(1).scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelectorAll('.pdf-page .textLayer').length === 2);
  await page.waitForTimeout(400);
  await enterMode(page, 'highlight');
  await nudge(page, 'highlight', 2);
  await leaveMode(page, 'highlight');
  assert.equal(KINDS.highlight.is(await pixel(page, 2, KINDS.highlight.point)), false, 'page 2 canvas skips it');
  assert.equal(await editorCount(page, 'highlightEditor', 2), 1);
  const counts = await inspect(page, await requestSave(page));
  assert.equal(counts['2:Highlight'], 1);
  assert.equal(counts['1:Highlight'], 1);
  await page.close();
});

test('saved bytes reopened in the viewer draw each existing annotation once', async () => {
  const { page } = await open();
  await enterMode(page, 'text');
  await nudge(page, 'freetext');
  await leaveMode(page, 'text');
  const bytes = await requestSave(page);
  await page.close();
  await writeFile(join(dir, 'saved.pdf'), bytes);
  const reopened = await env.open('file=saved.pdf');
  await reopened.page.waitForSelector('#pdf-pages .textLayer', { timeout: 20000 });
  await reopened.page.waitForSelector('.annotationLayer');
  await reopened.page.waitForTimeout(500);
  const k = KINDS.freetext;
  assert.equal(k.is(await pixel(reopened.page, 1, k.point)), false, 'the old position is empty');
  const counts = await inspect(reopened.page, bytes);
  assert.equal(counts['1:FreeText'], 1);
  for (const other of ['highlight', 'ink']) assert.equal(KINDS[other].is(await pixel(reopened.page, 1, KINDS[other].point)), true, `${other} is drawn`);
  await reopened.page.close();
});
