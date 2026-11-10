/* SAS transport (.xpt) reader, versions 5 and 8: library header, the first member's variables (name, label, format,
 * type) and the first rows with IBM floating point numbers converted. Version 8 long names and labels are not read, so
 * names show in their 8 character form. Loaded as window.UVXptReader and through module.exports in Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./statCore.js'));
    else root.UVXptReader = factory(root.UVStatCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
    'use strict';
    const { LIMITS, StatError, ByteReader, clip } = Core;

    const REC = 80;
    const NAMESTR = 140;

    const text = (bytes, start, end) => clip(String.fromCharCode.apply(null, bytes.subarray(start, Math.min(end, bytes.length))).replace(/[ \u0000]+$/, ''));

    function detect(bytes) {
        if (bytes.length < REC) return false;
        const head = text(bytes, 0, 28);
        return head === 'HEADER RECORD*******LIBRARY' || head === 'HEADER RECORD*******LIBV8';
    }

    /** Converts one IBM System/360 floating point value (2 to 8 bytes) to a Number; null for a SAS missing value. */
    function ibmToNumber(bytes, start, length) {
        const b0 = bytes[start];
        let restZero = true;
        for (let i = 1; i < length; i++) if (bytes[start + i] !== 0) { restZero = false; break; }
        if (restZero && (b0 === 0x2e || b0 === 0x5f || (b0 >= 0x41 && b0 <= 0x5a))) return null;
        if (restZero && b0 === 0) return 0;
        const sign = b0 & 0x80 ? -1 : 1;
        const exponent = (b0 & 0x7f) - 64;
        let fraction = 0;
        let scale = 1 / 256;
        for (let i = 1; i < 8; i++) {
            const byte = i < length ? bytes[start + i] : 0;
            fraction += byte * scale;
            scale /= 256;
        }
        return sign * fraction * Math.pow(16, exponent);
    }

    function parse(bytes) {
        if (!detect(bytes)) throw new StatError('The file is not a SAS transport file.', 'invalid');
        const v8 = text(bytes, 0, 28).startsWith('HEADER RECORD*******LIBV8');
        const r = new ByteReader(bytes, false);
        const notes = [];
        const created = text(bytes, 3 * REC + 64, 3 * REC + 80);
        const os = text(bytes, 3 * REC + 32, 3 * REC + 40);
        const modified = text(bytes, 4 * REC, 4 * REC + 16);
        let pos = 5 * REC;
        let datasetName = '';
        let label = '';
        let nvar = 0;
        let cursor = pos;
        for (let i = 0; i < 12 && cursor + REC <= bytes.length; i++, cursor += REC) {
            const line = text(bytes, cursor, cursor + REC);
            if (line.startsWith('HEADER RECORD*******NAMESTR')) {
                nvar = parseInt(text(bytes, cursor + 54, cursor + 58), 10);
                cursor += REC;
                break;
            }
            if (line.startsWith('SAS     ') && !datasetName && i >= 2) {
                datasetName = text(bytes, cursor + 8, cursor + 16);
                const next = cursor + REC;
                label = text(bytes, next + 32, next + 72);
            }
        }
        if (!Number.isInteger(nvar) || nvar < 0 || nvar > LIMITS.maxVars * 4) throw new StatError('The transport file has no valid variable table.', 'invalid');
        const vars = [];
        for (let i = 0; i < nvar; i++) {
            const at = cursor + i * NAMESTR;
            if (at + NAMESTR > bytes.length) throw new StatError('The file ends inside the variable table.', 'truncated');
            const ntype = r.i16(at);
            const length = r.i16(at + 4);
            if (length < 1 || length > 32767) throw new StatError('A variable length is not valid.', 'invalid');
            vars.push({
                name: text(bytes, at + 8, at + 16), label: text(bytes, at + 16, at + 56), type: ntype === 1 ? 'numeric' : 'string(' + length + ')',
                format: text(bytes, at + 56, at + 64) + (r.i16(at + 64) ? r.i16(at + 64) : '') + (r.i16(at + 66) ? '.' + r.i16(at + 66) : ''),
                length, numeric: ntype === 1, position: r.i32(at + 84),
            });
        }
        const afterNames = cursor + nvar * NAMESTR;
        let obsStart = Math.ceil(afterNames / REC) * REC;
        while (obsStart + REC <= bytes.length && !text(bytes, obsStart, obsStart + REC).startsWith('HEADER RECORD*******OBS')) {
            const line = text(bytes, obsStart, obsStart + 16);
            if (!line.startsWith('HEADER RECORD') && !/^(LABEL|SAS)/.test(line)) break;
            obsStart += REC;
        }
        if (v8) notes.push('Long variable names and labels (version 8 label records) are not read.');
        const rows = [];
        let total = null;
        const rowLen = vars.reduce((s, v) => s + v.length, 0);
        if (obsStart + REC <= bytes.length && text(bytes, obsStart, obsStart + 22).startsWith('HEADER RECORD*******OBS') && rowLen > 0) {
            const dataStart = obsStart + REC;
            total = Math.floor((bytes.length - dataStart) / rowLen);
            while (total > 0 && isBlank(bytes, dataStart + (total - 1) * rowLen, rowLen)) total--;
            for (let row = 0; row < Math.min(total, LIMITS.maxRows); row++) {
                const base = dataStart + row * rowLen;
                rows.push(vars.slice(0, LIMITS.maxVars).map((v) => (v.numeric ? ibmToNumber(bytes, base + v.position, v.length) : text(bytes, base + v.position, base + v.position + v.length))));
            }
            notes.push('The row count is derived from the file size.');
        } else notes.push('The file has no observation records.');
        if (total !== null && total > rows.length) notes.push('Only the first ' + rows.length + ' of ' + total + ' rows are read.');
        if (vars.length > LIMITS.maxVars) notes.push('Only the first ' + LIMITS.maxVars + ' of ' + vars.length + ' variables are shown.');
        return {
            format: 'SAS', title: 'SAS transport file',
            meta: [['Transport version', v8 ? '8' : '5'], ['Data set name', datasetName], ['Data set label', label], ['Operating system', os], ['Created', created], ['Modified', modified], ['Variables', String(nvar)], ['Rows', total === null ? 'not found' : String(total)]],
            notes,
            tables: [{ name: datasetName || 'data', variables: vars.slice(0, LIMITS.maxVars).map((v) => ({ name: v.name, label: v.label, type: v.type, format: v.format })), rows, totalRows: total }],
        };
    }

    function isBlank(bytes, start, length) {
        for (let i = 0; i < length; i++) if (bytes[start + i] !== 0x20) return false;
        return true;
    }

    return { detect, parse, ibmToNumber };
});
