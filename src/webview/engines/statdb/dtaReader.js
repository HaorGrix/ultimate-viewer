/* Stata .dta reader, format versions 114 to 119 (Stata 10 to 18). Reads the header, the variable names, labels, types
 * and display formats, the value label tables and the first rows. strL cells (long strings) are shown as "strL" because
 * the strL section is not decoded. Loaded as window.UVDtaReader and through module.exports in Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./statCore.js'));
    else root.UVDtaReader = factory(root.UVStatCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
    'use strict';
    const { LIMITS, StatError, ByteReader, cstring, formatNumber, dateFromDays } = Core;

    const TYPE_NAMES = { byte: 'byte', int: 'int', long: 'long', float: 'float', double: 'double' };

    /** True when the bytes start like a .dta file (an old binary header or the XML-like tag). */
    function detect(bytes) {
        if (bytes.length < 4) return false;
        const text = String.fromCharCode.apply(null, bytes.subarray(0, Math.min(11, bytes.length)));
        if (text === '<stata_dta>') return true;
        return bytes[0] >= 114 && bytes[0] <= 115 && (bytes[1] === 1 || bytes[1] === 2) && bytes[2] === 1;
    }

    /** Describes one storage type code as { kind, width }. */
    function typeInfo(code, xml) {
        if (xml) {
            if (code >= 1 && code <= 2045) return { kind: 'str', width: code };
            const map = { 32768: ['strL', 8], 65526: ['double', 8], 65527: ['float', 4], 65528: ['long', 4], 65529: ['int', 2], 65530: ['byte', 1] };
            const hit = map[code];
            if (!hit) throw new StatError('Unknown Stata storage type ' + code + '.', 'invalid');
            return { kind: hit[0], width: hit[1] };
        }
        if (code >= 1 && code <= 244) return { kind: 'str', width: code };
        const map = { 251: ['byte', 1], 252: ['int', 2], 253: ['long', 4], 254: ['float', 4], 255: ['double', 8] };
        const hit = map[code];
        if (!hit) throw new StatError('Unknown Stata storage type ' + code + '.', 'invalid');
        return { kind: hit[0], width: hit[1] };
    }

    function readCell(r, info, ctx) {
        switch (info.kind) {
            case 'byte': { const v = r.i8(); return v > 100 ? null : v; }
            case 'int': { const v = r.i16(); return v > 32740 ? null : v; }
            case 'long': { const v = r.i32(); return v > 2147483620 ? null : v; }
            case 'float': { const v = r.f32(); return Number.isNaN(v) || v > 1.7014117331926443e38 ? null : v; }
            case 'double': { const v = r.f64(); return Number.isNaN(v) || v > 8.98846567431158e307 ? null : v; }
            case 'strL': r.skip(8); return 'strL';
            default: return cstring(r.slice(info.width), ctx.encoding);
        }
    }

    /** Applies Stata date display formats (%td, %tc, %tC and the common aliases) to a number. */
    function dateCell(value, format) {
        if (value === null || typeof value !== 'number') return value;
        const m = /^%-?t([dcCwmqhy])/.exec(format || '');
        if (!m) return value;
        if (m[1] === 'd') return dateFromDays(value, 1960) || value;
        if (m[1] === 'c' || m[1] === 'C') return Core.dateTimeFromSeconds(value / 1000, 1960) || value;
        return value;
    }

    /** Reads the value label tables body starting at the reader position; returns a Map name -> [[value, label]]. */
    function readValueLabels(r, xml, nameWidth, encoding) {
        const out = new Map();
        for (let guard = 0; guard < 100000; guard++) {
            if (xml) {
                if (r.pos + 5 > r.length || String.fromCharCode.apply(null, r.slice(5, r.pos)) !== '<lbl>') break;
                r.pos += 5;
            }
            if (r.pos + 4 > r.length) break;
            r.skip(4);
            const name = cstring(r.slice(nameWidth), encoding);
            r.skip(3);
            const n = r.u32();
            const txtLen = r.u32();
            if (n > 5000000 || txtLen > 1 << 28) throw new StatError('A value label table is not valid.', 'invalid');
            const offsets = new Array(Math.min(n, LIMITS.maxLabels));
            const start = r.pos;
            for (let i = 0; i < offsets.length; i++) offsets[i] = r.u32(start + i * 4);
            const values = [];
            for (let i = 0; i < offsets.length; i++) values.push(r.i32(start + n * 4 + i * 4));
            const text = r.slice(txtLen, start + n * 8);
            r.pos = start + n * 8 + txtLen;
            const list = offsets.map((off, i) => [values[i], off < txtLen ? cstring(text.subarray(off), encoding) : '']);
            out.set(name, list);
            if (xml) {
                if (String.fromCharCode.apply(null, r.slice(6, r.pos)) !== '</lbl>') break;
                r.pos += 6;
            }
        }
        return out;
    }

    function parse(bytes) {
        if (bytes[0] === 0x3c) return parseXml(bytes);
        return parseOld(bytes);
    }

    function parseOld(bytes) {
        const version = bytes[0];
        const little = bytes[1] === 2;
        const r = new ByteReader(bytes, little);
        r.pos = 4;
        const nvar = r.u16();
        const nobs = r.u32();
        const label = cstring(r.slice(81));
        const stamp = cstring(r.slice(18));
        return finish({ version, little, nvar, nobs, label, stamp, xml: false, encoding: 'windows-1252' }, r, {
            names: 33, formats: 49, labelNames: 33, varLabels: 81, sortWidth: 2, typeWidth: 1,
        });
    }

    function parseXml(bytes) {
        const head = new ByteReader(bytes, true);
        const text = (n, at) => head.ascii(n, at);
        const findTag = (tag, from) => {
            const hay = text(Math.min(bytes.length - from, 4096), from);
            const i = hay.indexOf(tag);
            return i < 0 ? -1 : from + i;
        };
        const relAt = findTag('<release>', 0);
        if (relAt < 0) throw new StatError('The Stata header is not valid.', 'invalid');
        const version = Number(text(3, relAt + 9));
        if (version < 117 || version > 119) throw new StatError('Stata file version ' + version + ' is not supported (114 to 119).', 'unsupported');
        const boAt = findTag('<byteorder>', relAt);
        const little = text(3, boAt + 11) === 'LSF';
        const r = new ByteReader(bytes, little);
        const kAt = findTag('<K>', boAt) + 3;
        const nvar = version === 119 ? r.u32(kAt) : r.u16(kAt);
        const nAt = findTag('<N>', kAt) + 3;
        const nobs = version === 117 ? r.u32(nAt) : r.u64(nAt);
        const lAt = findTag('<label>', nAt) + 7;
        const lLen = version === 117 ? r.u8(lAt) : r.u16(lAt);
        const encoding = version >= 118 ? 'utf-8' : 'windows-1252';
        const label = cstring(r.slice(lLen, lAt + (version === 117 ? 1 : 2)), encoding);
        const tAt = findTag('<timestamp>', lAt) + 11;
        const stamp = cstring(r.slice(r.u8(tAt), tAt + 1), encoding);
        const mapAt = findTag('<map>', tAt) + 5;
        const offsets = [];
        for (let i = 0; i < 14; i++) offsets.push(r.u64(mapAt + i * 8));
        return finish({ version, little, nvar, nobs, label, stamp, xml: true, encoding, offsets }, r, {
            names: version === 117 ? 33 : 129, formats: version === 117 ? 49 : 57, labelNames: version === 117 ? 33 : 129,
            varLabels: version === 117 ? 81 : 321, sortWidth: version === 119 ? 4 : 2, typeWidth: 2,
        });
    }

    /** After the header: variable metadata, rows and value labels, for the old layout and the tagged layout. */
    function finish(h, r, w) {
        if (h.nvar > LIMITS.maxVars * 4) throw new StatError('The file claims ' + h.nvar + ' variables, which is above the limit.', 'too-large');
        const nvar = h.nvar;
        const notes = [];
        const section = (index, tagLen) => { r.pos = h.offsets[index] + tagLen; };
        if (h.xml) section(2, '<variable_types>'.length);
        const types = [];
        for (let i = 0; i < nvar; i++) types.push(typeInfo(w.typeWidth === 2 ? r.u16() : r.u8(), h.xml));
        if (h.xml) section(3, '<varnames>'.length);
        const names = [];
        for (let i = 0; i < nvar; i++) names.push(cstring(r.slice(w.names), h.encoding));
        if (h.xml) section(4, '<sortlist>'.length); else r.skip((nvar + 1) * 2);
        if (h.xml) section(5, '<formats>'.length);
        const formats = [];
        for (let i = 0; i < nvar; i++) formats.push(cstring(r.slice(w.formats), h.encoding));
        if (h.xml) section(6, '<value_label_names>'.length);
        const labelNames = [];
        for (let i = 0; i < nvar; i++) labelNames.push(cstring(r.slice(w.labelNames), h.encoding));
        if (h.xml) section(7, '<variable_labels>'.length);
        const varLabels = [];
        for (let i = 0; i < nvar; i++) varLabels.push(cstring(r.slice(w.varLabels), h.encoding));
        if (h.xml) section(9, '<data>'.length);
        else {
            for (let guard = 0; guard < 1000000; guard++) {
                const kind = r.u8();
                const len = r.u32();
                if (kind === 0 && len === 0) break;
                r.skip(len);
            }
        }
        const dataStart = r.pos;
        const rowLen = types.reduce((s, t) => s + t.width, 0);
        const wanted = Math.min(h.nobs, LIMITS.maxRows);
        const shownVars = Math.min(nvar, LIMITS.maxVars);
        const rows = [];
        const ctx = { encoding: h.encoding };
        for (let row = 0; row < wanted; row++) {
            r.pos = dataStart + row * rowLen;
            if (rowLen > 0 && r.pos + rowLen > r.length) { notes.push('The file ends after ' + row + ' rows; the rest is missing.'); break; }
            const cells = [];
            for (let v = 0; v < nvar; v++) {
                const cell = readCell(r, types[v], ctx);
                if (v < shownVars) cells.push(dateCell(cell, formats[v]));
            }
            rows.push(cells);
        }
        let labelTables = new Map();
        try {
            if (h.xml) section(11, '<value_labels>'.length);
            else r.pos = dataStart + h.nobs * rowLen;
            labelTables = readValueLabels(r, h.xml, w.names, h.encoding);
        } catch (error) {
            if (!(error instanceof StatError)) throw error;
            notes.push('The value labels could not be read: ' + error.message);
        }
        const variables = [];
        for (let i = 0; i < shownVars; i++) {
            const t = types[i];
            variables.push({
                name: names[i], label: varLabels[i], type: t.kind === 'str' ? 'str' + t.width : TYPE_NAMES[t.kind] || t.kind, format: formats[i],
                valueLabels: labelNames[i] && labelTables.has(labelNames[i]) ? labelTables.get(labelNames[i]) : undefined,
            });
        }
        if (nvar > shownVars) notes.push('Only the first ' + shownVars + ' of ' + nvar + ' variables are shown.');
        if (h.nobs > rows.length && rows.length === wanted) notes.push('Only the first ' + wanted + ' of ' + h.nobs + ' rows are read.');
        if (types.some((t) => t.kind === 'strL')) notes.push('strL (long string) cells are not decoded and show as "strL".');
        return {
            format: 'Stata', title: 'Stata data file',
            meta: [['Format version', String(h.version)], ['Byte order', h.little ? 'little-endian' : 'big-endian'], ['Variables', String(nvar)], ['Observations', String(h.nobs)], ['Data label', h.label], ['Saved', h.stamp]],
            notes,
            tables: [{ name: h.label || 'data', variables, rows, totalRows: h.nobs }],
        };
    }

    return { detect, parse, formatNumber };
});
