import { inflateRawSync } from 'node:zlib';
import { ExtractFault } from './errors';
import type { ExtractLimits } from './types';

export interface ZipEntry {
    name: string;
    size: number;
    compressedSize: number;
    method: number;
    encrypted: boolean;
    directory: boolean;
    unsafeName: boolean;
    offset: number;
}

const EOCD_SIG = 0x06054b50;
const EOCD64_LOCATOR_SIG = 0x07064b50;
const EOCD64_SIG = 0x06064b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;
const MIB = 1024 * 1024;

/** A name that is absolute, climbs out with "..", uses a backslash or drive letter, or contains NUL. Names are data: nothing here touches the file system. */
export function isUnsafeEntryName(name: string): boolean {
    if (name.includes('\0') || name.includes('\\')) return true;
    if (name.startsWith('/') || /^[A-Za-z]:/.test(name)) return true;
    return name.split('/').some((part) => part === '..');
}

export interface ZipOpenResult {
    archive: ZipArchive;
    warnings: string[];
    /** True when the listing stops at `maxEntries` although the archive has more. */
    truncated: boolean;
}

export class ZipArchive {
    private constructor(
        private readonly bytes: Uint8Array,
        readonly entries: ZipEntry[],
        private readonly limits: ExtractLimits,
    ) {}

    /**
     * Reads the central directory. `strict` is for Office packages: a bomb signal, too many entries or encryption is an error.
     * Non-strict (archive listing) keeps going, caps the listing and reports what it saw as warnings.
     */
    static open(bytes: Uint8Array, limits: ExtractLimits, strict: boolean): ZipOpenResult {
        const warnings: string[] = [];
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        let eocd = -1;
        const lowest = Math.max(0, bytes.length - 22 - 0xffff);
        for (let i = bytes.length - 22; i >= lowest; i--) {
            if (view.getUint32(i, true) === EOCD_SIG) { eocd = i; break; }
        }
        if (eocd < 0) throw new ExtractFault('corrupt', 'The file is not a valid ZIP package: the end-of-directory record is missing.');
        let count = view.getUint16(eocd + 10, true);
        let cdOffset = view.getUint32(eocd + 16, true);
        const cdSize = view.getUint32(eocd + 12, true);
        if (count === 0xffff || cdOffset === 0xffffffff || cdSize === 0xffffffff) {
            const loc = eocd - 20;
            if (loc < 0 || view.getUint32(loc, true) !== EOCD64_LOCATOR_SIG) throw new ExtractFault('corrupt', 'The ZIP64 directory locator is missing.');
            const off64 = Number(view.getBigUint64(loc + 8, true));
            if (!Number.isSafeInteger(off64) || off64 + 56 > bytes.length || view.getUint32(off64, true) !== EOCD64_SIG) throw new ExtractFault('corrupt', 'The ZIP64 directory record is damaged.');
            const count64 = view.getBigUint64(off64 + 32, true);
            if (count64 > 10_000_000n) throw new ExtractFault('too-large', 'The ZIP archive declares more than 10 million entries.');
            count = Number(count64);
            cdOffset = Number(view.getBigUint64(off64 + 48, true));
        }
        if (strict && count > limits.maxEntries) throw new ExtractFault('too-large', `The package has ${count} entries, above the limit of ${limits.maxEntries}.`);
        const entries: ZipEntry[] = [];
        const decoder = new TextDecoder('utf-8');
        let pos = cdOffset;
        let declaredTotal = 0;
        let truncated = false;
        for (let i = 0; i < count; i++) {
            if (pos + 46 > bytes.length || view.getUint32(pos, true) !== CEN_SIG) throw new ExtractFault('corrupt', 'The ZIP central directory is damaged.');
            const flags = view.getUint16(pos + 8, true);
            const method = view.getUint16(pos + 10, true);
            let compressed = view.getUint32(pos + 20, true);
            let size = view.getUint32(pos + 24, true);
            const nameLen = view.getUint16(pos + 28, true);
            const extraLen = view.getUint16(pos + 30, true);
            const commentLen = view.getUint16(pos + 32, true);
            let offset = view.getUint32(pos + 42, true);
            const nameStart = pos + 46;
            if (nameStart + nameLen + extraLen > bytes.length) throw new ExtractFault('corrupt', 'A ZIP directory entry runs past the end of the file.');
            const utf8 = (flags & 0x800) !== 0;
            const rawName = bytes.subarray(nameStart, nameStart + nameLen);
            const name = utf8 ? decoder.decode(rawName) : String.fromCharCode(...rawName);
            if (size === 0xffffffff || compressed === 0xffffffff || offset === 0xffffffff) {
                let e = nameStart + nameLen;
                const end = e + extraLen;
                while (e + 4 <= end) {
                    const id = view.getUint16(e, true);
                    const len = view.getUint16(e + 2, true);
                    if (id === 1) {
                        let p = e + 4;
                        if (size === 0xffffffff && p + 8 <= end) { size = Number(view.getBigUint64(p, true)); p += 8; }
                        if (compressed === 0xffffffff && p + 8 <= end) { compressed = Number(view.getBigUint64(p, true)); p += 8; }
                        if (offset === 0xffffffff && p + 8 <= end) { offset = Number(view.getBigUint64(p, true)); }
                    }
                    e += 4 + len;
                }
            }
            declaredTotal += size;
            pos = nameStart + nameLen + extraLen + commentLen;
            if (entries.length >= limits.maxEntries) { truncated = true; continue; }
            entries.push({
                name, size, compressedSize: compressed, method,
                encrypted: (flags & 1) !== 0 || method === 99,
                directory: name.endsWith('/'),
                unsafeName: isUnsafeEntryName(name),
                offset,
            });
        }
        if (truncated) warnings.push(`The archive has ${count} entries; only the first ${limits.maxEntries} are listed.`);
        if (declaredTotal > limits.maxUncompressedBytes) {
            const msg = `The archive declares ${Math.round(declaredTotal / MIB)} MiB uncompressed, above the ${Math.round(limits.maxUncompressedBytes / MIB)} MiB limit (possible zip bomb).`;
            if (strict) throw new ExtractFault('too-large', msg);
            warnings.push(msg);
        }
        for (const e of entries) {
            if (e.size >= MIB && e.compressedSize > 0 && e.size / e.compressedSize > limits.maxCompressionRatio) {
                const msg = `Entry "${e.name}" has a compression ratio above ${limits.maxCompressionRatio}:1 (possible zip bomb).`;
                if (strict) throw new ExtractFault('too-large', msg);
                warnings.push(msg);
            }
        }
        if (entries.some((e) => e.unsafeName)) warnings.push('Some entry names are absolute or climb out of the folder ("..", backslash, NUL). They are listed as text only and never written anywhere.');
        return { archive: new ZipArchive(bytes, entries, limits), warnings, truncated };
    }

