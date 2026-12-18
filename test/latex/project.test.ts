import { normalize, sep } from 'node:path';
import { describe, it, expect } from 'vitest';
import { bibliographyFiles, findRoot, includedFiles, isRootDocument, magicRoot, projectFiles, type ProjectFs } from '../../src/latex/project';

/** Paths in these tests are written POSIX style and normalised to the platform, as the real file system sees them. */
const p = (path: string): string => normalize(path);

function fakeFs(input: Record<string, string>): ProjectFs {
    const files = Object.fromEntries(Object.entries(input).map(([path, text]) => [p(path), text]));
    return {
        read: (path) => files[p(path)],
        list: (dir) => {
            const prefix = `${p(dir)}${sep}`;
            return Object.keys(files).filter((f) => f.startsWith(prefix) && !f.slice(prefix.length).includes(sep)).map((f) => f.slice(prefix.length));
        },
    };
}

describe('latex project roots', () => {
    const files = {
        '/p/main.tex': '\\documentclass{article}\n\\begin{document}\n\\input{sections/intro}\n% \\input{old}\n\\include{sections/method}\n\\bibliography{refs,more}\n\\end{document}',
        '/p/sections/intro.tex': 'Intro \\input{sections/deep}',
        '/p/sections/deep.tex': 'Deep',
        '/p/sections/method.tex': '% !TEX root = ../main.tex\nMethod',
    };
    const fs = fakeFs(files);

    it('a document with \\documentclass is its own root', () => expect(findRoot(p('/p/main.tex'), fs)).toBe(p('/p/main.tex')));
    it('a magic comment names the root', () => expect(findRoot(p('/p/sections/method.tex'), fs)).toBe(p('/p/main.tex')));
    it('a part with no comment finds the document that includes it', () => expect(findRoot(p('/p/sections/intro.tex'), fs)).toBe(p('/p/main.tex')));
    it('finds the including root from a parent folder', () => {
        const nested = fakeFs({ ...files, '/p/sections/intro.tex': 'Intro' });
        expect(findRoot(p('/p/sections/intro.tex'), nested)).toBe(p('/p/main.tex'));
    });
    it('ignores commented-out documentclass and inputs', () => {
        expect(isRootDocument('% \\documentclass{x}')).toBe(false);
        expect(includedFiles('\\input{a} % \\input{b}\n\\include{c}')).toEqual(['a', 'c']);
    });
    it('lists the whole project once, including nested inputs', () => {
        expect(projectFiles(p('/p/main.tex'), fs)).toEqual([p('/p/main.tex'), p('/p/sections/intro.tex'), p('/p/sections/deep.tex'), p('/p/sections/method.tex')]);
    });
    it('survives a cycle', () => {
        const loop = fakeFs({ '/p/a.tex': '\\documentclass{x}\\input{b}', '/p/b.tex': '\\input{a}' });
        expect(projectFiles(p('/p/a.tex'), loop)).toEqual([p('/p/a.tex'), p('/p/b.tex')]);
    });
    it('reads bibliography files with and without extension', () => {
        expect(bibliographyFiles('\\bibliography{refs,more.bib}', p('/p'))).toEqual([p('/p/refs.bib'), p('/p/more.bib')]);
        expect(bibliographyFiles('\\addbibresource{x.bib}', p('/p'))).toEqual([p('/p/x.bib')]);
    });
    it('reads a magic comment relative to the file', () => expect(magicRoot('% !TEX root = ../main.tex', p('/p/sections/a.tex'))).toBe(p('/p/main.tex')));
});
