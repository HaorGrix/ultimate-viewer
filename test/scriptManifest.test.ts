import { describe, it, expect, vi } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { allManifestFiles, pageKindOf, pageScripts, parseScriptManifest, sourceFiles } from '../src/scriptManifest';
import { computeBuildId } from '../src/buildId';
import { UPDATED_ON_DISK_MESSAGE, parseWebviewMessage } from '../src/messages';
// @ts-expect-error plain ES module without types
import { renderHarness } from './e2e/harnessHtml.mjs';

const web = join(__dirname, '..', 'src', 'webview');
const manifestText = readFileSync(join(web, 'scripts.json'), 'utf8');
const manifest = parseScriptManifest(manifestText);

// buildWebviewHtml reads the manifest through the editor's file system; serve the real folder, or a changed copy, from here.
let served = manifestText;
vi.mock('vscode', () => ({
    Uri: { joinPath: (base: { path: string }, ...parts: string[]) => ({ path: [base.path, ...parts].join('/') }), parse: (value: string) => ({ path: value }) },
    workspace: {
        fs: {
            readFile: async (uri: { path: string }): Promise<Uint8Array> => (
                uri.path.endsWith('scripts.json') ? new TextEncoder().encode(served) : new Uint8Array(readFileSync(uri.path))
            ),
        },
    },
}));

describe('scripts.json', () => {
    it('lists only files that exist, each file once per list', () => {
        for (const file of allManifestFiles(manifest)) expect(existsSync(join(web, file)), file).toBe(true);
        for (const list of [manifest.scripts, manifest.libs, manifest.preLibs, manifest.markdown.scripts, manifest.notebook.scripts]) {
            expect(new Set(list).size).toBe(list.length);
        }
    });
    it('loads the viewer last and every other script before it', () => {
        const { after, viewer } = pageScripts(manifest, 'markdown');
        expect(viewer).toBe('viewer.js');
        expect(after).not.toContain('viewer.js');
        expect(after.indexOf('session.js')).toBeLessThan(after.indexOf('printUi.js'));
        expect(after.indexOf('pageRaster.js')).toBeLessThan(after.indexOf('printUi.js'));
    });
    it('gives Markdown its extra group after md.js, notebooks theirs, and other files neither', () => {
        const md = pageScripts(manifest, 'markdown').after;
        expect(md.indexOf('libs/mermaid.min.js')).toBeLessThan(md.indexOf('md.js'));
        expect(md.indexOf('md.js')).toBeLessThan(md.indexOf('mdExportUi.js'));
        const nb = pageScripts(manifest, 'notebook').after;
        expect(nb).toContain('mdRich.js');
        expect(nb).not.toContain('mdExportUi.js');
        expect(pageScripts(manifest, 'plain').after).not.toContain('mdRich.js');
        expect([pageKindOf('md'), pageKindOf('markdown'), pageKindOf('mmd'), pageKindOf('mermaid'), pageKindOf('ipynb'), pageKindOf('pdf')]).toEqual(['markdown', 'markdown', 'markdown', 'markdown', 'notebook', 'plain']);
    });
    it('is rejected when it is not the expected shape', () => {
        expect(() => parseScriptManifest('{}')).toThrow(/scripts.json/);
        expect(() => parseScriptManifest(JSON.stringify({ ...manifest, scripts: ['../x.js'] }))).toThrow(/scripts/);
    });
    it('is the list the browser test harness loads, with no copy to drift', () => {
        const template = readFileSync(join(__dirname, 'e2e', 'harness.html'), 'utf8');
        expect(template).not.toMatch(/<script src=/);
        const page: string = renderHarness(template, manifest);
        expect(page).not.toContain('<!--UV_');
        const loaded = [...page.matchAll(/<script src="\/([^"]+)"/g)].map((m) => m[1]);
        const md = pageScripts(manifest, 'markdown');
        expect(loaded).toEqual([...md.before, ...md.after]);
    });
});

