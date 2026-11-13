import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
// @ts-expect-error plain ES module without types
import { buildMatrix, renderFormatsBlock, renderMatrixFile, renderThemesBlock, loadThemes, spliceBlock, spliceReadme, THEMES_START, THEMES_END } from '../scripts/make-format-matrix.mjs';

const ROOT = join(__dirname, '..');
const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
const stale = 'is out of date; run: pnpm run readme:formats';

describe('format matrix', () => {
    const matrix = buildMatrix();
    it('README.md formats table matches the code', () => {
        expect(spliceReadme(readme, renderFormatsBlock(matrix)), `README.md formats block ${stale}`).toBe(readme);
    });
    it('README.md themes table matches the test themes', async () => {
        const themes = await loadThemes();
        expect(themes.length).toBe(26);
        expect(spliceBlock(readme, THEMES_START, THEMES_END, renderThemesBlock(themes)), `README.md themes block ${stale}`).toBe(readme);
    });
    it('documentation/File-Formats-Matrix.md matches the code', () => {
        const file = readFileSync(join(ROOT, 'documentation', 'File-Formats-Matrix.md'), 'utf8');
        expect(file, `File-Formats-Matrix.md ${stale}`).toBe(renderMatrixFile(matrix));
    });
    it('every README table row has the same number of cells as its header', () => {
        const lines = readme.split('\n');
        for (let i = 0; i < lines.length; i++) {
            if (!/^\|/.test(lines[i]) || /^\|/.test(lines[i - 1] ?? '')) continue;
            const cells = (l: string) => l.replace(/`[^`]*`/g, '').split('|').length;
            const width = cells(lines[i]);
            for (let j = i; /^\|/.test(lines[j] ?? ''); j++) expect(cells(lines[j]), `line ${j + 1}`).toBe(width);
        }
    });
});
