/* PEM and ASCII armour reader: splits a text file into its "-----BEGIN ...-----" blocks and decodes each body.
 * Used for certificates, keys, PGP armour and age armour. The text is hostile: block count, body size and line count
 * are capped, and an unreadable body is reported instead of thrown. Block bodies are returned as bytes for the
 * parsers; private key bytes never leave this layer except to a parser that reports algorithm and size only.
 * Loaded as a classic script (window.UVKeysPem) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVKeysPem = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const LIMITS = { maxChars: 8 * 1024 * 1024, maxBlocks: 500, maxBlockChars: 4 * 1024 * 1024 };

    const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const B64_LOOKUP = new Int16Array(128).fill(-1);
    for (let i = 0; i < 64; i++) B64_LOOKUP[B64.charCodeAt(i)] = i;
    B64_LOOKUP[45] = 62; // '-' and '_' of the URL-safe alphabet
    B64_LOOKUP[95] = 63;

    /** Decodes standard or URL-safe base64 (padding optional, whitespace ignored). Returns null when a character is not base64. */
    function base64Decode(text) {
        const out = new Uint8Array(Math.floor((text.length * 3) / 4) + 3);
        let acc = 0;
        let bits = 0;
        let n = 0;
        for (let i = 0; i < text.length; i++) {
            const c = text.charCodeAt(i);
            if (c === 61) break;
            if (c === 32 || c === 10 || c === 13 || c === 9) continue;
            const v = c < 128 ? B64_LOOKUP[c] : -1;
            if (v < 0) return null;
            acc = (acc << 6) | v;
            bits += 6;
            if (bits >= 8) {
                bits -= 8;
                out[n++] = (acc >> bits) & 0xff;
                acc &= (1 << bits) - 1;
            }
        }
        return out.subarray(0, n);
    }

    /** CRC-24 of OpenPGP armour (RFC 4880 section 6.1). */
    function crc24(bytes) {
        let crc = 0xb704ce;
        for (let i = 0; i < bytes.length; i++) {
            crc ^= bytes[i] << 16;
            for (let j = 0; j < 8; j++) {
                crc <<= 1;
                if (crc & 0x1000000) crc ^= 0x1864cfb;
            }
        }
        return crc & 0xffffff;
    }

    /** Latin-1 text of the bytes (a certificate or key file is ASCII; anything else is shown as is). */
    function bytesToText(bytes) {
        const parts = [];
        for (let i = 0; i < bytes.length; i += 8192) parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)));
        return parts.join('');
    }

    /** True when the bytes look like text: no NUL and few control characters in the first 4 KB. */
    function looksLikeText(bytes) {
        const n = Math.min(bytes.length, 4096);
        if (n === 0) return false;
        let odd = 0;
        for (let i = 0; i < n; i++) {
            const b = bytes[i];
            if (b === 0) return false;
            if (b < 9 || (b > 13 && b < 32)) odd++;
        }
        return odd / n < 0.02;
    }

    /**
     * Splits text into armour blocks. Returns { blocks, truncated } where each block is
     * { label, headers, bytes, encrypted, checksum, error }; `checksum` is 'ok', 'bad' or null (PGP only).
     * `encrypted` is true for the legacy "Proc-Type: 4,ENCRYPTED" header.
     */
    function parse(text) {
        const blocks = [];
        let truncated = text.length > LIMITS.maxChars;
        const lines = (truncated ? text.slice(0, LIMITS.maxChars) : text).split(/\r\n|\n|\r/);
        for (let i = 0; i < lines.length; i++) {
            const begin = /^-----BEGIN ([A-Z0-9 ]{1,60})-----\s*$/.exec(lines[i]);
            if (!begin) continue;
            if (blocks.length >= LIMITS.maxBlocks) { truncated = true; break; }
            const label = begin[1];
            const headers = {};
            const body = [];
            let checksum = null;
            let closed = false;
            let inHeaders = true;
            let chars = 0;
            let j = i + 1;
            for (; j < lines.length; j++) {
                const line = lines[j];
                if (line.startsWith('-----END ')) { closed = line.trim() === '-----END ' + label + '-----'; break; }
                if (inHeaders) {
                    const header = /^([A-Za-z][A-Za-z0-9-]{0,40}):\s?(.*)$/.exec(line);
                    if (header) { headers[header[1]] = header[2].slice(0, 200); continue; }
                    if (line.trim() === '' && (Object.keys(headers).length > 0 || label.startsWith('PGP'))) { inHeaders = false; continue; }
                    inHeaders = false;
                }
                if (line.startsWith('=') && label.startsWith('PGP')) { checksum = line.slice(1).trim(); continue; }
                chars += line.length;
                if (chars > LIMITS.maxBlockChars) break;
                body.push(line);
            }
            i = j;
            const decoded = base64Decode(body.join(''));
            const block = { label, headers, bytes: decoded || new Uint8Array(0), encrypted: /ENCRYPTED/i.test(headers['Proc-Type'] || ''), checksum: null, error: null };
            if (!closed) block.error = 'The block has no matching END line.';
            else if (!decoded) block.error = 'The block body is not valid base64.';
            if (checksum !== null && decoded) {
                const expected = base64Decode(checksum);
                const actual = crc24(decoded);
                block.checksum = expected && expected.length === 3 && ((expected[0] << 16) | (expected[1] << 8) | expected[2]) === actual ? 'ok' : 'bad';
            }
            blocks.push(block);
        }
        return { blocks, truncated };
    }

    return { LIMITS, parse, base64Decode, crc24, bytesToText, looksLikeText };
});
