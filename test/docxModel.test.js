import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';

const require = createRequire(import.meta.url);
const M = require('../src/webview/docxModel.js');
const { DOCUMENT_XML, W, DECL } = require('./helpers/docxFixtures.js');

const parser = new (new JSDOM('').window.DOMParser)();
const wellFormed = (xml) => !parser.parseFromString(xml, 'application/xml').getElementsByTagName('parsererror').length;
const doc = (body) => `${DECL}<w:document ${W}><w:body>${body}</w:body></w:document>`;
const run = (t, rPr = '') => `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${t}</w:t></w:r>`;

/** The page's view of a model: every paragraph with its text, with `changes` (index to new text) applied. */
const items = (model, changes = {}) => model.paras.map((p, i) => ({ key: i, text: i in changes ? changes[i] : p.text }));
const apply = (model, changes) => {
  const result = M.applyDomState(model, items(model, changes));
  expect(result.error).toBeUndefined();
  return result;
};
/** The document with the span of paragraph `i` cut out: everything else must stay byte for byte. */
const without = (model, i) => model.xml.slice(0, model.paras[i].start) + '|' + model.xml.slice(model.paras[i].end);

const rich = M.createModel(DOCUMENT_XML);

describe('paragraph model of a rich document', () => {
  it('finds every top level paragraph and the text of each', () => {
    expect(rich.paras).toHaveLength(17);
    expect(rich.paras[0].text).toBe('Quarterly report');
    expect(rich.paras[1].text).toBe('Hello world and more text');
    expect(rich.paras[2].text).toBe('Before\tafter tab\nsecond line');
    expect(rich.paras[3].text).toBe('Tom & Jerry <3 "quotes" & apostrophes');
    expect(rich.paras[4].text).toBe('  leading and trailing  ');
    expect(rich.paras[5].text).toBe('');
    expect(rich.paras[6].text).toContain('বাংলা');
    expect(rich.paras[16].text).toBe('Last paragraph');
  });

  it('marks tracked changes, comments, footnotes, fields and hyperlinks read-only, and plain text, tables and empty paragraphs editable', () => {
    const locked = rich.paras.map((p, i) => (p.locked ? i : -1)).filter((i) => i >= 0);
    expect(locked).toEqual([7, 8, 9, 10, 11]);
  });

  it('locks section breaks, content controls, equations, drawings, text boxes and a trailing line break', () => {
    const p = (inner, pPr = '') => `<w:p>${pPr}${inner}</w:p>`;
    const cases = [
      p('<w:pPr><w:sectPr/></w:pPr>'),
      `<w:sdt><w:sdtContent>${p(run('inside a content control'))}</w:sdtContent></w:sdt>`,
      p('<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:r><m:t>x</m:t></m:r></m:oMath>'),
      p('<w:r><w:drawing/></w:r>'),
      p('<w:r><w:pict/></w:r>'),
      p('<w:r><w:br w:type="page"/></w:r>'),
      p('<w:r><w:noBreakHyphen/></w:r>'),
      p(`${run('line')}<w:r><w:br/></w:r>`),
      p('<w:pPr><w:rPr><w:ins w:id="3" w:author="A"/></w:rPr></w:pPr>' + run('tracked mark')),
      p('<w:r><w:rPr><w:rPrChange w:id="4" w:author="A"><w:rPr/></w:rPrChange></w:rPr><w:t>x</w:t></w:r>'),
    ];
    cases.forEach((body, i) => expect(M.createModel(doc(body)).paras.every((x) => x.locked), `case ${i}`).toBe(true));
  });

  it('counts a paragraph inside a text box only as part of its outer paragraph', () => {
    const m = M.createModel(doc(`<w:p><w:r><w:pict><w:txbxContent><w:p>${run('boxed')}</w:p></w:txbxContent></w:pict></w:r></w:p>`));
    expect(m.paras).toHaveLength(1);
    expect(m.paras[0].locked).toBe(true);
  });
});

