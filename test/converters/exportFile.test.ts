import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

vi.mock('vscode', () => {
    // Editor paths always use forward slashes, also on Windows.
    const uri = (raw: string) => { const path = raw.replace(/\\/g, '/'); return { scheme: 'file', path, fsPath: path }; };
    return {
        Uri: {
            file: uri,
            joinPath: (base: { path: string }, ...parts: string[]) => {
                const out = base.path.split('/');
                for (const p of parts) { if (p === '..') out.pop(); else out.push(p); }
                return uri(out.join('/'));
            },
        },
        workspace: { fs: { stat: async (u: { path: string }) => statSync(u.path), writeFile: async () => undefined } },
        window: { showSaveDialog: async () => undefined },
    };
});

import * as vscode from 'vscode';
import { freeSuggestion, saveExport } from '../../src/exportFile';

let dir = '';
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'uvexport-')); });
afterAll(() => { chmodSync(dir, 0o755); });
const at = (name: string) => vscode.Uri.file(join(dir, name));

describe('export file name collision', () => {
    it('offers name (2).ext when the file is already there, then (3)', async () => {
        writeFileSync(join(dir, 'report.csv'), 'old');
        expect((await freeSuggestion(at('report.csv'))).path.endsWith('report (2).csv')).toBe(true);
        writeFileSync(join(dir, 'report (2).csv'), 'old');
        expect((await freeSuggestion(at('report.csv'))).path.endsWith('report (3).csv')).toBe(true);
    });
    it('the Save dialog is opened on the free name and the existing file is untouched', async () => {
        writeFileSync(join(dir, 'keep.json'), 'precious');
        let offered = '';
        const out = await saveExport(at('source.csv'), 'keep.json', 'json', new TextEncoder().encode('{}'), async (suggested) => { offered = suggested.path; return suggested; });
        expect(offered.endsWith('keep (2).json')).toBe(true);
        expect(out.type).toBe('exportSaved');
        expect(readFileSync(join(dir, 'keep.json'), 'utf8')).toBe('precious');
        expect(readFileSync(join(dir, 'keep (2).json'), 'utf8')).toBe('{}');
    });
    it('cancelling the dialog writes nothing', async () => {
        const before = readdirSync(dir).length;
        const out = await saveExport(at('source.csv'), 'never.json', 'json', new TextEncoder().encode('{}'), async () => undefined);
        expect(out.type).toBe('exportCancelled');
        expect(readdirSync(dir).length).toBe(before);
    });
});

describe('read-only target folder', () => {
    // chmod cannot make a folder read-only on Windows.
    it.skipIf(process.platform === 'win32')('gives a plain message and leaves nothing behind', async () => {
        const ro = mkdtempSync(join(tmpdir(), 'uvexport-ro-'));
        chmodSync(ro, 0o555);
        const out = await saveExport(at('source.csv'), 'x.json', 'json', new TextEncoder().encode('{}'), async () => vscode.Uri.file(join(ro, 'x.json')));
        chmodSync(ro, 0o755);
        expect(out.type).toBe('exportFailed');
        if (out.type === 'exportFailed') {
            expect(out.message).toMatch(/read-only or you do not have permission/);
            expect(out.message).toMatch(/Nothing was written/);
            expect(out.message).not.toMatch(/EACCES|at .*\.ts/);
        }
        expect(readdirSync(ro)).toEqual([]);
        expect(existsSync(join(ro, 'x.json'))).toBe(false);
    });
});
