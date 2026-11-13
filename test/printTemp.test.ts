import { describe, it, expect } from 'vitest';
import { mkdtemp, readdir, readFile, rmdir, stat, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_PRINT_COPIES, PrintCopies, PrintIo, printCopyName, sanitizeTempBase } from '../src/printTemp';

describe('sanitizeTempBase', () => {
    it('keeps letters, digits, dot, dash, underscore and space', () => {
        expect(sanitizeTempBase('Quarterly report 2026.docx')).toBe('Quarterly report 2026');
        expect(sanitizeTempBase('বাংলা নোট.md')).toBe('বাংলা নোট');
    });
    it('replaces anything that could steer a path or a shell', () => {
        expect(sanitizeTempBase('../../etc/passwd')).toBe('etc_passwd');
        expect(sanitizeTempBase('a;rm -rf ~`x`$(y).pdf')).toBe('a_rm -rf __x___y_');
        expect(sanitizeTempBase('..\\..\\windows\\system32.pdf')).toBe('windows_system32');
        expect(sanitizeTempBase('a\u0000b\nc.md')).toBe('a_b_c');
        expect(sanitizeTempBase('x'.repeat(200)).length).toBe(60);
    });
    it('never returns an empty name, a leading dot or a Windows device name', () => {
        expect(sanitizeTempBase('')).toBe('document');
        expect(sanitizeTempBase('....md')).toBe('document');
        expect(sanitizeTempBase('.hidden')).toBe('hidden');
        expect(sanitizeTempBase('CON.pdf')).toBe('_CON');
        expect(sanitizeTempBase('lpt1')).toBe('_lpt1');
    });
    it('adds the random part and the .pdf extension', () => {
        expect(printCopyName('report.docx', 'ab12cd34')).toBe('report-ab12cd34.pdf');
    });
});

function fakeIo(log: string[], failRemove?: string): PrintIo {
    let folders = 0;
    return {
        makeDir: async () => { folders += 1; log.push(`mkdir /t/${folders}`); return `/t/${folders}`; },
        join: (folder, name) => `${folder}/${name}`,
        write: async (file) => { log.push(`write ${file}`); },
        remove: async (file) => { if (file === failRemove) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); log.push(`rm ${file}`); },
        removeDir: async (folder) => { log.push(`rmdir ${folder}`); },
        randomHex: async () => 'beef0001',
    };
}

describe('PrintCopies', () => {
    it('writes each copy into its own folder and removes every tracked copy on dispose', async () => {
        const log: string[] = [];
        const copies = new PrintCopies(fakeIo(log));
        const a = await copies.create('a.md', new Uint8Array([1]));
        await copies.create('b.md', new Uint8Array([1]));
        expect(a).toBe('/t/1/a-beef0001.pdf');
        expect(copies.count).toBe(2);
        expect(await copies.dispose()).toEqual([]);
        expect(copies.count).toBe(0);
        expect(log.filter((l) => l.startsWith('rm ')).length).toBe(2);
        expect(log.filter((l) => l.startsWith('rmdir ')).length).toBe(2);
    });
    it('removes the oldest copy when the list is full', async () => {
        const log: string[] = [];
        const copies = new PrintCopies(fakeIo(log), 2);
        for (const name of ['1.md', '2.md', '3.md']) await copies.create(name, new Uint8Array([1]));
        expect(copies.count).toBe(2);
        expect(log).toContain('rm /t/1/1-beef0001.pdf');
        expect(MAX_PRINT_COPIES).toBe(20);
    });
    it('reports a copy it could not remove instead of hiding it', async () => {
        const log: string[] = [];
        const copies = new PrintCopies(fakeIo(log, '/t/1/a-beef0001.pdf'));
        await copies.create('a.md', new Uint8Array([1]));
        expect(await copies.dispose()).toEqual(['/t/1/a-beef0001.pdf']);
    });
    it('works against the real file system and leaves nothing behind', async () => {
        const root = await mkdtemp(join(tmpdir(), 'uv-printtest-'));
        let made = 0;
        const io: PrintIo = {
            makeDir: async () => { made += 1; const dir = join(root, `d${made}`); await writeFile(join(root, `.keep${made}`), ''); return dir; },
            join,
            write: async (file, data) => { const { mkdir } = await import('node:fs/promises'); await mkdir(join(file, '..'), { recursive: true }); await writeFile(file, data, { mode: 0o600 }); },
            remove: unlink,
            removeDir: rmdir,
            randomHex: async () => 'cafe0002',
        };
        const copies = new PrintCopies(io);
        const file = await copies.create('x.md', new Uint8Array([37, 80, 68, 70]));
        expect(Array.from(await readFile(file))).toEqual([37, 80, 68, 70]);
        // Windows has no unix permission bits.
        if (process.platform !== 'win32') expect((await stat(file)).mode & 0o777).toBe(0o600);
        await copies.dispose();
        await expect(stat(file)).rejects.toThrow();
        expect((await readdir(root)).filter((n) => !n.startsWith('.keep'))).toEqual([]);
        for (const n of await readdir(root)) await unlink(join(root, n));
        await rmdir(root);
    });
});
