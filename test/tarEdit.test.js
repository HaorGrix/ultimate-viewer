import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const require = createRequire(import.meta.url);
const T = require('../src/webview/engines/editors2/tarEditCore.js');
const F = require('../src/webview/formats.js');
const fflate = require(join(import.meta.dirname, '..', 'src', 'webview', 'libs', 'fflate.min.js'));
const enc = (s) => new TextEncoder().encode(s);
const file = (name, text, extra) => Object.assign({ name, type: 'file', mode: 0o644, uid: 1000, gid: 1000, uname: 'u', gname: 'g', mtime: 1700000000, linkname: '', data: enc(text) }, extra);
const dir = (name) => ({ name, type: 'dir', mode: 0o755, uid: 0, gid: 0, uname: '', gname: '', mtime: 1700000000, linkname: '', data: new Uint8Array(0) });
const throwsCode = (fn, code) => {
    let error = null;
    try { fn(); } catch (e) { error = e; }
    expect(error, 'expected EditError ' + code).toBeInstanceOf(T.EditError);
    expect(error.code).toBe(code);
};

describe('writeTar and the existing reader', () => {
    it('round-trips names, sizes, folders and contents', () => {
        const entries = [dir('docs/'), file('docs/a.txt', 'alpha'), file('b.bin', 'x'.repeat(1000)), file('empty.txt', '')];
        const tar = T.writeTar(entries);
        expect(tar.length % 512).toBe(0);
        const listed = F.listTar(tar);
        expect(listed.map((e) => e.name)).toEqual(['docs/', 'docs/a.txt', 'b.bin', 'empty.txt']);
        expect(listed.map((e) => e.size)).toEqual([0, 5, 1000, 0]);
        expect(listed[0].isDir).toBe(true);
        expect(listed[1].mtime).toBe(1700000000 * 1000);
        expect(new TextDecoder().decode(F.readTarEntry(tar, 'docs/a.txt'))).toBe('alpha');
    });

    it('is read back by our parser with modes and owners kept', () => {
        const tar = T.writeTar([file('run.sh', '#!/bin/sh', { mode: 0o755 }), { name: 'link', type: 'symlink', mode: 0o777, uid: 0, gid: 0, uname: '', gname: '', mtime: 5, linkname: 'run.sh', data: new Uint8Array(0) }]);
        const { entries } = T.parseTar(tar);
        expect(entries[0]).toMatchObject({ name: 'run.sh', mode: 0o755, uid: 1000, uname: 'u', mtime: 1700000000 });
        expect(entries[1]).toMatchObject({ name: 'link', type: 'symlink', linkname: 'run.sh' });
    });

    it('is accepted by the system tar', () => {
        const folder = mkdtempSync(join(tmpdir(), 'uv-tar-'));
        const long = 'd'.repeat(90) + '/' + 'e'.repeat(90) + '/file.txt';
        writeFileSync(join(folder, 'x.tar'), T.writeTar([file('a.txt', 'hi'), file(long, 'deep')]));
        const out = execFileSync('tar', ['-tf', join(folder, 'x.tar')]).toString().trim().split(/\r?\n/);
        expect(out).toEqual(['a.txt', long]);
        mkdirSync(join(folder, 'out'));
        execFileSync('tar', ['-xf', join(folder, 'x.tar'), '-C', join(folder, 'out')]);
        expect(readFileSync(join(folder, 'out', long), 'utf8')).toBe('deep');
    });

    it('splits names up to 255 bytes through the prefix and refuses longer or unsplittable ones', () => {
        const name = 'p'.repeat(150) + '/' + 'n'.repeat(100);
        expect(F.listTar(T.writeTar([file(name, 'x')]))[0].name).toBe(name);
        throwsCode(() => T.writeTar([file('a'.repeat(256), 'x')]), 'name');
        throwsCode(() => T.writeTar([file('a'.repeat(120), 'x')]), 'long-name');
        throwsCode(() => T.writeTar([file('p'.repeat(160) + '/n', 'x')]), 'long-name');
        throwsCode(() => T.writeTar([{ ...file('l', ''), type: 'symlink', linkname: 'z'.repeat(101) }]), 'long-link');
    });

    it('counts name length in bytes, not characters', () => {
        const name = 'é'.repeat(130);
        throwsCode(() => T.writeTar([file(name, 'x')]), 'long-name');
        const ok = 'é'.repeat(40) + '.txt';
        expect(F.listTar(T.writeTar([file(ok, 'x')]))[0].name).toBe(ok);
    });

    it('refuses unsafe names, duplicates and too many entries', () => {
        throwsCode(() => T.writeTar([file('../evil', 'x')]), 'traversal');
        throwsCode(() => T.writeTar([file('/abs', 'x')]), 'absolute');
        throwsCode(() => T.writeTar([file('a', 'x'), file('a', 'y')]), 'exists');
        throwsCode(() => T.writeTar([file('a', 'x'), file('b', 'y')], { maxEntries: 1 }), 'too-many');
        throwsCode(() => T.writeTar([file('a', 'xxxx')], { maxEntryBytes: 3 }), 'too-big');
        throwsCode(() => T.writeTar([file('a', 'xx'), file('b', 'xx')], { maxTotalBytes: 3 }), 'total');
    });

    it('writes gzip when asked and plain tar otherwise', () => {
        const tgz = T.buildCopy([file('a.txt', 'hello')], 'tgz', fflate);
        expect(tgz.format).toBe('tgz');
        expect(F.listTar(gunzipSync(Buffer.from(tgz.bytes)))[0].name).toBe('a.txt');
        expect(T.buildCopy([file('a.txt', 'hello')], 'tar', fflate).format).toBe('tar');
        throwsCode(() => T.buildCopy([file('a', 'b')], 'tgz', null), 'gzip');
    });
});

