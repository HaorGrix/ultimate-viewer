import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { allOutputsNotebook, legacyNotebook, hostileNotebook, deepNestingNotebookText } from '../scripts/notebook-samples.mjs';

const require = createRequire(import.meta.url);
const Nb = require('../src/webview/notebookCore.js');

const text = (value) => JSON.stringify(value);
const parse = (value) => Nb.parseNotebook(typeof value === 'string' ? value : text(value));
const ESC = '\u001b';

describe('nbformat 4', () => {
    it('normalises cells, sources and outputs', () => {
        const nb = parse(allOutputsNotebook());
        expect(nb.format).toBe(4);
        expect(nb.minor).toBe(5);
        expect(nb.language).toBe('python');
        expect(nb.cells.map((c) => c.type)).toEqual(['markdown', 'code', 'markdown', 'code', 'code', 'code', 'markdown', 'code', 'markdown', 'code', 'raw']);
        const stream = nb.cells[1].outputs;
        expect(stream[0]).toMatchObject({ kind: 'stream', name: 'stdout' });
        expect(stream[0].text.startsWith('hello from stdout\n')).toBe(true);
        expect(stream[1]).toMatchObject({ kind: 'stream', name: 'stderr' });
        expect(nb.cells[3].outputs[0]).toMatchObject({ kind: 'result', executionCount: 2 });
        expect(nb.cells[3].outputs[0].data['text/plain']).toBe('   a  b\n0  1  2');
        expect(nb.cells[4].outputs.every((o) => o.kind === 'display')).toBe(true);
        expect(nb.cells[5].outputs[0]).toMatchObject({ kind: 'error', ename: 'ZeroDivisionError' });
        expect(nb.cells[5].outputs[0].traceback).toHaveLength(4);
    });

    it('joins array sources and keeps JSON data as an object', () => {
        const nb = parse({ nbformat: 4, metadata: {}, cells: [
            { cell_type: 'code', source: ['a = 1\n', 'b = 2'], outputs: [{ output_type: 'display_data', data: { 'application/json': { x: [1] } } }] },
        ] });
        expect(nb.cells[0].source).toBe('a = 1\nb = 2');
        expect(nb.cells[0].outputs[0].data['application/json']).toEqual({ x: [1] });
    });

    it('tolerates missing and wrong fields', () => {
        const nb = parse({ cells: [
            null, 7, 'text',
            { cell_type: 'markdown' },
            { cell_type: 'code', source: 42, outputs: 'nope', execution_count: 'x' },
            { cell_type: 'code', source: 'x', outputs: [null, { output_type: 'mystery' }, { output_type: 'stream' }, { output_type: 'error' }, { output_type: 'execute_result', data: 'oops', execution_count: 1.5 }] },
            { cell_type: 'strange', source: 'raw?' },
        ] });
        expect(nb.warnings).toContain('no-format');
        expect(nb.cells.map((c) => c.type)).toEqual(['markdown', 'code', 'code', 'raw']);
        expect(nb.cells[1]).toMatchObject({ source: '', outputs: [], executionCount: null });
        expect(nb.cells[2].outputs.map((o) => o.kind)).toEqual(['stream', 'error', 'result']);
        expect(nb.cells[2].outputs[0]).toMatchObject({ name: 'stdout', text: '' });
        expect(nb.cells[2].outputs[2]).toMatchObject({ executionCount: null });
        expect(Object.keys(nb.cells[2].outputs[2].data)).toEqual([]);
    });

    it('finds the language in the kernel spec or language info, and tolerates its absence', () => {
        expect(parse({ nbformat: 4, cells: [], metadata: { kernelspec: { language: 'R' } } }).language).toBe('r');
        expect(parse({ nbformat: 4, cells: [], metadata: { language_info: { name: 'Julia' }, kernelspec: { language: 'x' } } }).language).toBe('julia');
        expect(parse({ nbformat: 4, cells: [] }).language).toBe('');
        expect(parse({ nbformat: 4, cells: [], metadata: 'broken' }).language).toBe('');
    });

    it('warns about an unknown nbformat but still reads it', () => {
        const nb = parse({ nbformat: 9, cells: [{ cell_type: 'markdown', source: 'hi' }] });
        expect(nb.warnings).toContain('unknown-format');
        expect(nb.cells).toHaveLength(1);
    });

    it('ignores widget state and cell metadata', () => {
        const nb = parse(hostileNotebook());
        expect(JSON.stringify(nb)).not.toContain('EvilModel');
    });

    it('leaves out cells and outputs beyond the caps and says how many', () => {
        const many = parse({ nbformat: 4, cells: Array.from({ length: Nb.MAX_CELLS + 7 }, () => ({ cell_type: 'raw', source: 'x' })) });
        expect(many.cells).toHaveLength(Nb.MAX_CELLS);
        expect(many.cellsOmitted).toBe(7);
        const noisy = parse({ nbformat: 4, cells: [{ cell_type: 'code', source: '', outputs: Array.from({ length: Nb.MAX_OUTPUTS_PER_CELL + 3 }, () => ({ output_type: 'stream', text: 'x' })) }] });
        expect(noisy.cells[0].outputs).toHaveLength(Nb.MAX_OUTPUTS_PER_CELL);
        expect(noisy.cells[0].outputsOmitted).toBe(3);
    });

    it('does not let a __proto__ mime type reach the prototype', () => {
        const nb = parse('{"nbformat":4,"cells":[{"cell_type":"code","source":"","outputs":[{"output_type":"display_data","data":{"__proto__":"x","text/plain":"ok","constructor/x":"y"}}]}]}');
        const data = nb.cells[0].outputs[0].data;
        expect(Object.getPrototypeOf(data)).toBeNull();
        expect(Object.keys(data).sort()).toEqual(['constructor/x', 'text/plain']);
        expect({}.polluted).toBeUndefined();
    });
});

