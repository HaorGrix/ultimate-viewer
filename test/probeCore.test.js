import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    analyze, describeBody, diffEntry, diffReport, extractBody, findRegistrations, findUriHandlers, isGzip, loaderTarget, mainEntryPath,
    parseHandlerHead, parseListEntry, parseManifest, pickOpenVsxDownload, usageSignature,
} from '../scripts/lib/probeCore.mjs';

const dir = join(__dirname, 'fixtures', 'probe');
const read = (name) => readFileSync(join(dir, name), 'utf8');
const manifest = parseManifest(JSON.parse(read('package.json')));

describe('parseManifest', () => {
    it('collects unique sorted command ids and the main entry', () => {
        expect(manifest.declared).toEqual(['fake.addToChat', 'fake.ask', 'fake.openChat']);
        expect(manifest.main).toBe('./dist/extension.js');
        expect(manifest.activationEvents).toEqual(['onStartupFinished', 'onUri']);
        expect(manifest.version).toBe('1.0.0');
    });
    it('rejects non-objects', () => {
        expect(() => parseManifest(null)).toThrow();
        expect(parseManifest({}).declared).toEqual([]);
    });
});

describe('parseHandlerHead and describeBody', () => {
    it('reads arrow, async arrow and function parameter lists', () => {
        expect(parseHandlerHead('async(d,f)=>{x}').params).toEqual(['d', 'f']);
        expect(parseHandlerHead('(a, b = 2, ...rest) => {').params).toEqual(['a', 'b']);
        expect(parseHandlerHead('(a, b = 2, ...rest) => {').rest).toBe(true);
        expect(parseHandlerHead('async x => 1').params).toEqual(['x']);
        expect(parseHandlerHead('async function named(p, q) {}').params).toEqual(['p', 'q']);
        expect(parseHandlerHead('this.handle')).toBeNull();
    });
    it('detects which parameters a body uses and whether it reads the editor', () => {
        const body = 'let e=a.window.activeTextEditor;send(r)';
        expect(describeBody(body, ['r', 'o'])).toMatchObject({ usedParams: 1, readsActiveEditor: true });
        expect(describeBody('go(prompt)', ['prompt']).readsActiveEditor).toBe(false);
    });
});

describe('extractBody', () => {
    it('stops at the end of the handler, skipping brackets inside strings', () => {
        expect(extractBody('{a("}")}, next(r)', 0)).toBe('{a("}")}');
        expect(extractBody('r+1), other', 0)).toBe('r+1');
        expect(extractBody("x('a,b'), y", 0)).toBe("x('a,b')");
    });
});

describe('findRegistrations', () => {
    const found = findRegistrations(read('bundle.js.txt'), manifest.declared);
    it('finds double and single quoted literal ids with their argument usage', () => {
        const add = found.literal.find((r) => r.command === 'fake.addToChat');
        expect(add).toMatchObject({ arity: 2, usedParams: 1, readsActiveEditor: true });
        const open = found.literal.find((r) => r.command === 'fake.openChat');
        expect(open).toMatchObject({ arity: 2, usedParams: 2, readsActiveEditor: false });
    });
    it('finds object-map registrations only for the extension namespace', () => {
        const ask = found.literal.find((r) => r.command === 'fake.ask');
        expect(ask).toMatchObject({ arity: 2, usedParams: 1 });
        expect(found.literal.some((r) => r.command === 'other.thing')).toBe(false);
    });
    it('records unresolved id expressions instead of guessing', () => {
        expect(found.unresolved.map((r) => r.idExpression)).toEqual(['o.Dynamic']);
    });
});

describe('findUriHandlers', () => {
    it('finds the registration, paths and query parameters', () => {
        expect(findUriHandlers(read('bundle.js.txt'))).toEqual({
            registered: true, params: ['code', 'prompt', 'session'], paths: ['/auth', '/open'],
        });
    });
    it('reports no handler for plain text', () => {
        expect(findUriHandlers('const x = 1;').registered).toBe(false);
    });
});

