/* ASN.1 DER/BER reader for the certificates and keys viewer. The input is hostile: every read is bounds-checked and the
 * parser stops at a depth cap, a node cap and a size cap. Definite lengths and the BER indefinite form (needed by some
 * PKCS#12 files) are read; nothing is ever evaluated. Primitive content is never parsed here: callers ask for the
 * decoder they need (oid, integer, time, string).
 * Loaded as a classic script (window.UVKeysAsn1) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVKeysAsn1 = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const LIMITS = { maxBytes: 16 * 1024 * 1024, maxDepth: 24, maxNodes: 60000 };

    class Asn1Error extends Error {
        constructor(message) {
            super(message);
            this.name = 'Asn1Error';
        }
    }

    /**
     * Reads one element at `pos`. Returns { node, next }. `state.nodes` counts every element read for the node cap.
     * node: { cls, constructed, tag, start, end, headerLength, indefinite, children, data }; for a constructed element `children`
     * lists its elements, for a primitive one it is null. `start`..`end` is the content, `data` the whole buffer.
     */
    function readElement(data, pos, limit, depth, state) {
        if (depth > state.maxDepth) throw new Asn1Error('The structure is nested too deeply.');
        if (++state.nodes > state.maxNodes) throw new Asn1Error('The structure has too many elements.');
        if (pos >= limit) throw new Asn1Error('The data ends in the middle of an element.');
        const first = data[pos];
        let p = pos + 1;
        const cls = first >> 6;
        const constructed = (first & 0x20) !== 0;
        let tag = first & 0x1f;
        if (tag === 0x1f) {
            tag = 0;
            let count = 0;
            for (;;) {
                if (p >= limit || ++count > 4) throw new Asn1Error('A tag number is damaged.');
                const b = data[p++];
                tag = tag * 128 + (b & 0x7f);
                if ((b & 0x80) === 0) break;
            }
        }
        if (p >= limit) throw new Asn1Error('The data ends in the middle of an element.');
        const lenByte = data[p++];
        let length = 0;
        let indefinite = false;
        if (lenByte === 0x80) {
            if (!constructed) throw new Asn1Error('An indefinite length is only valid on a constructed element.');
            indefinite = true;
        } else if (lenByte & 0x80) {
            const n = lenByte & 0x7f;
            if (n > 4 || p + n > limit) throw new Asn1Error('A length is damaged.');
            for (let i = 0; i < n; i++) length = length * 256 + data[p++];
        } else {
            length = lenByte;
        }
        const headerLength = p - pos;
        const node = { cls, constructed, tag, start: p, end: p, headerLength, indefinite, children: null, data };
        if (!indefinite) {
            if (length > limit - p) throw new Asn1Error('An element is longer than the data that holds it.');
            node.end = p + length;
        }
        if (!constructed) return { node, next: node.end };
        const children = [];
        let cursor = p;
        const stop = indefinite ? limit : node.end;
        for (;;) {
            if (indefinite) {
                if (cursor + 2 > stop) throw new Asn1Error('An indefinite element is not closed.');
                if (data[cursor] === 0 && data[cursor + 1] === 0) {
                    node.end = cursor;
                    cursor += 2;
                    break;
                }
            } else if (cursor >= stop) {
                break;
            }
            const child = readElement(data, cursor, stop, depth + 1, state);
            children.push(child.node);
            cursor = child.next;
        }
        node.children = children;
        return { node, next: indefinite ? cursor : node.end };
    }

    /** Parses the first element of `bytes`. Returns { node, length } where length is how many bytes it used. Throws Asn1Error. */
    function parse(bytes, options) {
        if (!(bytes instanceof Uint8Array)) throw new Asn1Error('No data to read.');
        const opts = Object.assign({}, LIMITS, options || {});
        if (bytes.length === 0) throw new Asn1Error('The data is empty.');
        if (bytes.length > opts.maxBytes) throw new Asn1Error('The data is too large to read.');
        const state = { nodes: 0, maxDepth: opts.maxDepth, maxNodes: opts.maxNodes };
        const { node, next } = readElement(bytes, 0, bytes.length, 0, state);
        return { node, length: next, nodes: state.nodes };
    }

    const content = (node) => node.data.subarray(node.start, node.end);

    /** The bytes of a (possibly constructed, segmented) OCTET STRING. */
    function octets(node) {
        if (!node.constructed) return content(node);
        const parts = (node.children || []).map(octets);
        const total = parts.reduce((n, part) => n + part.length, 0);
        const out = new Uint8Array(total);
        let at = 0;
        parts.forEach((part) => { out.set(part, at); at += part.length; });
        return out;
    }

    /** The whole encoded element, header included. */
    const raw = (node) => node.data.subarray(node.start - node.headerLength, node.indefinite ? node.end + 2 : node.end);

    const isUniversal = (node, tag) => node.cls === 0 && node.tag === tag;
    const isSequence = (node) => node.cls === 0 && node.tag === 16 && node.constructed;
    const isSet = (node) => node.cls === 0 && node.tag === 17 && node.constructed;
    const isContext = (node, tag) => node.cls === 2 && node.tag === tag;

    /** Dotted OID text, or throws. */
    function oid(node) {
        if (!isUniversal(node, 6) || node.constructed) throw new Asn1Error('An object identifier was expected.');
        const b = content(node);
        if (b.length === 0 || b.length > 64) throw new Asn1Error('An object identifier is damaged.');
        const arcs = [];
        let value = 0;
        let size = 0;
        for (let i = 0; i < b.length; i++) {
            value = value * 128 + (b[i] & 0x7f);
            if (++size > 7) throw new Asn1Error('An object identifier arc is too large.');
            if ((b[i] & 0x80) === 0) {
                if (arcs.length === 0) {
                    const first = value < 80 ? Math.floor(value / 40) : 2;
                    arcs.push(first, value - first * 40);
                } else {
                    arcs.push(value);
                }
                value = 0;
                size = 0;
            }
        }
        if (size !== 0) throw new Asn1Error('An object identifier is cut short.');
        return arcs.join('.');
    }

    /** Unsigned INTEGER content with the sign padding removed. Negative numbers are returned as their two's complement bytes. */
    function integerBytes(node) {
        if (!isUniversal(node, 2) || node.constructed) throw new Asn1Error('An integer was expected.');
        const b = content(node);
        if (b.length === 0) throw new Asn1Error('An integer is empty.');
        let i = 0;
        while (i < b.length - 1 && b[i] === 0) i++;
        return b.subarray(i);
    }

    function bitLength(bytes) {
        let i = 0;
        while (i < bytes.length && bytes[i] === 0) i++;
        if (i === bytes.length) return 0;
        return (bytes.length - i) * 8 - (Math.clz32(bytes[i]) - 24);
    }

    /** A small INTEGER as a number (up to 2^48), or throws. */
    function integerNumber(node) {
        const b = integerBytes(node);
        if (b.length > 6) throw new Asn1Error('An integer is too large.');
        let v = 0;
        for (let i = 0; i < b.length; i++) v = v * 256 + b[i];
        return v;
    }

    const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
    function hex(bytes, separator, max) {
        const cap = max || 4096;
        const parts = [];
        for (let i = 0; i < bytes.length && i < cap; i++) parts.push(HEX[bytes[i]]);
        const text = parts.join(separator === undefined ? '' : separator);
        return bytes.length > cap ? text + '...' : text;
    }

    /** BIT STRING content: { unused, bytes }. */
    function bitString(node) {
        if (!isUniversal(node, 3) || node.constructed) throw new Asn1Error('A bit string was expected.');
        const b = content(node);
        if (b.length === 0 || b[0] > 7) throw new Asn1Error('A bit string is damaged.');
        return { unused: b[0], bytes: b.subarray(1) };
    }

    const MAX_STRING = 2048;

    /** Text of any ASN.1 string type, capped. Returns null for a non-string element. */
    function string(node) {
        if (node.cls !== 0 || node.constructed) return null;
        const b = content(node).subarray(0, MAX_STRING * 4);
        let text;
        switch (node.tag) {
            case 12: // UTF8String
                text = new TextDecoder('utf-8').decode(b);
                break;
            case 19: case 22: case 20: case 26: case 18: case 25: case 27: // Printable, IA5, T61, Visible, Numeric, Graphic, General
                text = Array.from(b, (c) => String.fromCharCode(c)).join('');
                break;
            case 30: { // BMPString (UTF-16 big endian)
                const chars = [];
                for (let i = 0; i + 1 < b.length; i += 2) chars.push(String.fromCharCode((b[i] << 8) | b[i + 1]));
                text = chars.join('');
                break;
            }
            case 28: { // UniversalString (UTF-32 big endian)
                const chars = [];
                for (let i = 0; i + 3 < b.length; i += 4) {
                    const cp = ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
                    chars.push(cp <= 0x10ffff ? String.fromCodePoint(cp) : '�');
                }
                text = chars.join('');
                break;
            }
            default:
                return null;
        }
        // eslint-disable-next-line no-control-regex
        return text.replace(/[\u0000-\u001f\u007f-\u009f]/g, '�').slice(0, MAX_STRING);
    }

    /** UTCTime or GeneralizedTime as an ISO string (UTC), or null when it is not a valid time. */
    function time(node) {
        if (node.cls !== 0 || node.constructed || (node.tag !== 23 && node.tag !== 24)) return null;
        const s = Array.from(content(node).subarray(0, 40), (c) => String.fromCharCode(c)).join('');
        const m = node.tag === 23 ? /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(Z|[+-]\d{4})$/.exec(s) : /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(?:\.\d+)?(Z|[+-]\d{4})$/.exec(s);
        if (!m) return null;
        let year = Number(m[1]);
        if (node.tag === 23) year += year >= 50 ? 1900 : 2000;
        const date = new Date(Date.UTC(year, Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] || 0)));
        if (Number.isNaN(date.getTime()) || date.getUTCMonth() !== Number(m[2]) - 1) return null;
        if (m[7] !== 'Z') {
            const sign = m[7][0] === '-' ? -1 : 1;
            date.setTime(date.getTime() - sign * (Number(m[7].slice(1, 3)) * 60 + Number(m[7].slice(3, 5))) * 60000);
        }
        return date.toISOString();
    }

    return {
        LIMITS, Asn1Error, parse, content, octets, raw, isSequence, isSet, isContext, isUniversal,
        oid, integerBytes, integerNumber, bitLength, bitString, string, time, hex,
    };
});
