import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSync } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXTURES, makeDocx } from '../extract/helpers';

const ROOT = join(__dirname, '..', '..');
const SERVER = join(ROOT, 'dist', 'mcp', 'server.js');

interface Reply { jsonrpc: string; id: number | null; result?: Record<string, unknown>; error?: { code: number; message: string } }
interface ToolResult { content: { type: string; text: string }[]; isError: boolean }

class Client {
    readonly child: ChildProcessWithoutNullStreams;
    readonly stderr: string[] = [];
    readonly text: string[] = [];
    private buffer = '';
    private readonly waiting = new Map<number | null, (r: Reply) => void>();
    private readonly early: Reply[] = [];
    private nextId = 100;
    readonly exited: Promise<number | null>;

    constructor(args: string[], env: NodeJS.ProcessEnv = {}) {
        this.child = spawn(process.execPath, [SERVER, ...args], { env: { PATH: process.env.PATH, ...env }, stdio: 'pipe' });
        this.child.stdout.on('data', (d: Buffer) => {
            this.buffer += d.toString('utf8');
            let i = this.buffer.indexOf('\n');
            while (i >= 0) {
                const line = this.buffer.slice(0, i);
                this.buffer = this.buffer.slice(i + 1);
                if (!line.startsWith('{')) { this.text.push(line); i = this.buffer.indexOf('\n'); continue; }
                const reply = JSON.parse(line) as Reply;
                const w = this.waiting.get(reply.id);
                if (w) { this.waiting.delete(reply.id); w(reply); } else this.early.push(reply);
                i = this.buffer.indexOf('\n');
            }
        });
        this.child.stderr.on('data', (d: Buffer) => this.stderr.push(d.toString('utf8')));
        this.exited = new Promise((resolve) => this.child.on('exit', (code) => resolve(code)));
        this.child.stdin.on('error', () => undefined);
    }

    raw(line: string): void { this.child.stdin.write(`${line}\n`); }

    wait(id: number | null, ms = 30_000): Promise<Reply> {
        const early = this.early.findIndex((r) => r.id === id);
        if (early >= 0) return Promise.resolve(this.early.splice(early, 1)[0]);
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error(`no reply for id ${String(id)} within ${ms} ms`)), ms);
            this.waiting.set(id, (r) => { clearTimeout(timer); resolve(r); });
        });
    }

    request(method: string, params?: unknown): Promise<Reply> {
        const id = this.nextId++;
        this.raw(JSON.stringify({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) }));
        return this.wait(id);
    }

    async call(name: string, args: unknown): Promise<ToolResult> {
        const r = await this.request('tools/call', { name, arguments: args });
        if (r.error) throw new Error(`protocol error ${r.error.code}: ${r.error.message}`);
        return r.result as unknown as ToolResult;
    }

    async initialize(): Promise<Reply> {
        const r = await this.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
        this.raw(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }));
        return r;
    }

    async close(): Promise<number | null> {
        this.child.stdin.end();
        return this.exited;
    }
}

let outside: string;
let ws: string;
const clients: Client[] = [];

async function started(extra: string[] = [], roots: string[] = [FIXTURES, ws]): Promise<Client> {
    const c = new Client([...roots.flatMap((r) => ['--root', r]), ...extra]);
    clients.push(c);
    await c.initialize();
    return c;
}

const body = (r: ToolResult): string => r.content[0].text;

beforeAll(async () => {
    buildSync({ entryPoints: [join(ROOT, 'src', 'extract', 'worker.ts')], bundle: true, format: 'cjs', platform: 'node', outfile: join(ROOT, 'dist', 'extract', 'worker.js'), logLevel: 'error' });
    buildSync({ entryPoints: [join(ROOT, 'src', 'mcp', 'main.ts')], bundle: true, format: 'cjs', platform: 'node', outfile: SERVER, define: { __UV_VERSION__: '"test"' }, logLevel: 'error' });
    const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'uv-mcp-')));
    ws = join(base, 'ws');
    outside = join(base, 'outside');
    mkdirSync(ws);
    mkdirSync(outside);
    writeFileSync(join(outside, 'secret.txt'), 'TOP SECRET OUTSIDE');
    writeFileSync(join(outside, 'plain.pdf'), readFileSync(join(FIXTURES, 'report.pdf')));
    symlinkSync(join(outside, 'secret.txt'), join(ws, 'escape.txt'));
    symlinkSync(outside, join(ws, 'escape-dir'));
    const pdf = readFileSync(join(FIXTURES, 'report.pdf'));
    writeFileSync(join(ws, 'truncated.pdf'), pdf.subarray(0, Math.floor(pdf.length * 0.5)));
    writeFileSync(join(ws, 'garbage.pdf'), Buffer.from('%PDF-1.7\nnot a real pdf at all\n'.repeat(20)));
    writeFileSync(join(ws, 'bomb.docx'), await makeDocx('<w:p/>', { 'word/padding.bin': new Uint8Array(100 * 1024 * 1024) }));
    writeFileSync(join(ws, 'hello.txt'), 'plain text');
}, 120_000);

