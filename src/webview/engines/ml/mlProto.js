/* A minimal protocol buffers reader (wire format only, no schema). It splits a message into its fields so the ONNX and
 * Core ML readers can pick out what they need. Groups are refused, field and nesting counts are budgeted, and every
 * read is bounds-checked. Classic script (window.UVMlProto) and CommonJS. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./mlBytes.js'));
    else root.UVMlProto = factory(root.UVMlBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    /** A shared budget of fields that may still be read, so a hostile file cannot make the walk run for long. */
    function createBudget(fields) {
        return { fields: fields === undefined ? B.LIMITS.protoFields : fields };
    }

    function readVarint(c) {
        let low = 0;
        let mul = 1;
        for (let i = 0; i < 10; i++) {
            const b = c.u8();
            if (i < 7) {
                low += (b & 0x7f) * mul;
                mul *= 128;
                if (!(b & 0x80)) return low;
            } else {
                // beyond 49 bits: finish with BigInt and read the result as a signed 64-bit value (approximate past 2^53)
                let big = BigInt(low);
                let shift = 49n;
                let cur = b;
                for (let j = i; ; j++) {
                    big += BigInt(cur & 0x7f) << shift;
                    if (!(cur & 0x80)) break;
                    if (j >= 9) throw new B.MlParseError('A number in the protobuf data is too long.');
                    shift += 7n;
                    cur = c.u8();
                }
                return Number(BigInt.asIntN(64, big));
            }
        }
        throw new B.MlParseError('A number in the protobuf data is too long.');
    }

    /**
     * Splits bytes[start, end) into fields. Each field is { num, wire, value, start, end }:
     * wire 0 has a numeric value; wire 2 has the payload range [start, end); wire 1 and 5 have the fixed-size range.
     */
    function readFields(bytes, start, end, budget) {
        const c = new B.Cursor(bytes, start, end);
        const fields = [];
        while (c.remaining() > 0) {
            if (--budget.fields < 0) throw new B.MlParseError('The protobuf data has too many fields to read safely.');
            const key = readVarint(c);
            const num = Math.floor(key / 8);
            const wire = key % 8;
            if (num < 1) throw new B.MlParseError('The protobuf data has an invalid field number.');
            if (wire === 0) {
                fields.push({ num, wire, value: readVarint(c), start: 0, end: 0 });
            } else if (wire === 1) {
                const s = c.pos;
                c.skip(8);
                fields.push({ num, wire, value: 0, start: s, end: c.pos });
            } else if (wire === 5) {
                const s = c.pos;
                c.skip(4);
                fields.push({ num, wire, value: 0, start: s, end: c.pos });
            } else if (wire === 2) {
                const len = readVarint(c);
                if (len < 0 || len > c.remaining()) throw new B.MlParseError('A protobuf field is longer than the data that remains.');
                const s = c.pos;
                c.skip(len);
                fields.push({ num, wire, value: len, start: s, end: c.pos });
            } else {
                throw new B.MlParseError('The protobuf data uses a wire type that is not supported.');
            }
        }
        return fields;
    }

    function allOf(fields, num) {
        return fields.filter((f) => f.num === num);
    }

    function firstOf(fields, num) {
        return fields.find((f) => f.num === num) || null;
    }

    function textOf(bytes, field, max) {
        return field && field.wire === 2 ? B.clean(B.utf8(bytes, field.start, field.end), max || 300) : '';
    }

    function intOf(fields, num, fallback) {
        const f = firstOf(fields, num);
        return f && f.wire === 0 ? f.value : fallback;
    }

    /** Repeated integers that may arrive packed (one length-delimited field) or unpacked (many varint fields). */
    function intsOf(bytes, fields, num, budget) {
        const out = [];
        for (const f of allOf(fields, num)) {
            if (f.wire === 0) out.push(f.value);
            else if (f.wire === 2) {
                const c = new B.Cursor(bytes, f.start, f.end);
                while (c.remaining() > 0) {
                    if (--budget.fields < 0) throw new B.MlParseError('The protobuf data has too many values to read safely.');
                    out.push(readVarint(c));
                }
            }
            if (out.length > 4096) break;
        }
        return out;
    }

    return { createBudget, readVarint, readFields, allOf, firstOf, textOf, intOf, intsOf };
});