describe('nbformat 3', () => {
    it('converts worksheets, heading cells, input and old output names', () => {
        const nb = parse(legacyNotebook());
        expect(nb.format).toBe(3);
        expect(nb.language).toBe('python');
        expect(nb.cells.map((c) => c.type)).toEqual(['markdown', 'markdown', 'code', 'code']);
        expect(nb.cells[0].source).toBe('## Legacy notebook');
        expect(nb.cells[2]).toMatchObject({ source: 'print(1 + 1)1 + 1', executionCount: 1 });
        expect(nb.cells[2].outputs[0]).toMatchObject({ kind: 'stream', name: 'stdout', text: '2\n' });
        expect(nb.cells[2].outputs[1]).toMatchObject({ kind: 'result', executionCount: 1 });
        expect(Object.keys(nb.cells[2].outputs[1].data).sort()).toEqual(['image/png', 'text/plain']);
        expect(nb.cells[3].outputs[0]).toMatchObject({ kind: 'error', ename: 'ZeroDivisionError' });
    });

    it('reads several worksheets in order and tolerates a bad one', () => {
        const nb = parse({ nbformat: 3, worksheets: [{ cells: [{ cell_type: 'markdown', source: 'a' }] }, 'junk', { cells: [{ cell_type: 'markdown', source: 'b' }] }] });
        expect(nb.cells.map((c) => c.source)).toEqual(['a', 'b']);
    });

    it('clamps the level of a heading cell', () => {
        expect(parse({ nbformat: 3, worksheets: [{ cells: [{ cell_type: 'heading', level: 99, source: 'x' }, { cell_type: 'heading', source: 'y' }] }] }).cells.map((c) => c.source)).toEqual(['###### x', '# y']);
    });
});

