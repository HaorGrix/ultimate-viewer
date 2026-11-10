import { describe, expect, it } from 'vitest';
import type { ToolOutput } from '../../src/agent/toolRunner';
import type { ToolId } from '../../src/agent/toolSpecs';
import { parseArgs } from '../../src/mcp/args';
import { LineSplitter } from '../../src/mcp/lines';
import { ERR, MAX_MESSAGE_BYTES, McpServer, SUPPORTED_PROTOCOL_VERSIONS, type JsonRpcReply } from '../../src/mcp/protocol';

interface Harness { server: McpServer; replies: JsonRpcReply[]; logs: string[]; calls: { id: ToolId; args: unknown }[]; release(): void }

function harness(call?: (id: ToolId, args: unknown, signal: AbortSignal) => Promise<ToolOutput>, maxInFlight?: number): Harness {
    const replies: JsonRpcReply[] = [];
    const logs: string[] = [];
    const calls: { id: ToolId; args: unknown }[] = [];
    let release = (): void => undefined;
    const gate = new Promise<void>((r) => { release = r; });
    const server = new McpServer({
        version: '1.2.3', send: (r) => replies.push(r), log: (m) => logs.push(m), maxInFlight,
        tools: () => ['describeDocument', 'readDocument', 'readDocumentPart'],
        call: call ?? (async (id, args) => { calls.push({ id, args }); await gate; return { isError: false, text: 'body', info: '{"a":1}', log: { tool: id, ok: true } }; }),
    });
    return { server, replies, logs, calls, release };
}

const send = (h: Harness, msg: unknown): Promise<void> => h.server.handleMessage(typeof msg === 'string' ? msg : JSON.stringify(msg));
const init = (h: Harness, version = '2025-06-18'): Promise<void> => send(h, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: version, capabilities: {}, clientInfo: { name: 't', version: '1' } } });

describe('MCP protocol negotiation', () => {
    it('echoes a supported version and advertises tools only', async () => {
        for (const v of SUPPORTED_PROTOCOL_VERSIONS) {
            const h = harness();
            await init(h, v);
            expect(h.replies[0].result).toMatchObject({ protocolVersion: v, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'ultimate-viewer', version: '1.2.3' } });
            expect(Object.keys((h.replies[0].result as { capabilities: object }).capabilities)).toEqual(['tools']);
        }
    });

    it('answers an unknown or newer version with the newest it supports', async () => {
        for (const v of ['2026-07-28', '1999-01-01', 'banana']) {
            const h = harness();
            await init(h, v);
            expect((h.replies[0].result as { protocolVersion: string }).protocolVersion).toBe(SUPPORTED_PROTOCOL_VERSIONS[0]);
        }
    });

    it('refuses initialize without the required fields, and a second initialize', async () => {
        const h = harness();
        await send(h, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
        expect(h.replies[0].error?.code).toBe(ERR.invalidParams);
        await init(h);
        await init(h);
        expect(h.replies[2].error?.code).toBe(ERR.invalidRequest);
    });

    it('allows ping at any time and refuses everything else before initialize', async () => {
        const h = harness();
        await send(h, { jsonrpc: '2.0', id: 1, method: 'ping' });
        await send(h, { jsonrpc: '2.0', id: 2, method: 'tools/list' });
        await send(h, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'read_document', arguments: { path: 'a' } } });
        expect(h.replies[0]).toEqual({ jsonrpc: '2.0', id: 1, result: {} });
        expect(h.replies[1].error?.code).toBe(ERR.notInitialized);
        expect(h.replies[2].error?.code).toBe(ERR.notInitialized);
        expect(h.calls).toHaveLength(0);
    });
});

