import { describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, relative, sep } from 'node:path';
import JSZip from 'jszip';
// @ts-expect-error plain ESM script without type declarations
import { auditPackage } from '../scripts/audit-package.mjs';

const root = join(__dirname, '..');
const read = (...p: string[]): string => readFileSync(join(root, ...p), 'utf8');

vi.mock('vscode', () => ({
    Uri: { joinPath: (base: { path: string }, ...parts: string[]) => ({ path: [base.path, ...parts].join('/'), toString() { return 'vscode-resource:' + this.path; } }), parse: (v: string) => ({ path: v }) },
    workspace: { fs: { readFile: async (uri: { path: string }): Promise<Uint8Array> => new Uint8Array(readFileSync(uri.path)) } },
}));
import { buildWebviewHtml } from '../src/html';

function walk(dir: string, accept: (file: string) => boolean, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (name === 'node_modules' || name === 'libs') continue;
        if (statSync(full).isDirectory()) walk(full, accept, out);
        else if (accept(full)) out.push(full);
    }
    return out;
}
/** Source text without comments and string-free of line comments, so a word in a comment never counts. */
const posixRelative = (file: string): string => relative(root, file).split(sep).join('/');
const code = (file: string): string => readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('webview page: Content-Security-Policy, nonce use and resource roots', () => {
    const webview = { cspSource: 'https://file+.vscode-resource.vscode-cdn.net', asWebviewUri: (u: { path: string }) => ({ toString: () => 'https://file+.vscode-resource.vscode-cdn.net' + u.path }) };
    const build = (ext: string): Promise<string> => buildWebviewHtml({ path: join(root) } as never, webview as never, ext);
    const policy = (html: string): Record<string, string[]> => Object.fromEntries((/Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? '').split('; ').map((d) => { const [name, ...src] = d.split(' '); return [name, src]; }));

    it.each(['pdf', 'md', 'docx', 'xlsx', 'html', 'svg', 'zip', 'ipynb', 'eml'])('%s page: nothing may load from the network', async (ext) => {
        const html = await build(ext);
        const csp = policy(html);
        expect(csp['default-src']).toEqual(["'none'"]);
        for (const [name, sources] of Object.entries(csp)) {
            expect(sources.filter((s) => s !== webview.cspSource && /^(\*|https?:|wss?:|ftp:)/i.test(s)), name).toEqual([]);
        }
        expect(csp['connect-src'].every((s) => s === webview.cspSource || s === 'data:' || s === 'blob:')).toBe(true);
        expect(csp['img-src'].every((s) => s === webview.cspSource || s === 'data:' || s === 'blob:')).toBe(true);
        expect(csp['script-src']).toContain("'wasm-unsafe-eval'");
        expect(csp['script-src'].some((s) => /^'nonce-[A-Za-z0-9+/=_-]{16,}'$/.test(s))).toBe(true);
        expect(csp['script-src']).not.toContain("'unsafe-inline'");
        expect(csp['frame-src']).toBeUndefined();
        expect(csp['object-src']).toBeUndefined();
    });

    it('allows unsafe-eval only for the spreadsheet formats that use ExcelJS', async () => {
        const withEval: string[] = [];
        for (const ext of ['pdf', 'md', 'docx', 'xlsx', 'xls', 'ods', 'csv', 'html', 'svg', 'zip', 'png', 'eml', 'pptx', 'ipynb', 'txt']) {
            if (policy(await build(ext))['script-src'].includes("'unsafe-eval'")) withEval.push(ext);
        }
        expect(withEval.sort()).toEqual(['csv', 'ods', 'xls', 'xlsx']);
    });

    it('puts the same nonce on every script tag, with no inline handler or remote address in the markup', async () => {
        const html = await build('md');
        const nonce = /'nonce-([^']+)'/.exec(html)?.[1];
        expect(nonce).toBeTruthy();
        const tags = html.match(/<script\b[^>]*>/g) ?? [];
        expect(tags.length).toBeGreaterThan(10);
        for (const tag of tags) expect(tag, tag).toContain(`nonce="${nonce}"`);
        expect(html).not.toMatch(/\son[a-z]+\s*=\s*["']/i);
        expect(html).not.toMatch(/\b(?:src|href)\s*=\s*["']https?:\/\/(?!file\+\.vscode-resource)/i);
        expect(html).not.toMatch(/javascript:/i);
    });

    it('limits localResourceRoots to the extension scripts and, for streamed files only, the file folder', () => {
        const source = read('src', 'viewerProvider.ts');
        const roots = /localResourceRoots:\s*\[([\s\S]*?)\n\s*\],/.exec(source)?.[1] ?? '';
        expect(roots).toContain("'src', 'webview'");
        expect(roots).toMatch(/streamed \? \[vscode\.Uri\.joinPath\(document\.uri, '\.\.'\)\] : \[\]/);
        expect(roots).not.toMatch(/workspaceFolders|homedir|rootPath|Uri\.file\(/);
        expect((source.match(/enableScripts:/g) ?? []).length).toBe(1);
    });
});

describe('no outbound network from the extension', () => {
    const NETWORK_MODULE = /(?:from\s+|require\()\s*['"](?:node:)?(?:http|https|http2|net|tls|dgram|dns|undici|node-fetch|axios|ws|got|request|superagent)['"]/;
    const NETWORK_API = /\b(?:fetch\s*\(|new\s+XMLHttpRequest|new\s+WebSocket|new\s+EventSource|navigator\.sendBeacon|child_process)\b/;

    it('has no network module, API or child process in the host code', () => {
        const files = walk(join(root, 'src'), (f) => f.endsWith('.ts') && !posixRelative(f).startsWith('src/webview'));
        expect(files.length).toBeGreaterThan(40);
        const hits = files.filter((f) => NETWORK_MODULE.test(code(f)) || NETWORK_API.test(code(f))).map(posixRelative);
        // The one allowed exception: the LaTeX build runs the TeX program the person installed (no shell, fixed arguments, no network module).
        expect(hits).toEqual(['src/latex/compiler.ts']);
        expect(code(join(root, 'src', 'latex', 'compiler.ts'))).toMatch(/shell:\s*false/);
        expect(code(join(root, 'src', 'latex', 'compiler.ts'))).not.toMatch(/\b(?:exec|execSync)\s*\(/);
    });

    it('opens addresses only through the editor, after a user action: the places that call openExternal', () => {
        const files = walk(join(root, 'src'), (f) => f.endsWith('.ts') && !posixRelative(f).startsWith('src/webview') && /openExternal/.test(code(f))).map(posixRelative).sort();
        // viewerProvider opens the document or a link the person clicked (isSafeLink); ai/bridge is the Ask AI hand-off.
        expect(files).toEqual(['src/ai/bridge.ts', 'src/messages.ts', 'src/viewerProvider.ts']);
    });

    it('has no runtime dependencies that could reach out', () => {
        const pkg = JSON.parse(read('package.json')) as { dependencies?: Record<string, string> };
        expect(pkg.dependencies ?? {}).toEqual({});
    });

    it('never fetches, loads or opens a literal http(s) address in the webview scripts', () => {
        const files = walk(join(root, 'src', 'webview'), (f) => f.endsWith('.js'));
        expect(files.length).toBeGreaterThan(200);
        const call = /\b(?:fetch|importScripts|XMLHttpRequest\s*\(\)\.open|window\.open|import)\s*\(\s*['"`]https?:\/\//;
        const assign = /\.(?:src|href|data|poster)\s*=\s*['"`]https?:\/\//;
        const hits = files.filter((f) => call.test(code(f)) || assign.test(code(f))).map(posixRelative);
        expect(hits).toEqual([]);
    });
});

describe('licences', () => {
    const manifest = JSON.parse(read('src', 'webview', 'libs', 'MANIFEST.json')) as { libraries: Record<string, { name: string; license: string }> };
    /** Libraries that offer a choice, with the permissive option Ultimate Viewer takes. Anything else with a copyleft term fails. */
    const DUAL = new Map([['jszip.min.js', /^MIT OR GPL-3\.0-or-later$/], ['purify.min.js', /^Apache-2\.0 OR MPL-2\.0$/]]);
    const PERMISSIVE = /^(MIT|Apache-2\.0|BSD-[23]-Clause|ISC|OFL-1\.1)\b/;

    it('has only permissive licences in the manifest, except dual-licensed libraries where the permissive option is taken', () => {
        const bad: string[] = [];
        for (const [file, entry] of Object.entries(manifest.libraries)) {
            if (DUAL.has(file)) { if (!DUAL.get(file)!.test(entry.license)) bad.push(`${file}: ${entry.license}`); continue; }
            if (!PERMISSIVE.test(entry.license) || /GPL|AGPL|LGPL|EPL|MPL|SSPL|CC-BY-NC/i.test(entry.license)) bad.push(`${file}: ${entry.license}`);
        }
        expect(bad).toEqual([]);
        const notices = read('THIRD-PARTY-NOTICES.md');
        expect(notices).toMatch(/jszip is offered under MIT or GPL-3\.0-or-later\. Ultimate Viewer uses it under the MIT licence/);
        expect(notices).toMatch(/elkjs[\s\S]*EPL-2\.0/);
    });

    it('keeps THIRD-PARTY-LICENSES.txt up to date and complete', () => {
        const run = spawnSync(process.execPath, [join(root, 'scripts', 'make-licenses.mjs'), '--check'], { encoding: 'utf8' });
        expect(run.status, run.stderr).toBe(0);
        const text = read('THIRD-PARTY-LICENSES.txt');
        for (const entry of Object.values(manifest.libraries)) expect(text, entry.name).toContain(String(entry.name).split(' (')[0]);
        expect(text).toContain('elkjs');
        expect(text).not.toMatch(/Licence: (?:GPL|AGPL|LGPL)/);
    });

    it('ships the licence texts: nothing in .vscodeignore removes them', () => {
        const ignore = read('.vscodeignore').split('\n').map((l) => l.trim()).filter(Boolean);
        for (const shipped of ['THIRD-PARTY-LICENSES.txt', 'THIRD-PARTY-NOTICES.md', 'LICENSE', 'src/webview/libs/pdfjs/LICENSE', 'src/webview/libs/katex/LICENSE', 'src/webview/libs/sqljs/LICENSE', 'src/webview/libs/libarchive/NOTICE.txt', 'src/webview/libs/fonts/OFL-NotoSerifBengali.txt']) {
            expect(existsSync(join(root, shipped)), shipped).toBe(true);
            expect(ignore.filter((p) => !p.startsWith('!') && (p === shipped || p === shipped.split('/')[0] + '/**')), shipped).toEqual([]);
        }
    });
});

describe('package hygiene scan', () => {
    async function pack(files: Record<string, string>): Promise<string> {
        const zip = new JSZip();
        for (const [name, body] of Object.entries(files)) zip.file(name, body);
        const path = join(require('node:os').tmpdir(), `uv-hygiene-${Math.random().toString(36).slice(2)}.vsix`);
        require('node:fs').writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer' }));
        return path;
    }

    it('flags machine paths, tokens, keys, forbidden addresses and map files', async () => {
        const path = await pack({
            'extension/a.js': 'const p = "/Users/someone/Documents/x";',
            'extension/b.js': 'const t = "ghp_' + 'a'.repeat(36) + '";',
            'extension/c.txt': '-----BEGIN RSA PRIVATE KEY-----',
            'extension/d.md': 'mail zennpsi' + '@gmail.com or stranger@corp.test',
            'extension/e.js.map': '{}',
        });
        const result = await auditPackage(path);
        const rules = new Set((result.findings as { rule: string }[]).map((f) => f.rule));
        for (const rule of ['absolute path of a developer machine', 'GitHub token', 'private key block', 'forbidden personal address', 'unlisted email address', 'file that must not ship']) expect(rules, rule).toContain(rule);
    });

    it('accepts the owner and support addresses and example domains', async () => {
        const path = await pack({ 'extension/ok.md': 'feedback@haorgrix.com support@haorgrix.com a@example.com' });
        expect((await auditPackage(path)).findings).toEqual([]);
    });

    const built = join(root, 'release-out');
    const vsix = existsSync(built) ? readdirSync(built).filter((f) => f.endsWith('.vsix')) : [];
    it.skipIf(vsix.length === 0)('finds nothing in the built packages in release-out', async () => {
        for (const file of vsix) expect((await auditPackage(join(built, file))).findings, file).toEqual([]);
    }, 120_000);
});
