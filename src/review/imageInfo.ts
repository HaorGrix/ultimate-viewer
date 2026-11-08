import { type ChangeItem, type ChangeSummary, type ImageFacts, emptySummary } from './types';

const u16be = (b: Uint8Array, i: number): number => (b[i] << 8) | b[i + 1];
const u32be = (b: Uint8Array, i: number): number => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const u16le = (b: Uint8Array, i: number): number => b[i] | (b[i + 1] << 8);
const u32le = (b: Uint8Array, i: number): number => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const ascii = (b: Uint8Array, at: number, n: number): string => String.fromCharCode(...b.subarray(at, at + n));

/** Format and pixel size read from the file header. Null when the bytes are not a PNG, JPEG, GIF, BMP or WebP picture. */
export function readImageFacts(bytes: Uint8Array): ImageFacts | null {
    if (bytes.length >= 24 && bytes[0] === 0x89 && ascii(bytes, 1, 3) === 'PNG') {
        return { format: 'png', width: u32be(bytes, 16), height: u32be(bytes, 20) };
    }
    if (bytes.length >= 10 && ascii(bytes, 0, 3) === 'GIF') return { format: 'gif', width: u16le(bytes, 6), height: u16le(bytes, 8) };
    if (bytes.length >= 26 && ascii(bytes, 0, 2) === 'BM') return { format: 'bmp', width: u32le(bytes, 18), height: Math.abs(u32le(bytes, 22) | 0) };
    if (bytes.length >= 30 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') {
        const chunk = ascii(bytes, 12, 4);
        if (chunk === 'VP8X') return { format: 'webp', width: 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)), height: 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)) };
        if (chunk === 'VP8L') {
            const bits = u32le(bytes, 21);
            return { format: 'webp', width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
        }
        if (chunk === 'VP8 ') return { format: 'webp', width: u16le(bytes, 26) & 0x3fff, height: u16le(bytes, 28) & 0x3fff };
        return { format: 'webp', width: 0, height: 0 };
    }
    if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
        let i = 2;
        while (i + 9 < bytes.length) {
            if (bytes[i] !== 0xff) {
                i++;
                continue;
            }
            const marker = bytes[i + 1];
            if (marker === 0xff) {
                i++;
                continue;
            }
            if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
                return { format: 'jpeg', height: u16be(bytes, i + 5), width: u16be(bytes, i + 7) };
            }
            if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
                i += 2;
                continue;
            }
            i += 2 + u16be(bytes, i + 2);
        }
        return { format: 'jpeg', width: 0, height: 0 };
    }
    return null;
}

const same = (a: Uint8Array, b: Uint8Array): boolean => {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
};

/** Facts about a changed picture. The pixel comparison itself runs in the page (canvas), which receives these facts. */
export function compareImages(before: Uint8Array, after: Uint8Array): ChangeSummary {
    if (same(before, after)) return emptySummary('image', before.length, after.length);
    const a = readImageFacts(before);
    const b = readImageFacts(after);
    const items: ChangeItem[] = [];
    if (a && b && a.format !== b.format) items.push({ change: 'changed', location: 'format', before: a.format, after: b.format });
    if (a && b && (a.width !== b.width || a.height !== b.height)) {
        items.push({ change: 'changed', location: 'dimensions', before: `${a.width} x ${a.height}`, after: `${b.width} x ${b.height}` });
    }
    if (before.length !== after.length) items.push({ change: 'changed', location: 'size', before: `${before.length} bytes`, after: `${after.length} bytes` });
    return {
        status: 'changed',
        engine: 'image',
        headline: { area: 'image', count: 1 },
        groups: items.length > 0 ? [{ area: 'image', total: items.length, items }] : [],
        image: { before: a, after: b },
        sizeBefore: before.length,
        sizeAfter: after.length,
    };
}