describe('MCP message validation', () => {
    it('answers invalid JSON with a parse error and a null id', async () => {
        const h = harness();
        await send(h, '{"jsonrpc":');
        expect(h.replies).toEqual([{ jsonrpc: '2.0', id: null, error: { code: ERR.parse, message: expect.any(String) } }]);
    });

    it('rejects batches, non-objects, a wrong version tag, bad ids and missing methods', async () => {
        const h = harness();
        await send(h, '[{"jsonrpc":"2.0","id":1,"method":"ping"}]');
        await send(h, '5');
        await send(h, '"x"');
        await send(h, { jsonrpc: '1.0', id: 7, method: 'ping' });
        await send(h, { jsonrpc: '2.0', id: { a: 1 }, method: 'ping' });
        await send(h, { jsonrpc: '2.0', id: 8 });
        await send(h, { jsonrpc: '2.0', id: 9, method: 5 });
        expect(h.replies.every((r) => r.error?.code === ERR.invalidRequest)).toBe(true);
        expect(h.replies).toHaveLength(7);
        expect(h.replies[3].id).toBe(7);
        expect(h.replies[4].id).toBeNull();
    });

    it('answers params that are not an object, and unknown methods, after initialize', async () => {
        const h = harness();
        await init(h);
        await send(h, { jsonrpc: '2.0', id: 2, method: 'tools/list', params: [] });
        await send(h, { jsonrpc: '2.0', id: 3, method: 'resources/list' });
        await send(h, { jsonrpc: '2.0', id: 4, method: 'prompts/list' });
        await send(h, { jsonrpc: '2.0', id: 5, method: 'server/discover' });
        expect(h.replies[1].error?.code).toBe(ERR.invalidParams);
        for (const r of h.replies.slice(2)) expect(r.error?.code).toBe(ERR.methodNotFound);
    });

    it('never answers notifications or responses from the client', async () => {
        const h = harness();
        await init(h);
        await send(h, { jsonrpc: '2.0', method: 'notifications/initialized' });
        await send(h, { jsonrpc: '2.0', method: 'no/such' });
        await send(h, { jsonrpc: '2.0', id: 5, result: {} });
        await send(h, { jsonrpc: '2.0', id: 6, error: { code: 1, message: 'x' } });
        expect(h.replies).toHaveLength(1);
    });

    it('validates tools/call parameters', async () => {
        const h = harness();
        await init(h);
        await send(h, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: {} });
        await send(h, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'delete_everything', arguments: {} } });
        await send(h, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'read_document', arguments: 'a' } });
        await send(h, { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'find_hidden_content', arguments: { path: 'a' } } });
        expect(h.replies.slice(1).map((r) => r.error?.code)).toEqual([ERR.invalidParams, ERR.invalidParams, ERR.invalidParams, ERR.invalidParams]);
        expect(h.calls).toHaveLength(0);
    });
});

describe('MCP tools', () => {
    it('lists three read-only tools with strict schemas and MCP names', async () => {
        const h = harness();
        await init(h);
        await send(h, { jsonrpc: '2.0', id: 2, method: 'tools/list' });
        const tools = (h.replies[1].result as { tools: { name: string; description: string; inputSchema: { additionalProperties: boolean }; annotations: Record<string, boolean> }[] }).tools;
        expect(tools.map((t) => t.name)).toEqual(['describe_document', 'read_document', 'read_document_part']);
        for (const t of tools) {
            expect(t.inputSchema.additionalProperties).toBe(false);
            expect(t.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, openWorldHint: false });
            expect(t.description).not.toMatch(/ultimateViewer_/);
        }
    });

    it('returns the text part and the info part, and passes arguments through', async () => {
        const h = harness();
        await init(h);
        const p = send(h, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'read_document', arguments: { path: 'a.pdf' } } });
        h.release();
        await p;
        expect(h.replies[1].result).toEqual({ content: [{ type: 'text', text: 'body' }, { type: 'text', text: '{"a":1}' }], isError: false });
        expect(h.calls[0]).toEqual({ id: 'readDocument', args: { path: 'a.pdf' } });
    });

    it('does not log document text', async () => {
        const h = harness(async (id) => ({ isError: false, text: 'SECRET DOCUMENT TEXT', log: { tool: id, ok: true, chars: 20 } }));
        await init(h);
        await send(h, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'read_document', arguments: { path: 'a.pdf' } } });
        expect(h.logs.join('\n')).not.toContain('SECRET');
        expect(h.logs.join('\n')).not.toContain('a.pdf');
    });

    it('turns a throwing tool into an internal error and keeps serving', async () => {
        const h = harness(async () => { throw new Error('leak /etc/passwd'); });
        await init(h);
        await send(h, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'read_document', arguments: { path: 'a' } } });
        expect(h.replies[1].error).toEqual({ code: ERR.internal, message: 'The tool failed unexpectedly.' });
        await send(h, { jsonrpc: '2.0', id: 3, method: 'ping' });
        expect(h.replies[2].result).toEqual({});
    });

    it('cancels a running call and sends no reply for it', async () => {
        let aborted = false;
        const h = harness((_id, _args, signal) => new Promise((resolve) => { signal.addEventListener('abort', () => { aborted = true; resolve({ isError: true, text: 'cancelled', log: { tool: 'readDocument', ok: false } }); }); }));
        await init(h);
        const running = send(h, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'read_document', arguments: { path: 'a' } } });
        await send(h, { jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 2 } });
        await running;
        expect(aborted).toBe(true);
        expect(h.replies).toHaveLength(1);
        expect(h.server.pending).toBe(0);
    });

    it('refuses a duplicate in-flight id and a flood beyond the in-flight cap', async () => {
        const h = harness(undefined, 2);
        await init(h);
        const run = (id: number): Promise<void> => send(h, { jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'read_document', arguments: { path: 'a' } } });
        const a = run(10);
        const dup = run(10);
        const b = run(11);
        const c = run(12);
        await Promise.all([dup, c]);
        const errors = h.replies.filter((r) => r.error);
        expect(errors.map((r) => r.error?.code).sort()).toEqual([ERR.busy, ERR.invalidRequest].sort());
        h.release();
        await Promise.all([a, b]);
        expect(h.replies.filter((r) => r.result && (r.id === 10 || r.id === 11))).toHaveLength(2);
    });

    it('abortAll stops every running call', async () => {
        const signals: AbortSignal[] = [];
        const h = harness((_id, _args, signal) => { signals.push(signal); return new Promise(() => undefined); });
        await init(h);
        void send(h, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'read_document', arguments: { path: 'a' } } });
        void send(h, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'read_document', arguments: { path: 'b' } } });
        h.server.abortAll();
        expect(signals.every((s) => s.aborted)).toBe(true);
    });

    it('reports an oversized message with a null id', () => {
        const h = harness();
        h.server.oversize();
        expect(h.replies[0]).toMatchObject({ id: null, error: { code: ERR.invalidRequest } });
    });
});

