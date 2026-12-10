import { describe, it, expect } from 'vitest';
import { bibKeys, checkProject, outline, wordCount } from '../../src/latex/analysis';

describe('latex analysis', () => {
    it('lists headings with levels and lines, ignoring comments', () => {
        const items = outline('\\section{Intro}\n% \\section{Gone}\n\\subsection*{Aims \\textbf{here}}\n');
        expect(items).toEqual([{ level: 2, title: 'Intro', line: 1 }, { level: 3, title: 'Aims here', line: 3 }]);
    });

    it('finds undefined references, duplicate labels, missing and unused citations', () => {
        const src = [{ file: 'main.tex', text: '\\label{a}\n\\label{a}\nSee \\ref{b} and \\cref{a,c} \\cite{knuth,ghost}\n' }];
        const bib = [{ file: 'refs.bib', text: '@book{knuth, title={x}}\n@article{unused, title={y}}\n' }];
        const messages = checkProject(src, bib).map((d) => `${d.severity}:${d.file}:${d.line}:${d.message}`);
        expect(messages).toContain('warning:main.tex:2:Label "a" is defined more than once.');
        expect(messages).toContain('warning:main.tex:3:Reference to "b" has no matching \\label.');
        expect(messages).toContain('warning:main.tex:3:Reference to "c" has no matching \\label.');
        expect(messages).toContain('warning:main.tex:3:Citation "ghost" is not in the bibliography.');
        expect(messages).toContain('info:refs.bib:2:Bibliography entry "unused" is never cited.');
        expect(messages.some((m) => m.includes('"knuth"'))).toBe(false);
    });

    it('does not complain about citations when there is no bibliography at all', () => {
        expect(checkProject([{ file: 'm.tex', text: '\\cite{x}' }], [])).toEqual([]);
    });

    it('does not report unused entries when nocite star is used', () => {
        expect(checkProject([{ file: 'm.tex', text: '\\nocite{*}' }], [{ file: 'r.bib', text: '@book{k, title={t}}' }])).toEqual([]);
    });

    it('reads bib keys but not comment, string or preamble entries', () => {
        expect(bibKeys('@comment{x}\n@string{s="a"}\n@Article{ key1 ,\n', 'r.bib').map((k) => k.key)).toEqual(['key1']);
    });

    it('counts body words only', () => {
        const text = '\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\n\\section{Hello world}\nThis is \\textbf{good} text $x^2+y$ with a cite~\\cite{k}. % hidden words\n\\begin{equation}a=b\\end{equation}\n\\end{document}';
        expect(wordCount(text)).toBe(9);
    });
});