describe('rejecting files', () => {
    it.each([
        ['not JSON', '{nope', 'not-json'],
        ['an array', '[]', 'not-notebook'],
        ['a number', '5', 'not-notebook'],
        ['JSON without cells', '{"hello": 1}', 'not-notebook'],
        ['null', 'null', 'not-notebook'],
    ])('%s', (name, source, code) => {
        expect(() => parse(source)).toThrowError(Nb.NotebookError);
        try { parse(source); } catch (error) { expect(error.code).toBe(code); }
    });

    it('refuses a file over the cap before parsing it', () => {
        const big = new Uint8Array(Nb.MAX_BYTES + 1);
        try { Nb.parseNotebook(big); expect.unreachable(); } catch (error) { expect(error.code).toBe('too-large'); expect(error.vars.mb).toBe(50); }
    });

    it('strips a byte order mark and reads bytes as well as strings', () => {
        const bytes = new TextEncoder().encode('﻿{"nbformat":4,"cells":[]}');
        expect(Nb.parseNotebook(bytes).cells).toEqual([]);
    });

    it('never throws anything but a NotebookError for a deeply nested file', () => {
        let outcome;
        try { outcome = Nb.parseNotebook(deepNestingNotebookText()); } catch (error) { outcome = error; }
        if (outcome instanceof Error) expect(outcome.code).toBe('too-deep');
        else expect(outcome.cells).toHaveLength(1);
    });
});

describe('choosing a representation', () => {
    const data = (...mimes) => Object.fromEntries(mimes.map((m) => [m, 'x']));

    it('puts the richest first and plain text last', () => {
        expect(Nb.candidates(data('text/plain', 'image/png', 'text/html', 'application/json')).order).toEqual(['text/html', 'image/png', 'application/json', 'text/plain']);
    });

    it('flags JavaScript and widgets as not run, and never offers them', () => {
        const result = Nb.candidates(data('application/javascript', 'application/vnd.jupyter.widget-view+json', 'text/plain'));
        expect(result.executable).toBe(true);
        expect(result.order).toEqual(['text/plain']);
        expect(Nb.candidates(data('text/javascript')).order).toEqual([]);
        expect(Nb.candidates(data('text/plain')).executable).toBe(false);
    });

    it('offers other JSON types as a tree but not a widget', () => {
        expect(Nb.candidates(data('application/vnd.plotly.v1+json')).order).toEqual(['application/vnd.plotly.v1+json']);
        expect(Nb.candidates(data('application/vnd.jupyter.widget-state+json')).order).toEqual([]);
    });
});

