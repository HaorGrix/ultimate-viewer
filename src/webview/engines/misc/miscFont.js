/* Font-adjacent readers: Type 1 fonts (.pfb), Adobe font metrics (.afm) and embedded OpenType (.eot).
 * pfb: segment headers, the clear-text font dictionary and the glyph names from the eexec-encrypted private part
 * (glyph outlines are not decoded). afm: the header keys and the character metrics table. eot: the header and the four
 * names; the font data is returned in `font` when it is stored uncompressed, so the font viewer can show it.
 * Loaded as a classic script (window.UVMiscFont) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./miscBytes.js'));
    else root.UVMiscFont = factory(root.UVMiscBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    const MAX_GLYPHS = 65535;
    const MAX_LINES = 500000;

    // ---- Type 1 (pfb) ---------------------------------------------------------------------------------------------

    function pfbSegments(bytes) {
        const segments = [];
        let p = 0;
        while (p + 2 <= bytes.length && bytes[p] === 0x80 && segments.length < 64) {
            const type = bytes[p + 1];
            if (type === 3) break;
            if (type !== 1 && type !== 2) throw new Error('A segment header has the unknown type ' + type + '.');
            if (p + 6 > bytes.length) throw new RangeError('truncated');
            const length = B.view(bytes).getUint32(p + 2, true);
            if (p + 6 + length > bytes.length) throw new RangeError('truncated');
            segments.push({ type, start: p + 6, end: p + 6 + length });
            p += 6 + length;
        }
        return segments;
    }

    function eexecDecrypt(bytes, start, end) {
        const out = new Uint8Array(Math.max(0, end - start));
        let r = 55665;
        for (let i = 0; i < out.length; i++) {
            const c = bytes[start + i];
            out[i] = c ^ (r >> 8);
            r = (((c + r) * 52845) + 22719) & 0xffff;
        }
        return out.subarray(Math.min(4, out.length));
    }

    const isSpace = (c) => c === 32 || c === 10 || c === 13 || c === 9;
    const isDigit = (c) => c >= 48 && c <= 57;

    /** Glyph names from the decrypted private dictionary: entries read "/name length RD <length bytes>". */
    function glyphNames(plain) {
        const text = B.ascii(plain, 0, plain.length);
        const at = text.indexOf('/CharStrings');
        const names = [];
        if (at < 0) return names;
        let p = at + 12;
        while (p < plain.length && names.length < MAX_GLYPHS) {
            if (plain[p] !== 47) { p++; continue; }
            let q = p + 1;
            while (q < plain.length && !isSpace(plain[q]) && q - p < 130) q++;
            const name = text.slice(p + 1, q);
            let r = q;
            while (r < plain.length && isSpace(plain[r])) r++;
            let n = 0; const digits = r;
            while (r < plain.length && isDigit(plain[r]) && r - digits < 9) n = n * 10 + plain[r++] - 48;
            if (r === digits) { p = q; continue; }
            while (r < plain.length && isSpace(plain[r])) r++;
            const token = text.slice(r, r + 2);
            if (token !== 'RD' && text.slice(r, r + 2) !== '-|') { p = q; continue; }
            names.push(name);
            p = r + 3 + n;
        }
        return names;
    }

    function dictField(text, key) {
        const at = text.indexOf('/' + key);
        if (at < 0) return '';
        const rest = text.slice(at + key.length + 1, at + key.length + 300).replace(/^\s+/, '');
        if (rest[0] === '/') return rest.slice(1).split(/[\s/]/)[0];
        if (rest[0] === '(') { const end = rest.indexOf(')'); return end < 0 ? rest.slice(1) : rest.slice(1, end); }
        if (rest[0] === '{' || rest[0] === '[') { const end = rest.search(/[}\]]/); return end < 0 ? rest : rest.slice(0, end + 1); }
        return rest.split(/\s/)[0];
    }

    /** A file named .pfb that holds a bare CFF font (no Type 1 container): the font name from the Name INDEX. */
    function bareCff(bytes, m) {
        m.title = 'CFF font';
        m.rows.push(['Format', 'Compact Font Format, not a Type 1 container']);
        const dv = B.view(bytes);
        const count = dv.getUint16(bytes[2], false);
        if (count > 0) {
            const offSize = bytes[bytes[2] + 2];
            if (offSize < 1 || offSize > 4) throw new Error('The CFF name index is not valid.');
            const offsets = bytes[2] + 3;
            const read = (i) => { let v = 0; for (let k = 0; k < offSize; k++) v = v * 256 + bytes[offsets + i * offSize + k]; return v; };
            const dataStart = offsets + (count + 1) * offSize - 1;
            m.rows.push(['Font name', B.clean(B.ascii(bytes, dataStart + read(0), dataStart + read(1)), 200)]);
            m.rows.push(['Fonts in the file', String(count)]);
        }
        m.rows.push(['CFF version', bytes[0] + '.' + bytes[1]]);
        m.notes.push('Glyph names and outlines are not decoded. The editor can show this font only as an OpenType file.');
        return m;
    }

    /** A Type 1 font in the text (PFA) form: the clear-text dictionary is read, the hex-encoded private part is not. */
    function textType1(bytes, m) {
        m.rows.push(['Format', 'Type 1 font, text (PFA) form']);
        const header = B.ascii(bytes, 0, Math.min(bytes.length, 65536));
        m.rows.push(['Header line', B.clean(header.split(/[\r\n]/)[0], 120)]);
        for (const [label, key] of [['Font name', 'FontName'], ['Full name', 'FullName'], ['Family', 'FamilyName'], ['Weight', 'Weight'], ['Version', 'version'], ['Notice', 'Notice'], ['Font bounding box', 'FontBBox']]) {
            const v = dictField(header, key);
            if (v) m.rows.push([label, B.clean(v, 300)]);
        }
        m.notes.push('The private part of this form is hex-encoded, so the glyph names are not decoded.');
        m.source = { text: header.slice(0, 20000), note: 'The clear-text part of the font, as stored.' };
        return m;
    }

    function parsePfb(bytes) {
        const m = B.model('Type 1 font');
        m.rows.push(['File size', B.formatBytes(bytes.length)]);
        if (bytes.length >= 4 && bytes[0] === 1 && bytes[1] === 0 && bytes[2] >= 4 && bytes[3] >= 1 && bytes[3] <= 4) return bareCff(bytes, m);
        if (bytes.length >= 2 && bytes[0] === 0x25 && bytes[1] === 0x21) return textType1(bytes, m);
        if (bytes.length < 6 || bytes[0] !== 0x80) throw new Error('The file does not start with a Type 1 segment header (0x80).');
        const segments = pfbSegments(bytes);
        if (!segments.length) throw new Error('No segments were found.');
        const clear = segments.find((s) => s.type === 1);
        const header = clear ? B.ascii(bytes, clear.start, Math.min(clear.end, clear.start + 65536)) : '';
        m.rows.push(['Segments', segments.map((s) => (s.type === 1 ? 'text ' : 'binary ') + (s.end - s.start)).join(', ')]);
        if (header.startsWith('%!')) m.rows.push(['Header line', B.clean(header.split(/[\r\n]/)[0], 120)]);
        for (const [label, key] of [['Font name', 'FontName'], ['Full name', 'FullName'], ['Family', 'FamilyName'], ['Weight', 'Weight'], ['Version', 'version'], ['Notice', 'Notice'], ['Italic angle', 'ItalicAngle'], ['Fixed pitch', 'isFixedPitch'], ['Underline position', 'UnderlinePosition'], ['Font bounding box', 'FontBBox'], ['Font matrix', 'FontMatrix'], ['Font type', 'FontType'], ['Paint type', 'PaintType']]) {
            const v = dictField(header, key);
            if (v) m.rows.push([label, B.clean(v, 300)]);
        }
        const binary = segments.filter((s) => s.type === 2);
        if (binary.length) {
            const size = binary.reduce((n, s) => n + s.end - s.start, 0);
            const joined = new Uint8Array(size); let o = 0;
            binary.forEach((s) => { joined.set(bytes.subarray(s.start, s.end), o); o += s.end - s.start; });
            const names = glyphNames(eexecDecrypt(joined, 0, joined.length));
            m.rows.push(['Glyphs', String(names.length)]);
            B.addTable(m, 'Glyph names', ['#', 'Name'], names.map((n, i) => [String(i + 1), B.clean(n, 100)]), names.length);
        } else {
            m.notes.push('The font has no binary segment, so the glyph names are not available.');
        }
        m.notes.push('Glyph outlines are not decoded.');
        if (header) m.source = { text: header.slice(0, 20000), note: 'The clear-text part of the font, as stored.' };
        return m;
    }

    // ---- Adobe font metrics (afm) ---------------------------------------------------------------------------------

    function parseAfm(bytes) {
        const m = B.model('Font metrics');
        m.rows.push(['File size', B.formatBytes(bytes.length)]);
        const text = B.utf8(bytes, 0, bytes.length);
        if (!/^\s*StartFontMetrics/.test(text)) throw new Error('The file does not start with StartFontMetrics.');
        const lines = text.split(/\r\n|\r|\n/, MAX_LINES);
        const info = {}; const chars = []; const comments = [];
        let inChars = false; let kernPairs = 0; let declared = null;
        for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            const space = trimmed.search(/\s/);
            const key = space < 0 ? trimmed : trimmed.slice(0, space);
            const value = space < 0 ? '' : trimmed.slice(space + 1).trim();
            if (key === 'Comment') { if (comments.length < 20) comments.push(B.clean(value, 200)); continue; }
            if (key === 'StartCharMetrics') { inChars = true; declared = Number(value); continue; }
            if (key === 'EndCharMetrics') { inChars = false; continue; }
            if (key === 'StartKernPairs') { kernPairs = Number(value) || 0; continue; }
            if (inChars) {
                const fields = {};
                trimmed.split(';').forEach((part) => { const p = part.trim().split(/\s+/); if (p[0]) fields[p[0]] = p.slice(1).join(' '); });
                if (chars.length < B.MAX_ROWS) chars.push([fields.C === undefined ? '' : fields.C, fields.N || '', fields.WX || fields.W0X || '', fields.B || '']);
                continue;
            }
            if (!(key in info)) info[key] = value;
        }
        for (const [label, key] of [['Font name', 'FontName'], ['Full name', 'FullName'], ['Family', 'FamilyName'], ['Weight', 'Weight'], ['Version', 'StartFontMetrics'], ['Encoding scheme', 'EncodingScheme'], ['Italic angle', 'ItalicAngle'], ['Fixed pitch', 'IsFixedPitch'], ['Font bounding box', 'FontBBox'], ['Cap height', 'CapHeight'], ['x-height', 'XHeight'], ['Ascender', 'Ascender'], ['Descender', 'Descender'], ['Underline position', 'UnderlinePosition'], ['Underline thickness', 'UnderlineThickness'], ['Notice', 'Notice']]) {
            if (info[key]) m.rows.push([label, B.clean(info[key], 300)]);
        }
        if (declared !== null && Number.isFinite(declared)) m.rows.push(['Characters declared', String(declared)]);
        if (kernPairs) m.rows.push(['Kerning pairs declared', String(kernPairs) + ' (not listed)']);
        if (comments.length) m.rows.push(['Comments', comments.join(' | ')]);
        B.addTable(m, 'Character metrics', ['Code', 'Name', 'Width', 'Bounding box'], chars, Number.isFinite(declared) ? declared : chars.length, 'Widths are in thousandths of the font size.');
        return m;
    }

    // ---- Embedded OpenType (eot) ----------------------------------------------------------------------------------

    const EOT_FLAGS = [[0x1, 'subset'], [0x4, 'compressed (MicroType Express)'], [0x10, 'fail if variation simulated'], [0x20, 'embedded EUDC font'], [0x40, 'validation tests'], [0x80, 'web object'], [0x10000000, 'data is XOR-encrypted']];

    function parseEot(bytes) {
        const m = B.model('Embedded OpenType');
        m.font = null;
        m.rows.push(['File size', B.formatBytes(bytes.length)]);
        if (bytes.length < 84) throw new Error('The file is smaller than the 84-byte EOT header.');
        const dv = B.view(bytes);
        if (dv.getUint16(34, true) !== 0x504c) throw new Error('The header does not contain the EOT signature (0x504C).');
        const eotSize = dv.getUint32(0, true); const fontSize = dv.getUint32(4, true);
        const version = dv.getUint32(8, true); const flags = dv.getUint32(12, true);
        m.rows.push(['Declared file size', eotSize + ' bytes' + (eotSize === bytes.length ? '' : ' (the file is ' + bytes.length + ' bytes)')]);
        m.rows.push(['Font data size', fontSize + ' bytes']);
        m.rows.push(['Version', '0x' + version.toString(16).padStart(8, '0')]);
        const names = EOT_FLAGS.filter(([bit]) => (flags & bit) !== 0).map(([, label]) => label);
        m.rows.push(['Flags', B.hex32(flags) + (names.length ? ' (' + names.join(', ') + ')' : '')]);
        m.rows.push(['PANOSE', B.hex(bytes, 16, 26, ' ')]);
        m.rows.push(['Character set', String(bytes[26])]);
        m.rows.push(['Italic', bytes[27] ? 'yes' : 'no']);
        m.rows.push(['Weight', String(dv.getUint32(28, true))]);
        m.rows.push(['Embedding permissions (fsType)', '0x' + dv.getUint16(32, true).toString(16).padStart(4, '0')]);
        m.rows.push(['Unicode ranges', [36, 40, 44, 48].map((o) => B.hex32(dv.getUint32(o, true))).join(' ')]);
        let pos = 82;
        for (const label of ['Family name', 'Style name', 'Version name', 'Full name']) {
            if (pos + 2 > bytes.length) throw new RangeError('truncated');
            const size = dv.getUint16(pos, true);
            m.rows.push([label, B.clean(B.utf16(bytes, pos + 2, pos + 2 + size, true), 300)]);
            pos += 2 + size + 2;
        }
        const start = eotSize - fontSize;
        if (eotSize > bytes.length || fontSize === 0 || start < 84 || start > bytes.length) {
            m.notes.push('The sizes in the header do not match the file, so the font data was not located.');
            return m;
        }
        if (flags & 0x4) { m.notes.push('The font data is compressed with MicroType Express, which is not decoded, so the font cannot be shown.'); return m; }
        const data = bytes.slice(start, start + fontSize);
        if (flags & 0x10000000) for (let i = 0; i < data.length; i++) data[i] ^= 0x50;
        const sig = B.ascii(data, 0, 4);
        if (!(sig === 'OTTO' || sig === 'true' || sig === 'ttcf' || (data[0] === 0 && data[1] === 1 && data[2] === 0 && data[3] === 0))) {
            m.notes.push('The font data does not start like a TrueType or OpenType font, so it was not opened.');
            return m;
        }
        m.font = data;
        m.notes.push('The font data is stored uncompressed' + (flags & 0x10000000 ? ' (decrypted)' : '') + ' and is shown below.');
        return m;
    }

    return { parsePfb, parseAfm, parseEot, glyphNames, eexecDecrypt };
});
