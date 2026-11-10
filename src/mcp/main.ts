import { join } from 'node:path';
import { clampAgentLimits } from '../agent/limits';
import { realRoots } from '../agent/pathPolicy';
import { offeredTools, runTool } from '../agent/toolRunner';
import { ExtractService } from '../extract/service';
import { USAGE, parseArgs } from './args';
import { LineSplitter } from './lines';
import { MAX_MESSAGE_BYTES, McpServer } from './protocol';

/** Stdio entry point: dist/mcp/server.js. stdout carries protocol messages only; stderr carries metadata logs only. */

declare const __UV_VERSION__: string;
const VERSION = __UV_VERSION__;

function log(message: string): void {
    process.stderr.write(`${new Date().toISOString()} ultimate-viewer-mcp ${message}\n`);
}

async function main(): Promise<void> {
    const parsed = parseArgs(process.argv.slice(2), process.env);
    if (parsed.kind === 'help') { process.stdout.write(`${USAGE}\n`); process.exit(0); }
    if (parsed.kind === 'version') { process.stdout.write(`${VERSION}\n`); process.exit(0); }
    if (parsed.kind === 'error') { log(`error: ${parsed.message}`); process.exit(2); }
    const { config } = parsed;
    const roots = await realRoots(config.roots);
    if (roots.length === 0) { log('error: none of the --root folders exists or is a folder.'); process.exit(2); }
    const limits = clampAgentLimits({
        ...(config.maxCharacters ? { maxCharacters: config.maxCharacters } : {}),
        ...(config.timeoutSeconds ? { timeoutMs: config.timeoutSeconds * 1000 } : {}),
        ...(config.maxFileMegabytes ? { maxFileBytes: config.maxFileMegabytes * 1024 * 1024 } : {}),
        includeComments: config.includeComments,
    });
    const service = new ExtractService({
        workers: 2,
        workerPath: join(__dirname, '..', 'extract', 'worker.js'),
        settings: () => ({ limits: { maxCharacters: limits.maxCharacters, maxFileBytes: limits.maxFileBytes, timeoutMs: limits.timeoutMs }, includeComments: limits.includeComments }),
    });
    let closing = false;
    const server = new McpServer({
        version: VERSION,
        log,
        send: (reply) => { if (!closing) process.stdout.write(`${JSON.stringify(reply)}\n`); },
        tools: () => offeredTools(undefined),
        call: (id, args, signal) => runTool(id, args, { service, surface: 'mcp', roots: () => roots, limits: () => limits, allowOutside: false, allowSensitive: config.allowSensitiveFiles, signal }),
    });
    const shutdown = (code: number, reason: string): void => {
        if (closing) return;
        closing = true;
        log(`stopping: ${reason}`);
        server.abortAll();
        void service.dispose().finally(() => process.exit(code));
    };
    const splitter = new LineSplitter(MAX_MESSAGE_BYTES, (line) => { void server.handleMessage(line); }, () => server.oversize());
    process.stdin.on('data', (chunk: Buffer) => splitter.push(chunk));
    // A client that closes stdin right after its last request still gets the answer: running calls finish (they are bounded by the timeout), then the server exits.
    process.stdin.on('end', () => {
        splitter.end();
        const deadline = Date.now() + limits.timeoutMs + 5000;
        const wait = (): void => {
            if (server.pending === 0 || Date.now() > deadline) { shutdown(0, 'stdin closed'); return; }
            setTimeout(wait, 25);
        };
        wait();
    });
    process.stdin.on('error', () => shutdown(1, 'stdin error'));
    process.stdout.on('error', () => shutdown(0, 'stdout closed'));
    process.on('SIGINT', () => shutdown(0, 'SIGINT'));
    process.on('SIGTERM', () => shutdown(0, 'SIGTERM'));
    log(`ready version=${VERSION} roots=${roots.length} maxChars=${limits.maxCharacters} timeoutMs=${limits.timeoutMs} maxFileBytes=${limits.maxFileBytes}`);
}

main().catch((e: unknown) => {
    log(`fatal: ${e instanceof Error ? e.name : 'error'}`);
    process.exit(1);
});