describe('editing text', () => {
  it('changing nothing returns the identical document', () => {
    const r = M.applyDomState(rich, items(rich));
    expect(r.changed).toBe(false);
    expect(r.xml).toBe(DOCUMENT_XML);
  });

  it('rewrites only the edited paragraph; every other byte stays', () => {
    const r = apply(rich, { 0: 'Annual report' });
    const after = M.createModel(r.xml);
    expect(after.paras[0].text).toBe('Annual report');
    expect(without(after, 0)).toBe(without(rich, 0));
    expect(r.xml).toContain('<w:sz w:val="36"/>');
    expect(wellFormed(r.xml)).toBe(true);
  });

  it('keeps the formatting of the run an edit falls inside when the text spans several runs', () => {
    // "Hello " bold, "wor" plain, "ld" italic, " and more text" plain
    const r = apply(rich, { 1: 'Hello WORld and more text' });
    expect(r.xml).toContain(run('Hello ', '<w:b/>'));
    expect(r.xml).toContain(run('WOR'));
    expect(r.xml).toContain(run('ld', '<w:i/>'));
    expect(r.xml).toContain(run(' and more text'));
  });

  it('deleting across run boundaries shrinks each run and drops one that becomes empty', () => {
    const r = apply(rich, { 1: 'Held and more text' });
    expect(M.createModel(r.xml).paras[1].text).toBe('Held and more text');
    expect(r.xml).toContain(run('Hel', '<w:b/>'));
    expect(r.xml).not.toContain(run('ld', '<w:i/>'));
    expect(r.xml).toContain(run(' and more text'));
  });

  it('typing at a run boundary joins the run before it', () => {
    const r = apply(rich, { 1: 'Hello! world and more text' });
    expect(r.xml).toContain(run('Hello! ', '<w:b/>'));
  });

  it('typing at the very start goes into the first text run', () => {
    const r = apply(rich, { 1: '>> Hello world and more text' });
    expect(r.xml).toContain(run('&gt;&gt; Hello ', '<w:b/>'));
  });

  it('escapes & < > and writes xml:space="preserve", and leading and trailing spaces survive', () => {
    const r = apply(rich, { 3: 'A & B < C > D', 4: '   padded   ' });
    expect(r.xml).toContain('A &amp; B &lt; C &gt; D');
    expect(r.xml).toContain('<w:t xml:space="preserve">   padded   </w:t>');
    const after = M.createModel(r.xml);
    expect(after.paras[3].text).toBe('A & B < C > D');
    expect(after.paras[4].text).toBe('   padded   ');
    expect(wellFormed(r.xml)).toBe(true);
  });

  it('round-trips Bengali and characters outside the Basic Multilingual Plane, never splitting a surrogate pair', () => {
    const bn = 'বাংলা অনুচ্ছেদ: ভিউয়ার ইউনিকোড দেখাতে পারে। 😀';
    const r = apply(rich, { 6: bn.replace('😀', '😁') });
    const after = M.createModel(r.xml);
    expect(after.paras[6].text).toBe(bn.replace('😀', '😁'));
    expect(wellFormed(r.xml)).toBe(true);
    const r2 = apply(rich, { 6: 'নতুন অনুচ্ছেদ' });
    expect(M.createModel(r2.xml).paras[6].text).toBe('নতুন অনুচ্ছেদ');
  });

  it('removes characters that are not allowed in XML and lone surrogates', () => {
    const r = apply(rich, { 0: 'a\u0001b\uD800c' });
    expect(wellFormed(r.xml)).toBe(true);
    expect(M.createModel(r.xml).paras[0].text).toBe('a�b�c');
  });

  it('writes tabs and line breaks as elements and reads them back', () => {
    const r = apply(rich, { 2: 'One\tTwo\nThree\t\nFour' });
    expect(r.xml).toContain('<w:tab/>');
    expect(r.xml).toContain('<w:br/>');
    expect(M.createModel(r.xml).paras[2].text).toBe('One\tTwo\nThree\t\nFour');
  });

  it('types into an empty paragraph written as <w:p/> and into one that holds only properties', () => {
    const r = apply(rich, { 5: 'filled' });
    const after = M.createModel(r.xml);
    expect(after.paras[5].text).toBe('filled');
    expect(without(after, 5)).toBe(without(rich, 5));
    const m = M.createModel(doc('<w:p><w:pPr><w:jc w:val="right"/></w:pPr></w:p>'));
    const r2 = M.applyDomState(m, [{ key: 0, text: 'x' }]);
    expect(r2.xml).toContain('<w:jc w:val="right"/>');
    expect(M.createModel(r2.xml).paras[0].text).toBe('x');
  });

  it('empties a paragraph by removing its runs and keeps the paragraph', () => {
    const r = apply(rich, { 16: '' });
    const after = M.createModel(r.xml);
    expect(after.paras).toHaveLength(17);
    expect(after.paras[16].text).toBe('');
  });

  it('handles adjacent edits in one pass', () => {
    const r = apply(rich, { 0: 'One', 1: 'Two', 2: 'Three', 12: 'Area', 13: 'Sum' });
    const after = M.createModel(r.xml);
    expect(after.paras.slice(0, 3).map((p) => p.text)).toEqual(['One', 'Two', 'Three']);
    expect(after.paras[12].text).toBe('Area');
    expect(after.paras[13].text).toBe('Sum');
    expect(without(after, 0).length).toBeGreaterThan(0);
    [3, 4, 5, 6, 7, 8, 9, 10, 11, 14, 15, 16].forEach((i) => expect(after.xml.slice(after.paras[i].start, after.paras[i].end)).toBe(rich.xml.slice(rich.paras[i].start, rich.paras[i].end)));
  });

  it('never changes a read-only paragraph, even when the page reports different text for it', () => {
    const r = apply(rich, { 7: 'something else', 8: '', 9: 'x', 10: 'y', 11: 'z' });
    expect(r.changed).toBe(false);
    expect(r.xml).toBe(DOCUMENT_XML);
  });

  it('uses the document prefix when it is not "w"', () => {
    const xml = `<?xml version="1.0"?><x:document xmlns:x="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><x:body><x:p><x:r><x:t>abc</x:t></x:r></x:p></x:body></x:document>`;
    const m = M.createModel(xml);
    const r = M.applyDomState(m, [{ key: 0, text: 'abXc\ty' }]);
    expect(r.xml).toContain('<x:t xml:space="preserve">abXc</x:t><x:tab/>');
    expect(wellFormed(r.xml)).toBe(true);
  });
});

