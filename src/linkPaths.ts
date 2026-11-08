/** Where a path from a link may point. Pure string work on posix-style URI paths, so it runs the same on every platform and is tested with a fake workspace. */

export interface WorkspaceFolderPath {
    /** The folder's URI path, for example "/home/me/project" or "/c:/work/project". */
    readonly path: string;
}

export type InvalidReason = 'empty' | 'too-long' | 'characters' | 'scheme' | 'traversal' | 'no-workspace';

export type Resolution =
    | { readonly kind: 'inside'; readonly candidates: readonly string[] }
    | { readonly kind: 'outside'; readonly candidates: readonly string[] }
    | { readonly kind: 'invalid'; readonly reason: InvalidReason };

export const MAX_LINK_PATH = 1024;

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
const DRIVE = /^([A-Za-z]):\//;
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;

/** Resolves "." and ".." segments. Null when ".." would climb above the root. */
export function normalisePath(path: string): string | null {
    const parts: string[] = [];
    for (const segment of path.split('/')) {
        if (segment === '' || segment === '.') continue;
        if (segment === '..') {
            if (parts.length === 0) return null;
            parts.pop();
        } else {
            parts.push(segment);
        }
    }
    return '/' + parts.join('/');
}

const isDriveStyle = (path: string): boolean => /^\/[a-z]:\//i.test(path);

/** True when `path` is strictly inside `folder` (a file or sub folder of it, never the folder itself). */
export function isInside(path: string, folder: string): boolean {
    const base = normalisePath(folder);
    if (base === null) return false;
    const fold = isDriveStyle(base) ? (text: string): string => text.toLowerCase() : (text: string): string => text;
    const prefix = base === '/' ? '/' : base + '/';
    return fold(path).startsWith(fold(prefix)) && path.length > prefix.length;
}

/**
 * Decides where a requested path points. It never touches the disk and never follows a link.
 * Absolute paths are inside or outside the open folders. Relative paths are tried against each folder and may not climb out of it.
 * Anything with a URL scheme, a network share form (//host), control characters or a NUL is refused.
 */
export function resolveReference(requested: string, folders: readonly WorkspaceFolderPath[]): Resolution {
    if (requested.length === 0) return { kind: 'invalid', reason: 'empty' };
    if (requested.length > MAX_LINK_PATH) return { kind: 'invalid', reason: 'too-long' };
    if (CONTROL.test(requested)) return { kind: 'invalid', reason: 'characters' };
    let path = requested.replace(/\\/g, '/');
    const drive = DRIVE.exec(path);
    if (drive) path = '/' + drive[1].toLowerCase() + ':/' + path.slice(3);
    else if (SCHEME.test(path)) return { kind: 'invalid', reason: 'scheme' };
    if (path.startsWith('//')) return { kind: 'invalid', reason: 'scheme' };

    if (path.startsWith('/')) {
        const absolute = normalisePath(path);
        if (absolute === null) return { kind: 'invalid', reason: 'traversal' };
        return { kind: folders.some((folder) => isInside(absolute, folder.path)) ? 'inside' : 'outside', candidates: [absolute] };
    }
    if (folders.length === 0) return { kind: 'invalid', reason: 'no-workspace' };
    const candidates: string[] = [];
    for (const folder of folders) {
        const joined = normalisePath(folder.path + '/' + path);
        if (joined !== null && isInside(joined, folder.path)) candidates.push(joined);
    }
    return candidates.length === 0 ? { kind: 'invalid', reason: 'traversal' } : { kind: 'inside', candidates };
}