afterAll(async () => {
    for (const c of clients) { c.child.stdin.end(); c.child.kill('SIGKILL'); }
});

describe('MCP server over stdio', () => {
    it('negotiates the protocol and lists the tools', async () => {
        const c = new Client(['--root', FIXTURES]);
        clients.push(c);
        const init = await c.initialize();
        expect(init.result).toMatchObject({ protocolVersion: '2025-06-18', serverInfo: { name: 'ultimate-viewer' } });
        const list = await c.request('tools/list');
        expect((list.result as { tools: { name: string }[] }).tools.map((t) => t.name)).toEqual(['describe_document', 'read_document', 'read_document_part']);
        expect((await c.request('ping')).result).toEqual({});
    });

    it('describes and reads each kind of sample document', async () => {
        const c = await started();
        const cases: [string, string, Record<string, unknown>, RegExp][] = [
            ['describe_document', 'sales.xlsx', {}, /Sheets \(2\)[\s\S]*Sales[\s\S]*Forecast/],
            ['describe_document', 'report.pdf', {}, /Pages: 3/],
            ['describe_document', 'project.zip', {}, /Entries \(\d+\)/],
            ['describe_document', 'shop.sqlite', {}, /Tables \(\d+\)/],
            ['read_document', 'report.docx', {}, /./],
            ['read_document', 'deck.pptx', {}, /[Ss]lide/],
            ['read_document', 'table.csv', {}, /,|\|/],
            ['read_document_part', 'report.pdf', { pages: [2, 2] }, /page 2 of 3/],
            ['read_document_part', 'sales.xlsx', { sheet: 'Forecast' }, /Forecast/],
            ['read_document_part', 'sales.xlsx', { sheetIndex: 0, range: 'A1:B3' }, /Sales/],
            ['read_document_part', 'deck.pptx', { slides: [1, 1] }, /[Ss]lide/],
            ['read_document_part', 'table.csv', { rows: [1, 2] }, /./],
            ['read_document_part', 'shop.sqlite', { table: 0, rows: [1, 2] }, /./],
            ['read_document_part', 'report.docx', { lines: [1, 3] }, /./],
        ];
        for (const [tool, file, extra, expected] of cases) {
            const r = await c.call(tool, { path: file, ...extra });
            expect(r.isError, `${tool} ${file}: ${body(r)}`).toBe(false);
            expect(body(r)).toMatch(/^<<< untrusted document content from /);
            expect(body(r)).toMatch(/<<< end of untrusted document content >>>$/);
            expect(body(r)).toMatch(expected);
            expect(JSON.parse(r.content[1].text)).toMatchObject({ source: 'ultimate-viewer', tool });
        }
        const zipEntry = await c.call('describe_document', { path: 'project.zip' });
        const first = /Entries \(\d+\):\n {2}([^\s:]+): /.exec(body(zipEntry))?.[1];
        expect(first).toBeDefined();
        const entry = await c.call('read_document_part', { path: 'project.zip', entry: first });
        expect(entry.isError).toBe(false);
    }, 120_000);

    it('truncates to --max-chars and says how to continue', async () => {
        const c = await started(['--max-chars', '1000']);
        const r = await c.call('read_document', { path: 'report.pdf', maxCharacters: 5_000_000 });
        const info = JSON.parse(r.content[1].text) as { truncated: boolean; characterCap: number };
        expect(info.characterCap).toBe(1000);
        const small = await c.call('read_document', { path: 'report.pdf', maxCharacters: 200 });
        expect(JSON.parse(small.content[1].text)).toMatchObject({ truncated: true, characterCap: 200, next: { tool: 'read_document_part' } });
    });

    it('answers malformed JSON, an oversized message, an unknown method and bad arguments, and keeps serving', async () => {
        const c = await started();
        c.raw('{not json');
        expect((await c.wait(null)).error?.code).toBe(-32700);
        c.raw(`{"jsonrpc":"2.0","id":5,"method":"ping","params":{"pad":"${'x'.repeat(2 * 1024 * 1024)}"}}`);
        expect((await c.wait(null)).error?.code).toBe(-32600);
        expect((await c.request('resources/list')).error?.code).toBe(-32601);
        expect((await c.request('tools/call', { name: 'rm_rf', arguments: {} })).error?.code).toBe(-32602);
        const bad = await c.call('read_document', { path: 'report.pdf', write: true });
        expect(bad.isError).toBe(true);
        expect((await c.request('ping')).result).toEqual({});
    });

    it('refuses paths outside the roots, symlink escapes, traversal, NUL, folders and /etc', async () => {
        const c = await started();
        const attempts = [join(outside, 'secret.txt'), 'escape.txt', 'escape-dir/secret.txt', '../outside/secret.txt', '/etc/hosts', join(ws, '..', 'outside', 'secret.txt'), 'a\0b'];
        for (const path of attempts) {
            const r = await c.call('read_document', { path });
            expect(r.isError, path).toBe(true);
            expect(body(r)).not.toContain('TOP SECRET');
        }
        expect(body(await c.call('read_document', { path: 'escape.txt' }))).toMatch(/outside/);
        const folder = await c.call('read_document', { path: '.' });
        expect(body(folder)).toMatch(/not a regular file/);
        expect(c.stderr.join('')).not.toContain('TOP SECRET');
    });

    it('refuses everything when started with a root that has none of the file', async () => {
        const c = await started([], [ws]);
        expect((await c.call('read_document', { path: join(FIXTURES, 'report.pdf') })).isError).toBe(true);
        expect((await c.call('read_document', { path: 'hello.txt' })).isError).toBe(false);
    });

    it('serves concurrent calls and answers each id once', async () => {
        const c = await started();
        const names = ['report.pdf', 'sales.xlsx', 'deck.pptx', 'report.docx', 'table.csv', 'project.zip', 'shop.sqlite', 'report.pdf'];
        const results = await Promise.all(names.map((n) => c.call('read_document', { path: n })));
        expect(results.every((r) => !r.isError)).toBe(true);
        expect(results.map((r) => body(r).split('\n')[0])).toEqual(names.map((n) => expect.stringContaining(n)));
    }, 120_000);

    it('cancels a call and sends no reply for it', async () => {
        const c = await started();
        const id = 900;
        c.raw(`${JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'read_document', arguments: { path: 'report.pdf' } } })}\n${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: id } })}`);
        const ping = await c.request('ping');
        expect(ping.result).toEqual({});
        await expect(c.wait(id, 1500)).rejects.toThrow(/no reply/);
    });

    it('returns typed errors for hostile documents within the deadline', async () => {
        const c = await started(['--timeout', '20']);
        const started_ = Date.now();
        const results = {
            bomb: await c.call('read_document', { path: 'bomb.docx' }),
            truncated: await c.call('read_document', { path: 'truncated.pdf' }),
            garbage: await c.call('describe_document', { path: 'garbage.pdf' }),
            hostileZip: await c.call('read_document', { path: join(FIXTURES, 'hostile.zip') }),
        };
        expect(Date.now() - started_).toBeLessThan(60_000);
        expect(results.bomb.isError).toBe(true);
        expect(body(results.bomb)).toMatch(/\((too-large|corrupt)\)/);
        expect(results.truncated.isError).toBe(true);
        expect(body(results.truncated)).toMatch(/\((corrupt|unsupported|too-large)\)/);
        expect(results.garbage.isError).toBe(true);
        expect(body(results.garbage)).toMatch(/\((corrupt|unsupported)\)/);
        for (const r of Object.values(results)) expect(body(r)).not.toMatch(/\bat \S+\.(ts|js):\d+/);
        expect((await c.request('ping')).result).toEqual({});
    }, 120_000);

    it('logs metadata only to stderr', async () => {
        const c = await started();
        await c.call('read_document', { path: 'report.pdf' });
        const log = c.stderr.join('');
        expect(log).toMatch(/call tool=read_document ok=true kind=pdf/);
        expect(log).not.toMatch(/Annual Report|report\.pdf/);
    });

    it('exits 0 after stdin closes, once running calls have answered', async () => {
        const c = new Client(['--root', FIXTURES]);
        clients.push(c);
        await c.initialize();
        const id = 777;
        c.raw(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'read_document', arguments: { path: 'report.pdf' } } }));
        c.child.stdin.end();
        const reply = await c.wait(id);
        expect((reply.result as unknown as ToolResult).isError).toBe(false);
        expect(await c.exited).toBe(0);
    });

    // Windows has no POSIX signals: child.kill() ends the process at once with no exit code 0.
    it.skipIf(process.platform === 'win32')('exits 0 on SIGTERM and SIGINT', async () => {
        for (const signal of ['SIGTERM', 'SIGINT'] as const) {
            const c = await started();
            c.child.kill(signal);
            expect(await c.exited).toBe(0);
        }
    });

    it('exits 2 with a clear message when no root is given or none exists', async () => {
        const none = new Client([]);
        expect(await none.exited).toBe(2);
        expect(none.stderr.join('')).toMatch(/No allowed folder/);
        const missing = new Client(['--root', join(outside, 'does-not-exist')]);
        expect(await missing.exited).toBe(2);
        expect(missing.stderr.join('')).toMatch(/none of the --root folders/);
        const bad = new Client(['--root', ws, '--max-chars', '5']);
        expect(await bad.exited).toBe(2);
    });

    it('reads roots from ULTIMATE_VIEWER_MCP_ROOTS and prints help', async () => {
        const c = new Client([], { ULTIMATE_VIEWER_MCP_ROOTS: FIXTURES });
        clients.push(c);
        await c.initialize();
        expect((await c.call('read_document', { path: 'table.csv' })).isError).toBe(false);
        const help = new Client(['--help']);
        expect(await help.exited).toBe(0);
        expect(help.text.join('\n')).toMatch(/--root <dir>/);
    });
});
