/**
 * Turns the error from reading a file into a sentence a person can act on.
 * The raw text of a system error ("ENOENT: no such file or directory, stat '/path'") never reaches the screen;
 * the technical detail goes to the log instead.
 */

export interface ReadErrorText {
    readonly missing: (name: string) => string;
    readonly denied: (name: string) => string;
    readonly folder: (name: string) => string;
    readonly busy: (name: string) => string;
    readonly offline: (name: string) => string;
    readonly tooBig: (name: string) => string;
    readonly other: (name: string) => string;
}

/** Strips the path from a name so the message shows only the file. */
function plainName(name: string): string {
    const parts = name.split(/[\\/]/);
    return parts[parts.length - 1] || name;
}

/** Reads the error code from a Node error or from the editor's own FileSystemError ("EntryNotFound (FileSystemError)"). */
export function readErrorKind(error: unknown): 'missing' | 'denied' | 'folder' | 'busy' | 'offline' | 'tooBig' | 'other' {
    const record = (error ?? {}) as { code?: unknown; message?: unknown; name?: unknown };
    const code = typeof record.code === 'string' ? record.code : '';
    const text = `${code} ${typeof record.name === 'string' ? record.name : ''} ${typeof record.message === 'string' ? record.message : ''}`;
    if (/ENOENT|EntryNotFound|FileNotFound|no such file/i.test(text)) return 'missing';
    if (/EACCES|EPERM|NoPermissions|permission denied|operation not permitted/i.test(text)) return 'denied';
    if (/EISDIR|EntryIsADirectory|is a directory/i.test(text)) return 'folder';
    if (/EBUSY|ETXTBSY|EAGAIN|resource busy/i.test(text)) return 'busy';
    if (/ENOTCONN|ETIMEDOUT|ECONNRESET|ENETUNREACH|EHOSTUNREACH|Unavailable|timed out/i.test(text)) return 'offline';
    if (/ERR_FS_FILE_TOO_LARGE|too large|ENOMEM|array buffer allocation/i.test(text)) return 'tooBig';
    return 'other';
}

/** The sentence for the error, using the caller's translator so the wording follows the editor's language. */
export function describeReadError(error: unknown, fileName: string, text: ReadErrorText): string {
    const name = plainName(fileName);
    return text[readErrorKind(error)](name);
}
