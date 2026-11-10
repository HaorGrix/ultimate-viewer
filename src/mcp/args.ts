import { delimiter } from 'node:path';

export interface ServerConfig {
    roots: string[];
    maxCharacters?: number;
    timeoutSeconds?: number;
    maxFileMegabytes?: number;
    includeComments: boolean;
    allowSensitiveFiles: boolean;
}

export type ParsedArgs =
    | { kind: 'run'; config: ServerConfig }
    | { kind: 'help' }
    | { kind: 'version' }
    | { kind: 'error'; message: string };

export const USAGE = `ultimate-viewer-mcp: read PDF, Word, Excel, PowerPoint and other documents for AI agents (MCP over stdio).

Usage: node server.js --root <folder> [--root <folder> ...] [options]

Options:
  --root <dir>          Folder the server may read (repeatable). Also: env ULTIMATE_VIEWER_MCP_ROOTS, separated by ':' (';' on Windows).
  --max-chars <n>       Most characters returned by one call (1000 to 5000000, default 400000).
  --timeout <seconds>   Time limit of one extraction (1 to 300, default 30).
  --max-file-mb <n>     Largest file in MiB (1 to 1024, default 100).
  --no-comments         Leave out comments and tracked changes.
  --allow-sensitive-files  Also read files that look like they hold secrets (.env files, private keys, credential stores). Off by default. Everything read goes to the model.
  --help, --version

Exit codes: 0 normal end (stdin closed, SIGINT, SIGTERM, --help, --version); 1 internal failure; 2 bad arguments or no usable root.
Only metadata is written to stderr, never document text. Nothing is written to disk and nothing leaves the machine.`;

function number(flag: string, value: string | undefined, min: number, max: number): number | string {
    const n = Number(value);
    if (value === undefined || !/^\d+$/.test(value) || n < min || n > max) return `${flag} needs a whole number from ${min} to ${max}.`;
    return n;
}

export function parseArgs(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): ParsedArgs {
    const roots: string[] = [];
    const config: ServerConfig = { roots, includeComments: true, allowSensitiveFiles: false };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        const value = argv[i + 1];
        if (arg === '--help' || arg === '-h') return { kind: 'help' };
        if (arg === '--version' || arg === '-v') return { kind: 'version' };
        if (arg === '--no-comments') { config.includeComments = false; continue; }
        if (arg === '--allow-sensitive-files') { config.allowSensitiveFiles = true; continue; }
        if (arg === '--root') {
            if (value === undefined || value.length === 0 || value.includes('\0')) return { kind: 'error', message: '--root needs a folder path.' };
            roots.push(value);
            i++;
            continue;
        }
        const numeric: Record<string, [keyof ServerConfig, number, number]> = {
            '--max-chars': ['maxCharacters', 1000, 5_000_000],
            '--timeout': ['timeoutSeconds', 1, 300],
            '--max-file-mb': ['maxFileMegabytes', 1, 1024],
        };
        const spec = numeric[arg];
        if (!spec) return { kind: 'error', message: `Unknown argument: ${arg.slice(0, 60)}. Run with --help.` };
        const n = number(arg, value, spec[1], spec[2]);
        if (typeof n === 'string') return { kind: 'error', message: n };
        (config[spec[0]] as number) = n;
        i++;
    }
    for (const r of (env.ULTIMATE_VIEWER_MCP_ROOTS ?? '').split(delimiter)) if (r.length > 0 && !r.includes('\0')) roots.push(r);
    if (roots.length === 0) return { kind: 'error', message: 'No allowed folder. Pass --root <folder> (repeatable) or set ULTIMATE_VIEWER_MCP_ROOTS. The server reads nothing outside the folders it is given.' };
    return { kind: 'run', config };
}