describe('diffEntry and diffReport', () => {
    const before = analyze('acme.fake-agent', manifest, read('bundle.js.txt'));
    const afterManifest = parseManifest({ ...JSON.parse(read('package.json')), version: '1.1.0' });
    it('reports no regression for an identical package', () => {
        expect(diffEntry(before, analyze('acme.fake-agent', manifest, read('bundle.js.txt'))).status).toBe('same');
    });
    it('flags changed argument usage, removed uri parameters and a version change', () => {
        const now = analyze('acme.fake-agent', afterManifest, read('bundle-changed.js.txt'));
        const diff = diffEntry(before, now);
        expect(diff.status).toBe('regression');
        expect(diff.regressions).toContain(`argument usage changed: fake.addToChat ${usageSignature(before.registered[0])} -> 0/0/noeditor`);
        expect(diff.regressions).toContain('uri parameter removed: session');
        expect(diff.regressions).toContain('uri path removed: /auth');
        expect(diff.changes).toContain('version 1.0.0 -> 1.1.0');
    });
    it('flags a command that disappeared and ignores one that was added', () => {
        const smaller = parseManifest({ ...JSON.parse(read('package.json')), contributes: { commands: [{ command: 'fake.addToChat' }, { command: 'fake.extra' }] } });
        const now = analyze('acme.fake-agent', smaller, 'const x = 1;');
        const diff = diffEntry(before, now);
        expect(diff.regressions).toContain('command removed: fake.openChat');
        expect(diff.changes).toContain('command added: fake.extra');
    });
    it('marks an extension missing from the baseline as new, not as a regression', () => {
        expect(diffEntry(undefined, before)).toMatchObject({ status: 'new', regressions: [] });
    });
    it('uses exit code 1 for regressions, 2 for probe errors only, 0 otherwise (too large is a warning)', () => {
        const ok = { id: before.id, status: 'ok', entry: before };
        const baseline = { [before.id]: before };
        expect(diffReport(baseline, [ok]).exitCode).toBe(0);
        expect(diffReport(baseline, [{ id: 'x.y', status: 'error', error: 'HTTP 500' }]).exitCode).toBe(2);
        expect(diffReport(baseline, [{ id: 'x.y', status: 'too-large' }]).exitCode).toBe(0);
        const worse = analyze(before.id, manifest, read('bundle-changed.js.txt'));
        expect(diffReport(baseline, [{ id: before.id, status: 'ok', entry: worse }, { id: 'x.y', status: 'too-large' }]).exitCode).toBe(1);
    });
});

describe('download helpers', () => {
    const meta = JSON.parse(read('openvsx-meta.json'));
    it('prefers universal, then the requested platform, then linux-x64, then the default file', () => {
        expect(pickOpenVsxDownload({ downloads: { universal: 'u', 'linux-x64': 'l' } }, undefined)).toEqual({ url: 'u', platform: 'universal' });
        expect(pickOpenVsxDownload(meta, 'alpine-arm64')).toEqual({ url: 'https://x/a', platform: 'alpine-arm64' });
        expect(pickOpenVsxDownload(meta, 'win32-x64')).toEqual({ url: 'https://x/l', platform: 'linux-x64' });
        expect(pickOpenVsxDownload({ files: { download: 'd' } }, undefined)).toEqual({ url: 'd', platform: 'unknown' });
        expect(pickOpenVsxDownload({}, undefined)).toBeNull();
    });
    it('detects gzip and validates list entries', () => {
        expect(isGzip(Uint8Array.from([0x1f, 0x8b, 8]))).toBe(true);
        expect(isGzip(Uint8Array.from([0x50, 0x4b, 3, 4]))).toBe(false);
        expect(parseListEntry({ id: 'a.b-c' })).toEqual({ id: 'a.b-c', source: 'openvsx', platform: undefined });
        expect(() => parseListEntry({ id: 'bad id' })).toThrow();
        expect(() => parseListEntry({ id: 'a.b', source: 'ftp' })).toThrow();
    });
    it('rejects unsafe main paths and adds a missing .js', () => {
        expect(mainEntryPath('./dist/extension.js')).toBe('dist/extension.js');
        expect(mainEntryPath('./out/extension')).toBe('out/extension.js');
        expect(mainEntryPath('../evil.js')).toBeNull();
        expect(mainEntryPath('/abs.js')).toBeNull();
        expect(mainEntryPath(null)).toBeNull();
    });
});

describe('loaderTarget', () => {
    it('follows a small loader to the bundle it compiles', () => {
        const loader = "const path = require('path')\nconst file = path.join(__dirname, 'extension.js')\n";
        expect(loaderTarget(loader, 'start.js')).toBe('extension.js');
        expect(loaderTarget(loader, 'dist/start.js')).toBe('dist/extension.js');
    });
    it('follows a relative require', () => {
        expect(loaderTarget("module.exports = require('./out/main.js')", 'index.js')).toBe('out/main.js');
    });
    it('ignores real bundles, paths outside the package and self references', () => {
        expect(loaderTarget(`${'x'.repeat(70 * 1024)}path.join(__dirname, 'extension.js')`, 'main.js')).toBeNull();
        expect(loaderTarget("path.join(__dirname, '../evil.js')", 'start.js')).toBeNull();
        expect(loaderTarget("path.join(__dirname, 'start.js')", 'start.js')).toBeNull();
        expect(loaderTarget('vscode.commands.registerCommand("a.b", f)', 'extension.js')).toBeNull();
    });
});
