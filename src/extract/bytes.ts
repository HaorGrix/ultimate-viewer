/** Byte-level helpers: text decoding with encoding detection, hex preview and sniffing. No Node-only APIs. */

export interface DecodedText {
    text: string;
    encoding: string;
}

const CP1252_HIGH = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';

function decodeCp1252(bytes: Uint8Array): string {
    let out = '';
    for (let i = 0; i < bytes.length; i += 8192) {
        const chunk = bytes.subarray(i, Math.min(bytes.length, i + 8192));
        let s = '';
        for (const b of chunk) s += b >= 0x80 && b <= 0x9f ? CP1252_HIGH[b - 0x80] : String.fromCharCode(b);
        out += s;
    }
    return out;
}

/** Decodes bytes as text: BOM first, then strict UTF-8, then UTF-16 heuristics, then Windows-1252. */
export function decodeText(bytes: Uint8Array): DecodedText {
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
        return { text: new TextDecoder('utf-8').decode(bytes.subarray(3)), encoding: 'utf-8' };
    }
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), encoding: 'utf-16le' };
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), encoding: 'utf-16be' };
    if (bytes.length >= 4 && bytes.length % 2 === 0) {
        let evenZero = 0;
        let oddZero = 0;
        const probe = Math.min(bytes.length, 2000);
        for (let i = 0; i + 1 < probe; i += 2) {
            if (bytes[i] === 0) evenZero++;
            if (bytes[i + 1] === 0) oddZero++;
        }
        if (oddZero > probe / 4 && evenZero === 0) return { text: new TextDecoder('utf-16le').decode(bytes), encoding: 'utf-16le' };
        if (evenZero > probe / 4 && oddZero === 0) return { text: new TextDecoder('utf-16be').decode(bytes), encoding: 'utf-16be' };
    }
    try {
        return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'utf-8' };
    } catch {
        return { text: decodeCp1252(bytes), encoding: 'windows-1252' };
    }
}

/** Decodes a head of the input only (for big text files); the rest is decoded lazily by the caller. */
export function decodeHead(bytes: Uint8Array, maxBytes: number): DecodedText {
    if (bytes.length <= maxBytes) return decodeText(bytes);
    let end = maxBytes;
    // Do not cut a UTF-8 sequence in half.
    while (end > 0 && (bytes[end] & 0xc0) === 0x80) end--;
    return decodeText(bytes.subarray(0, end));
}

/** Text versus binary: no NUL bytes and few control characters in the first 8 KiB. */
export function looksLikeText(bytes: Uint8Array): boolean {
    const n = Math.min(bytes.length, 8192);
    if (n === 0) return true;
    if (bytes.length >= 2 && ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))) return true;
    let control = 0;
    for (let i = 0; i < n; i++) {
        const b = bytes[i];
        if (b === 0) return false;
        if (b < 9 || (b > 13 && b < 32 && b !== 27)) control++;
    }
    return control / n < 0.02;
}

export function hexPreview(bytes: Uint8Array, count = 256): string {
    const lines: string[] = [];
    const n = Math.min(bytes.length, count);
    for (let i = 0; i < n; i += 16) {
        const row = bytes.subarray(i, Math.min(n, i + 16));
        const hex = Array.from(row, (b) => b.toString(16).padStart(2, '0')).join(' ');
        const asc = Array.from(row, (b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.')).join('');
        lines.push(`${i.toString(16).padStart(8, '0')}  ${hex.padEnd(47)}  ${asc}`);
    }
    return lines.join('\n');
}

export function startsWith(bytes: Uint8Array, signature: readonly number[], offset = 0): boolean {
    if (bytes.length < offset + signature.length) return false;
    for (let i = 0; i < signature.length; i++) if (bytes[offset + i] !== signature[i]) return false;
    return true;
}

export function asciiAt(bytes: Uint8Array, offset: number, length: number): string {
    let s = '';
    for (let i = offset; i < Math.min(bytes.length, offset + length); i++) s += String.fromCharCode(bytes[i]);
    return s;
}

/** Removes control characters that would confuse a language model prompt, keeping tab and newlines. */
export function cleanText(text: string): string {
    // eslint-disable-next-line no-control-regex
    return text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '�');
}

export function countLines(text: string): number {
    if (text.length === 0) return 0;
    let n = 1;
    for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) n++;
    return text.endsWith('\n') ? n - 1 : n;
}

export function sliceLines(text: string, from: number, to: number): string {
    const lines = text.split('\n');
    return lines.slice(Math.max(0, from - 1), Math.max(0, to)).join('\n');
}