describe('LineSplitter', () => {
    function collect(max: number, chunks: (string | Buffer)[]): { lines: string[]; oversize: number } {
        const lines: string[] = [];
        let oversize = 0;
        const s = new LineSplitter(max, (l) => lines.push(l), () => { oversize++; });
        for (const c of chunks) s.push(Buffer.from(c));
        s.end();
        return { lines, oversize };
    }

    it('splits lines across chunks, trims CR, skips blanks, keeps a last line without newline', () => {
        expect(collect(100, ['{"a":1}\r\n\n{"b"', ':2}\n{"c":3}']).lines).toEqual(['{"a":1}', '{"b":2}', '{"c":3}']);
    });

    it('keeps multi-byte characters that straddle chunks', () => {
        const bytes = Buffer.from('{"t":"বাংলা"}\n');
        const lines: string[] = [];
        const s = new LineSplitter(100, (l) => lines.push(l), () => undefined);
        s.push(bytes.subarray(0, 9));
        s.push(bytes.subarray(9));
        expect(lines).toEqual(['{"t":"বাংলা"}']);
    });

    it('drops an oversized line without buffering it and recovers on the next', () => {
        const big = 'x'.repeat(50);
        const r = collect(20, [`${big}\nok\n`, `${big.repeat(100)}`, `${big}\nfine\n`]);
        expect(r.lines).toEqual(['ok', 'fine']);
        expect(r.oversize).toBe(2);
    });

    it('treats the protocol cap as one mebibyte', () => {
        expect(MAX_MESSAGE_BYTES).toBe(1048576);
    });
});

describe('server arguments', () => {
    it('collects roots from flags and the environment', () => {
        const r = parseArgs(['--root', '/a', '--root', '/b', '--max-chars', '5000', '--timeout', '10', '--max-file-mb', '5', '--no-comments'], { ULTIMATE_VIEWER_MCP_ROOTS: '/c' });
        expect(r).toEqual({ kind: 'run', config: { roots: ['/a', '/b', '/c'], maxCharacters: 5000, timeoutSeconds: 10, maxFileMegabytes: 5, includeComments: false, allowSensitiveFiles: false } });
    });

    it('reads secrets only with the explicit flag', () => {
        expect(parseArgs(['--root', '/a', '--allow-sensitive-files'], {})).toMatchObject({ kind: 'run', config: { allowSensitiveFiles: true } });
    });

    it('refuses to run with no roots, with the reason', () => {
        const r = parseArgs([], {});
        expect(r).toMatchObject({ kind: 'error' });
        expect(r.kind === 'error' && r.message).toMatch(/--root/);
    });

    it('refuses unknown flags and out-of-range numbers', () => {
        for (const argv of [['--write'], ['--root'], ['--root', '/a', '--max-chars', '5'], ['--root', '/a', '--timeout', '9999'], ['--root', '/a', '--max-file-mb', 'x']]) {
            expect(parseArgs(argv, {}).kind).toBe('error');
        }
    });

    it('answers --help and --version without roots', () => {
        expect(parseArgs(['--help'], {}).kind).toBe('help');
        expect(parseArgs(['--version'], {}).kind).toBe('version');
    });
});
