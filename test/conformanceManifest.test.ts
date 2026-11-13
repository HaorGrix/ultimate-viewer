import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmdirSync, statSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const hasTool = (command: string): boolean => spawnSync(command, ['--version'], { stdio: 'ignore' }).status === 0;
// mp3 is generated with ffmpeg, tar with bsdtar and sqlite with the sqlite3 shell; a machine without them cannot build those fixtures.
const SUBSET = ['md', 'csv', 'svg', 'png', 'zip', ...(hasTool('sqlite3') ? ['sqlite'] : []), 'jsonl', 'gz', ...(hasTool('ffmpeg') ? ['mp3'] : []), ...(hasTool('bsdtar') ? ['tar'] : [])];
const FIXTURES = ['valid', 'empty', 'truncated', 'corrupt', 'hostile'] as const;
const dir = mkdtempSync(join(tmpdir(), 'uv-conformance-test-'));

interface FixtureInfo { size: number; sha256: string }
interface Entry { family: string; source: string; size: number; sha256: string; fixtures: Record<string, FixtureInfo> }
interface Manifest { sourceCounts: Record<string, number>; missing: string[]; extensions: Record<string, Entry> }

const build = (): void => {
    execFileSync('node', ['scripts/make-conformance.mjs', '--out', dir, '--no-system', '--only', SUBSET.join(',')], { cwd: process.cwd(), stdio: 'pipe', timeout: 170000 });
};
const manifest = (): Manifest => JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as Manifest;
const sha = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex');
const removeTree = (path: string): void => {
    if (statSync(path).isDirectory()) {
        for (const name of readdirSync(path)) removeTree(join(path, name));
        rmdirSync(path);
    } else unlinkSync(path);
};

beforeAll(build, 180000);
afterAll(() => removeTree(dir));

describe('conformance corpus generator on a ten-extension subset', () => {
    it('writes all five fixtures for every extension and records them in the manifest', () => {
        const m = manifest();
        expect(Object.keys(m.extensions).sort()).toEqual([...SUBSET].sort());
        expect(m.missing).toEqual([]);
        for (const ext of SUBSET) {
            const entry = m.extensions[ext];
            expect(entry.source, ext).not.toBe('missing');
            for (const name of FIXTURES) {
                const path = join(dir, ext, `${name}.${ext}`);
                expect(existsSync(path), `${name}.${ext}`).toBe(true);
                expect(entry.fixtures[name].sha256, `${name}.${ext}`).toBe(sha(path));
                expect(entry.fixtures[name].size).toBe(statSync(path).size);
            }
        }
    });

    it('derives empty, truncated and corrupt from the valid file as specified', () => {
        for (const ext of SUBSET) {
            const valid = readFileSync(join(dir, ext, `valid.${ext}`));
            const empty = readFileSync(join(dir, ext, `empty.${ext}`));
            const truncated = readFileSync(join(dir, ext, `truncated.${ext}`));
            const corrupt = readFileSync(join(dir, ext, `corrupt.${ext}`));
            expect(valid.length, ext).toBeGreaterThan(0);
            expect(empty.length, ext).toBe(0);
            expect(truncated.length, ext).toBe(Math.max(1, Math.floor(valid.length / 2)));
            expect(valid.subarray(0, truncated.length).equals(truncated), ext).toBe(true);
            expect(corrupt.length, ext).toBe(valid.length);
            expect(corrupt.equals(valid), ext).toBe(false);
            expect(corrupt.subarray(0, 4).equals(valid.subarray(0, 4)), ext).toBe(false);
        }
    });

    it('builds an adversarial hostile variant that differs from the valid file', () => {
        const hostile = (ext: string): string => readFileSync(join(dir, ext, `hostile.${ext}`), 'latin1');
        expect(hostile('md')).toContain('javascript:');
        expect(hostile('csv')).toContain('=cmd|');
        expect(hostile('svg')).toContain('<script>');
        expect(hostile('jsonl')).toContain('['.repeat(5000));
        for (const ext of SUBSET) expect(sha(join(dir, ext, `hostile.${ext}`)), ext).not.toBe(sha(join(dir, ext, `valid.${ext}`)));
    });

    it('is re-runnable: a second run keeps every fixture byte for byte', () => {
        const before = manifest();
        build();
        expect(manifest().extensions).toEqual(before.extensions);
    });
});
