/* global NodeFilter, MessageEvent, UVBengaliFont, UVPageRaster */
// Bengali text uses the bundled Noto Serif Bengali, Latin text does not, and conjuncts shape into one cluster.
// Font use is read from Chrome itself (CSS.getPlatformFontsForNode lists the font and glyph count that painted each element),
// so a fallback to a system font or a missing glyph (tofu) is caught, not guessed at.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { start, root } from './helpers.mjs';

const require = createRequire(import.meta.url);
const { richDocx, run, para, W, DECL } = require(join(root, 'test', 'helpers', 'docxFixtures.js'));

const BN = 'আমি বাংলায় লিখি: ক্ষমা, শ্রী, বিদ্ধ।';
const FAMILY = 'UV Noto Serif Bengali';

let env;
let dir;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'uv-bengali-'));
  process.env.UV_SAMPLES = dir;
  await writeFile(join(dir, 'bengali.md'), `# বাংলা শিরোনাম\n\nEnglish paragraph with only Latin letters.\n\n${BN}\n\n\`\`\`\nকোড: ক্ষ শ্রী দ্ধ\n\`\`\`\n`);
  await writeFile(join(dir, 'english.md'), '# English only\n\nNothing here but Latin text.\n');
  await writeFile(join(dir, 'bengali.csv'), `name,note\nAnna,${BN}\nBen,plain latin\n`);
  await writeFile(join(dir, 'bengali.txt'), `${BN}\nLatin line\n`);
  const body = [
    para(run('Latin run in Times', '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/>')),
    para(run(BN, '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>')),
  ].join('');
  const xml = `${DECL}<w:document ${W}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  await writeFile(join(dir, 'bengali.docx'), await richDocx(xml));
  env = await start();
});
after(async () => { await env?.stop(); });

async function open(file, query = '') {
  const { page, errors } = await env.open(`file=${encodeURIComponent(file)}&csp=strict${query}`);
  page.on('dialog', async (d) => { errors.push('dialog: ' + d.message()); await d.dismiss(); });
  await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 30000 });
  return { page, errors };
}

/** Fonts that painted the element with this marker: [{ family, custom, glyphs }]. */
async function platformFonts(page, marker) {
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('DOM.enable');
    await session.send('CSS.enable');
    const { root: doc } = await session.send('DOM.getDocument', { depth: 0 });
    const { nodeId } = await session.send('DOM.querySelector', { nodeId: doc.nodeId, selector: `[data-bn-probe="${marker}"]` });
    assert.ok(nodeId, `probe ${marker} not found`);
    const { fonts } = await session.send('CSS.getPlatformFontsForNode', { nodeId });
    return fonts.map((f) => ({ family: f.familyName, custom: f.isCustomFont, glyphs: f.glyphCount }));
  } finally {
    await session.detach();
  }
}

/** Marks the smallest visible element whose own text contains `needle` and waits for the web font to load. */
async function mark(page, needle, marker) {
  const found = await page.evaluate(([text, id]) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement;
      if (node.nodeValue.includes(text) && el && !['SCRIPT', 'STYLE'].includes(el.tagName) && el.getClientRects().length) { el.setAttribute('data-bn-probe', id); return true; }
    }
    return false;
  }, [needle, marker]);
  assert.ok(found, `text "${needle}" not found`);
}

const customGlyphs = (fonts) => fonts.filter((f) => f.custom && /Noto Serif Bengali/i.test(f.family)).reduce((n, f) => n + f.glyphs, 0);
/** Characters in the text that are not Bengali (spaces, punctuation): the only ones another font may draw. */
const nonBengali = (text) => Array.from(text).filter((c) => !/[\u0980-\u09FF\u200C\u200D]/.test(c)).length;
const otherGlyphs = (fonts) => fonts.filter((f) => !(f.custom && /Noto Serif Bengali/i.test(f.family))).reduce((n, f) => n + f.glyphs, 0);

async function loaded(page) {
  await page.evaluate(() => document.fonts.load('16px "UV Noto Serif Bengali"', 'ক্ষ'));
  await page.evaluate(() => document.fonts.ready);
}

test('Markdown: Bengali paints with the bundled font and nothing else, Latin never does, no tofu', async () => {
  const { page, errors } = await open('bengali.md');
  await loaded(page);
  await mark(page, 'আমি বাংলায়', 'bn');
  await mark(page, 'English paragraph', 'latin');
  await mark(page, 'বাংলা শিরোনাম', 'heading');
  await mark(page, 'কোড:', 'code');
  const bn = await platformFonts(page, 'bn');
  assert.ok(customGlyphs(bn) >= 20, JSON.stringify(bn));
  assert.ok(otherGlyphs(bn) <= nonBengali(BN), 'a Bengali glyph was drawn by another font (fallback or missing glyph): ' + JSON.stringify(bn));
  assert.equal(customGlyphs(await platformFonts(page, 'latin')), 0, 'Latin text must not use the Bengali font');
  const heading = await platformFonts(page, 'heading');
  assert.ok(otherGlyphs(heading) <= nonBengali('বাংলা শিরোনাম'), JSON.stringify(heading));
  assert.ok(customGlyphs(heading) > 0);
  const code = await platformFonts(page, 'code');
  assert.ok(customGlyphs(code) > 0, 'Bengali inside a code block: ' + JSON.stringify(code));
  const stack = await page.evaluate(() => getComputedStyle(document.querySelector('[data-bn-probe="bn"]')).fontFamily);
  assert.ok(stack.replace(/"/g, '').startsWith(FAMILY), stack);
  assert.deepEqual(errors, []);
  await page.close();
});

test('the font is requested once, from the extension origin, with swap', async () => {
  const { page } = await open('bengali.md');
  await loaded(page);
  const info = await page.evaluate(() => {
    const rule = Array.from(document.styleSheets).flatMap((s) => Array.from(s.cssRules)).find((r) => r.constructor.name === 'CSSFontFaceRule' && r.style.fontFamily.includes('UV Noto Serif Bengali'));
    const entries = performance.getEntriesByType('resource').filter((e) => e.name.includes('NotoSerifBengali'));
    return { display: rule.style.fontDisplay, range: rule.style.getPropertyValue('unicode-range'), loads: entries.length, size: entries[0] && entries[0].encodedBodySize };
  });
  assert.equal(info.display, 'swap');
  assert.match(info.range, /U\+0?980-0?9FF/i);
  assert.equal(info.loads, 1);
  assert.ok(info.size > 0 && info.size < 250 * 1024, String(info.size));
  await page.close();
});

test('a document with no Bengali never downloads the font', async () => {
  const { page } = await open('english.md');
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.evaluate(() => performance.getEntriesByType('resource').filter((e) => e.name.includes('NotoSerifBengali')).length), 0);
  await page.close();
});

test('CSV cells: Bengali uses the font, Latin does not', async () => {
  const { page, errors } = await open('bengali.csv');
  await loaded(page);
  await mark(page, 'আমি বাংলায়', 'bn');
  await mark(page, 'plain latin', 'latin');
  const bn = await platformFonts(page, 'bn');
  assert.ok(customGlyphs(bn) >= 20 && otherGlyphs(bn) <= nonBengali(BN), JSON.stringify(bn));
  assert.equal(customGlyphs(await platformFonts(page, 'latin')), 0);
  assert.deepEqual(errors, []);
  await page.close();
});

test('plain text preview: Bengali uses the font', async () => {
  const { page } = await open('bengali.txt');
  await loaded(page);
  await mark(page, 'আমি বাংলায়', 'bn');
  const bn = await platformFonts(page, 'bn');
  assert.ok(customGlyphs(bn) >= 20 && otherGlyphs(bn) <= nonBengali(`${BN}\nLatin line\n`), JSON.stringify(bn));
  await page.close();
});

test('Word: a document that names Times New Roman still gets the font for Bengali runs only', async () => {
  const { page, errors } = await open('bengali.docx');
  await loaded(page);
  await mark(page, 'আমি বাংলায়', 'bn');
  await mark(page, 'Latin run in Times', 'latin');
  await page.waitForFunction(() => document.querySelector('[data-bn-probe="bn"]').hasAttribute('data-uv-bn-orig'), null, { timeout: 5000 });
  const bn = await platformFonts(page, 'bn');
  assert.ok(customGlyphs(bn) >= 20 && otherGlyphs(bn) <= nonBengali(BN), JSON.stringify(bn));
  const latin = await platformFonts(page, 'latin');
  assert.equal(customGlyphs(latin), 0, JSON.stringify(latin));
  assert.equal(await page.evaluate(() => document.querySelector('[data-bn-probe="latin"]').hasAttribute('data-uv-bn-orig')), false);
  assert.deepEqual(errors, []);
  await page.close();
});

test('the setting: "editor" at load and a live switch both hand Bengali back to the editor fonts, and back', async () => {
  const first = await open('bengali.md', '&bengaliFont=editor');
  await mark(first.page, 'আমি বাংলায়', 'bn');
  assert.equal(customGlyphs(await platformFonts(first.page, 'bn')), 0);
  assert.equal(await first.page.evaluate(() => document.documentElement.getAttribute('data-uv-bengali')), 'editor');
  assert.equal(await first.page.evaluate(() => performance.getEntriesByType('resource').filter((e) => e.name.includes('NotoSerifBengali')).length), 0, 'editor mode must not download the font');
  await first.page.close();

  const { page } = await open('bengali.docx');
  await loaded(page);
  await mark(page, 'আমি বাংলায়', 'bn');
  await page.waitForFunction(() => document.querySelector('[data-bn-probe="bn"]').hasAttribute('data-uv-bn-orig'));
  const send = (value) => page.evaluate((v) => window.dispatchEvent(new MessageEvent('message', { data: { type: 'bengaliFont', value: v } })), value);
  await send('editor');
  assert.equal(await page.evaluate(() => document.querySelector('[data-bn-probe="bn"]').hasAttribute('data-uv-bn-orig')), false, 'the inline stack must be restored');
  assert.equal(customGlyphs(await platformFonts(page, 'bn')), 0);
  await send('notoSerif');
  await page.waitForFunction(() => document.querySelector('[data-bn-probe="bn"]').hasAttribute('data-uv-bn-orig'));
  await loaded(page);
  assert.ok(customGlyphs(await platformFonts(page, 'bn')) >= 20);
  await page.close();
});

test('conjuncts shape into one cluster (ক্ষ, শ্রী, দ্ধ) and the glyphs are drawn, not boxes', async () => {
  const { page } = await open('bengali.md');
  await loaded(page);
  const result = await page.evaluate(() => {
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = '64px "UV Noto Serif Bengali"';
    const width = (text) => ctx.measureText(text).width;
    const cases = { 'ক্ষ': ['ক', '্', 'ষ'], 'শ্রী': ['শ', '্', 'র', 'ী'], 'দ্ধ': ['দ', '্', 'ধ'] };
    const out = {};
    for (const [cluster, parts] of Object.entries(cases)) {
      const split = cluster.replace(/্/, '্‌');
      out[cluster] = { shaped: width(cluster), sumOfParts: parts.reduce((n, p) => n + width(p), 0), halantVisible: width(split) };
    }
    // A code point in the Bengali block that the font has no glyph for draws as the empty box or falls to another font: its width is the reference for "missing".
    out.missing = width('঄');
    out.ink = (() => {
      const canvas = document.createElement('canvas');
      canvas.width = 400; canvas.height = 120;
      const c = canvas.getContext('2d');
      c.fillStyle = '#fff'; c.fillRect(0, 0, 400, 120);
      c.fillStyle = '#000'; c.font = '64px "UV Noto Serif Bengali"'; c.fillText('ক্ষ', 10, 80);
      const data = c.getImageData(0, 0, 400, 120).data;
      let dark = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] < 128) dark += 1;
      return dark;
    })();
    return out;
  });
  for (const cluster of ['ক্ষ', 'শ্রী', 'দ্ধ']) {
    const r = result[cluster];
    assert.ok(r.shaped < r.sumOfParts - 1, `${cluster}: shaped ${r.shaped} must be narrower than the parts ${r.sumOfParts}`);
    assert.ok(r.halantVisible > r.shaped + 1 || cluster === 'শ্রী', `${cluster}: keeping the virama visible (ZWNJ) must be wider than the shaped conjunct`);
  }
  assert.ok(result.ink > 300, `the cluster drew ${result.ink} dark pixels`);
  await page.close();
});

test('page image: the font travels inside the image only for Bengali pages and draws the real glyphs', async () => {
  const { page } = await open('bengali.md');
  await loaded(page);
  const result = await page.evaluate(async () => {
    const make = (text) => {
      const el = document.createElement('div');
      el.style.cssText = 'font:56px "UV Noto Serif Bengali",serif;padding:8px;white-space:nowrap;';
      el.textContent = text;
      document.body.appendChild(el);
      return el;
    };
    const darkCount = (canvas) => {
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let dark = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] < 128) dark += 1;
      return dark;
    };
    const calls = [];
    const original = UVBengaliFont.embeddedFontFace;
    UVBengaliFont.embeddedFontFace = async (win) => { const css = await original(win); calls.push(css.length); return css; };
    const options = { width: 520, height: 100, scale: 1, css: '' };
    const bn = make('ক্ষ শ্রী দ্ধ');
    const latin = make('Latin only');
    const withFont = await UVPageRaster.rasterize(window, bn, options);
    const bengaliCalls = calls.length;
    const latinCanvas = await UVPageRaster.rasterize(window, latin, options);
    const latinCalls = calls.length - bengaliCalls;
    const ink = darkCount(withFont);
    const latinInk = darkCount(latinCanvas);
    // Same page with the font switched off: the image must then use a system Bengali font, so its pixels differ.
    UVBengaliFont.setMode(document, 'editor');
    const withoutFont = await UVPageRaster.rasterize(window, bn, options);
    const differs = withFont.toDataURL() !== withoutFont.toDataURL();
    const callsInEditor = calls.length - bengaliCalls - latinCalls;
    UVBengaliFont.embeddedFontFace = original;
    UVBengaliFont.setMode(document, 'notoSerif');
    return { bengaliCalls, latinCalls, callsInEditor, ink, latinInk, differs, embeddedBytes: calls[0] };
  });
  assert.equal(result.bengaliCalls, 1, 'a Bengali page asks for the embedded font');
  assert.equal(result.latinCalls, 0, 'a Latin page does not');
  assert.ok(result.embeddedBytes > 100 * 1024, 'the face carries the font as a data URI: ' + result.embeddedBytes);
  assert.ok(result.ink > 600, `the Bengali page image has ${result.ink} dark pixels, so glyphs were drawn`);
  assert.ok(result.latinInk > 300);
  assert.equal(result.differs, true, 'the embedded font must change the picture compared with the system font');
  await page.close();
});

test('Print of a Bengali Markdown page embeds the font; an English page does not', async () => {
  const run = async (file) => {
    const { page, errors } = await open(file);
    await loaded(page);
    await page.evaluate(() => {
      window.__bnFace = [];
      const original = UVBengaliFont.embeddedFontFace;
      UVBengaliFont.embeddedFontFace = async (win) => { const css = await original(win); window.__bnFace.push(css.startsWith('@font-face') && css.includes('data:font/woff2;base64,')); return css; };
      window.__lastPrint = null;
    });
    await page.click('#global-tb-print');
    await page.waitForFunction(() => window.__lastPrint, null, { timeout: 120000 });
    const result = await page.evaluate(() => ({ face: window.__bnFace, bytes: window.__lastPrint.bytes.length }));
    assert.deepEqual(errors, []);
    await page.close();
    return result;
  };
  const bengali = await run('bengali.md');
  assert.ok(bengali.face.length >= 1 && bengali.face.every(Boolean), JSON.stringify(bengali));
  assert.ok(bengali.bytes > 1000);
  const english = await run('english.md');
  assert.deepEqual(english.face, []);
});

test('HTML export embeds the font as a data URI only for a document that holds Bengali', async () => {
  const exportHtml = async (file) => {
    const { page } = await open(file);
    await loaded(page);
    await page.evaluate(() => { window.__lastExport = null; });
    await page.focus('#global-tb-pdf');
    await page.keyboard.press('ArrowDown');
    await page.waitForSelector('.uv-menu:not(.hidden)');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__lastExport, null, { timeout: 60000 });
    const html = Buffer.from(await page.evaluate(() => window.__lastExport.bytes)).toString('utf8');
    await page.close();
    return html;
  };
  const withBengali = await exportHtml('bengali.md');
  assert.match(withBengali, /@font-face\{font-family:"UV Noto Serif Bengali";src:url\("data:font\/woff2;base64,/);
  assert.ok(!/src="http|href="http|url\(["']?https?:/.test(withBengali), 'the export stays self-contained');
  assert.ok(withBengali.includes("font-src data:"));
  const without = await exportHtml('english.md');
  assert.ok(!without.includes('@font-face'));
});