describe('every UV global a script calls is defined by a script in the list', () => {
    const listed = sourceFiles(manifest).filter((file) => file.endsWith('.js'));
    const identifiers = (text: string): Set<string> => new Set(text.match(/\bUV[A-Z][A-Za-z0-9]*/g) ?? []);
    // Globals made by libraries that a viewer loads on demand (Parquet, Arrow and three.js), not by a listed script.
    const defined = new Set<string>(['UVParquetLib', 'UVArrowLib', 'UVThree', 'UVBin6Run', 'UVSmallRun', 'UVStreamRun', 'UVConvertGroups']);
    for (const file of listed) for (const m of readFileSync(join(web, file), 'utf8').matchAll(/\b(?:root|window|self|globalThis|win)\.(UV[A-Z][A-Za-z0-9]*)\s*=(?!=)/g)) defined.add(m[1]);

    it('finds the definitions it expects', () => {
        for (const name of ['UVPageRaster', 'UVPrintCore', 'UVI18n', 'UVSkew', 'UVMdExport', 'UVRegistry']) expect(defined.has(name), name).toBe(true);
    });
    it('is defined by exactly one script each (two scripts with one global replace each other silently)', () => {
        const owners = new Map<string, string[]>();
        for (const file of listed) {
            for (const m of readFileSync(join(web, file), 'utf8').matchAll(/\b(?:root|window|self|globalThis|win)\.(UV[A-Z][A-Za-z0-9]*)\s*=(?!=)/g)) {
                owners.set(m[1], [...new Set([...(owners.get(m[1]) ?? []), file])]);
            }
        }
        // UVConvertGroups is a registry many converter scripts append to on purpose; every other global has one owner.
        const shared = [...owners].filter(([name, files]) => files.length > 1 && name !== 'UVConvertGroups').map(([name, files]) => `${name}: ${files.join(', ')}`);
        expect(shared).toEqual([]);
    });
    it('has a definition for every reference', () => {
        const missing: string[] = [];
        for (const file of listed) {
            for (const name of identifiers(readFileSync(join(web, file), 'utf8'))) if (!defined.has(name)) missing.push(`${file}: ${name}`);
        }
        expect(missing).toEqual([]);
    });
    it('lists every webview script file in the folder', () => {
        const onDisk = readdirSync(web).filter((f) => f.endsWith('.js'));
        const loadedElsewhere = new Set(['sqliteWorker.js']);
        expect(onDisk.filter((f) => !listed.includes(f) && !loadedElsewhere.has(f))).toEqual([]);
    });
});

describe('build id', () => {
    const files = new Map<string, string>([['scripts.json', manifestText], ['body.html', 'body']]);
    const read = (changes: Record<string, string> = {}) => async (relative: string): Promise<Uint8Array> => new TextEncoder().encode(changes[relative] ?? files.get(relative) ?? `content of ${relative}`);

    it('is 12 hex characters and stable', async () => {
        const id = await computeBuildId(read());
        expect(id).toMatch(/^[0-9a-f]{12}$/);
        expect(await computeBuildId(read())).toBe(id);
    });
    it('changes when a script, the body, a style or the manifest changes', async () => {
        const id = await computeBuildId(read());
        for (const file of ['printUi.js', 'body.html', 'viewer.css', 'libs/jszip.min.js']) expect(await computeBuildId(read({ [file]: 'changed' })), file).not.toBe(id);
        const without = JSON.parse(manifestText) as { scripts: string[] };
        without.scripts = without.scripts.filter((name) => name !== 'printUi.js');
        expect(await computeBuildId(read({ 'scripts.json': JSON.stringify(without, null, 2) }))).not.toBe(id);
    });
    it('matches the real files on disk twice in a row', async () => {
        const disk = async (relative: string): Promise<Uint8Array> => new Uint8Array(readFileSync(join(web, relative)));
        expect(await computeBuildId(disk)).toBe(await computeBuildId(disk));
    });
});

describe('reload messages', () => {
    it('accepts the page asking for a reload and has a fixed host message', () => {
        expect(parseWebviewMessage({ type: 'reloadWindow' }, 100)).toEqual({ type: 'reloadWindow' });
        expect(UPDATED_ON_DISK_MESSAGE).toEqual({ type: 'updatedOnDisk' });
    });
});

describe('a window whose host is older than the files on disk', () => {
    it('builds the page from the manifest on disk, so a new script is loaded by an old host', async () => {
        const { buildWebviewHtml } = await import('../src/html');
        const webview = { asWebviewUri: (uri: { path: string }) => ({ toString: () => `https://x${uri.path.replace(web, '')}` }), cspSource: 'csp' };
        const extensionUri = { path: join(__dirname, '..') };
        served = manifestText;
        const html = await buildWebviewHtml(extensionUri as never, webview as never, 'pdf');
        expect(html).toContain('/pageRaster.js');
        expect(html).toContain('/skewGuard.js');
        expect(html).not.toContain('mdRich.js');
        served = JSON.stringify({ ...manifest, scripts: manifest.scripts.filter((f) => f !== 'pageRaster.js') });
        const without = await buildWebviewHtml(extensionUri as never, webview as never, 'pdf');
        expect(without).not.toContain('/pageRaster.js');
        served = manifestText;
    });
});
