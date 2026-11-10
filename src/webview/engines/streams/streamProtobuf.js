/* Protocol Buffers wire-format reader without a schema. A .pb file does not name its fields, so the reader shows what the
 * wire format itself says: field numbers, wire types and values. A length-delimited field is shown as text when it is
 * printable UTF-8, as a nested message when it parses cleanly as one, and as bytes otherwise; these are guesses and are
 * labelled as such. Limits: depth 6, 20,000 fields, 64 MiB read. No DOM. Loaded as a classic script (window.UVStreamProtobuf)
 * and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('../misc/miscBytes.js'));
    else root.UVStreamProtobuf = factory(root.UVMiscBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    const MAX_DEPTH = 6;
    const MAX_FIELDS = 20000;
    const MAX_READ = 64 * 1048576;
    const WIRE = { 0: 'varint', 1: 'fixed64', 2: 'length-delimited', 5: 'fixed32' };

    /** Varint at `at`: { value (BigInt), next }, or null when truncated or longer than 10 bytes. */
    function varint(bytes, at) {
        let value = 0n;
        for (let i = 0; i < 10; i++) {
            if (at + i >= bytes.length) return null;
            const b = bytes[at + i];
            value |= BigInt(b & 0x7f) << BigInt(7 * i);
            if (!(b & 0x80)) return { value, next: at + i + 1 };
        }
        return null;
    }

    /** Reads the fields of one message in [start, end). Returns the fields, or null when the bytes are not a well-formed message. */
    function readFields(bytes, start, end) {
        const fields = [];
        let at = start;
        while (at < end) {
            const tag = varint(bytes, at);
            if (!tag || tag.next > end) return null;
            const number = tag.value >> 3n;
            const wire = Number(tag.value & 7n);
            if (number < 1n || number > 536870911n || !(wire in WIRE)) return null;
            at = tag.next;
            const field = { number: Number(number), wire, start: at };
            if (wire === 0) {
                const v = varint(bytes, at);
                if (!v || v.next > end) return null;
                field.value = v.value; at = v.next;
            } else if (wire === 1) {
                if (at + 8 > end) return null;
                field.end = at + 8; at += 8;
            } else if (wire === 5) {
                if (at + 4 > end) return null;
                field.end = at + 4; at += 4;
            } else {
                const len = varint(bytes, at);
                if (!len || len.value > BigInt(end)) return null;
                const from = len.next;
                const to = from + Number(len.value);
                if (to > end) return null;
                field.start = from; field.end = to; at = to;
            }
            fields.push(field);
            if (fields.length > MAX_FIELDS) return fields;
        }
        return fields;
    }

    function printableText(bytes, start, end) {
        if (end <= start) return null;
        let text;
        try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(start, Math.min(end, start + 2000))); } catch { return null; }
        if (end - start > 2000 && text.length === 0) return null;
        for (let i = 0; i < text.length; i++) {
            const c = text.charCodeAt(i);
            if ((c < 32 && c !== 9 && c !== 10 && c !== 13) || c === 127) return null;
        }
        return text;
    }

    function parseProtobuf(bytes) {
        const m = B.model('Protocol Buffers message');
        if (!bytes.length) throw new Error('The file is empty.');
        const data = bytes.length > MAX_READ ? bytes.subarray(0, MAX_READ) : bytes;
        const dv = B.view(data);
        const rows = [];
        let capped = false;

        function emit(start, end, path, depth) {
            const fields = readFields(data, start, end);
            if (!fields) return false;
            const counts = new Map();
            const totals = new Map();
            for (const f of fields) totals.set(f.number, (totals.get(f.number) || 0) + 1);
            for (const f of fields) {
                if (rows.length >= MAX_FIELDS) { capped = true; return true; }
                const n = (counts.get(f.number) || 0) + 1;
                counts.set(f.number, n);
                const here = path + f.number + (totals.get(f.number) > 1 ? '#' + n : '');
                const wire = WIRE[f.wire];
                if (f.wire === 0) {
                    const u = f.value;
                    const zig = u & 1n ? -((u + 1n) >> 1n) : u >> 1n;
                    const signed = u >= 1n << 63n ? u - (1n << 64n) : u;
                    rows.push([here, wire, String(u) + (signed !== u || zig !== u ? ' (as signed ' + signed + ', zigzag ' + zig + ')' : '')]);
                } else if (f.wire === 5) {
                    rows.push([here, wire, 'uint32 ' + dv.getUint32(f.start, true) + ', int32 ' + dv.getInt32(f.start, true) + ', float ' + dv.getFloat32(f.start, true)]);
                } else if (f.wire === 1) {
                    rows.push([here, wire, 'uint64 ' + dv.getBigUint64(f.start, true) + ', int64 ' + dv.getBigInt64(f.start, true) + ', double ' + dv.getFloat64(f.start, true)]);
                } else {
                    const length = f.end - f.start;
                    const text = printableText(data, f.start, f.end);
                    if (text !== null) rows.push([here, wire + ', text guess', length + ' bytes: ' + B.clean(text, 200)]);
                    else if (length === 0) rows.push([here, wire, 'empty']);
                    else if (depth < MAX_DEPTH) {
                        const mark = rows.length;
                        rows.push([here, wire + ', nested message guess', length + ' bytes']);
                        if (!emit(f.start, f.end, here + '.', depth + 1)) {
                            rows.length = mark;
                            rows.push([here, wire + ', bytes', length + ' bytes: ' + B.hex(data, f.start, Math.min(f.end, f.start + 16), ' ') + (length > 16 ? ' ...' : '')]);
                        }
                    } else rows.push([here, wire + ', bytes', length + ' bytes: ' + B.hex(data, f.start, Math.min(f.end, f.start + 16), ' ') + (length > 16 ? ' ...' : '')]);
                }
            }
            return true;
        }

        if (!emit(0, data.length, '', 0)) throw new Error('The bytes do not form a valid Protocol Buffers message: a field tag, length or value does not fit the wire format.');
        m.rows.push(['Size', B.formatBytes(bytes.length)], ['Fields shown', String(rows.length)]);
        B.addTable(m, 'Fields', ['Field', 'Wire type', 'Value'], rows, rows.length);
        if (capped) m.notes.push('The list was cut at ' + MAX_FIELDS + ' fields.');
        if (bytes.length > MAX_READ) m.notes.push('Only the first 64 MiB was read.');
        m.notes.push('There is no schema, so field names and types are not known. Text and nested messages are guesses from the bytes; a field marked "bytes" may also be a packed list of numbers. Field paths join nested field numbers with dots, and #n marks a repeated field.');
        return m;
    }

    return { parseProtobuf, readFields, varint };
});
