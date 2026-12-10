import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { forwardSearch, inverseSearch, parseSyncTex, readSyncTexFile } from '../../src/latex/synctex';

const text = readFileSync(join(__dirname, 'fixtures', 'paper.synctex'), 'utf8');
const index = parseSyncTex(text);

describe('synctex', () => {
    it('reads the input table and the boxes', () => {
        expect(index.inputs.get(1)).toBe('/paper/main.tex');
        expect(index.inputs.get(12)).toBe('/paper/part.tex');
        expect(index.boxes.length).toBeGreaterThan(5);
    });

    it('reads a gzip file as well as plain text', () => {
        expect(readSyncTexFile(gzipSync(Buffer.from(text))).boxes.length).toBe(index.boxes.length);
    });

    it('finds where a source line landed, in PDF points', () => {
        const hit = forwardSearch(index, '/paper/part.tex', 1);
        expect(hit?.page).toBe(1);
        expect(hit!.x).toBeGreaterThan(100);
        expect(hit!.x).toBeLessThan(612);
        expect(hit!.y).toBeGreaterThan(50);
        expect(hit!.y).toBeLessThan(792);
    });

    it('matches the file by name when the build saw a different absolute path', () => {
        expect(forwardSearch(index, '/elsewhere/paper/part.tex', 1)).toBeDefined();
        expect(forwardSearch(index, '/paper/unknown.tex', 1)).toBeUndefined();
    });

    it('falls back to the nearest line that made output', () => {
        const hit = forwardSearch(index, '/paper/main.tex', 5);
        expect(hit?.page).toBe(1);
    });

    it('goes back from a point to the file and line that made it', () => {
        const hit = forwardSearch(index, '/paper/part.tex', 1)!;
        expect(inverseSearch(index, 1, hit.x + 1, hit.y + hit.h / 2)).toEqual({ file: '/paper/part.tex', line: 1 });
    });

    it('picks the nearest box when the click lands in white space', () => {
        expect(inverseSearch(index, 1, 5, 5)).toBeDefined();
        expect(inverseSearch(index, 9, 5, 5)).toBeUndefined();
    });

    it('ignores garbage lines', () => {
        expect(parseSyncTex('nonsense\nContent:\n{1\n(bad record\n').boxes).toEqual([]);
    });
    it('does not match files that only share an ending', () => {
        expect(forwardSearch(index, '/paper/xpart.tex', 1)).toBeUndefined();
    });
});
