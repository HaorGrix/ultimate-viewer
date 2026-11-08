/** Temporary print copies: where they are written, what they are called, and how they are removed. No editor API is used here, so it is unit tested. */

/** The file system operations a print copy needs, so tests can run against a fake and the browser build never loads Node modules. */
export interface PrintIo {
    /** Creates a new private folder with a random name and returns its path. */
    makeDir(): Promise<string>;
    join(folder: string, name: string): string;
    write(file: string, data: Uint8Array): Promise<void>;
    remove(file: string): Promise<void>;
    /** Removes an empty folder. Never recursive. */
    removeDir(folder: string): Promise<void>;
    /** Returns this many random bytes as lower case hex. */
    randomHex(bytes: number): Promise<string>;
}

const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const MAX_BASE_LENGTH = 60;
/** Copies kept at once. The oldest is removed when a new one would pass this. */
export const MAX_PRINT_COPIES = 20;

/**
 * The part of a print copy's file name that comes from the document's name: letters (with their marks), digits, dot, dash, underscore and space,
 * at most 60 characters, no leading dot, never a reserved device name. Anything else becomes an underscore.
 */
export function sanitizeTempBase(name: string): string {
    const stem = name.replace(/^([\s\S]+)\.[A-Za-z0-9]{1,8}$/, '$1');
    const cleaned = stem.replace(/[^\p{L}\p{M}\p{N}._ -]/gu, '_').replace(/^[.\s_-]+/, '').trim().slice(0, MAX_BASE_LENGTH).trim();
    if (!cleaned) return 'document';
    return WINDOWS_RESERVED.test(cleaned) ? `_${cleaned}` : cleaned;
}

/** `<sanitised base>-<random>.pdf` */
export function printCopyName(name: string, random: string): string {
    return `${sanitizeTempBase(name)}-${random}.pdf`;
}

interface Copy {
    readonly file: string;
    readonly folder: string;
}

export class PrintCopies {
    private readonly copies: Copy[] = [];

    constructor(private readonly io: PrintIo, private readonly limit: number = MAX_PRINT_COPIES) {}

    /** Number of copies still on disk. */
    get count(): number {
        return this.copies.length;
    }

    /** Writes a copy into its own new folder and returns its path. Removes the oldest copy first when the list is full. */
    async create(name: string, data: Uint8Array): Promise<string> {
        while (this.copies.length >= this.limit) await this.removeCopy(this.copies.shift() as Copy);
        const folder = await this.io.makeDir();
        const file = this.io.join(folder, printCopyName(name, await this.io.randomHex(4)));
        // The copy is tracked before it is written, so a failed write is still cleaned up.
        this.copies.push({ file, folder });
        await this.io.write(file, data);
        return file;
    }

    /** Removes every copy and its folder. Called when the extension deactivates. Resolves with the paths it could not remove. */
    async dispose(): Promise<string[]> {
        const failed: string[] = [];
        for (const copy of this.copies.splice(0)) {
            if (!(await this.removeCopy(copy))) failed.push(copy.file);
        }
        return failed;
    }

    private async removeCopy(copy: Copy): Promise<boolean> {
        let clean = true;
        try {
            await this.io.remove(copy.file);
        } catch (error) {
            clean = (error as NodeJS.ErrnoException).code === 'ENOENT';
        }
        try {
            await this.io.removeDir(copy.folder);
        } catch (error) {
            clean = clean && (error as NodeJS.ErrnoException).code === 'ENOENT';
        }
        return clean;
    }
}