    find(name: string): ZipEntry | undefined {
        const exact = this.entries.find((e) => e.name === name);
        if (exact) return exact;
        const lower = name.toLowerCase();
        return this.entries.find((e) => e.name.toLowerCase() === lower);
    }

    /** Reads and decompresses one entry, never producing more than `cap` bytes. */
    read(entry: ZipEntry, cap: number = this.limits.maxEntryBytes): Uint8Array {
        if (entry.directory) return new Uint8Array(0);
        if (entry.encrypted) throw new ExtractFault('password-required', `Entry "${entry.name}" is encrypted. Passwords are never tried.`);
        if (entry.size > cap) throw new ExtractFault('too-large', `Entry "${entry.name}" is ${entry.size} bytes, above the ${cap} byte limit.`);
        const view = new DataView(this.bytes.buffer, this.bytes.byteOffset, this.bytes.byteLength);
        const o = entry.offset;
        if (o + 30 > this.bytes.length || view.getUint32(o, true) !== LOC_SIG) throw new ExtractFault('corrupt', `The local header of "${entry.name}" is damaged.`);
        const start = o + 30 + view.getUint16(o + 26, true) + view.getUint16(o + 28, true);
        const end = start + entry.compressedSize;
        if (end > this.bytes.length) throw new ExtractFault('corrupt', `Entry "${entry.name}" is cut off (the file is truncated).`);
        const raw = this.bytes.subarray(start, end);
        if (entry.method === 0) return raw;
        if (entry.method !== 8) throw new ExtractFault('unsupported', `Entry "${entry.name}" uses compression method ${entry.method}, which is not supported.`);
        try {
            const out = inflateRawSync(raw, { maxOutputLength: Math.max(1, Math.min(cap, entry.size + 1024)) });
            return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
        } catch (e) {
            if (e instanceof RangeError || (e as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') throw new ExtractFault('too-large', `Entry "${entry.name}" inflates beyond its declared size (possible zip bomb).`);
            throw new ExtractFault('corrupt', `Entry "${entry.name}" is damaged and cannot be decompressed.`);
        }
    }

    readText(name: string, cap?: number): string | undefined {
        const entry = this.find(name);
        if (!entry) return undefined;
        return new TextDecoder('utf-8').decode(this.read(entry, cap));
    }
}
