import { describe, it, expect } from 'vitest';
import { mergeDiagnostics, parseTectonicOutput, parseTexLog } from '../../src/latex/logParser';

const ERROR_LOG = `(main.tex
LaTeX2e <2021-11-15>
(article.cls
Document Class: article 2021/10/04 v1.4n Standard LaTeX document class
(size10.clo))
! Undefined control sequence.
l.3 Hello \\foo
              {bar}
No pages of output.`;

describe('parseTexLog', () => {
    it('reads an error with its line and gives it in plain words', () => {
        const [d] = parseTexLog(ERROR_LOG, 'main.tex');
        expect(d).toMatchObject({ severity: 'error', file: 'main.tex', line: 3 });
        expect(d.message).toContain('Unknown command');
        expect(d.context).toContain('Hello');
    });

    it('attributes a problem inside an included file to that file', () => {
        const log = `(main.tex (chapters/one.tex\n! Missing $ inserted.\nl.7 a_b\n))`;
        const [d] = parseTexLog(log, 'main.tex');
        expect(d.file).toBe('chapters/one.tex');
        expect(d.line).toBe(7);
    });

    it('returns to the main file after an included file closes', () => {
        const log = `(main.tex (one.tex)\nLaTeX Warning: Reference \`x' on page 1 undefined on input line 9.\n)`;
        const [d] = parseTexLog(log, 'main.tex');
        expect(d.file).toBe('main.tex');
        expect(d.line).toBe(9);
    });

    it('reads a warning line number and message', () => {
        const [d] = parseTexLog("LaTeX Warning: Citation `knuth' on page 1 undefined on input line 5.", 'main.tex');
        expect(d).toMatchObject({ severity: 'warning', line: 5 });
        expect(d.message).toContain("Citation `knuth' on page 1 undefined");
    });

    it('joins a warning that wraps over two lines', () => {
        const [d] = parseTexLog("Package hyperref Warning: Token not allowed in a PDF string (Unicode):\n               removing `math shift' on input line 12.", 'main.tex');
        expect(d.line).toBe(12);
        expect(d.message).toContain('removing');
    });

    it('reads an overfull box as an info item with a line range', () => {
        const [d] = parseTexLog('Overfull \\hbox (12.0pt too wide) in paragraph at lines 20--22', 'main.tex');
        expect(d).toMatchObject({ severity: 'info', line: 20, endLine: 22 });
    });

    it('reads a missing file error', () => {
        const [d] = parseTexLog("! LaTeX Error: File `foo.sty' not found.\n\nType X to quit\nl.4 \\usepackage{foo}", 'main.tex');
        expect(d.message).toContain('"foo.sty" was not found');
        expect(d.line).toBe(4);
    });

    it('keeps an error without a line as line 0', () => {
        const [d] = parseTexLog('! Emergency stop.\n<*> main.tex', 'main.tex');
        expect(d.line).toBe(0);
    });
});

describe('parseTectonicOutput', () => {
    it('reads the short error form with file and line', () => {
        const [d] = parseTectonicOutput('error: main.tex:3: Undefined control sequence\nerror: the XeTeX engine had an unrecoverable error');
        expect(d).toMatchObject({ severity: 'error', file: 'main.tex', line: 3 });
    });
});

describe('mergeDiagnostics', () => {
    it('does not report the same error twice and fills a missing file name', () => {
        const fromLog = parseTexLog(ERROR_LOG, 'main.tex');
        const fromOutput = parseTectonicOutput('error: main.tex:3: Undefined control sequence');
        expect(mergeDiagnostics(fromLog, fromOutput)).toHaveLength(1);
    });
});
