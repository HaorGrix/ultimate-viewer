/* PNG text chunks (tEXt, zTXt, iTXt): list them, change or add text, remove one or all, and drop the embedded EXIF chunk.
 * New chunks are written uncompressed. Every other chunk, including all the pixel data (IDAT), is copied byte for byte.
 * Compressed text is read through an inflate function the page passes in, with its own size limit.
 * Loaded as a classic script (window.UVPngText) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./tagsBytes.js'));
    else root.UVPngText = factory(root.UVTagsBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    const SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    const MAX_CHUNKS = 100000;
    const MAX_TEXT = 8 * 1024 * 1024;
    const CRC = (() => {
        const t = new Uint32Array(256);
        for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
        return t;
    })();
    function crc32(bytes) {
        let c = 0xffffffff;
        for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
        return (c ^ 0xffffffff) >>> 0;
    }

    function chunks(bytes) {
        if (!(bytes instanceof Uint8Array) || bytes.length < 12 || !B.equalBytes(bytes.subarray(0, 8), SIGNATURE)) throw new B.TagError('This is not a PNG file (the signature is wrong).');
        if (bytes.length > B.MAX_FILE_BYTES) throw new B.TagError('The file is larger than 256 MB, which is the most this editor rewrites.');
        const list = [];
        let pos = 8;
        let ended = false;
        while (pos < bytes.length && !ended) {
            if (list.length >= MAX_CHUNKS) throw new B.TagError('The PNG has too many chunks.');
            B.need(bytes, pos, 12, 'A PNG chunk');
            const length = B.be32(bytes, pos);
            if (length > 0x7fffffff) throw new B.TagError('A PNG chunk has an impossible length.');
            B.need(bytes, pos, 12 + length, 'A PNG chunk');
            const type = B.latin1(bytes.subarray(pos + 4, pos + 8));
            if (!/^[A-Za-z]{4}$/.test(type)) throw new B.TagError('A PNG chunk has an invalid name at byte ' + pos + '.');
            const crcOk = crc32(bytes.subarray(pos + 4, pos + 8 + length)) === B.be32(bytes, pos + 8 + length);
            list.push({ type, start: pos, dataStart: pos + 8, dataEnd: pos + 8 + length, end: pos + 12 + length, crcOk });
            pos += 12 + length;
            if (type === 'IEND') ended = true;
        }
        if (list.length === 0 || list[0].type !== 'IHDR') throw new B.TagError('The PNG does not start with an IHDR chunk.');
        return { list, ended, tail: bytes.subarray(pos) };
    }

    const TEXT_TYPES = ['tEXt', 'zTXt', 'iTXt'];
    const nul = (d, from) => d.indexOf(0, from);

    /** Decodes one text chunk. `inflate(bytes, max)` must return the inflated bytes or throw. */
    function decode(data, type, inflate) {
        const k = nul(data, 0);
        if (k < 1 || k > 79) throw new B.TagError('A text chunk has no valid keyword.');
        const keyword = B.latin1(data.subarray(0, k));
        if (type === 'tEXt') return { keyword, text: B.latin1(data.subarray(k + 1)), compressed: false, lang: '', translated: '' };
        if (type === 'zTXt') {
            if (k + 2 > data.length || data[k + 1] !== 0) throw new B.TagError('A compressed text chunk uses an unknown method.');
            if (!inflate) return { keyword, text: null, compressed: true, lang: '', translated: '', note: 'Compressed text is not decoded here.' };
            return { keyword, text: B.latin1(inflate(data.subarray(k + 2), MAX_TEXT)), compressed: true, lang: '', translated: '' };
        }
        if (k + 3 > data.length) throw new B.TagError('An international text chunk is cut off.');
        const flag = data[k + 1];
        const langEnd = nul(data, k + 3);
        if (langEnd < 0) throw new B.TagError('An international text chunk is cut off.');
        const transEnd = nul(data, langEnd + 1);
        if (transEnd < 0) throw new B.TagError('An international text chunk is cut off.');
        const lang = B.latin1(data.subarray(k + 3, langEnd));
        const translated = B.utf8(data.subarray(langEnd + 1, transEnd));
        const body = data.subarray(transEnd + 1);
        if (flag === 1) {
            if (!inflate) return { keyword, text: null, compressed: true, lang, translated, note: 'Compressed text is not decoded here.' };
            return { keyword, text: B.utf8(inflate(body, MAX_TEXT)), compressed: true, lang, translated };
        }
        return { keyword, text: B.utf8(body), compressed: false, lang, translated };
    }

    /** Lists the text entries and other metadata chunks. `inflate(bytes, max, chunkIndex)` may be omitted. */
    function read(bytes, inflate) {
        const { list, ended } = chunks(bytes);
        const entries = [];
        const other = [];
        const notes = [];
        list.forEach((c, index) => {
            if (!c.crcOk) notes.push('The ' + c.type + ' chunk has a wrong checksum.');
            if (TEXT_TYPES.includes(c.type)) {
                try { entries.push(Object.assign({ index, chunk: c.type }, decode(bytes.subarray(c.dataStart, c.dataEnd), c.type, inflate && ((b, max) => inflate(b, max, index))))); } catch (error) {
                    if (!(error instanceof B.TagError) && !(error instanceof Error)) throw error;
                    entries.push({ index, chunk: c.type, keyword: '', text: null, compressed: false, lang: '', translated: '', note: error.message });
                }
            } else if (['eXIf', 'tIME', 'iCCP', 'pHYs', 'gAMA', 'sRGB', 'cHRM'].includes(c.type)) other.push({ index, type: c.type, size: c.dataEnd - c.dataStart });
        });
        if (!ended) notes.push('The file has no IEND chunk; it may be cut off.');
        return { entries, other, notes, hasExif: other.some((o) => o.type === 'eXIf') };
    }

    function cleanKeyword(keyword) {
        const k = String(keyword === undefined || keyword === null ? '' : keyword);
        if (k.length < 1 || k.length > 79) throw new B.TagError('A keyword must be 1 to 79 characters long.');
        if (!/^[ -~¡-ÿ]+$/.test(k)) throw new B.TagError('A keyword can only use Latin-1 letters, digits and punctuation.');
        if (k !== k.trim() || /\s\s/.test(k)) throw new B.TagError('A keyword cannot start or end with a space or hold two spaces in a row.');
        return k;
    }
    function chunkBytes(type, data) {
        const typed = B.concat([B.ascii(type), data]);
        return B.concat([B.put32be(data.length), typed, B.put32be(crc32(typed))]);
    }
    /** Builds the chunk for edited text: tEXt when the text is Latin-1, otherwise iTXt; an existing iTXt stays iTXt. */
    function textChunk(keyword, text, prior) {
        const k = cleanKeyword(keyword);
        const value = B.cleanText(text, 'The text', MAX_TEXT);
        if ((!prior || prior.chunk !== 'iTXt') && B.fitsLatin1(value)) return chunkBytes('tEXt', B.concat([B.latin1Bytes(k), Uint8Array.of(0), B.latin1Bytes(value)]));
        const lang = prior && prior.lang ? prior.lang : '';
        const translated = prior && prior.translated ? prior.translated : '';
        return chunkBytes('iTXt', B.concat([B.latin1Bytes(k), Uint8Array.of(0, 0, 0), B.latin1Bytes(lang), Uint8Array.of(0), B.utf8Bytes(translated), Uint8Array.of(0), B.utf8Bytes(value)]));
    }

    /**
     * edits: { replace: { [chunkIndex]: { keyword, text } }, remove: [chunkIndex], add: [{ keyword, text }], removeAllText: boolean,
     * removeExif: boolean }. `entries` (from read) tells which chunks were iTXt so their language tags survive.
     */
    function write(bytes, edits, entries) {
        const { list, tail } = chunks(bytes);
        const e = edits || {};
        const replace = e.replace || {};
        const remove = new Set(e.remove || []);
        const prior = new Map((entries || []).map((x) => [x.index, x]));
        const firstIdat = list.findIndex((c) => c.type === 'IDAT');
        const insertAt = firstIdat >= 0 ? firstIdat : list.length - 1;
        const parts = [bytes.subarray(0, 8)];
        const added = (e.add || []).map((a) => textChunk(a.keyword, a.text, null));
        list.forEach((c, index) => {
            if (index === insertAt && added.length) parts.push(...added);
            const isText = TEXT_TYPES.includes(c.type);
            if (remove.has(index) || (e.removeAllText && isText) || (e.removeExif && c.type === 'eXIf')) return;
            if (Object.prototype.hasOwnProperty.call(replace, index)) {
                if (!isText) throw new B.TagError('Chunk ' + index + ' is not a text chunk.');
                parts.push(textChunk(replace[index].keyword, replace[index].text, prior.get(index) || null));
                return;
            }
            parts.push(bytes.subarray(c.start, c.end));
        });
        parts.push(tail);
        return B.concat(parts);
    }

    function saveName(name) {
        // eslint-disable-next-line no-control-regex
        const base = String(name || 'picture').replace(/\.[^.]*$/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '') || 'picture';
        return base.slice(0, 180) + '-clean.png';
    }

    return { read, write, chunks, crc32, saveName, MAX_TEXT };
});
