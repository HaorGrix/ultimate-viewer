/* SPSS .sav reader: header, variable records with long names, value labels, and the first rows of files stored
 * uncompressed or with the bytecode scheme. Zlib compressed files (.zsav) are listed with their dictionary only.
 * Loaded as window.UVSavReader and through module.exports in Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./statCore.js'));
    else root.UVSavReader = factory(root.UVStatCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
    'use strict';
    const { LIMITS, StatError, ByteReader, cstring, clip, dateFromDays, dateTimeFromSeconds } = Core;

    const MAX_RECORDS = 2000000;
    const FORMAT_NAMES = {
        1: 'A', 2: 'AHEX', 3: 'COMMA', 4: 'DOLLAR', 5: 'F', 6: 'IB', 7: 'PIBHEX', 8: 'P', 9: 'PIB', 10: 'PK', 11: 'RB', 12: 'RBHEX',
        15: 'Z', 16: 'N', 17: 'E', 20: 'DATE', 21: 'TIME', 22: 'DATETIME', 23: 'ADATE', 24: 'JDATE', 25: 'DTIME', 26: 'WKDAY', 27: 'MONTH', 28: 'MOYR', 29: 'QYR', 30: 'WKYR', 31: 'PCT', 32: 'DOT', 33: 'CCA', 34: 'CCB', 35: 'CCC', 36: 'CCD', 37: 'CCE', 38: 'EDATE', 39: 'SDATE',
    };
    const MEASURES = { 1: 'nominal', 2: 'ordinal', 3: 'scale' };

    function detect(bytes) {
        return bytes.length >= 4 && bytes[0] === 0x24 && bytes[1] === 0x46 && bytes[2] === 0x4c && (bytes[3] === 0x32 || bytes[3] === 0x33);
    }

    function formatSpec(code) {
        const type = (code >>> 16) & 0xff;
        const width = (code >>> 8) & 0xff;
        const decimals = code & 0xff;
        const name = FORMAT_NAMES[type] || 'type' + type;
        return name + width + (decimals ? '.' + decimals : '');
    }

    function parse(bytes) {
        if (bytes.length < 176) throw new StatError('The file is too short to be an SPSS data file.', 'truncated');
        let r = new ByteReader(bytes, true);
        if (r.i32(64) !== 2 && r.i32(64) !== 3) r = new ByteReader(bytes, false);
        const layout = r.i32(64);
        if (layout !== 2 && layout !== 3) throw new StatError('The SPSS header is not valid.', 'invalid');
        const little = r.little;
        const zsav = bytes[3] === 0x33;
        const product = cstring(r.slice(60, 4));
        const caseSize = r.i32(68);
        const compression = r.i32(72);
        const weightIndex = r.i32(76);
        const ncases = r.i32(80);
        const bias = r.f64(84);
        const created = cstring(r.slice(9, 92)) + ' ' + cstring(r.slice(8, 101));
        const fileLabel = cstring(r.slice(64, 109));
        r.pos = 176;
        const notes = [];
        const vars = [];
        const labelSets = [];
        const documents = [];
        let longNames = new Map();
        let measures = [];
        let encoding = 'windows-1252';
        let veryLong = 0;
        let ended = false;
        for (let n = 0; n < MAX_RECORDS && r.pos + 4 <= r.length; n++) {
            const type = r.i32();
            if (type === 2) {
                const t = r.i32();
                const hasLabel = r.i32();
                const nMissing = r.i32();
                const print = r.i32();
                r.i32();
                const name = r.slice(8);
                let label = '';
                if (hasLabel) {
                    const len = r.i32();
                    if (len < 0 || len > 65536) throw new StatError('A variable label is not valid.', 'invalid');
                    label = r.slice(len);
                    r.skip((4 - (len % 4)) % 4);
                }
                if (nMissing < -3 || nMissing > 3) throw new StatError('A missing value count is not valid.', 'invalid');
                r.skip(Math.abs(nMissing) * 8);
                if (t < -1 || t > 255) throw new StatError('A variable width is not valid.', 'invalid');
                if (vars.length >= LIMITS.maxVars * 4) throw new StatError('The file has more variables than the viewer reads.', 'too-large');
                vars.push({ width: t, shortName: name, label, print });
            } else if (type === 3) {
                const count = r.i32();
                if (count < 0 || count > 10000000) throw new StatError('A value label count is not valid.', 'invalid');
                const entries = [];
                for (let i = 0; i < count; i++) {
                    const value = r.slice(8);
                    const len = r.u8();
                    const text = r.slice(len);
                    r.skip((8 - ((len + 1) % 8)) % 8);
                    if (entries.length < LIMITS.maxLabels) entries.push({ value: new Uint8Array(value), text });
                }
                const next = r.i32();
                if (next !== 4) throw new StatError('A value label record is not followed by its variable list.', 'invalid');
                const nv = r.i32();
                if (nv < 0 || nv > 10000000) throw new StatError('A value label variable count is not valid.', 'invalid');
                const targets = [];
                for (let i = 0; i < nv; i++) targets.push(r.i32());
                labelSets.push({ entries, targets });
            } else if (type === 6) {
                const lines = r.i32();
                if (lines < 0 || lines > 1000000) throw new StatError('The document record is not valid.', 'invalid');
                for (let i = 0; i < lines; i++) { const line = r.slice(80); if (documents.length < 50) documents.push(cstring(line)); }
            } else if (type === 7) {
                const subtype = r.i32();
                const size = r.i32();
                const count = r.i32();
                if (size < 0 || count < 0 || size * count > 1 << 28) throw new StatError('An extension record is not valid.', 'invalid');
                const data = r.slice(size * count);
                if (subtype === 13) {
                    longNames = new Map();
                    cstring(data, 'utf-8').split('\t').forEach((pair) => { const i = pair.indexOf('='); if (i > 0) longNames.set(pair.slice(0, i), pair.slice(i + 1)); });
                } else if (subtype === 14) veryLong = data.length ? 1 : 0;
                else if (subtype === 20) { const e = cstring(data); if (e) encoding = e.toLowerCase() === 'utf-8' ? 'utf-8' : e; } else if (subtype === 3 && size === 4 && count >= 8) {
                    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
                    if (dv.getInt32(28, little) === 65001) encoding = 'utf-8';
                } else if (subtype === 11 && size === 4) {
                    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
                    for (let i = 0; i + 2 < count; i += 3) measures.push(dv.getInt32(i * 4, little));
                }
            } else if (type === 999) {
                r.skip(4);
                ended = true;
                break;
            } else throw new StatError('Unknown record type ' + type + ' in the dictionary.', 'invalid');
        }
        if (!ended) throw new StatError('The dictionary does not end properly.', 'truncated');
        const dec = (b) => Core.cstring(b, encoding);
        // Logical variables: a width -1 record continues the previous string variable.
        const logical = [];
        const slotsOf = (v) => (v.width === 0 ? 1 : Math.ceil(v.width / 8));
        const slotToVar = [];
        for (let i = 0; i < vars.length; i++) {
            const v = vars[i];
            if (v.width === -1) continue;
            const index = logical.length;
            logical.push({ ...v, index, dictIndex: i + 1 });
            for (let s = 0; s < slotsOf(v); s++) slotToVar.push(index);
        }
        if (veryLong) notes.push('Very long string variables (over 255 bytes) are stored as several segments and show as separate columns.');
        const shown = logical.slice(0, LIMITS.maxVars);
        const dictToLogical = new Map(logical.map((v) => [v.dictIndex, v]));
        const labelByVar = new Map();
        for (const set of labelSets) {
            for (const t of set.targets) {
                const target = dictToLogical.get(t);
                if (!target) continue;
                const list = set.entries.map((e) => {
                    const dv = new DataView(e.value.buffer, e.value.byteOffset, 8);
                    return [target.width === 0 ? Core.formatNumber(dv.getFloat64(0, little)) : dec(e.value), dec(e.text)];
                });
                labelByVar.set(target.index, list);
            }
        }
        const variables = shown.map((v) => {
            const short = dec(v.shortName);
            const fmt = formatSpec(v.print);
            const typeName = v.width === 0 ? 'numeric' : 'string(' + v.width + ')';
            const measure = MEASURES[measures[v.index]];
            return { name: longNames.get(short) || short, label: dec(v.label), type: measure && v.width === 0 ? typeName + ', ' + measure : typeName, format: fmt, valueLabels: labelByVar.get(v.index), _print: (v.print >>> 16) & 0xff };
        });
        if (logical.length > shown.length) notes.push('Only the first ' + shown.length + ' of ' + logical.length + ' variables are shown.');

        const total = ncases >= 0 ? ncases : null;
        const rows = [];
        const wanted = Math.min(total === null ? LIMITS.maxRows : total, LIMITS.maxRows);
        if (zsav || compression === 2) {
            notes.push('The case data is zlib compressed, which is not decoded here. The dictionary above is complete.');
        } else {
            try {
                readCases(r, { caseSize, compression, bias, wanted, logical, slotToVar, shown, little, dec, rows, variables });
            } catch (error) {
                if (!(error instanceof StatError)) throw error;
                notes.push('The case data could not be read fully: ' + error.message);
            }
        }
        if (total !== null && total > rows.length && rows.length === wanted) notes.push('Only the first ' + wanted + ' of ' + total + ' rows are read.');
        variables.forEach((v) => { delete v._print; });
        const weight = weightIndex > 0 && dictToLogical.get(weightIndex) ? dec(dictToLogical.get(weightIndex).shortName) : '';
        return {
            format: 'SPSS', title: 'SPSS data file',
            meta: [['Software', product], ['Layout', String(layout)], ['Compression', compression === 0 ? 'none' : compression === 1 ? 'bytecode' : 'zlib'], ['Variables', String(logical.length)], ['Cases', total === null ? 'not recorded' : String(total)], ['Weight variable', weight || 'none'], ['Created', created.trim()], ['File label', fileLabel], ['Encoding', encoding], ['Byte order', little ? 'little-endian' : 'big-endian']],
            notes: notes.concat(documents.length ? ['The file has ' + documents.length + ' document line(s): ' + clip(documents.join(' / '), 300)] : []),
            tables: [{ name: fileLabel || 'data', variables, rows, totalRows: total }],
        };
    }

    function readCases(r, o) {
        const nSlots = o.slotToVar.length;
        const stride = o.caseSize >= nSlots ? o.caseSize : nSlots;
        const cells = (slotsBytes) => {
            const out = [];
            let slot = 0;
            while (slot < nSlots && out.length < o.shown.length) {
                const v = o.logical[o.slotToVar[slot]];
                const first = slotsBytes[slot];
                if (v.width === 0) {
                    let num;
                    if (first === null) num = null;
                    else if (typeof first === 'number') num = first;
                    else {
                        num = new DataView(first.buffer, first.byteOffset, 8).getFloat64(0, o.little);
                        if (num <= -1.7976931348623157e308) num = null;
                    }
                    const print = o.variables[v.index] ? o.variables[v.index]._print : 5;
                    out.push(num === null || Number.isNaN(num) ? null : dateCellSav(num, print));
                    slot += 1;
                } else {
                    const n = Math.ceil(v.width / 8);
                    const parts = [];
                    for (let i = 0; i < n; i++) parts.push(strBytes(slotsBytes[slot + i]));
                    const joined = new Uint8Array(n * 8);
                    parts.forEach((p, i) => joined.set(p, i * 8));
                    out.push(o.dec(joined.subarray(0, v.width)));
                    slot += n;
                }
            }
            return out;
        };
        const strBytes = (b) => (b instanceof Uint8Array ? b : new Uint8Array(8).fill(0x20));
        if (o.compression === 0) {
            for (let row = 0; row < o.wanted; row++) {
                const base = r.pos + row * stride * 8;
                if (base + nSlots * 8 > r.length) throw new StatError('The file ends after ' + row + ' cases.', 'truncated');
                const slots = [];
                for (let s = 0; s < nSlots; s++) slots.push(r.bytes.subarray(base + s * 8, base + s * 8 + 8));
                o.rows.push(cells(slots));
            }
            return;
        }
        // Bytecode: groups of 8 instruction bytes, each producing one 8-byte slot of the case stream.
        let pos = r.pos;
        let slots = [];
        let finished = false;
        while (!finished && o.rows.length < o.wanted) {
            if (pos + 8 > r.length) throw new StatError('The file ends after ' + o.rows.length + ' cases.', 'truncated');
            const codes = r.bytes.subarray(pos, pos + 8);
            pos += 8;
            for (let i = 0; i < 8 && !finished; i++) {
                const c = codes[i];
                let slot;
                if (c === 0) continue;
                if (c === 252) { finished = true; break; }
                if (c === 253) {
                    if (pos + 8 > r.length) throw new StatError('The file ends inside a case.', 'truncated');
                    slot = r.bytes.subarray(pos, pos + 8);
                    pos += 8;
                } else if (c === 254) slot = new Uint8Array(8).fill(0x20);
                else if (c === 255) slot = null;
                else slot = c - o.bias;
                slots.push(slot);
                if (slots.length === stride) {
                    o.rows.push(cells(slots.slice(0, nSlots)));
                    slots = [];
                    if (o.rows.length >= o.wanted) { finished = true; break; }
                }
            }
        }
    }

    function dateCellSav(value, printType) {
        if (printType === 20 || printType === 23 || printType === 38 || printType === 39) return dateFromDays(Math.floor(value / 86400), 1582, 9, 14) || value;
        if (printType === 22) return dateTimeFromSeconds(value, 1582, 9, 14) || value;
        return value;
    }

    return { detect, parse };
});
