/** Pure rules for writing archive entries to disk safely. Every entry name in an archive is hostile input, so nothing
 * here trusts a name: it is checked part by part, and anything that could land outside the chosen folder is refused.
 * No vscode import, so the unit tests load it directly. */

const MIB = 1024 * 1024;

/** Every extraction limit in one place. The tests and the documentation quote these. */
export interface ExtractLimits {
    maxEntries: number;
    maxEntryBytes: number;
    maxTotalBytes: number;
    maxPathChars: number;
    maxPartChars: number;
    maxDepth: number;
}

export const EXTRACT_LIMITS: Readonly<ExtractLimits> = Object.freeze({
    /** Entries written by one request. */
    maxEntries: 5000,
    /** One entry. Larger entries are skipped and reported. */
    maxEntryBytes: 64 * MIB,
    /** All entries of one request. */
    maxTotalBytes: 256 * MIB,
    /** Characters in the whole relative path. */
    maxPathChars: 1024,
    /** Characters in one folder or file name (the usual file system limit). */
    maxPartChars: 255,
    /** Folders deep, counting the file name. */
    maxDepth: 64,
});

export type PathCheck = { ok: true; parts: string[] } | { ok: false; reason: string };

/** Device names Windows refuses as file names, with or without an extension. Checked on every platform so an archive extracts the same everywhere. */
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
// Matching control characters is the point of this pattern.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const BIDI = /[‎‏‪-‮⁦-⁩]/;
const WINDOWS_FORBIDDEN = /[<>:"|?*]/;

/**
 * Turns a name stored in an archive into folder and file names that are safe to create under a chosen folder, or says
 * why it is not. Refused: empty names, absolute names (a leading slash or backslash, a drive letter, a network path),
 * any ".." part (also when written with backslashes), control and direction-override characters, characters Windows
 * forbids, reserved device names, names that end in a dot or space, and names over the length and depth limits.
 * A "." part and repeated slashes are dropped.
 */
export function checkEntryPath(raw: string, limits: Readonly<ExtractLimits> = EXTRACT_LIMITS): PathCheck {
    if (typeof raw !== 'string' || raw.length === 0) return { ok: false, reason: 'the name is empty' };
    if (raw.length > limits.maxPathChars) return { ok: false, reason: 'the name is too long' };
    if (CONTROL.test(raw)) return { ok: false, reason: 'the name has control characters' };
    if (BIDI.test(raw)) return { ok: false, reason: 'the name has direction-override characters' };
    const unified = raw.replace(/\\/g, '/');
    if (unified.startsWith('/')) return { ok: false, reason: 'the name is an absolute path' };
    if (/^[a-z]:/i.test(unified)) return { ok: false, reason: 'the name starts with a drive letter' };
    const parts: string[] = [];
    for (const part of unified.split('/')) {
        if (part === '' || part === '.') continue;
        if (part === '..') return { ok: false, reason: 'the name climbs out of the folder with ".."' };
        if (part.length > limits.maxPartChars) return { ok: false, reason: 'a folder or file name in the path is too long' };
        if (WINDOWS_FORBIDDEN.test(part)) return { ok: false, reason: 'the name has a character that Windows does not allow' };
        if (WINDOWS_RESERVED.test(part)) return { ok: false, reason: 'the name is a reserved device name' };
        if (/[. ]$/.test(part)) return { ok: false, reason: 'a name in the path ends with a dot or a space' };
        parts.push(part);
    }
    if (parts.length === 0) return { ok: false, reason: 'the name is empty' };
    if (parts.length > limits.maxDepth) return { ok: false, reason: 'the path is nested too deeply' };
    return { ok: true, parts };
}

/** A folder name for "extract all": the archive's name without its extension, made safe. */
export function safeFolderName(archiveName: string): string {
    const base = archiveName.split(/[\\/]/).pop() ?? '';
    const stem = base.replace(/\.(tar\.(gz|bz2|xz|zst)|[^.]+)$/i, '');
    const check = checkEntryPath(stem);
    if (check.ok && check.parts.length === 1) return check.parts[0];
    const cleaned = stem.replace(/[^\p{L}\p{N}._ -]/gu, '_').replace(/^\.+/, '').replace(/[. ]+$/, '').slice(0, 100);
    const retry = checkEntryPath(cleaned);
    return retry.ok && retry.parts.length === 1 ? retry.parts[0] : 'extracted';
}

export interface ExtractEntry {
    path: string;
    data: Uint8Array;
}

export interface PlannedFile {
    path: string;
    parts: string[];
    data: Uint8Array;
}

export interface SkippedEntry {
    path: string;
    reason: string;
}

export interface ExtractPlan {
    files: PlannedFile[];
    skipped: SkippedEntry[];
}

/**
 * Decides which entries are written. An entry is skipped, and listed with the reason, when its name is unsafe, it is
 * over the size limits, it repeats a name already planned (names are compared without regard to case, because some
 * file systems fold case), or it needs a folder where an earlier entry is a file. Nothing is written for a skipped entry.
 */
export function planExtraction(entries: readonly ExtractEntry[], limits: Readonly<ExtractLimits> = EXTRACT_LIMITS): ExtractPlan {
    const files: PlannedFile[] = [];
    const skipped: SkippedEntry[] = [];
    const fileKeys = new Set<string>();
    const folderKeys = new Set<string>();
    let total = 0;
    for (const entry of entries) {
        const skip = (reason: string): void => { skipped.push({ path: entry.path, reason }); };
        if (files.length >= limits.maxEntries) { skip('over the limit of ' + limits.maxEntries + ' entries'); continue; }
        const check = checkEntryPath(entry.path, limits);
        if (!check.ok) { skip(check.reason); continue; }
        if (entry.data.byteLength > limits.maxEntryBytes) { skip('larger than ' + Math.round(limits.maxEntryBytes / MIB) + ' MB'); continue; }
        if (total + entry.data.byteLength > limits.maxTotalBytes) { skip('over the total limit of ' + Math.round(limits.maxTotalBytes / MIB) + ' MB'); continue; }
        const keys = check.parts.map((_, i) => check.parts.slice(0, i + 1).join('/').toLowerCase());
        const key = keys[keys.length - 1];
        if (fileKeys.has(key)) { skip('the same name appears more than once'); continue; }
        if (folderKeys.has(key)) { skip('the name is also used as a folder by another entry'); continue; }
        if (keys.slice(0, -1).some((k) => fileKeys.has(k))) { skip('a folder in its path has the name of another file'); continue; }
        fileKeys.add(key);
        keys.slice(0, -1).forEach((k) => folderKeys.add(k));
        total += entry.data.byteLength;
        files.push({ path: entry.path, parts: check.parts, data: entry.data });
    }
    return { files, skipped };
}
