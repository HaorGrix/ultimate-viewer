import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const C = require('../src/webview/engines/editors2/archiveEditCore.js');
const JSZip = require(join(import.meta.dirname, '..', 'src', 'webview', 'libs', 'jszip.min.js'));

const rejects = async (promise, code) => {
    const error = await promise.then(() => null, (e) => e);
    expect(error).toBeInstanceOf(C.EditError);
    expect(error.code).toBe(code);
};
const throwsCode = (fn, code) => {
    let error = null;
    try { fn(); } catch (e) { error = e; }
    expect(error, 'expected EditError ' + code).toBeInstanceOf(C.EditError);
    expect(error.code).toBe(code);
};
const readEntry = async (entry, max) => {
    const bytes = await entry.async('uint8array');
    if (bytes.length > max) throw new C.EditError('too-big', 'too big');
    return bytes;
};

describe('cleanName', () => {
    it('accepts relative names and tidies slashes', () => {
        expect(C.cleanName('a/b.txt')).toBe('a/b.txt');
        expect(C.cleanName('a\\b\\c.txt')).toBe('a/b/c.txt');
        expect(C.cleanName('a//b/')).toBe('a/b');
    });
    it.each([
        ['../evil.txt', 'traversal'], ['a/../../evil', 'traversal'], ['a/..', 'traversal'], ['./x', 'traversal'], ['..\\evil', 'traversal'],
        ['/etc/passwd', 'absolute'], ['\\windows\\x', 'absolute'], ['C:\\x', 'absolute'], ['c:/x', 'absolute'],
        ['', 'name'], ['///', 'absolute'], ['a\u0000b', 'name'], ['a\nb', 'name'], ['x'.repeat(300), 'name'],
    ])('rejects %j', (value, code) => throwsCode(() => C.cleanName(value), code));
    it('rejects non-text', () => throwsCode(() => C.cleanName(null), 'name'));
});

describe('planRename', () => {
    const names = ['a/', 'a/x.txt', 'a/sub/', 'a/sub/y.txt', 'b.txt'];
    it('renames a file', () => expect(C.planRename(names, 'b.txt', 'c/d.txt')).toEqual([['b.txt', 'c/d.txt']]));
    it('moves a whole folder', () => {
        expect(C.planRename(names, 'a/', 'z')).toEqual([['a/', 'z/'], ['a/x.txt', 'z/x.txt'], ['a/sub/', 'z/sub/'], ['a/sub/y.txt', 'z/sub/y.txt']]);
    });
    it('refuses clashes, traversal, unknown items and moving a folder into itself', () => {
        throwsCode(() => C.planRename(names, 'b.txt', 'a/x.txt'), 'exists');
        throwsCode(() => C.planRename(names, 'b.txt', '../b.txt'), 'traversal');
        throwsCode(() => C.planRename(names, 'b.txt', '/b.txt'), 'absolute');
        throwsCode(() => C.planRename(names, 'nope', 'x'), 'missing');
        throwsCode(() => C.planRename(names, 'a/', 'a/inner'), 'self');
        throwsCode(() => C.planRename(names, 'b.txt', 'b.txt'), 'same');
    });
});

describe('planDelete and planAdd', () => {
    const names = ['a/', 'a/x.txt', 'b.txt'];
    it('deletes a folder with its contents', () => {
        expect(C.planDelete(names, 'a/')).toEqual(['a/', 'a/x.txt']);
        expect(C.planDelete(names, 'b.txt')).toEqual(['b.txt']);
        throwsCode(() => C.planDelete(names, 'zzz'), 'missing');
    });
    it('checks added files', () => {
        expect(C.planAdd(names, 'new/f.txt', 10, { totalBytes: 0 })).toBe('new/f.txt');
        throwsCode(() => C.planAdd(names, '../f.txt', 10), 'traversal');
        throwsCode(() => C.planAdd(names, 'b.txt', 10), 'exists');
        throwsCode(() => C.planAdd(names, 'f', C.LIMITS.maxEntryBytes + 1), 'too-big');
        throwsCode(() => C.planAdd(names, 'f', 10, { totalBytes: C.LIMITS.maxTotalBytes }), 'total');
        throwsCode(() => C.planAdd(new Array(C.LIMITS.maxEntries).fill('x'), 'f', 1), 'too-many');
    });
});