describe('parseTar on hostile input', () => {
    const good = () => T.writeTar([file('a.txt', 'alpha beta'), file('b.txt', 'gamma')]);

    it('refuses text that is not a tar', () => {
        throwsCode(() => T.parseTar(enc('x'.repeat(1024))), 'not-tar');
        throwsCode(() => T.parseTar(new Uint8Array(0)), 'not-tar');
    });

    it('refuses a bad checksum after the first header', () => {
        const tar = good();
        tar[512 + 512 + 3] ^= 0xff;
        throwsCode(() => T.parseTar(tar), 'damaged');
    });

    it('refuses a tar cut inside an entry', () => {
        throwsCode(() => T.parseTar(good().subarray(0, 700)), 'truncated');
    });

    it('accepts a tar with no end blocks', () => {
        const tar = good();
        expect(T.parseTar(tar.subarray(0, 512 * 4)).entries).toHaveLength(2);
    });

    it('refuses devices and pipes', () => {
        const tar = good();
        tar[156] = '3'.charCodeAt(0);
        let sum = 0;
        for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : tar[i];
        const text = sum.toString(8).padStart(6, '0');
        for (let i = 0; i < 6; i++) tar[148 + i] = text.charCodeAt(i);
        throwsCode(() => T.parseTar(tar), 'special');
    });

    it('refuses a stored name that climbs out of the folder', () => {
        const tar = good();
        const bad = enc('../../etc/passwd');
        tar.fill(0, 0, 100);
        tar.set(bad, 0);
        let sum = 0;
        for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : tar[i];
        const text = sum.toString(8).padStart(6, '0');
        for (let i = 0; i < 6; i++) tar[148 + i] = text.charCodeAt(i);
        throwsCode(() => T.parseTar(tar), 'traversal');
    });

    it('enforces entry, size and total limits', () => {
        throwsCode(() => T.parseTar(good(), { maxEntries: 1 }), 'too-many');
        throwsCode(() => T.parseTar(good(), { maxEntryBytes: 4 }), 'too-big');
        throwsCode(() => T.parseTar(good(), { maxTotalBytes: 12 }), 'total');
    });

    it('reads a tar made by the system tool, drops leading "./" and keeps modes', () => {
        const folder = mkdtempSync(join(tmpdir(), 'uv-tar-'));
        mkdirSync(join(folder, 'src', 'sub'), { recursive: true });
        writeFileSync(join(folder, 'src', 'sub', 'run.sh'), '#!/bin/sh\n', { mode: 0o755 });
        writeFileSync(join(folder, 'src', 'a.txt'), 'alpha');
        execFileSync('tar', ['-cf', join(folder, 'sys.tar'), '-C', join(folder, 'src'), '.'], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
        const { entries } = T.parseTar(new Uint8Array(readFileSync(join(folder, 'sys.tar'))));
        const names = entries.map((e) => e.name).sort();
        expect(names).toEqual(['a.txt', 'sub/', 'sub/run.sh']);
        // Windows has no unix permission bits: the file system reports 0o666 for every file.
        if (process.platform !== 'win32') expect(entries.find((e) => e.name === 'sub/run.sh').mode).toBe(0o755);
        const again = F.listTar(T.writeTar(entries)).map((e) => e.name).sort();
        expect(again).toEqual(names);
    });

    it('reads GNU long names and PAX paths', () => {
        const folder = mkdtempSync(join(tmpdir(), 'uv-tar-'));
        const long = 'x'.repeat(120) + '.txt';
        writeFileSync(join(folder, long), 'long');
        const gnu = /GNU tar/.test(execFileSync('tar', ['--version'], { encoding: 'utf8' }));
        for (const format of [gnu ? 'gnu' : 'gnutar', 'pax']) {
            execFileSync('tar', ['--format=' + format, '-cf', join(folder, format + '.tar'), '-C', folder, long], { stdio: 'pipe', env: { ...process.env, COPYFILE_DISABLE: '1' } });
            const { entries } = T.parseTar(new Uint8Array(readFileSync(join(folder, format + '.tar'))));
            expect(entries[0].name).toBe(long);
        }
    });
});

describe('edit plans', () => {
    const base = () => [dir('d/'), file('d/a.txt', 'a'), file('b.txt', 'b')];

    it('renames a folder with its contents and keeps metadata', () => {
        const { entries, change } = T.renameEntry(base(), 'd/', 'e/f');
        expect(entries.map((e) => e.name)).toEqual(['e/', 'e/f/', 'e/f/a.txt', 'b.txt']);
        const into = T.renameEntry(base(), 'b.txt', 'x/y/b.txt').entries.map((e) => e.name);
        expect(into).toEqual(['d/', 'd/a.txt', 'x/', 'x/y/', 'x/y/b.txt']);
        expect(entries[2].uid).toBe(1000);
        expect(change).toEqual({ kind: 'rename', from: 'd', to: 'e/f' });
    });

    it('refuses traversal and clashes when renaming or adding', () => {
        for (const bad of ['../x', '/x', 'a/../../b', 'C:\\x']) throwsCode(() => T.renameEntry(base(), 'b.txt', bad), bad.startsWith('/') || bad.startsWith('C') ? 'absolute' : 'traversal');
        throwsCode(() => T.renameEntry(base(), 'b.txt', 'd/a.txt'), 'exists');
        throwsCode(() => T.addEntry(base(), '../x', enc('x'), 1), 'traversal');
        throwsCode(() => T.addEntry(base(), 'b.txt', enc('x'), 1), 'exists');
    });

    it('deletes a folder with everything inside and adds a file', () => {
        const removed = T.deleteEntry(base(), 'd/');
        expect(removed.entries.map((e) => e.name)).toEqual(['b.txt']);
        expect(removed.change.name).toBe('d (2 items)');
        const added = T.addEntry(removed.entries, 'n/new.bin', enc('1234'), 42);
        expect(added.entries[2]).toMatchObject({ name: 'n/new.bin', mode: 0o644, mtime: 42 });
        expect(F.listTar(T.writeTar(added.entries)).map((e) => e.name)).toEqual(['b.txt', 'n/', 'n/new.bin']);
    });
});

describe('names and notes', () => {
    it('names the copy by the format written', () => {
        expect(T.copyName('app.tar.xz', 'tar')).toBe('app-edited.tar');
        expect(T.copyName('app.tgz', 'tgz')).toBe('app-edited.tgz');
        expect(T.copyName('a/b:c.tar', 'tar')).toBe('a_b_c-edited.tar');
    });

    it('says what is lost', () => {
        expect(T.notesFor('xz', {}).join(' ')).toMatch(/xz, bzip2 or zstd/);
        expect(T.notesFor('tar', { droppedRecords: 2 }).join(' ')).toMatch(/Extended attributes/);
    });
});
