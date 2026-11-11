import { describe, expect, it, vi } from 'vitest';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { posix } from 'node:path';

// A small stand-in for the editor API, backed by the real disk, so the extraction runs against real symbolic links.
vi.mock('vscode', () => {
    class Uri {
        constructor(readonly scheme: string, readonly authority: string, readonly path: string) {}
        static file(path: string): Uri { return new Uri('file', '', path); }
        static joinPath(base: Uri, ...parts: string[]): Uri { return new Uri(base.scheme, base.authority, posix.join(base.path, ...parts)); }
    }
    class FileSystemError extends Error { constructor(readonly code: string) { super(code); } }
    const FileType = { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 };
    return { Uri, FileSystemError, FileType, l10n: { t: (s: string) => s }, window: {}, workspace: {} };
});

import * as vscode from 'vscode';
import { extractArchive } from '../src/archiveExtract';
import type { ExtractUi } from '../src/archiveExtract';

const disk = {
    async stat(uri: vscode.Uri) {
        try {
            const s = lstatSync(uri.path);
            return { type: s.isSymbolicLink() ? 64 : s.isDirectory() ? 2 : 1, ctime: 0, mtime: 0, size: s.size };
        } catch { throw new vscode.FileSystemError('FileNotFound'); }
    },
    async writeFile(uri: vscode.Uri, data: Uint8Array) { writeFileSync(uri.path, data); },
    async createDirectory(uri: vscode.Uri) { mkdirSync(uri.path, { recursive: true }); },
    async readDirectory(uri: vscode.Uri) { return readdirSync(uri.path).map((n) => [n, 1] as [string, number]); },
    async delete() { throw new Error('delete must not be called'); },
} as unknown as vscode.FileSystem;

const entry = (path: string, text = 'pwned') => ({ path, data: new TextEncoder().encode(text) });

function setup() {
    const base = mkdtempSync(`${tmpdir()}/uv-extract-`);
    const outside = `${base}/outside`;
    const parent = `${base}/chosen`;
    mkdirSync(outside); mkdirSync(parent);
    writeFileSync(`${outside}/victim.txt`, 'original');
    const ui = (over: Partial<ExtractUi> = {}): ExtractUi => ({
        pickFolder: async () => vscode.Uri.file(parent),
        pickFile: async () => undefined,
        chooseConflict: async () => 'merge',
        ...over,
    });
    return { base, outside, parent, ui };
}

describe('extraction writes only inside the chosen folder', () => {
    it('refuses traversal, absolute and drive-letter names and writes nothing outside', async () => {
        const { base, outside, parent, ui } = setup();
        const outcome = await extractArchive(vscode.Uri.file(`${base}/a.zip`), {
            archiveName: 'a.zip',
            entries: [entry('../../escape.txt'), entry('/tmp/abs.txt'), entry('C:\\win.txt'), entry('..\\back.txt'), entry('ok/fine.txt', 'fine')],
        }, ui(), disk);
        expect(outcome.written).toBe(1);
        expect(outcome.skipped).toBe(4);
        expect(readFileSync(`${parent}/a/ok/fine.txt`, 'utf8')).toBe('fine');
        expect(existsSync(`${base}/escape.txt`)).toBe(false);
        expect(readdirSync(outside)).toEqual(['victim.txt']);
    });

    it('does not write through a symbolic link planted as a folder in the target', async () => {
        const { base, outside, parent, ui } = setup();
        mkdirSync(`${parent}/a`);
        symlinkSync(outside, `${parent}/a/link`);
        const outcome = await extractArchive(vscode.Uri.file(`${base}/a.zip`), {
            archiveName: 'a.zip',
            entries: [entry('link/victim.txt'), entry('plain.txt', 'ok')],
        }, ui(), disk);
        expect(outcome.written).toBe(1);
        expect(outcome.skippedDetail.some((s) => /symbolic link/.test(s.reason))).toBe(true);
        expect(readFileSync(`${outside}/victim.txt`, 'utf8')).toBe('original');
    });

    it('does not overwrite a symbolic link that already has the name of an entry', async () => {
        const { base, outside, parent, ui } = setup();
        mkdirSync(`${parent}/a`);
        symlinkSync(`${outside}/victim.txt`, `${parent}/a/file.txt`);
        const outcome = await extractArchive(vscode.Uri.file(`${base}/a.zip`), {
            archiveName: 'a.zip',
            entries: [entry('file.txt'), entry('other.txt', 'ok')],
        }, ui(), disk);
        expect(outcome.written).toBe(1);
        expect(readFileSync(`${outside}/victim.txt`, 'utf8')).toBe('original');
        expect(lstatSync(`${parent}/a/file.txt`).isSymbolicLink()).toBe(true);
    });

    it('refuses a single-file save onto a symbolic link', async () => {
        const { base, outside, ui } = setup();
        symlinkSync(`${outside}/victim.txt`, `${base}/saved.txt`);
        const outcome = await extractArchive(vscode.Uri.file(`${base}/a.zip`), { archiveName: 'a.zip', entries: [entry('x.txt')] }, ui({ pickFile: async () => vscode.Uri.file(`${base}/saved.txt`) }), disk);
        expect(outcome.status).toBe('failed');
        expect(readFileSync(`${outside}/victim.txt`, 'utf8')).toBe('original');
    });

    it('stops at the entry-count and size limits', async () => {
        const { base, parent, ui } = setup();
        const many = Array.from({ length: 5001 }, (_, i) => entry(`f${i}.txt`, 'x'));
        const outcome = await extractArchive(vscode.Uri.file(`${base}/a.zip`), { archiveName: 'a.zip', entries: many }, ui(), disk);
        expect(outcome.written).toBeLessThanOrEqual(5000);
        expect(outcome.skipped).toBeGreaterThan(0);
        expect(existsSync(parent)).toBe(true);
    });
});