describe('budgets', () => {
    it('refuses a declared decompression bomb before reading anything', () => {
        throwsCode(() => C.assertDeclaredBudget([1, 2, C.LIMITS.maxEntryBytes + 1]), 'too-big');
        throwsCode(() => C.assertDeclaredBudget(new Array(9).fill(C.LIMITS.maxEntryBytes)), 'total');
        throwsCode(() => C.assertDeclaredBudget(new Array(C.LIMITS.maxEntries + 1).fill(1)), 'too-many');
        expect(C.assertDeclaredBudget([1, 2, 3])).toBe(6);
    });
    it('stops on bytes really read when the header lied', async () => {
        const zip = new JSZip();
        zip.file('big.bin', new Uint8Array(5000));
        zip.file('small.txt', 'x');
        await rejects(C.buildZip(JSZip, zip, async (entry) => entry.async('uint8array'), { maxEntryBytes: 1000 }), 'too-big');
        await rejects(C.buildZip(JSZip, zip, async (entry) => entry.async('uint8array'), { maxEntryBytes: 10000, maxTotalBytes: 4000 }), 'total');
    });
    it('refuses too many entries', async () => {
        const zip = new JSZip();
        for (let i = 0; i < 5; i++) zip.file('f' + i, 'x');
        await rejects(C.buildZip(JSZip, zip, readEntry, { maxEntries: 3 }), 'too-many');
    });
    it('refuses a real compressed bomb (small file, huge inflate) through the capped reader', async () => {
        const zip = new JSZip();
        zip.file('zeros.bin', new Uint8Array(3 * 1024 * 1024), { compression: 'DEFLATE' });
        const loaded = await JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array' }));
        await rejects(C.buildZip(JSZip, loaded, readEntry, { maxEntryBytes: 1024 * 1024 }), 'too-big');
    });
});

describe('buildZip', () => {
    it('keeps content, order, compression method and dates', async () => {
        const date = new Date(2020, 5, 15, 10, 20, 30);
        const src = new JSZip();
        src.file('stored.bin', new Uint8Array([1, 2, 3, 4]), { compression: 'STORE', date });
        src.file('deflated.txt', 'hello hello hello hello hello hello', { compression: 'DEFLATE', date });
        src.folder('dir');
        src.file('dir/x.txt', 'x', { date });
        const loaded = await JSZip.loadAsync(await src.generateAsync({ type: 'uint8array' }));
        const built = await C.buildZip(JSZip, loaded, readEntry);
        const again = await JSZip.loadAsync(built.bytes);
        expect(Object.keys(again.files)).toEqual(Object.keys(loaded.files));
        expect(C.methodOf(again.files['stored.bin'])).toBe('STORE');
        expect(C.methodOf(again.files['deflated.txt'])).toBe('DEFLATE');
        expect(again.files['deflated.txt'].date.getTime()).toBe(date.getTime());
        expect(await again.files['deflated.txt'].async('string')).toBe('hello hello hello hello hello hello');
        expect(built.entries).toBe(4);
    });
    it('refuses malicious names even if they reached the object', async () => {
        for (const evil of ['../evil.txt', '/abs.txt', 'a/../../b']) {
            const zip = new JSZip();
            zip.file(evil, 'x');
            await rejects(C.buildZip(JSZip, zip, readEntry), evil.startsWith('/') ? 'absolute' : 'traversal');
        }
    });
    it('refuses symbolic links', async () => {
        const zip = new JSZip();
        zip.file('link', 'target');
        zip.files.link.symlink = true;
        await rejects(C.buildZip(JSZip, zip, readEntry), 'special');
    });
});

describe('describeChanges and names', () => {
    it('lists changes and warns about signatures', () => {
        const names = ['META-INF/MANIFEST.MF', 'a.class'];
        expect(C.hasSignatures(names)).toBe(true);
        expect(C.hasSignatures(['a.txt'])).toBe(false);
        const { lines, notes } = C.describeChanges([{ kind: 'rename', from: 'a', to: 'b' }, { kind: 'delete', name: 'c' }, { kind: 'add', name: 'd', size: 3 }], { signed: true });
        expect(lines).toEqual(['Rename a to b', 'Delete c', 'Add d (3 bytes)']);
        expect(notes).toHaveLength(1);
    });
    it('builds the copy name', () => {
        expect(C.copyName('app.jar')).toBe('app-edited.zip');
        expect(C.copyName('../../x.zip')).toBe('_.._x-edited.zip');
        expect(C.copyName('')).toBe('archive-edited.zip');
        expect(C.copyName('a/b:c.zip')).toBe('a_b_c-edited.zip');
    });
    it('flags unsafe stored names', () => {
        expect(C.isUnsafeStored('../x')).toBe(true);
        expect(C.isUnsafeStored('ok/x')).toBe(false);
    });
});
