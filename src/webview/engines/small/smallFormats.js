/* Parsers for small compiler and font artefacts: bare Compact Font Format (cff), Swift module (swiftmodule), Swift
 * documentation (swiftdoc), Swift dependency record (swiftdeps) and a generic inspector for rsc and zi.
 * Each parser takes the file bytes and returns the small-format viewer model { title, rows, tables, notes } (see miscBytes.js).
 * Header and structure only; every result says what is not decoded. Every file is hostile input: reads are range checked
 * (a RangeError means a truncated file), loops and nesting are capped, nothing is run or fetched.
 * No DOM. Loaded as a classic script (window.UVSmallFormats) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('../misc/miscBytes.js'));
    else root.UVSmallFormats = factory(root.UVMiscBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    const MAX_DICT_TOKENS = 4096;
    const MAX_NAMES = 1000;
    const MAX_BLOCKS = 4096;
    const MAX_RECORDS = 200000;
    const MAX_DEPTH = 8;
    const MAX_ABBREVS = 4096;
    const MAX_OPS = 512;
    const MAX_STRINGS = 200;
    const MAX_KEYS = 200;
    const MAX_TEXT_LINES = 2000000;

    const fail = (message) => { throw new Error(message); };
    const need = (bytes, n) => { if (bytes.length < n) throw new RangeError('truncated'); };

    // ---- Compact Font Format (Adobe Technical Note 5176) -----------------------------------------------------------

    /** Reads an INDEX at `at`: { count, offsets (absolute), end }. */
    function cffIndex(bytes, at) {
        need(bytes, at + 2);
        const count = (bytes[at] << 8) | bytes[at + 1];
        if (count === 0) return { count: 0, offsets: [], end: at + 2 };
        need(bytes, at + 3);
        const size = bytes[at + 2];
        if (size < 1 || size > 4) fail('An INDEX uses an offset size of ' + size + '; CFF allows 1 to 4.');
        const table = at + 3;
        need(bytes, table + (count + 1) * size);
        const base = table + (count + 1) * size - 1;
        const offsets = [];
        let last = 0;
        for (let i = 0; i <= count; i++) {
            let v = 0;
            for (let k = 0; k < size; k++) v = v * 256 + bytes[table + i * size + k];
            if (v < 1 || v < last) fail('An INDEX has offsets that are not in order.');
            last = v;
            offsets.push(base + v);
        }
        need(bytes, offsets[count]);
        return { count, offsets, end: offsets[count] };
    }

    const cffEntry = (bytes, index, i) => bytes.subarray(index.offsets[i], index.offsets[i + 1]);

    /** Operators and their operands of a DICT: Map of operator code (b0 or 1200 + b1) to operand list. */
    function cffDict(data) {
        const out = new Map();
        let stack = [];
        let tokens = 0;
        for (let i = 0; i < data.length;) {
            if (++tokens > MAX_DICT_TOKENS) fail('A font dictionary has more than ' + MAX_DICT_TOKENS + ' items.');
            const b0 = data[i];
            if (b0 <= 21) {
                let op = b0; i++;
                if (b0 === 12) { if (i >= data.length) throw new RangeError('truncated'); op = 1200 + data[i]; i++; }
                out.set(op, stack); stack = [];
            } else if (b0 === 28) { need(data, i + 3); stack.push(((data[i + 1] << 8) | data[i + 2]) << 16 >> 16); i += 3; }
            else if (b0 === 29) { need(data, i + 5); stack.push((data[i + 1] << 24) | (data[i + 2] << 16) | (data[i + 3] << 8) | data[i + 4]); i += 5; }
            else if (b0 === 30) {
                let text = ''; i++;
                for (let done = false; !done;) {
                    if (i >= data.length) throw new RangeError('truncated');
                    const byte = data[i++];
                    for (const n of [byte >> 4, byte & 15]) {
                        if (n === 15) { done = true; break; }
                        text += n < 10 ? String(n) : n === 10 ? '.' : n === 11 ? 'E' : n === 12 ? 'E-' : n === 14 ? '-' : '';
                    }
                }
                const v = Number(text);
                stack.push(Number.isFinite(v) ? v : 0);
            } else if (b0 >= 32 && b0 <= 246) { stack.push(b0 - 139); i++; }
            else if (b0 >= 247 && b0 <= 250) { need(data, i + 2); stack.push((b0 - 247) * 256 + data[i + 1] + 108); i += 2; }
            else if (b0 >= 251 && b0 <= 254) { need(data, i + 2); stack.push(-(b0 - 251) * 256 - data[i + 1] - 108); i += 2; }
            else fail('A font dictionary holds the reserved byte ' + b0 + '.');
        }
        return out;
    }

    const CFF_STRING_OPS = [[0, 'Version'], [1, 'Notice'], [2, 'Full name'], [3, 'Family name'], [4, 'Weight'], [1200, 'Copyright']];

    function parseCff(bytes) {
        need(bytes, 4);
        const major = bytes[0]; const minor = bytes[1]; const hdrSize = bytes[2]; const offSize = bytes[3];
        if (major !== 1 || hdrSize < 4 || offSize < 1 || offSize > 4) fail('The file does not start with a CFF 1 header.');
        const m = B.model('Compact Font Format (bare CFF)');
        const names = cffIndex(bytes, hdrSize);
        const tops = cffIndex(bytes, names.end);
        const strings = cffIndex(bytes, tops.end);
        const subrs = cffIndex(bytes, strings.end);
        if (names.count > MAX_NAMES) fail('The font name index lists ' + names.count + ' fonts.');
        m.rows.push(['Format version', major + '.' + minor], ['Size', B.formatBytes(bytes.length)], ['Fonts in the file', String(names.count)],
            ['String index entries', String(strings.count)], ['Global subroutines', String(subrs.count)]);
        const rows = [];
        for (let i = 0; i < names.count; i++) {
            const name = B.clean(B.ascii(cffEntry(bytes, names, i), 0, 255), 127);
            if (i >= tops.count) { rows.push([String(i), name, '', '', '', '']); continue; }
            const dict = cffDict(cffEntry(bytes, tops, i));
            const cs = dict.get(17);
            let glyphs = '';
            if (cs && cs.length) {
                if (cs[0] < 0 || cs[0] + 2 > bytes.length) fail('The CharStrings offset points outside the file.');
                glyphs = String((bytes[cs[0]] << 8) | bytes[cs[0] + 1]);
            }
            const cid = dict.has(1230);
            const type = dict.has(1206) ? String(dict.get(1206)[0]) : '2';
            const box = dict.get(5);
            rows.push([String(i), name, cid ? 'CID-keyed' : 'Name-keyed', glyphs, 'Type ' + type, box && box.length === 4 ? box.join(' ') : '']);
            if (i === 0) {
                for (const [op, label] of CFF_STRING_OPS) {
                    const v = dict.get(op);
                    if (!v || !v.length) continue;
                    const sid = v[0];
                    if (sid >= 391 && sid - 391 < strings.count) m.rows.push([label, B.clean(B.utf8(cffEntry(bytes, strings, sid - 391), 0, 255), 200)]);
                    else m.rows.push([label, 'Standard string ' + sid + ' (not looked up)']);
                }
                if (dict.has(1207) && dict.get(1207).length === 6) m.rows.push(['Font matrix', dict.get(1207).join(' ')]);
            }
        }
        B.addTable(m, 'Fonts', ['#', 'Name', 'Kind', 'Glyphs (charstrings)', 'Charstring type', 'Bounding box'], rows, names.count);
        m.notes.push('Glyph outlines, the charset, encodings and private dictionaries are not decoded. A bare CFF font cannot be drawn by the font viewer, which needs an OpenType wrapper, so only the structure is shown.');
        return m;
    }

    // ---- LLVM bitstream (used by Swift modules, documentation and dependency records) ------------------------------

    /** Reads bits least significant first from `bytes`. A read past the end throws a RangeError. */
    function bitReader(bytes, startByte) {
        let pos = startByte * 8;
        const end = bytes.length * 8;
        return {
            get pos() { return pos; },
            set pos(p) { pos = p; },
            bits(n) {
                if (n > 48) fail('A bitstream field is wider than 48 bits.');
                if (pos + n > end) throw new RangeError('truncated');
                let v = 0; let got = 0;
                while (got < n) {
                    const byte = bytes[pos >> 3]; const shift = pos & 7;
                    const take = Math.min(8 - shift, n - got);
                    v += ((byte >> shift) & ((1 << take) - 1)) * Math.pow(2, got);
                    got += take; pos += take;
                }
                return v;
            },
            vbr(n) {
                if (n < 2 || n > 32) fail('A variable-width field has width ' + n + '.');
                const hi = Math.pow(2, n - 1);
                let v = 0; let scale = 1;
                for (let i = 0; i < 12; i++) {
                    const c = this.bits(n);
                    v += (c % hi) * scale;
                    if (c < hi) return v;
                    scale *= hi;
                }
                return fail('A variable-width number is too long.');
            },
            align32() { pos = Math.ceil(pos / 32) * 32; },
        };
    }

    const CHAR6 = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._';

    function readAbbrev(r) {
        const count = r.vbr(5);
        if (count > MAX_OPS) fail('An abbreviation has ' + count + ' operands.');
        const ops = [];
        for (let i = 0; i < count; i++) {
            if (r.bits(1)) ops.push({ literal: r.vbr(8) });
            else {
                const enc = r.bits(3);
                if (enc === 1 || enc === 2) ops.push({ enc, width: r.vbr(5) });
                else if (enc === 3 || enc === 4 || enc === 5) ops.push({ enc });
                else fail('An abbreviation uses the unknown encoding ' + enc + '.');
            }
        }
        return ops;
    }

    /** One abbreviated record: { code, ops: number[], blob: Uint8Array|null }. */
    function readAbbrevRecord(r, bytes, abbrev) {
        const values = []; let blob = null;
        const scalar = (op) => {
            if (op.literal !== undefined) return op.literal;
            if (op.enc === 1) return op.width === 0 ? 0 : r.bits(op.width);
            if (op.enc === 2) return op.width === 0 ? 0 : r.vbr(op.width);
            if (op.enc === 4) return CHAR6.charCodeAt(r.bits(6));
            return fail('An array or blob is used where a single value is expected.');
        };
        for (let i = 0; i < abbrev.length; i++) {
            const op = abbrev[i];
            if (op.enc === 3) {
                const element = abbrev[i + 1];
                if (!element || i + 2 !== abbrev.length) fail('An array abbreviation is not well formed.');
                const n = r.vbr(6);
                if (n > MAX_RECORDS) fail('A record array is longer than the limit.');
                for (let k = 0; k < n; k++) values.push(scalar(element));
                break;
            }
            if (op.enc === 5) {
                const n = r.vbr(6);
                r.align32();
                const at = r.pos >> 3;
                need(bytes, at + n);
                blob = bytes.subarray(at, at + n);
                r.pos = (at + n) * 8;
                r.align32();
                continue;
            }
            values.push(scalar(op));
        }
        if (!values.length) fail('A record has no code.');
        return { code: values[0], ops: values.slice(1), blob };
    }

    /**
     * Walks the blocks of a bitstream that starts after the 4 byte signature. BLOCKINFO and the blocks named in `descend` are
     * read item by item; every other block is skipped by its length word. Returns the blocks seen ({ id, depth, words }) and the
     * records of the blocks named in `collect`.
     */
    function walkBitstream(bytes, descend, collect) {
        const r = bitReader(bytes, 4);
        const total = bytes.length * 8;
        const blocks = []; const records = new Map();
        const blockInfo = new Map();
        let items = 0;
        const keep = (id, rec) => {
            if (!collect.has(id)) return;
            if (!records.has(id)) records.set(id, []);
            const list = records.get(id);
            if (list.length < MAX_RECORDS) list.push(rec);
        };
        const enter = (depth) => {
            const id = r.vbr(8); const width = r.vbr(4);
            r.align32();
            const words = r.bits(32);
            const start = r.pos; const stop = start + words * 32;
            if (stop > total) throw new RangeError('truncated');
            if (blocks.length >= MAX_BLOCKS) fail('The stream has more than ' + MAX_BLOCKS + ' blocks.');
            blocks.push({ id, depth, words });
            if ((id === 0 || descend.has(id)) && depth < MAX_DEPTH) readBlock(width, id, depth + 1);
            r.pos = stop;
        };
        const readBlock = (width, id, depth) => {
            const abbrevs = (blockInfo.get(id) || []).slice();
            let currentBid = -1;
            for (;;) {
                if (++items > MAX_RECORDS) fail('The stream has more than ' + MAX_RECORDS + ' items.');
                const code = r.bits(width);
                if (code === 0) { r.align32(); return; }
                if (code === 1) enter(depth);
                else if (code === 2) {
                    const ops = readAbbrev(r);
                    if (id === 0) {
                        if (currentBid < 0) fail('A BLOCKINFO block defines an abbreviation before it names a block.');
                        if (!blockInfo.has(currentBid)) blockInfo.set(currentBid, []);
                        blockInfo.get(currentBid).push(ops);
                    } else {
                        if (abbrevs.length >= MAX_ABBREVS) fail('A block defines too many abbreviations.');
                        abbrevs.push(ops);
                    }
                } else if (code === 3) {
                    const rc = r.vbr(6); const n = r.vbr(6);
                    if (n > MAX_RECORDS) fail('A record is longer than the limit.');
                    const ops = [];
                    for (let k = 0; k < n; k++) ops.push(r.vbr(6));
                    if (id === 0 && rc === 1) currentBid = ops[0];
                    keep(id, { code: rc, ops, blob: null });
                } else {
                    const ab = abbrevs[code - 4];
                    if (!ab) fail('A record uses abbreviation ' + code + ' that was never defined.');
                    keep(id, readAbbrevRecord(r, bytes, ab));
                }
            }
        };
        while (r.pos + 32 <= total) {
            if (r.bits(2) !== 1) break;
            enter(0);
        }
        if (!blocks.length) throw new RangeError('truncated');
        return { blocks, records };
    }

    // ---- Swift module, documentation and dependency files -------------------------------------------------------------

    /** Signatures from the Swift compiler source (include/swift/Serialization/ModuleFormat.h and ModuleDoc.h). */
    const SWIFT_SIGNATURES = {
        module: [0xE2, 0x9C, 0xA8, 0x0E],
        doc: [0xE2, 0x9C, 0xA8, 0x07],
    };
    /** Block ids named in ModuleFormat.h: MODULE_BLOCK_ID is the first application block id (8), then CONTROL and INPUT. */
    const SWIFT_BLOCKS = { 0: 'BLOCKINFO', 8: 'Module', 9: 'Control (module metadata)', 10: 'Input (source files)' };

    const blockRows = (blocks) => blocks.map((b, i) => [String(i + 1), String(b.id), SWIFT_BLOCKS[b.id] || 'Block ' + b.id, String(b.depth), B.formatBytes(b.words * 4)]);

    function stringOf(bytes) {
        return B.clean(B.utf8(bytes, 0, bytes.length), 300);
    }

    /** Text of a record: its blob, or its operands read as characters. */
    function recordText(rec) {
        if (rec.blob) return stringOf(rec.blob);
        return B.clean(rec.ops.map((c) => (c > 31 && c < 0x110000 ? String.fromCodePoint(c) : '')).join(''), 300);
    }

    function parseSwiftBitstream(bytes, kind, label) {
        need(bytes, 4);
        const sig = SWIFT_SIGNATURES[kind];
        for (let i = 0; i < 4; i++) if (bytes[i] !== sig[i]) fail('The file does not start with the ' + label + ' signature.');
        const m = B.model(label);
        m.rows.push(['Signature', B.hex(bytes, 0, 4, ' ')], ['Size', B.formatBytes(bytes.length)]);
        const walk = walkBitstream(bytes, new Set([8, 9]), new Set([9]));
        if (kind === 'module') {
            const control = walk.records.get(9) || [];
            // Control block record codes: METADATA = 1 (version numbers and a producer string), MODULE_NAME = 2, TARGET = 3.
            const named = (code) => control.find((c) => c.code === code);
            const meta = named(1);
            if (meta && meta.ops.length >= 2) m.rows.push(['Module format version', meta.ops[0] + '.' + meta.ops[1]]);
            const mod = named(2); const target = named(3);
            if (mod) m.rows.push(['Module name', recordText(mod)]);
            if (target) m.rows.push(['Target', recordText(target)]);
            if (meta && meta.blob) m.rows.push(['Compiler', stringOf(meta.blob)]);
        }
        m.rows.push(['Blocks', String(walk.blocks.length)]);
        B.addTable(m, 'Blocks', ['#', 'Block id', 'Name', 'Depth', 'Size'], blockRows(walk.blocks), walk.blocks.length);
        m.notes.push(kind === 'module'
            ? 'This is an LLVM bitstream. Only the block layout and the control block (module name, target, compiler) are read. Declarations, types, the identifier table and the index are not decoded.'
            : 'This is an LLVM bitstream. Only the block layout is read. The documentation comments and source locations inside it are not decoded.');
        return m;
    }

    const parseSwiftmodule = (bytes) => parseSwiftBitstream(bytes, 'module', 'Swift module');
    const parseSwiftdoc = (bytes) => parseSwiftBitstream(bytes, 'doc', 'Swift module documentation');

    /**
     * A Swift dependency record. Newer compilers write a binary bitstream that starts with the letters DDEP; older ones write
     * text with keys such as provides-top-level and depends-member. Text is summarised by its top level keys only.
     */
    function parseSwiftdeps(bytes, name) {
        if (bytes.length >= 4 && B.ascii(bytes, 0, 4) === 'DDEP') {
            const m = B.model('Swift dependency graph (binary)');
            m.rows.push(['Signature', 'DDEP'], ['Size', B.formatBytes(bytes.length)]);
            const walk = walkBitstream(bytes, new Set(), new Set());
            m.rows.push(['Blocks', String(walk.blocks.length)]);
            B.addTable(m, 'Blocks', ['#', 'Block id', 'Name', 'Depth', 'Size'], blockRows(walk.blocks), walk.blocks.length);
            m.notes.push('This is an LLVM bitstream of fine-grained dependencies. Only the block layout is read; the nodes and edges are not decoded.');
            return m;
        }
        const sample = bytes.subarray(0, Math.min(bytes.length, 65536));
        let zeros = 0;
        for (let i = 0; i < sample.length; i++) if (sample[i] === 0) zeros++;
        if (!sample.length || zeros > 0) return inspect(bytes, name);
        const text = B.utf8(bytes, 0, Math.min(bytes.length, 8 * 1048576));
        const m = B.model('Swift dependency record (text)');
        const keys = new Map();
        let current = null; let lines = 0;
        for (const line of text.split(/\r?\n/)) {
            if (++lines > MAX_TEXT_LINES) break;
            const key = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
            if (key) {
                current = { key: key[1], items: 0, inline: key[2] };
                if (keys.size < MAX_KEYS) keys.set(key[1] + '\u0000' + keys.size, current);
            } else if (current && /^\s*-\s/.test(line)) current.items++;
        }
        m.rows.push(['File', name || ''], ['Size', B.formatBytes(bytes.length)], ['Lines', String(lines)], ['Top level keys', String(keys.size)]);
        const rows = [...keys.values()].map((k) => [B.clean(k.key, 80), String(k.items), B.clean(k.inline, 120)]);
        B.addTable(m, 'Keys', ['Key', 'List items', 'Value on the key line'], rows, rows.length);
        m.notes.push('Text file. The keys are listed as written; what each list means is not interpreted. The text editor shows it best; use Open as Text.');
        return m;
    }

    // ---- Generic inspector ----------------------------------------------------------------------------------------

    function entropy(sample) {
        if (!sample.length) return 0;
        const counts = new Array(256).fill(0);
        for (let i = 0; i < sample.length; i++) counts[sample[i]]++;
        let e = 0;
        for (const c of counts) if (c) { const p = c / sample.length; e -= p * Math.log2(p); }
        return e;
    }

    function inspect(bytes, name) {
        const m = B.model('File inspector');
        const sample = bytes.subarray(0, Math.min(bytes.length, 65536));
        let printable = 0; let zeros = 0;
        for (let i = 0; i < sample.length; i++) {
            const c = sample[i];
            if (c === 0) zeros++;
            if ((c >= 32 && c < 127) || c === 9 || c === 10 || c === 13 || c >= 0x80) printable++;
        }
        const isText = sample.length > 0 && zeros === 0 && printable / sample.length > 0.95;
        m.rows.push(['File', name || ''], ['Size', B.formatBytes(bytes.length)], ['Entropy of the first 64 KiB', entropy(sample).toFixed(2) + ' bits per byte (8 is random or compressed)'],
            ['Looks like', isText ? 'text' : 'binary data'], ['First bytes', B.hex(bytes, 0, Math.min(bytes.length, 16), ' ')]);
        const found = []; let run = '';
        const limit = Math.min(bytes.length, 4 * 1048576);
        for (let i = 0; i <= limit && found.length < MAX_STRINGS; i++) {
            const c = i < limit ? bytes[i] : 0;
            if (c >= 32 && c < 127) run += String.fromCharCode(c);
            else { if (run.length >= 6) found.push([String(i - run.length), B.clean(run, 200)]); run = ''; }
        }
        B.addTable(m, 'Text strings', ['Offset', 'String'], found, found.length, 'Printable runs of 6 or more characters in the first 4 MiB, at most ' + MAX_STRINGS + '.');
        m.notes.push(isText
            ? 'The content is plain text. The text editor shows it best; use Open as Text.'
            : 'The structure of this file is not decoded. The format could not be confirmed from public documentation, so only generic facts are shown.');
        return m;
    }

    return { parseCff, parseSwiftmodule, parseSwiftdoc, parseSwiftdeps, inspect };
});
