import { open, realpath, stat } from 'node:fs/promises';
import { basename, isAbsolute, relative, resolve, sep } from 'node:path';
import { refusalMessage, sensitivePathReason, SNIFF_BYTES, startsPrivateKeyBlock, type SensitiveReason } from './sensitiveFiles';

/**
 * One path policy for every way an agent can ask for a file (language model tools and the MCP server).
 * A path is accepted only after the operating system has resolved it (every symbolic link followed) and the real
 * location is a regular file. Whether the real location lies inside an allowed root decides the rest.
 */

export const MAX_PATH_CHARS = 4096;

export type PathRefusal = 'invalid-path' | 'no-roots' | 'outside-roots' | 'not-found' | 'not-a-file' | 'sensitive';

export type PathDecision =
    | { ok: true; realPath: string; name: string; inside: boolean; /** Set only when sensitive files are allowed and this one is: the caller must confirm first. */ sensitive?: SensitiveReason }
    | { ok: false; code: PathRefusal; message: string };

export interface PathPolicyOptions {
    /** Folders the agent may read. Relative paths are resolved against them, in order. */
    roots: readonly string[];
    /** True only after a person confirmed reading a path outside the roots. The MCP server never sets it. */
    allowOutside?: boolean;
    /** True when the person turned on ultimateViewer.agentTools.allowSensitiveFiles (or started the MCP server with --allow-sensitive-files). Default: sensitive files are refused. */
    allowSensitive?: boolean;
    /** Which reader asked, for the wording of the refusal. */
    surface?: 'lm' | 'mcp';
}

function refuse(code: PathRefusal, message: string): PathDecision {
    return { ok: false, code, message };
}

/** Real paths of the roots that exist and are folders. A root that cannot be resolved is dropped, never trusted. */
export async function realRoots(roots: readonly string[]): Promise<string[]> {
    const out: string[] = [];
    for (const root of roots) {
        try {
            const real = await realpath(root);
            if ((await stat(real)).isDirectory()) out.push(real);
        } catch {
            continue;
        }
    }
    return out;
}

export function isInside(root: string, candidate: string): boolean {
    const rel = relative(root, candidate);
    return rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

async function headOf(path: string): Promise<string> {
    const handle = await open(path, 'r');
    try {
        const buffer = Buffer.alloc(SNIFF_BYTES);
        const { bytesRead } = await handle.read(buffer, 0, SNIFF_BYTES, 0);
        return buffer.subarray(0, bytesRead).toString('latin1');
    } finally {
        await handle.close();
    }
}

/** Where a path would be looked up before resolution: absolute as given, relative against each root in turn. */
function candidates(input: string, roots: readonly string[]): string[] {
    if (isAbsolute(input)) return [resolve(input)];
    return roots.map((root) => resolve(root, input));
}

export async function resolveDocumentPath(input: unknown, options: PathPolicyOptions): Promise<PathDecision> {
    if (typeof input !== 'string' || input.trim().length === 0) return refuse('invalid-path', 'The path must be a non-empty string.');
    if (input.includes('\0')) return refuse('invalid-path', 'The path contains a NUL character.');
    if (input.length > MAX_PATH_CHARS) return refuse('invalid-path', `The path is longer than ${MAX_PATH_CHARS} characters.`);
    const roots = await realRoots(options.roots);
    if (roots.length === 0 && !options.allowOutside && options.roots.length === 0) {
        return refuse('no-roots', 'No folder is open and no allowed folder is configured, so no file can be read.');
    }
    const tried = candidates(input, options.roots);
    if (tried.length === 0) return refuse('invalid-path', 'A relative path needs an open folder. Pass an absolute path.');
    let sawMissing = false;
    let sawOutside = false;
    const rawRoots = options.roots.map((r) => resolve(r));
    for (const path of tried) {
        // Checked before touching the disk, so a refused path reveals nothing about whether it exists.
        if (!options.allowOutside && !rawRoots.some((root) => isInside(root, path)) && !roots.some((root) => isInside(root, path))) {
            sawOutside = true;
            continue;
        }
        const named = sensitivePathReason(path);
        if (named && !options.allowSensitive) return refuse('sensitive', refusalMessage(basename(path), named, options.surface ?? 'lm'));
        let real: string;
        try {
            real = await realpath(path);
        } catch (e) {
            const code = (e as NodeJS.ErrnoException).code;
            if (code === 'ENOENT' || code === 'ENOTDIR') { sawMissing = true; continue; }
            if (code === 'ELOOP') return refuse('invalid-path', 'The path contains a symbolic link loop.');
            return refuse('not-found', `The path cannot be resolved (${code ?? 'error'}).`);
        }
        const inside = roots.some((root) => isInside(root, real));
        if (!inside && !options.allowOutside) {
            return refuse('outside-roots', 'The path is outside the folders this reader may open. A symbolic link that leads out of them is not followed.');
        }
        let info;
        try {
            info = await stat(real);
        } catch (e) {
            return refuse('not-found', `The file cannot be read (${(e as NodeJS.ErrnoException).code ?? 'error'}).`);
        }
        if (!info.isFile()) return refuse('not-a-file', 'The path is not a regular file (it is a folder, a device, a pipe or a socket).');
        let sensitive = sensitivePathReason(path) ?? sensitivePathReason(real);
        if (!sensitive) {
            try {
                if (startsPrivateKeyBlock(await headOf(real))) sensitive = 'private key content';
            } catch (e) {
                return refuse('not-found', `The file cannot be read (${(e as NodeJS.ErrnoException).code ?? 'error'}).`);
            }
        }
        if (sensitive && !options.allowSensitive) return refuse('sensitive', refusalMessage(basename(real), sensitive, options.surface ?? 'lm'));
        return { ok: true, realPath: real, name: basename(real), inside, ...(sensitive ? { sensitive } : {}) };
    }
    if (sawOutside) return refuse('outside-roots', 'The path is outside the folders this reader may open.');
    return sawMissing ? refuse('not-found', `No such file: ${basename(input)}`) : refuse('not-found', 'The file was not found.');
}