describe('embedded images', () => {
    const png = allOutputsNotebook().cells[4].outputs[0].data['image/png'];
    const gif = allOutputsNotebook().cells[4].outputs[1].data['image/gif'];

    it('accepts a real PNG and GIF and builds a data URL', () => {
        const result = Nb.imageDataUrl('image/png', png);
        expect(result).toMatchObject({ ok: true, bytes: 70 });
        expect(result.url.startsWith('data:image/png;base64,iVBOR')).toBe(true);
        expect(Nb.imageDataUrl('image/gif', gif).ok).toBe(true);
        expect(Nb.imageSize('image/png', png)).toEqual({ width: 1, height: 1 });
        expect(Nb.imageSize('image/gif', gif)).toEqual({ width: 1, height: 1 });
    });

    it('tolerates line breaks inside the base64', () => {
        expect(Nb.imageDataUrl('image/png', png.slice(0, 20) + '\n' + png.slice(20)).ok).toBe(true);
    });

    it('refuses data that is not base64, not an image, or the wrong type', () => {
        expect(Nb.imageDataUrl('image/png', '!!!not base64!!!')).toMatchObject({ ok: false, reason: 'invalid' });
        expect(Nb.imageDataUrl('image/png', '')).toMatchObject({ ok: false, reason: 'invalid' });
        expect(Nb.imageDataUrl('image/png', Buffer.from('<script>alert(1)</script>').toString('base64'))).toMatchObject({ ok: false, reason: 'invalid' });
        expect(Nb.imageDataUrl('image/jpeg', png)).toMatchObject({ ok: false, reason: 'invalid' });
        expect(Nb.imageDataUrl('image/svg+xml', png)).toMatchObject({ ok: false, reason: 'unsupported' });
        expect(Nb.imageDataUrl('text/html', png)).toMatchObject({ ok: false, reason: 'unsupported' });
    });

    it('refuses an image over the cap without copying or decoding it, even a claimed 2 GB one', () => {
        const claimed = 'A'.repeat(Math.ceil((2 * 1024 * 1024 * 1024 * 4) / 3 / 64)); // a 128 MB string standing in for 2 GB: far over the cap
        const started = performance.now();
        expect(Nb.imageDataUrl('image/png', claimed)).toMatchObject({ ok: false, reason: 'too-large' });
        expect(performance.now() - started).toBeLessThan(50);
        expect(Nb.imageDataUrl('image/png', 'A'.repeat(15000000))).toMatchObject({ ok: false, reason: 'too-large' });
    });

    it('refuses an image that would exceed what is left of the notebook budget', () => {
        expect(Nb.imageDataUrl('image/png', png, { remaining: 10 })).toMatchObject({ ok: false, reason: 'too-large' });
        expect(Nb.imageDataUrl('image/png', png, { remaining: 1000 }).ok).toBe(true);
    });

    it('refuses a header that claims a decompression bomb', () => {
        const bomb = hostileNotebook().cells[1].outputs[2].data['image/png'];
        expect(Nb.imageSize('image/png', bomb)).toEqual({ width: 40000, height: 40000 });
        expect(Nb.imageDataUrl('image/png', bomb)).toMatchObject({ ok: false, reason: 'too-many-pixels' });
    });

    it('reads the size of a JPEG from its frame header', () => {
        const jpeg = allOutputsNotebook().cells[4].outputs[2].data['image/jpeg'];
        expect(Nb.imageSize('image/jpeg', jpeg)).toEqual({ width: 1, height: 1 });
    });
});

