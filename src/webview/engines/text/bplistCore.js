/* global Buffer */
/* Binary property list (bplist00) reader. Parses the trailer, offset table and every object type (null, bool, int, real, date, data,
 * ASCII and UTF-16 strings, UID, array, set, dict) and writes the same document as an XML property list, so the text viewer's tree and
 * highlighting show it. Hostile input is bounded: every offset and length is checked against the file, nesting is limited, a reference
 * loop is refused, and the number of nodes and the size of the output are capped (a shared sub-tree cannot be expanded without limit).
 * Loaded as a classic script (window.UVBplist) and in Node tests via module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVBplist = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAGIC = 'bplist00';
    const MAX_BYTES = 64 * 1048576;
    const MAX_OBJECTS = 4000000;
    const MAX_DEPTH = 200;
    const MAX_NODES = 400000;
    const MAX_OUTPUT = 24 * 1048576;
    const MAX_DATA_SHOWN = 4096;
    /** Seconds between 1970-01-01 and 2001-01-01, the epoch of property list dates. */
    const EPOCH_2001 = 978307200;

    class BplistError extends Error {}
    const fail = (why) => new BplistError('This binary property list is damaged: ' + why);

    /** True when the bytes start with the bplist00 signature. */
    function isBplist(bytes) {
        if (!bytes || bytes.length < MAGIC.length + 32) return false;
        for (let i = 0; i < MAGIC.length; i++) if (bytes[i] !== MAGIC.charCodeAt(i)) return false;
        return true;
    }

    function uintAt(bytes, offset, size) {
        if (offset < 0 || offset + size > bytes.length) throw fail('a value lies outside the file.');
        let n = 0;
        for (let i = 0; i < size; i++) n = n * 256 + bytes[offset + i];
        return n;
    }

    /**
     * Parses the file into a tree: { type, value | items | pairs }.
     * @returns {{ root: object, objects: number }}
     */
    function parse(bytes) {
        if (!isBplist(bytes)) throw fail('the signature is missing.');
        if (bytes.length > MAX_BYTES) throw new BplistError('This binary property list is larger than ' + (MAX_BYTES / 1048576) + ' MB, so it is not opened here.');
        const trailer = bytes.length - 32;
        const offsetSize = bytes[trailer + 6];
        const refSize = bytes[trailer + 7];
        const count = uintAt(bytes, trailer + 8, 8);
        const top = uintAt(bytes, trailer + 16, 8);
        const tableAt = uintAt(bytes, trailer + 24, 8);
        if (offsetSize < 1 || offsetSize > 8 || refSize < 1 || refSize > 8) throw fail('the sizes in the trailer are not valid.');
        if (count < 1 || count > MAX_OBJECTS) throw fail('the object count is not valid.');
        if (top >= count) throw fail('the top object does not exist.');
        if (tableAt < 9 || tableAt + count * offsetSize > trailer) throw fail('the offset table lies outside the file.');

        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const offsetOf = (ref) => {
            if (ref >= count) throw fail('an object reference points past the last object.');
            const at = uintAt(bytes, tableAt + ref * offsetSize, offsetSize);
            if (at < 8 || at >= tableAt) throw fail('an object offset is outside the data area.');
            return at;
        };
        let nodes = 0;
        const active = new Set();

        /** Reads the length of a collection, string or data item: the low nibble, or a following integer when it is 0xF. */
        function lengthAt(at, nibble) {
            if (nibble !== 0xf) return { length: nibble, start: at + 1 };
            const marker = bytes[at + 1];
            if (marker === undefined || (marker & 0xf0) !== 0x10) throw fail('a length is not an integer.');
            const size = 1 << (marker & 0x0f);
            if (size > 8) throw fail('a length is too large.');
            return { length: uintAt(bytes, at + 2, size), start: at + 2 + size };
        }

        function readObject(ref, depth) {
            if (depth > MAX_DEPTH) throw fail('it is nested too deeply.');
            if (++nodes > MAX_NODES) throw new BplistError('This binary property list has more than ' + MAX_NODES.toLocaleString('en-US') + ' entries, so it is not opened here.');
            const at = offsetOf(ref);
            const marker = bytes[at];
            const kind = marker >> 4;
            const nibble = marker & 0x0f;
            switch (kind) {
                case 0x0:
                    if (marker === 0x00) return { type: 'null' };
                    if (marker === 0x08) return { type: 'bool', value: false };
                    if (marker === 0x09) return { type: 'bool', value: true };
                    if (marker === 0x0f) return { type: 'null' };
                    throw fail('an object has an unknown type.');
                case 0x1: {
                    const size = 1 << nibble;
                    if (size > 16) throw fail('an integer is too large.');
                    if (at + 1 + size > bytes.length) throw fail('an integer lies outside the file.');
                    if (size === 8) return { type: 'int', value: view.getBigInt64(at + 1, false).toString() };
                    if (size === 16) return { type: 'int', value: ((BigInt(view.getBigUint64(at + 1, false)) << 64n) | view.getBigUint64(at + 9, false)).toString() };
                    return { type: 'int', value: String(uintAt(bytes, at + 1, size)) };
                }
                case 0x2: {
                    const size = 1 << nibble;
                    if (at + 1 + size > bytes.length) throw fail('a number lies outside the file.');
                    if (size === 4) return { type: 'real', value: view.getFloat32(at + 1, false) };
                    if (size === 8) return { type: 'real', value: view.getFloat64(at + 1, false) };
                    throw fail('a number has an unsupported size.');
                }
                case 0x3:
                    if (marker !== 0x33 || at + 9 > bytes.length) throw fail('a date is not valid.');
                    return { type: 'date', value: view.getFloat64(at + 1, false) };
                case 0x4: {
                    const { length, start } = lengthAt(at, nibble);
                    if (start + length > tableAt) throw fail('binary data runs past the data area.');
                    return { type: 'data', value: bytes.subarray(start, start + length) };
                }
                case 0x5: {
                    const { length, start } = lengthAt(at, nibble);
                    if (start + length > tableAt) throw fail('a string runs past the data area.');
                    let text = '';
                    for (let i = 0; i < length; i++) text += String.fromCharCode(bytes[start + i]);
                    return { type: 'string', value: text };
                }
                case 0x6: {
                    const { length, start } = lengthAt(at, nibble);
                    if (start + length * 2 > tableAt) throw fail('a string runs past the data area.');
                    let text = '';
                    for (let i = 0; i < length; i++) text += String.fromCharCode((bytes[start + i * 2] << 8) | bytes[start + i * 2 + 1]);
                    return { type: 'string', value: text };
                }
                case 0x8: {
                    const size = nibble + 1;
                    if (size > 8 || at + 1 + size > bytes.length) throw fail('a UID is not valid.');
                    return { type: 'uid', value: String(uintAt(bytes, at + 1, size)) };
                }
                case 0xa:
                case 0xc: {
                    const { length, start } = lengthAt(at, nibble);
                    if (length > count || start + length * refSize > tableAt) throw fail('a list is longer than the file.');
                    if (active.has(ref)) throw fail('it contains a reference loop.');
                    active.add(ref);
                    const items = [];
                    for (let i = 0; i < length; i++) items.push(readObject(uintAt(bytes, start + i * refSize, refSize), depth + 1));
                    active.delete(ref);
                    return { type: kind === 0xa ? 'array' : 'set', items };
                }
                case 0xd: {
                    const { length, start } = lengthAt(at, nibble);
                    if (length > count || start + length * refSize * 2 > tableAt) throw fail('a dictionary is longer than the file.');
                    if (active.has(ref)) throw fail('it contains a reference loop.');
                    active.add(ref);
                    const pairs = [];
                    for (let i = 0; i < length; i++) {
                        const key = readObject(uintAt(bytes, start + i * refSize, refSize), depth + 1);
                        const value = readObject(uintAt(bytes, start + (length + i) * refSize, refSize), depth + 1);
                        pairs.push([key, value]);
                    }
                    active.delete(ref);
                    return { type: 'dict', pairs };
                }
                default:
                    throw fail('an object has an unknown type.');
            }
        }
        return { root: readObject(top, 0), objects: count };
    }

    const escapeXml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, (c) => '&#' + c.charCodeAt(0) + ';');

    function base64(bytes) {
        let binary = '';
        for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
        return typeof btoa === 'function' ? btoa(binary) : Buffer.from(binary, 'binary').toString('base64');
    }

    /** Writes the parsed tree as an XML property list. */
    function toXml(tree) {
        const out = ['<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n'];
        let size = 0;
        const push = (s) => {
            size += s.length;
            if (size > MAX_OUTPUT) throw new BplistError('This binary property list is too large to show as text.');
            out.push(s);
        };
        const write = (node, indent) => {
            const pad = '\t'.repeat(indent);
            switch (node.type) {
                case 'null': push(pad + '<string></string>\n'); break;
                case 'bool': push(pad + (node.value ? '<true/>' : '<false/>') + '\n'); break;
                case 'int': push(pad + '<integer>' + node.value + '</integer>\n'); break;
                case 'uid': push(pad + '<dict>\n' + pad + '\t<key>CF$UID</key>\n' + pad + '\t<integer>' + node.value + '</integer>\n' + pad + '</dict>\n'); break;
                case 'real': push(pad + '<real>' + (Number.isFinite(node.value) ? String(node.value) : 'nan') + '</real>\n'); break;
                case 'date': {
                    const ms = (node.value + EPOCH_2001) * 1000;
                    const iso = Number.isFinite(ms) && Math.abs(ms) < 8.64e15 ? new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z') : '1970-01-01T00:00:00Z';
                    push(pad + '<date>' + iso + '</date>\n');
                    break;
                }
                case 'data': {
                    const shown = node.value.subarray(0, MAX_DATA_SHOWN);
                    push(pad + '<data>' + base64(shown) + '</data>\n');
                    if (node.value.length > shown.length) push(pad + '<!-- ' + node.value.length.toLocaleString('en-US') + ' bytes, the first ' + MAX_DATA_SHOWN.toLocaleString('en-US') + ' are shown -->\n');
                    break;
                }
                case 'string': push(pad + '<string>' + escapeXml(node.value) + '</string>\n'); break;
                case 'array':
                case 'set':
                    if (!node.items.length) { push(pad + '<array/>\n'); break; }
                    push(pad + '<array>\n');
                    node.items.forEach((item) => write(item, indent + 1));
                    push(pad + '</array>\n');
                    break;
                case 'dict':
                    if (!node.pairs.length) { push(pad + '<dict/>\n'); break; }
                    push(pad + '<dict>\n');
                    node.pairs.forEach(([key, value]) => {
                        push(pad + '\t<key>' + escapeXml(key.type === 'string' ? key.value : String(key.value === undefined ? key.type : key.value)) + '</key>\n');
                        write(value, indent + 1);
                    });
                    push(pad + '</dict>\n');
                    break;
                default: break;
            }
        };
        write(tree.root, 0);
        push('</plist>\n');
        return out.join('');
    }

    /** Bytes of a binary property list as XML property list text. Throws a BplistError with a plain sentence. */
    function toXmlText(bytes) {
        return toXml(parse(bytes));
    }

    return { isBplist, parse, toXml, toXmlText, BplistError, MAX_DEPTH, MAX_NODES };
});