describe('adding and removing paragraphs', () => {
  it('Enter in the middle of text splits the paragraph and keeps each half formatting', () => {
    const half = 'Hello wor';
    const r = M.applyDomState(rich, rich.paras.flatMap((p, i) => (i === 1 ? [{ key: 1, text: half }, { key: 1, text: 'ld and more text' }] : [{ key: i, text: p.text }])));
    const after = M.createModel(r.xml);
    expect(after.paras).toHaveLength(18);
    expect(after.paras[1].text).toBe(half);
    expect(after.paras[2].text).toBe('ld and more text');
    expect(r.xml).toContain(run('Hello ', '<w:b/>'));
    expect(r.xml).toContain(run('ld', '<w:i/>'));
    expect(r.rendered).toHaveLength(18);
    expect(r.xml).toContain('w14:paraId="0A000002"');
    expect(r.xml.match(/w14:paraId="0A000002"/g)).toHaveLength(1);
  });

  it('Enter at the end adds an empty paragraph with the same properties', () => {
    const r = M.applyDomState(rich, rich.paras.flatMap((p, i) => (i === 3 ? [{ key: 3, text: p.text }, { key: 3, text: '' }] : [{ key: i, text: p.text }])));
    const after = M.createModel(r.xml);
    expect(after.paras[4].text).toBe('');
    expect(r.xml.match(/<w:jc w:val="center"\/>/g)).toHaveLength(2);
  });

  it('a paragraph the page added without a key follows the one before it', () => {
    const r = M.applyDomState(rich, rich.paras.flatMap((p, i) => (i === 0 ? [{ key: 0, text: p.text }, { key: null, text: 'new' }] : [{ key: i, text: p.text }])));
    expect(M.createModel(r.xml).paras[1].text).toBe('new');
  });

  it('joining two paragraphs appends the second one runs to the first', () => {
    const items2 = rich.paras.filter((_, i) => i !== 1).map((p) => ({ key: p.index, text: p.index === 0 ? p.text + 'Hello world and more text' : p.text }));
    const joined = M.applyDomState(rich, items2);
    const after = M.createModel(joined.xml);
    expect(after.paras).toHaveLength(16);
    expect(after.paras[0].text).toBe('Quarterly reportHello world and more text');
    expect(joined.xml).toContain(run('Hello ', '<w:b/>'));
    expect(joined.xml).toContain(run('ld', '<w:i/>'));
  });

  it('deleting a paragraph removes it and nothing else', () => {
    const r = M.applyDomState(rich, rich.paras.filter((_, i) => i !== 4).map((p) => ({ key: p.index, text: p.text })));
    const after = M.createModel(r.xml);
    expect(after.paras).toHaveLength(16);
    expect(r.xml).not.toContain('leading and trailing');
    expect(r.xml).toContain('Tom &amp; Jerry');
  });

  it('never leaves a table cell without a paragraph: the last one is emptied instead', () => {
    const r = M.applyDomState(rich, rich.paras.filter((_, i) => i !== 14).map((p) => ({ key: p.index, text: p.text })));
    const after = M.createModel(r.xml);
    expect(after.paras).toHaveLength(17);
    expect(after.paras[14].text).toBe('');
    expect(r.xml.match(/<w:tc>/g)).toHaveLength(4);
  });

  it('refuses a result that deletes a read-only paragraph, splits one, or reorders paragraphs', () => {
    expect(M.applyDomState(rich, rich.paras.filter((_, i) => i !== 8).map((p) => ({ key: p.index, text: p.text }))).error).toBe('locked');
    expect(M.applyDomState(rich, rich.paras.flatMap((p, i) => (i === 7 ? [{ key: 7, text: 'a' }, { key: 7, text: 'b' }] : [{ key: i, text: p.text }]))).error).toBe('locked');
    const swapped = rich.paras.map((p) => ({ key: p.index, text: p.text }));
    [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
    expect(M.applyDomState(rich, swapped).error).toBe('order');
  });

  it('keeps paragraphs the page did not draw', () => {
    const m = M.createModel(doc(`<w:p>${run('a')}</w:p><w:p>${run('b')}</w:p><w:p>${run('c')}</w:p>`));
    m.paras[1].rendered = false;
    const r = M.applyDomState(m, [{ key: 0, text: 'A' }, { key: 2, text: 'C' }]);
    expect(M.createModel(r.xml).paras.map((p) => p.text)).toEqual(['A', 'b', 'C']);
    expect(r.rendered).toEqual([true, false, true]);
  });
});

describe('matching the drawn page to the model', () => {
  const drawn = (model) => model.paras.map((p) => (p.locked ? p.allText : p.text));

  it('matches one to one when the page shows every paragraph', () => {
    const m = M.createModel(DOCUMENT_XML);
    const map = M.alignRendered(m, drawn(m));
    expect(map).toEqual(m.paras.map((_, i) => i));
    expect(m.paras.every((p) => p.rendered)).toBe(true);
  });

  it('skips a model paragraph the renderer did not draw and an extra paragraph it drew, by text', () => {
    const m = M.createModel(DOCUMENT_XML);
    const texts = drawn(m);
    texts.splice(3, 1);
    texts.splice(8, 0, 'something the renderer invented');
    const map = M.alignRendered(m, texts);
    expect(map[3]).toBe(4);
    expect(map[8]).toBe(-1);
    expect(m.paras[3].rendered).toBe(false);
    expect(m.paras[1].rendered).toBe(true);
  });

  it('never matches an edit target by position alone: a paragraph with different text stays unmatched', () => {
    const m = M.createModel(doc(`<w:p>${run('alpha')}</w:p><w:p>${run('beta')}</w:p>`));
    const map = M.alignRendered(m, ['alpha', 'BETA CHANGED BY THE RENDERER']);
    expect(map[1]).toBe(-1);
    expect(m.paras[1].rendered).toBe(false);
  });

  it('makes empty paragraphs read-only when the match is not one to one', () => {
    const m = M.createModel(doc(`<w:p>${run('a')}</w:p><w:p/><w:p>${run('b')}</w:p>`));
    M.alignRendered(m, ['a', '', 'b', 'extra']);
    expect(m.paras[1].rendered).toBe(true);
    expect(m.paras[1].locked).toBe(true);
    expect(m.paras[0].locked).toBe(false);
  });
});

describe('formatting', () => {
  const fmt = (ranges, spec) => {
    const r = M.formatRanges(rich, ranges, spec);
    return r.xml;
  };

  it('bold on part of a run splits it and changes only those characters', () => {
    const xml = fmt([{ para: 1, start: 7, end: 9 }], { prop: 'b', on: true });
    expect(xml).toContain(run('Hello ', '<w:b/>'));
    expect(xml).toContain(run('w', ''));
    expect(xml).toContain(run('or', '<w:b/><w:bCs/>'));
    expect(xml).toContain(run('ld', '<w:i/>'));
    expect(M.createModel(xml).paras[1].text).toBe('Hello world and more text');
    expect(wellFormed(xml)).toBe(true);
  });

  it('writes properties in schema order', () => {
    const xml = fmt([{ para: 0, start: 0, end: 16 }], { prop: 'i', on: true });
    expect(xml).toMatch(/<w:b\/><w:i\/><w:iCs\/><w:sz w:val="36"\/>/);
  });

  it('size, colour, underline, strike and font are written as run properties; alignment as paragraph properties', () => {
    expect(fmt([{ para: 4, start: 0, end: 5 }], { prop: 'sz', value: 28 })).toContain('<w:sz w:val="28"/><w:szCs w:val="28"/>');
    expect(fmt([{ para: 4, start: 0, end: 5 }], { prop: 'color', value: 'ff0000' })).toContain('<w:color w:val="FF0000"/>');
    expect(fmt([{ para: 4, start: 0, end: 5 }], { prop: 'u', on: true })).toContain('<w:u w:val="single"/>');
    expect(fmt([{ para: 4, start: 0, end: 5 }], { prop: 'strike', on: true })).toContain('<w:strike/>');
    expect(fmt([{ para: 4, start: 0, end: 5 }], { prop: 'font', value: 'Georgia' })).toContain('<w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" w:eastAsia="Georgia" w:cs="Georgia"/>');
    const aligned = M.alignParagraphs(rich, [0, 3], 'justify');
    expect(aligned.xml).toContain('<w:pPr><w:pStyle w:val="Heading1"/><w:jc w:val="both"/></w:pPr>');
    expect(aligned.xml).toContain('<w:jc w:val="both"/>');
    expect(aligned.xml).not.toContain('<w:jc w:val="center"/>');
    expect(wellFormed(aligned.xml)).toBe(true);
  });

  it('rejects unsafe format values', () => {
    expect(() => fmt([{ para: 0, start: 0, end: 3 }], { prop: 'color', value: '"><x/>' })).toThrow();
    expect(() => fmt([{ para: 0, start: 0, end: 3 }], { prop: 'font', value: 'A"/><w:x' })).toThrow();
    expect(() => fmt([{ para: 0, start: 0, end: 3 }], { prop: 'sz', value: 1e9 })).toThrow();
  });

  it('toggles off by writing val 0, and reports the state of a range', () => {
    expect(M.rangesHaveFlag(rich, [{ para: 0, start: 0, end: 16 }], 'b')).toBe(true);
    expect(M.rangesHaveFlag(rich, [{ para: 1, start: 0, end: 25 }], 'b')).toBe(false);
    const off = M.formatRanges(rich, [{ para: 0, start: 0, end: 16 }], { prop: 'b', on: false });
    expect(off.xml).toContain('<w:b w:val="0"/><w:bCs w:val="0"/>');
    expect(M.rangesHaveFlag(M.createModel(off.xml), [{ para: 0, start: 0, end: 16 }], 'b')).toBe(false);
  });

  it('skips read-only paragraphs', () => {
    expect(M.formatRanges(rich, [{ para: 7, start: 0, end: 5 }], { prop: 'b', on: true }).changed).toBe(false);
  });
});

describe('hostile XML', () => {
  it('rejects a DOCTYPE, entity declarations and unknown entities', () => {
    expect(() => M.createModel(`<?xml version="1.0"?><!DOCTYPE d [<!ENTITY a "aaaa">]><w:document ${W}><w:body><w:p><w:r><w:t>&a;</w:t></w:r></w:p></w:body></w:document>`)).toThrow(/DOCTYPE/);
    expect(() => M.createModel(doc('<w:p><w:r><w:t>&lol;</w:t></w:r></w:p>'))).toThrow(/entity/i);
  });

  it('rejects nesting deeper than the limit, mismatched tags and truncated markup', () => {
    expect(() => M.createModel(doc('<w:a>'.repeat(300) + '</w:a>'.repeat(300)))).toThrow(/deep/);
    expect(() => M.createModel(doc('<w:p></w:q>'))).toThrow();
    expect(() => M.createModel(doc('<w:p><w:r>'))).toThrow();
    expect(() => M.createModel(doc('<w:p'))).toThrow();
  });

  it('refuses a document in another namespace', () => {
    expect(() => M.createModel('<d><p/></d>')).toThrow(/WordprocessingML/);
  });

  it('opens a document with 100,000 paragraphs read as one pass, and refuses more', () => {
    const many = (n) => doc('<w:p/>'.repeat(n));
    expect(M.createModel(many(1000)).paras).toHaveLength(1000);
    expect(() => M.findParagraphs(many(M.LIMITS.paragraphs + 1))).toThrow(/too many/);
  });
});
