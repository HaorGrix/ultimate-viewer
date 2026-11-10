/* SAS7BDAT reader: header, column names, labels, formats and types, and the first rows of uncompressed files.
 * Files compressed with the SAS RLE or RDC schemes are listed with their columns only (rows not decoded).
 * The layout follows the public descriptions of the format (32 and 64 bit, either byte order).
 * Loaded as window.UVSasReader and through module.exports in Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./statCore.js'));
    else root.UVSasReader = factory(root.UVStatCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
    'use strict';
    const { LIMITS, StatError, ByteReader, cstring, clip, dateFromDays, dateTimeFromSeconds } = Core;

    const MAGIC = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xc2, 0xea, 0x81, 0x60, 0xb3, 0x14, 0x11, 0xcf, 0xbd, 0x92, 0x08, 0x00, 0x09, 0xc7, 0x31, 0x8c, 0x18, 0x1f, 0x10, 0x11];
    const ENCODINGS = { 20: 'utf-8', 28: 'utf-8', 29: 'windows-1252', 30: 'iso-8859-2', 31: 'iso-8859-5', 33: 'iso-8859-7', 34: 'iso-8859-8', 35: 'iso-8859-9', 60: 'windows-1250', 61: 'windows-1251', 62: 'windows-1252', 63: 'windows-1253', 64: 'windows-1254', 65: 'windows-1255', 66: 'windows-1256', 134: 'euc-jp', 138: 'shift_jis', 140: 'euc-kr', 204: 'windows-1252', 227: 'gbk', 242: 'big5' };
    const MAX_PAGES = 1000000;

    function detect(bytes) {
        if (bytes.length < MAGIC.length) return false;
        return MAGIC.every((b, i) => bytes[i] === b);
    }

    function formatCell(value, format) {
        if (Number.isNaN(value)) return null;
        const f = (format || '').toUpperCase();
        if (/^(DATE|YYMMDD|MMDDYY|DDMMYY|E8601DA|MONYY|WEEKDATE|WORDDATE)/.test(f)) return dateFromDays(value, 1960) || value;
        if (/^(DATETIME|E8601DT|B8601DT)/.test(f)) return dateTimeFromSeconds(value, 1960) || value;
        return value;
    }

    function parse(bytes) {
        if (!detect(bytes) || bytes.length < 288) throw new StatError('The file is not a SAS data set.', 'invalid');
        const u64 = bytes[32] === 0x33;
        const a1 = u64 ? 4 : 0;
        const a2 = bytes[35] === 0x33 ? 4 : 0;
        const little = bytes[37] === 1;
        const r = new ByteReader(bytes, little);
        const intLen = u64 ? 8 : 4;
        const readInt = (at, size) => (size === 8 ? r.u64(at) : size === 4 ? r.u32(at) : r.uint(size, at));
        const encoding = ENCODINGS[bytes[70]] || 'windows-1252';
        const dec = (b) => cstring(b, encoding);
        const name = dec(r.slice(64, 92));
        const fileType = dec(r.slice(8, 156));
        const created = r.f64(164 + a1);
        const modified = r.f64(172 + a1);
        const headerSize = r.u32(196 + a1);
        const pageSize = r.u32(200 + a1);
        const pageCount = u64 ? r.u64(204 + a1) : r.u32(204 + a1);
        const release = cstring(r.slice(8, 216 + a1 + a2));
        if (pageSize < 512 || pageSize > 1 << 24 || headerSize < 256 || headerSize > 1 << 20) throw new StatError('The SAS page sizes are not valid.', 'invalid');
        const bitOffset = u64 ? 32 : 16;
        const ptrLen = u64 ? 24 : 12;
        const notes = [];
        const textBlocks = [];
        const colNames = [];
        const colAttr = [];
        const colFmt = [];
        let rowLength = 0;
        let rowCount = 0;
        let colCount = 0;
        let mixRows = 0;
        let compressed = '';
        const dataPages = [];
        const pages = Math.min(pageCount, Math.floor((bytes.length - headerSize) / pageSize), MAX_PAGES);
        if (pages < pageCount) notes.push('The file holds ' + pages + ' of the ' + pageCount + ' pages its header lists.');
        const low32 = (at) => (little ? r.u32(at) : r.u32(at + (u64 ? 4 : 0)));

        for (let p = 0; p < pages; p++) {
            const base = headerSize + p * pageSize;
            const type = r.u16(base + bitOffset);
            const blockCount = r.u16(base + bitOffset + 2);
            const subCount = r.u16(base + bitOffset + 4);
            const isMix = type === 512 || type === 640;
            if (type === 256 || isMix) dataPages.push({ base, type, blockCount, subCount });
            if (type === 256) continue;
            if (subCount > (pageSize - bitOffset - 8) / ptrLen) continue;
            for (let s = 0; s < subCount; s++) {
                const ptr = base + bitOffset + 8 + s * ptrLen;
                const off = readInt(ptr, intLen);
                const len = readInt(ptr + intLen, intLen);
                const comp = r.u8(ptr + 2 * intLen);
                if (len === 0 || comp === 1 || off + len > pageSize) continue;
                const at = base + off;
                const sig = low32(at);
                if (comp === 4) continue;
                if (sig === 0xf7f7f7f7) {
                    rowLength = readInt(at + 5 * intLen, intLen);
                    rowCount = readInt(at + 6 * intLen, intLen);
                    colCount = readInt(at + 9 * intLen, intLen) + readInt(at + 10 * intLen, intLen);
                    mixRows = readInt(at + 15 * intLen, intLen);
                } else if (sig === 0xf6f6f6f6) {
                    colCount = readInt(at + intLen, intLen);
                } else if (sig === 0xfffffffd) {
                    const block = bytes.subarray(at + intLen, at + len);
                    textBlocks.push(block);
                    if (textBlocks.length === 1) {
                        const head = String.fromCharCode.apply(null, block.subarray(0, Math.min(block.length, 200)));
                        if (head.includes('SASYZCRL')) compressed = 'RLE';
                        else if (head.includes('SASYZCR2')) compressed = 'RDC';
                    }
                } else if (sig === 0xffffffff) {
                    const count = Math.floor((len - 2 * intLen - 12) / 8);
                    for (let i = 0; i < count && colNames.length < LIMITS.maxVars * 4; i++) {
                        const q = at + intLen + 8 * (i + 1);
                        colNames.push(textAt(textBlocks, r.u16(q), r.u16(q + 2), r.u16(q + 4), dec));
                    }
                } else if (sig === 0xfffffffc) {
                    const count = Math.floor((len - 2 * intLen - 12) / (intLen + 8));
                    const q0 = at + intLen;
                    for (let i = 0; i < count && colAttr.length < LIMITS.maxVars * 4; i++) {
                        const stride = i * (intLen + 8);
                        colAttr.push({ offset: readInt(q0 + intLen + 8 + stride, intLen), length: r.u32(q0 + 2 * intLen + 8 + stride), type: r.u8(q0 + 2 * intLen + 14 + stride) });
                    }
                } else if (sig === 0xfffffffe) {
                    const q = at + 3 * intLen;
                    colFmt.push({
                        format: textAt(textBlocks, r.u16(q + 22), r.u16(q + 24), r.u16(q + 26), dec),
                        label: textAt(textBlocks, r.u16(q + 28), r.u16(q + 30), r.u16(q + 32), dec),
                    });
                }
            }
        }
        const n = Math.min(colAttr.length, colNames.length);
        const shown = Math.min(n, LIMITS.maxVars);
        const variables = [];
        for (let i = 0; i < shown; i++) {
            const a = colAttr[i];
            variables.push({ name: colNames[i], label: (colFmt[i] && colFmt[i].label) || '', type: a.type === 1 ? 'numeric' : 'string(' + a.length + ')', format: (colFmt[i] && colFmt[i].format) || '' });
        }
        if (n > shown) notes.push('Only the first ' + shown + ' of ' + n + ' variables are shown.');
        const rows = [];
        if (compressed) {
            notes.push('The data is compressed with the SAS ' + compressed + ' scheme, which is not decoded here. The columns above are complete.');
        } else if (rowLength > 0 && n > 0) {
            const want = Math.min(rowCount, LIMITS.maxRows);
            outer: for (const page of dataPages) {
                let start = page.base + bitOffset;
                let count;
                if (page.type === 256) { start += 8; count = page.blockCount; } else {
                    const align = (bitOffset + 8 + page.subCount * ptrLen) % 8;
                    start += 8 + ptrLen * page.subCount + align;
                    count = Math.min(rowCount, mixRows);
                }
                for (let k = 0; k < count; k++) {
                    const rowAt = start + k * rowLength;
                    if (rowAt + rowLength > page.base + pageSize) break;
                    rows.push(readRow(r, rowAt, colAttr, shown, variables, little, dec));
                    if (rows.length >= want) break outer;
                }
            }
            if (rows.length < want) notes.push('Only ' + rows.length + ' of ' + want + ' expected rows could be read.');
        }
        if (rowCount > rows.length && rows.length === LIMITS.maxRows) notes.push('Only the first ' + LIMITS.maxRows + ' of ' + rowCount + ' rows are read.');
        const when = (days) => (Number.isFinite(days) ? dateTimeFromSeconds(days, 1960) || '' : '');
        return {
            format: 'SAS', title: 'SAS data set',
            meta: [['Data set name', name], ['File type', fileType], ['Word size', u64 ? '64 bit' : '32 bit'], ['Byte order', little ? 'little-endian' : 'big-endian'], ['Encoding', encoding], ['SAS release', release], ['Created', when(created)], ['Modified', when(modified)], ['Page size', String(pageSize)], ['Pages', String(pageCount)], ['Rows', String(rowCount)], ['Columns', String(colCount || n)], ['Compression', compressed || 'none']],
            notes,
            tables: [{ name: name || 'data', variables, rows, totalRows: rowCount }],
        };
    }

    function textAt(blocks, index, offset, length, dec) {
        const block = blocks[Math.min(index, blocks.length - 1)];
        if (!block || length === 0 || offset + length > block.length) return '';
        return clip(dec(block.subarray(offset, offset + length)));
    }

    function readRow(r, at, attrs, count, variables, little, dec) {
        const cells = [];
        for (let i = 0; i < count; i++) {
            const a = attrs[i];
            const from = at + a.offset;
            if (a.type === 1) {
                if (a.length < 3 || a.length > 8) { cells.push(null); continue; }
                const buf = new Uint8Array(8);
                const raw = r.bytes.subarray(from, from + a.length);
                if (raw.length < a.length) { cells.push(null); continue; }
                buf.set(raw, little ? 8 - a.length : 0);
                cells.push(formatCell(new DataView(buf.buffer).getFloat64(0, little), variables[i].format));
            } else cells.push(dec(r.bytes.subarray(from, from + a.length)));
        }
        return cells;
    }

    return { detect, parse };
});
