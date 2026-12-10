import { describe, it, expect } from 'vitest';
import { bibliographyFiles, findRoot, includedFiles, isRootDocument, magicRoot, projectFiles, type ProjectFs } from '../../src/latex/project';

function fakeFs(files: Record<string, string>): ProjectFs {
    return {
        read: (p) => files[p],
        list: (dir) => Object.keys(files).filter((f) => f.startsWith(`${dir}/`) && !f.slice(dir.length + 1).includes('/')).map((f) => f.slice(dir.length + 1)),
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

    it('a document with \\documentclass is its own root', () => expect(findRoot('/p/main.tex', fs)).toBe('/p/main.tex'));
    it('a magic comment names the root', () => expect(findRoot('/p/sections/method.tex', fs)).toBe('/p/main.tex'));
    it('a part with no comment finds the document that includes it', () => expect(findRoot('/p/sections/intro.tex', fs)).toBe('/p/main.tex'));
    it('finds the including root from a parent folder', () => {
        const nested = fakeFs({ ...files, '/p/sections/intro.tex': 'Intro' });
        expect(findRoot('/p/sections/intro.tex', nested)).toBe('/p/main.tex');
    });
    it('ignores commented-out documentclass and inputs', () => {
        expect(isRootDocument('% \\documentclass{x}')).toBe(false);
        expect(includedFiles('\\input{a} % \\input{b}\n\\include{c}')).toEqual(['a', 'c']);
    });
    it('lists the whole project once, including nested inputs', () => {
        expect(projectFiles('/p/main.tex', fs)).toEqual(['/p/main.tex', '/p/sections/intro.tex', '/p/sections/deep.tex', '/p/sections/method.tex']);
    });
    it('survives a cycle', () => {
        const loop = fakeFs({ '/p/a.tex': '\\documentclass{x}\\input{b}', '/p/b.tex': '\\input{a}' });
        expect(projectFiles('/p/a.tex', loop)).toEqual(['/p/a.tex', '/p/b.tex']);
    });
    it('reads bibliography files with and without extension', () => {
        expect(bibliographyFiles('\\bibliography{refs,more.bib}', '/p')).toEqual(['/p/refs.bib', '/p/more.bib']);
        expect(bibliographyFiles('\\addbibresource{x.bib}', '/p')).toEqual(['/p/x.bib']);
    });
    it('reads a magic comment relative to the file', () => expect(magicRoot('% !TEX root = ../main.tex', '/p/sections/a.tex')).toBe('/p/main.tex'));
});
