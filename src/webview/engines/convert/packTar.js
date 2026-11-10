/* Tar reading and writing for the archive repack converter. Pure logic, no DOM, no network.
 *
 * The reader keeps the entry type (file, folder, link, device) so the caller can drop links and devices, understands GNU long
 * names and pax path and size records, checks every header checksum, and stops with a plain error on a damaged or cut-off
 * archive. Entry data is returned as views into the input, never copied. The writer produces POSIX ustar, with a pax record
 * for names that do not fit or are not ASCII.
 *
 * Classic script (window.UVPackTar) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVPackTar = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const BLOCK = 512;
    const MAX_PAX_BYTES = 1024 * 1024;

    class TarError extends Error { constructor(message) { super(message); this.name = 'TarError'; } }

    const latin1 = (b, from, to) => {
        let end = from;
        while (end < to && b[end] !== 0) end++;
        return new TextDecoder('latin1').decode(b.subarray(from, end));
    };
    const utf8 = (b, from, to) => {
        let end = from;
        while (end < to && b[end] !== 0) end++;
        return new TextDecoder('utf-8').decode(b.subarray(from, end));
    };

    function allZero(b, at) {
        for (let i = at; i < at + BLOCK; i++) if (b[i] !== 0) return false;
        return true;
    }

    function checksumOk(b, at) {
        let sum = 0;
        for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 32 : b[at + i];
        const stored = parseInt(latin1(b, at + 148, at + 156).trim(), 8);
        return Number.isFinite(stored) && stored === sum;
    }

    /** A tar number field: octal text, or base-256 (high bit set) for big values. NaN when the field is unreadable. */
    function number(b, from, to) {
        if (b[from] & 0x80) {
            let v = b[from] & 0x7f;
            for (let i = from + 1; i < to; i++) {
                v = v * 256 + b[i];
                if (v > Number.MAX_SAFE_INTEGER) return NaN;
            }
            return v;
        }
        const text = latin1(b, from, to).trim();
        if (text === '') return 0;
        return /^[0-7]+$/.test(text) ? parseInt(text, 8) : NaN;
    }

    function parsePax(b, from, to) {
        const out = {};
        let at = from;
        while (at < to) {
            let sp = at;
            while (sp < to && b[sp] !== 0x20) sp++;
            const len = parseInt(latin1(b, at, sp), 10);
            if (!Number.isFinite(len) || len < 4 || at + len > to) break;
            const record = utf8(b, sp + 1, at + len - 1);
            const eq = record.indexOf('=');
            if (eq > 0) out[record.slice(0, eq)] = record.slice(eq + 1);
            at += len;
        }
        return out;
    }

    const TYPE_NAMES = { 0: 'file', 5: 'dir', 1: 'link', 2: 'link' };

    /**
     * Reads a tar archive.
     * @param {Uint8Array} bytes
     * @param {{ maxEntries: number, maxTotalBytes: number }} limits
     * @returns {{ entries: Array<{ name: string, type: 'file' | 'dir' | 'link' | 'special', size: number, mtime: number, data: Uint8Array }> }}
     * @throws {TarError} not a tar archive, damaged, cut off, or over a limit
     */
    function read(bytes, limits) {
        const entries = [];
        let total = 0;
        let at = 0;
        let longName = null;
        let pax = null;
        let sawEnd = false;
        while (at + BLOCK <= bytes.length) {
            if (allZero(bytes, at)) { sawEnd = true; break; }
            if (!checksumOk(bytes, at)) throw new TarError(entries.length === 0 ? 'This is not a tar archive.' : 'A tar header is damaged, so the archive cannot be read safely.');
            let size = number(bytes, at + 124, at + 136);
            if (Number.isNaN(size)) throw new TarError('A tar entry has an unreadable size.');
            const flag = bytes[at + 156] === 0 ? '0' : String.fromCharCode(bytes[at + 156]);
            if (pax && pax.size && /^\d{1,15}$/.test(pax.size)) size = Number(pax.size);
            const dataStart = at + BLOCK;
            if (dataStart + size > bytes.length) throw new TarError('The tar archive is cut short.');
            const next = dataStart + Math.ceil(size / BLOCK) * BLOCK;
            if (flag === 'L') {
                if (size > MAX_PAX_BYTES) throw new TarError('A tar long name is too large.');
                longName = utf8(bytes, dataStart, dataStart + size);
            } else if (flag === 'x') {
                if (size > MAX_PAX_BYTES) throw new TarError('A tar extended header is too large.');
                pax = parsePax(bytes, dataStart, dataStart + size);
            } else if (flag === 'g' || flag === 'K') {
                if (size > MAX_PAX_BYTES) throw new TarError('A tar extended header is too large.');
            } else {
                let name = utf8(bytes, at, at + 100);
                if (latin1(bytes, at + 257, at + 262) === 'ustar') {
                    const prefix = utf8(bytes, at + 345, at + 500);
                    if (prefix) name = prefix + '/' + name;
                }
                if (longName !== null) name = longName;
                if (pax && typeof pax.path === 'string') name = pax.path;
                const code = flag === '7' ? 0 : Number(flag);
                const type = TYPE_NAMES[code] || 'special';
                const keep = type === 'file' || type === 'dir';
                if (entries.length >= limits.maxEntries) throw new TarError('This archive has more than ' + limits.maxEntries + ' entries.');
                if (type === 'file') {
                    total += size;
                    if (total > limits.maxTotalBytes) throw new TarError('This archive expands to more than ' + Math.round(limits.maxTotalBytes / (1024 * 1024)) + ' MB.');
                }
                entries.push({ name, type: name.endsWith('/') && type === 'file' ? 'dir' : type, size: keep ? size : 0, mtime: number(bytes, at + 136, at + 148), data: keep && type === 'file' ? bytes.subarray(dataStart, dataStart + size) : new Uint8Array(0) });
                longName = null;
                pax = null;
            }
            at = next;
        }
        if (entries.length === 0 && !sawEnd) throw new TarError('This is not a tar archive.');
        return { entries };
    }

    function octal(b, at, width, value) {
        const text = Math.max(0, Math.floor(value)).toString(8).padStart(width - 1, '0');
        if (text.length > width - 1) throw new TarError('A value is too large for a tar header.');
        for (let i = 0; i < text.length; i++) b[at + i] = text.charCodeAt(i);
    }

    function header(name, typeflag, size, mode, mtime) {
        const h = new Uint8Array(BLOCK);
        const nameBytes = new TextEncoder().encode(name);
        h.set(nameBytes.subarray(0, 100), 0);
        octal(h, 100, 8, mode);
        octal(h, 108, 8, 0);
        octal(h, 116, 8, 0);
        octal(h, 124, 12, size);
        octal(h, 136, 12, mtime);
        h.fill(32, 148, 156);
        h[156] = typeflag.charCodeAt(0);
        h.set([0x75, 0x73, 0x74, 0x61, 0x72, 0x00, 0x30, 0x30], 257);
        let sum = 0;
        for (let i = 0; i < BLOCK; i++) sum += h[i];
        const text = sum.toString(8).padStart(6, '0');
        for (let i = 0; i < 6; i++) h[148 + i] = text.charCodeAt(i);
        h[154] = 0;
        h[155] = 32;
        return h;
    }

    function paxRecord(key, value) {
        const body = ' ' + key + '=' + value + '\n';
        const bodyLen = new TextEncoder().encode(body).length;
        let len = bodyLen + String(bodyLen).length;
        if (String(len).length !== String(bodyLen).length) len = bodyLen + String(len).length;
        return new TextEncoder().encode(len + body);
    }

    /**
     * Writes a ustar archive.
     * @param {Array<{ name: string, dir?: boolean, data?: Uint8Array, mtime?: number }>} entries  names already cleaned
     * @returns {Uint8Array}
     */
    function write(entries) {
        const parts = [];
        let length = 0;
        const push = (chunk) => { parts.push(chunk); length += chunk.length; };
        const pad = (n) => { if (n % BLOCK) push(new Uint8Array(BLOCK - (n % BLOCK))); };
        for (const entry of entries) {
            const dir = !!entry.dir;
            const name = dir && !entry.name.endsWith('/') ? entry.name + '/' : entry.name;
            const data = dir ? new Uint8Array(0) : entry.data || new Uint8Array(0);
            const mtime = Number.isFinite(entry.mtime) && entry.mtime > 0 ? entry.mtime : 0;
            const nameBytes = new TextEncoder().encode(name);
            const plain = nameBytes.length <= 100 && /^[\x20-\x7e]*$/.test(name);
            if (!plain) {
                const record = paxRecord('path', name);
                push(header('PaxHeader/' + name.slice(0, 80).replace(/[^\x20-\x7e]/g, '_'), 'x', record.length, 0o644, 0));
                push(record);
                pad(record.length);
            }
            push(header(plain ? name : name.slice(0, 40).replace(/[^\x20-\x7e]/g, '_'), dir ? '5' : '0', data.length, dir ? 0o755 : 0o644, mtime));
            if (data.length) { push(data); pad(data.length); }
        }
        push(new Uint8Array(BLOCK * 2));
        const out = new Uint8Array(length);
        let at = 0;
        for (const chunk of parts) { out.set(chunk, at); at += chunk.length; }
        return out;
    }

    /** True when the bytes start with a valid tar header (checksum matches). */
    function looksLikeTar(bytes) {
        return bytes.length >= BLOCK && checksumOk(bytes, 0) && !allZero(bytes, 0);
    }

    return { TarError, read, write, looksLikeTar, BLOCK };
});