describe('ANSI colours', () => {
    it('splits styled runs and carries colour as data', () => {
        const spans = Nb.parseAnsi(`plain ${ESC}[31mred${ESC}[0m ${ESC}[1;32mbold green${ESC}[0m`);
        expect(spans.map((s) => s.text)).toEqual(['plain ', 'red', ' ', 'bold green']);
        expect(spans[1].style.fg).toEqual({ i: 1 });
        expect(spans[3].style).toMatchObject({ fg: { i: 2 }, bold: true });
        expect(spans[2].style.fg).toBeNull();
    });

    it('handles bright, background, 256-colour and truecolor codes', () => {
        const [a, b, c, d] = Nb.parseAnsi(`${ESC}[91mA${ESC}[0m${ESC}[42mB${ESC}[0m${ESC}[38;5;208mC${ESC}[0m${ESC}[38;2;10;200;250;48;2;1;2;3mD`);
        expect(a.style.fg).toEqual({ i: 9 });
        expect(b.style.bg).toEqual({ i: 2 });
        expect(c.style.fg).toEqual({ rgb: [255, 135, 0] });
        expect(d.style.fg).toEqual({ rgb: [10, 200, 250] });
        expect(d.style.bg).toEqual({ rgb: [1, 2, 3] });
        expect(Nb.xterm256(9)).toEqual({ i: 9 });
        expect(Nb.xterm256(244)).toEqual({ rgb: [128, 128, 128] });
    });

    it('turns styles on and off', () => {
        const spans = Nb.parseAnsi(`${ESC}[1;3;4;9mX${ESC}[22;23;24;29mY${ESC}[7mZ${ESC}[27mW${ESC}[31;39mV`);
        expect(spans[0].style).toMatchObject({ bold: true, italic: true, underline: true, strike: true });
        expect(spans[1].style).toMatchObject({ bold: false, italic: false, underline: false, strike: false });
        expect(spans[2].style.inverse).toBe(true);
        expect(spans[3].style.inverse).toBe(false);
        expect(spans.map((s) => s.text)).toEqual(['X', 'Y', 'Z', 'WV']);
        expect(spans[3].style.fg).toBeNull();
    });

    it('treats an empty parameter list as reset', () => {
        expect(Nb.parseAnsi(`${ESC}[31mA${ESC}[mB`)[1].style.fg).toBeNull();
    });

    it('clamps and ignores nonsense instead of breaking', () => {
        const spans = Nb.parseAnsi(`${ESC}[38;2;999;-1;abc;mA${ESC}[999999999mB${ESC}[48;5;99999mC${ESC}[38;5mD`);
        const joined = spans.map((s) => s.text).join('');
        expect(joined).not.toContain(ESC);
        for (const letter of 'ABCD') expect(joined).toContain(letter);
        for (const span of spans) {
            for (const spec of [span.style.fg, span.style.bg]) {
                if (spec && spec.rgb) spec.rgb.forEach((v) => { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(255); });
            }
        }
    });

    it('drops other escape sequences, operating system commands and control characters', () => {
        const text = `a${ESC}[2Jb${ESC}[?25lc${ESC}]8;;javascript:alert(1)\u0007link${ESC}]8;;\u0007d${ESC}]0;title${ESC}\\e\u0007f\u0008g${ESC}Mh${ESC}`;
        expect(Nb.stripAnsi(text)).toBe('abclinkdefgh');
    });

    it('returns markup as plain text, never as nodes', () => {
        const spans = Nb.parseAnsi('<script>alert(1)</script><img src=x onerror=alert(1)>');
        expect(spans).toHaveLength(1);
        expect(spans[0].text).toBe('<script>alert(1)</script><img src=x onerror=alert(1)>');
    });

    it('handles an unterminated sequence and a lone escape at the end', () => {
        expect(Nb.stripAnsi(`ok${ESC}[31`)).toBe('ok');
        expect(Nb.stripAnsi(`ok${ESC}`)).toBe('ok');
        expect(Nb.stripAnsi(`ok${ESC}]unterminated`)).toBe('ok');
    });

    it('applies carriage returns the way a terminal shows a progress bar', () => {
        expect(Nb.applyCarriageReturns('10%\r50%\r100%\ndone')).toBe('100%\ndone');
        expect(Nb.applyCarriageReturns('abcdef\rxy')).toBe('xycdef');
        expect(Nb.applyCarriageReturns('a\r\nb')).toBe('a\nb');
        expect(Nb.applyCarriageReturns('no returns')).toBe('no returns');
        expect(Nb.applyCarriageReturns(`${ESC}[31mone${ESC}[0m\rtwo`)).toBe('two');
    });

    it('converts a large stream quickly', () => {
        const big = `${ESC}[31mred${ESC}[0m text `.repeat(100000);
        const started = performance.now();
        const spans = Nb.parseAnsi(big);
        expect(performance.now() - started).toBeLessThan(8000);
        expect(spans.length).toBe(200000);
    });
});

describe('text and headings helpers', () => {
    it('truncates on a line boundary when one is near', () => {
        const cut = Nb.truncate('line1\nline2\nline3\nline4', 20);
        expect(cut.text).toBe('line1\nline2\nline3');
        expect(cut.omitted).toBe(6);
        expect(Nb.truncate('short', 100)).toEqual({ text: 'short', omitted: 0 });
        expect(Nb.truncate('x'.repeat(100), 10).text).toHaveLength(10);
    });

    it('lists headings and skips fenced code', () => {
        const source = '# One\n\ntext\n```python\n# not a heading\n```\n## Two ##\n#nospace\n   ### Three\n~~~\n# also not\n~~~\n';
        expect(Nb.markdownHeadings(source)).toEqual([{ depth: 1, text: 'One' }, { depth: 2, text: 'Two' }, { depth: 3, text: 'Three' }]);
    });
});
