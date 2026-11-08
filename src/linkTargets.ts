import * as vscode from 'vscode';
import { type Resolution, normalisePath, resolveReference } from './linkPaths';

/** True for a regular file that exists. Errors (missing, no permission, unsupported file system) mean "no". */
export async function isFile(uri: vscode.Uri): Promise<boolean> {
    try {
        const stat = await vscode.workspace.fs.stat(uri);
        return (stat.type & vscode.FileType.File) !== 0;
    } catch {
        return false;
    }
}

export const workspaceFolderPaths = (): Array<{ path: string; uri: vscode.Uri }> =>
    (vscode.workspace.workspaceFolders ?? []).map((folder) => ({ path: folder.uri.path, uri: folder.uri }));

/** A URI for an absolute path, on the same file system (scheme and authority) as `like`. */
export function uriLike(like: vscode.Uri | undefined, path: string): vscode.Uri {
    if (like && like.scheme !== 'file') return like.with({ path, query: '', fragment: '' });
    return vscode.Uri.file(/^\/[a-z]:\//i.test(path) ? path.slice(1) : path);
}

export interface Target {
    readonly uri: vscode.Uri;
    /** True when the file is not in an open workspace folder. */
    readonly outside: boolean;
}

export type TargetResult = { readonly ok: true; readonly target: Target } | { readonly ok: false; readonly reason: 'invalid' | 'missing' };

/** The viewer opens only files of the file systems the workspace uses (file, remote, virtual), never a web address or a custom scheme. */
export function allowedScheme(scheme: string): boolean {
    return scheme === 'file' || vscode.workspace.workspaceFolders?.some((folder) => folder.uri.scheme === scheme) === true;
}

/**
 * Turns the path of a link into a file that exists. Inside paths are tried folder by folder. An absolute path outside the
 * open folders is returned flagged `outside` so the caller asks the person first. Nothing is opened here.
 * `baseDir` (the folder of the document the link was written in) is tried first for relative paths.
 */
export async function findTarget(requested: string, baseDir?: vscode.Uri): Promise<TargetResult> {
    const folders = workspaceFolderPaths();
    const resolution: Resolution = resolveReference(requested, folders);
    const relative = !requested.startsWith('/') && !requested.startsWith('\\') && !/^[A-Za-z]:[\\/]/.test(requested);
    const climbs = resolution.kind === 'invalid' && resolution.reason === 'traversal' && relative;
    if (resolution.kind === 'invalid' && !climbs) return { ok: false, reason: 'invalid' };
    const tried: Target[] = [];
    // A link written in a document is relative to that document first. It may climb out of the workspace, which then needs the person's yes.
    if (baseDir && relative && (climbs || resolution.kind === 'inside')) {
        const joined = normalisePath(baseDir.path + '/' + requested.replace(/\\/g, '/'));
        if (joined !== null) tried.push({ uri: uriLike(baseDir, joined), outside: !folders.some((folder) => joined.startsWith(folder.path + '/')) });
    }
    if (resolution.kind !== 'invalid') {
        for (const candidate of resolution.candidates) {
            const folder = folders.find((item) => candidate.startsWith(item.path + '/'));
            tried.push({ uri: uriLike(folder?.uri ?? folders[0]?.uri, candidate), outside: resolution.kind === 'outside' });
        }
    }
    for (const target of tried) if (await isFile(target.uri)) return { ok: true, target };
    return { ok: false, reason: 'missing' };
}
