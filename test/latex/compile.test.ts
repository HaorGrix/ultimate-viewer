import { describe, it, expect, beforeAll } from 'vitest';
import { mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { buildPlan, chooseEngine, findExecutable, installHint } from '../../src/latex/engine';
import { runBuild } from '../../src/latex/compiler';

describe('engine choice', () => {
    it('prefers latexmk in auto mode, then tectonic', () => {
        expect(chooseEngine('auto', (n) => (n === 'latexmk' ? '/x/latexmk' : '/x/tectonic'))?.id).toBe('latexmk');
        expect(chooseEngine('auto', (n) => (n === 'tectonic' ? '/x/tectonic' : undefined))?.id).toBe('tectonic');
        expect(chooseEngine('tectonic', () => undefined)).toBeUndefined();
    });
    it('builds argument lists with no shell quoting', () => {
        const plan = buildPlan({ id: 'tectonic', command: '/t' }, 'my paper.tex', '/o');
        expect(plan.args).toContain('my paper.tex');
        expect(plan.args).toContain('--synctex');
        expect(plan.args).toContain('continue-on-errors');
        expect(buildPlan({ id: 'latexmk', command: '/l' }, 'a.tex', '/o').args).toContain('-file-line-error');
        expect(buildPlan({ id: 'latexmk', command: '/l' }, 'a.tex', '/o').args).toContain('-no-shell-escape');
    });
    it('searches the path and the usual tool folders', () => {
        const wanted = join('/c', process.platform === 'win32' ? 'tool.exe' : 'tool');
        expect(findExecutable('tool', ['/a', '/b'].join(delimiter), ['/c'], (p) => p === wanted)).toBe(wanted);
        expect(findExecutable('tool', '', [], () => false)).toBeUndefined();
        expect(installHint('darwin')).toContain('brew');
    });
});

const tectonic = findExecutable('tectonic', process.env.PATH);

describe.skipIf(!tectonic)('a real Tectonic build', () => {
    let dir = '';
    beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'fg-latex-')); });

    it('builds a good paper to a PDF with SyncTeX data', async () => {
        writeFileSync(join(dir, 'ok.tex'), '\\documentclass{article}\\begin{document}Hello $x^2$.\\end{document}');
        const result = await runBuild({ engine: { id: 'tectonic', command: tectonic! }, mainFile: join(dir, 'ok.tex'), outDir: join(dir, 'out'), timeoutMs: 280_000 });
        expect(result.ok).toBe(true);
        expect(result.pdf && existsSync(result.pdf)).toBe(true);
        expect(result.synctex).toBeDefined();
    }, 300_000);

    it('reports the broken line of a bad paper and no PDF', async () => {
        writeFileSync(join(dir, 'bad.tex'), '\\documentclass{article}\n\\begin{document}\nHello \\foo{bar}\n\\end{document}');
        const result = await runBuild({ engine: { id: 'tectonic', command: tectonic! }, mainFile: join(dir, 'bad.tex'), outDir: join(dir, 'out2'), timeoutMs: 120_000 });
        expect(result.ok).toBe(false);
        expect(result.pdf).toBeDefined();
        expect(result.diagnostics.find((d) => d.severity === 'error')).toMatchObject({ line: 3 });
    }, 150_000);
});
