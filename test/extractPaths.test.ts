import { describe, expect, it } from 'vitest';
import { EXTRACT_LIMITS, checkEntryPath, planExtraction, safeFolderName } from '../src/extractPaths';
import { parseWebviewMessage } from '../src/messages';

const bytes = (n: number): Uint8Array => new Uint8Array(n);

describe('checkEntryPath refuses names that could leave the chosen folder', () => {
    it.each([
        '/etc/passwd', '\\windows\\system32', 'C:\\x.txt', 'c:/x', '../x', 'a/../../x', 'a/..', '..', '..\\x', 'a\\..\\..\\x',
        'a/b\u0000c', 'bell\u0007', 'x\u202ey.txt', 'con', 'NUL.txt', 'a/com1.log', 'trail.', 'space /x', 'a/b:c', 'q?.txt', '', '/', './', '.',
    ])('%j', (name) => {
        expect(checkEntryPath(name).ok).toBe(false);
    });

    it('accepts ordinary names and drops "." parts and repeated slashes', () => {
        expect(checkEntryPath('docs/readme.md')).toEqual({ ok: true, parts: ['docs', 'readme.md'] });
        expect(checkEntryPath('./a//b/./c.txt')).toEqual({ ok: true, parts: ['a', 'b', 'c.txt'] });
        expect(checkEntryPath('..hidden/file')).toEqual({ ok: true, parts: ['..hidden', 'file'] });
        expect(checkEntryPath('a\\b\\c.txt')).toEqual({ ok: true, parts: ['a', 'b', 'c.txt'] });
        expect(checkEntryPath('বাংলা/ফাইল.txt').ok).toBe(true);
    });

    it('enforces length and depth limits', () => {
        expect(checkEntryPath('x'.repeat(EXTRACT_LIMITS.maxPartChars + 1)).ok).toBe(false);
        expect(checkEntryPath('a/'.repeat(EXTRACT_LIMITS.maxDepth + 1) + 'f').ok).toBe(false);
        expect(checkEntryPath(('d/'.repeat(600)) + 'f').ok).toBe(false);
    });
});

describe('safeFolderName', () => {
    it('drops the extension and keeps a plain name', () => {
        expect(safeFolderName('photos.zip')).toBe('photos');
        expect(safeFolderName('data.tar.gz')).toBe('data');
        expect(safeFolderName('C:\\x\\backup.7z')).toBe('backup');
    });
    it('never returns a name that climbs, hides or is empty', () => {
        for (const name of ['..zip', '...', '.zip', '', 'con.zip', 'a:b.zip']) {
            const out = safeFolderName(name);
            expect(checkEntryPath(out).ok, out).toBe(true);
            expect(out).not.toMatch(/\.\./);
        }
    });
});

describe('planExtraction', () => {
    it('keeps safe entries and lists every skipped one with its reason', () => {
        const plan = planExtraction([
            { path: 'ok/a.txt', data: bytes(3) },
            { path: '../evil.txt', data: bytes(3) },
            { path: '/abs.txt', data: bytes(3) },
            { path: 'ok/b.txt', data: bytes(3) },
        ]);
        expect(plan.files.map((f) => f.path)).toEqual(['ok/a.txt', 'ok/b.txt']);
        expect(plan.skipped.map((s) => s.path)).toEqual(['../evil.txt', '/abs.txt']);
        expect(plan.skipped.every((s) => s.reason.length > 0)).toBe(true);
    });

    it('skips repeated names, also when only the case differs', () => {
        const plan = planExtraction([{ path: 'A.txt', data: bytes(1) }, { path: 'a.TXT', data: bytes(1) }, { path: 'a.txt', data: bytes(1) }]);
        expect(plan.files).toHaveLength(1);
        expect(plan.skipped).toHaveLength(2);
    });

    it('does not let a file also be a folder', () => {
        const a = planExtraction([{ path: 'x', data: bytes(1) }, { path: 'x/y.txt', data: bytes(1) }]);
        expect(a.files.map((f) => f.path)).toEqual(['x']);
        const b = planExtraction([{ path: 'x/y.txt', data: bytes(1) }, { path: 'x', data: bytes(1) }]);
        expect(b.files.map((f) => f.path)).toEqual(['x/y.txt']);
    });

    it('enforces entry count, entry size and total size', () => {
        const small = { ...EXTRACT_LIMITS, maxEntries: 2, maxEntryBytes: 10, maxTotalBytes: 15 };
        const plan = planExtraction([
            { path: 'a', data: bytes(8) }, { path: 'big', data: bytes(11) }, { path: 'b', data: bytes(8) }, { path: 'c', data: bytes(1) }, { path: 'd', data: bytes(1) },
        ], small);
        expect(plan.files.map((f) => f.path)).toEqual(['a', 'c']);
        expect(plan.skipped.map((s) => s.path)).toEqual(['big', 'b', 'd']);
    });
});

describe('extractArchive message validation', () => {
    const limit = 1024 * 1024;
    it('accepts a list of named byte arrays within the budget', () => {
        const parsed = parseWebviewMessage({ type: 'extractArchive', archiveName: 'a.zip', entries: [{ path: 'x.txt', data: bytes(4) }] }, limit);
        expect(parsed).toMatchObject({ type: 'extractArchive', archiveName: 'a.zip' });
    });
    it.each([
        ['no entries', { archiveName: 'a.zip', entries: [] }],
        ['entries not a list', { archiveName: 'a.zip', entries: {} }],
        ['no archive name', { entries: [{ path: 'x', data: bytes(1) }] }],
        ['path not a string', { archiveName: 'a.zip', entries: [{ path: 5, data: bytes(1) }] }],
        ['data not bytes', { archiveName: 'a.zip', entries: [{ path: 'x', data: 'text' }] }],
        ['over the byte budget', { archiveName: 'a.zip', entries: [{ path: 'x', data: bytes(limit + 1) }] }],
        ['budget crossed by the sum', { archiveName: 'a.zip', entries: [{ path: 'x', data: bytes(limit) }, { path: 'y', data: bytes(1) }] }],
        ['too many entries', { archiveName: 'a.zip', entries: Array.from({ length: EXTRACT_LIMITS.maxEntries + 1 }, (_, i) => ({ path: 'f' + i, data: bytes(0) })) }],
        ['path too long', { archiveName: 'a.zip', entries: [{ path: 'x'.repeat(EXTRACT_LIMITS.maxPathChars + 1), data: bytes(1) }] }],
    ])('refuses %s', (_label, body) => {
        expect(parseWebviewMessage({ type: 'extractArchive', ...body }, limit)).toBeNull();
    });
});
