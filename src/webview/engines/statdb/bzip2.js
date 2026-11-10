/* A small bzip2 decoder (single stream, no randomised blocks) with an output cap, used for bzip2 compressed R files.
 * Loaded as window.UVBzip2 and through module.exports in Node tests. The data is hostile: block size, table sizes,
 * selector counts and output size are all bounded, and a damaged stream throws a StatError. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./statCore.js'));
    else root.UVBzip2 = factory(root.UVStatCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
    'use strict';
    const { StatError } = Core;

    const bad = (why) => new StatError('The bzip2 data is damaged (' + why + ').', 'invalid');

    function isBzip2(bytes) {
        return bytes.length > 4 && bytes[0] === 0x42 && bytes[1] === 0x5a && bytes[2] === 0x68 && bytes[3] >= 0x31 && bytes[3] <= 0x39;
    }

    function decompress(data, maxOut) {
        if (!isBzip2(data)) throw bad('no header');
        const blockMax = (data[3] - 0x30) * 100000;
        let pos = 4;
        let buf = 0;
        let cnt = 0;
        const bits = (n) => {
            while (cnt < n) {
                if (pos >= data.length) throw new StatError('The bzip2 data ends too soon.', 'truncated');
                buf = ((buf & ((1 << cnt) - 1)) << 8) | data[pos++];
                cnt += 8;
            }
            const v = (buf >>> (cnt - n)) & ((1 << n) - 1);
            cnt -= n;
            buf &= (1 << cnt) - 1;
            return v;
        };
        const out = [];
        let outLen = 0;
        const emit = (chunk) => {
            outLen += chunk.length;
            if (outLen > maxOut) throw new StatError('The data expands to more than ' + Math.round(maxOut / 1048576) + ' MB, so it was not read.', 'too-large');
            out.push(chunk);
        };

        for (;;) {
            const m1 = bits(24);
            const m2 = bits(24);
            if (m1 === 0x177245 && m2 === 0x385090) break;
            if (m1 !== 0x314159 || m2 !== 0x265359) throw bad('block marker');
            bits(16); bits(16);
            if (bits(1)) throw new StatError('Randomised bzip2 blocks are not supported.', 'unsupported');
            const origPtr = bits(24);
            const used = [];
            const groups = bits(16);
            for (let i = 0; i < 16; i++) {
                if (groups & (0x8000 >> i)) {
                    const m = bits(16);
                    for (let j = 0; j < 16; j++) if (m & (0x8000 >> j)) used.push(i * 16 + j);
                }
            }
            if (used.length === 0) throw bad('no symbols');
            const alpha = used.length + 2;
            const nGroups = bits(3);
            if (nGroups < 2 || nGroups > 6) throw bad('table count');
            const nSel = bits(15);
            if (nSel < 1) throw bad('selector count');
            const order = [0, 1, 2, 3, 4, 5].slice(0, nGroups);
            const selectors = new Uint8Array(nSel);
            for (let i = 0; i < nSel; i++) {
                let j = 0;
                while (bits(1)) { j++; if (j >= nGroups) throw bad('selector'); }
                const v = order[j];
                order.splice(j, 1);
                order.unshift(v);
                selectors[i] = v;
            }
            const tables = [];
            for (let t = 0; t < nGroups; t++) {
                let len = bits(5);
                const lens = new Uint8Array(alpha);
                for (let i = 0; i < alpha; i++) {
                    for (;;) {
                        if (len < 1 || len > 20) throw bad('code length');
                        if (!bits(1)) break;
                        len += bits(1) ? -1 : 1;
                    }
                    lens[i] = len;
                }
                tables.push(buildTable(lens));
            }
            // Decode symbols into the block (move-to-front and run-length stage 2).
            const block = new Uint8Array(blockMax);
            let n = 0;
            const mtf = Array.from({ length: used.length }, (_, i) => i);
            let run = 0;
            let runBit = 1;
            let sel = 0;
            let left = 0;
            let table = null;
            const eob = used.length + 1;
            for (;;) {
                if (left === 0) {
                    if (sel >= nSel) throw bad('selectors used up');
                    table = tables[selectors[sel++]];
                    left = 50;
                }
                left--;
                let code = 0;
                let len = 0;
                let sym = -1;
                while (len < 20) {
                    code = (code << 1) | bits(1);
                    len++;
                    const k = code - table.first[len];
                    if (table.count[len] > 0 && k >= 0 && k < table.count[len]) { sym = table.perm[table.start[len] + k]; break; }
                }
                if (sym < 0) throw bad('code');
                if (sym <= 1) {
                    run += (sym + 1) * runBit;
                    runBit <<= 1;
                    if (run > blockMax) throw bad('run');
                    continue;
                }
                if (run) {
                    if (n + run > blockMax) throw bad('block size');
                    block.fill(used[mtf[0]], n, n + run);
                    n += run;
                    run = 0;
                    runBit = 1;
                }
                if (sym === eob) break;
                const idx = sym - 1;
                if (idx >= mtf.length) throw bad('symbol');
                const v = mtf[idx];
                mtf.splice(idx, 1);
                mtf.unshift(v);
                if (n >= blockMax) throw bad('block size');
                block[n++] = used[v];
            }
            if (origPtr >= n && n > 0) throw bad('origin');
            emit(unBwt(block, n, origPtr));
        }
        const result = new Uint8Array(outLen);
        let at = 0;
        for (const c of out) { result.set(c, at); at += c.length; }
        return result;
    }

    /** Canonical Huffman table: first code and symbol start index per length. */
    function buildTable(lens) {
        const count = new Int32Array(22);
        for (const l of lens) count[l]++;
        const first = new Int32Array(22);
        const start = new Int32Array(22);
        let code = 0;
        let idx = 0;
        for (let l = 1; l <= 20; l++) {
            first[l] = code;
            start[l] = idx;
            code = (code + count[l]) << 1;
            idx += count[l];
        }
        const perm = new Int32Array(lens.length);
        const next = start.slice();
        for (let s = 0; s < lens.length; s++) perm[next[lens[s]]++] = s;
        return { count, first, start, perm };
    }

    /** Inverse Burrows-Wheeler transform followed by the first run-length stage. */
    function unBwt(block, n, origPtr) {
        if (n === 0) return new Uint8Array(0);
        const cf = new Int32Array(257);
        for (let i = 0; i < n; i++) cf[block[i] + 1]++;
        for (let i = 1; i < 257; i++) cf[i] += cf[i - 1];
        const tt = new Uint32Array(n);
        for (let i = 0; i < n; i++) tt[cf[block[i]]++] |= i << 8;
        for (let i = 0; i < n; i++) tt[i] = (tt[i] & ~0xff) | block[i];
        const bytes = new Uint8Array(n);
        let tPos = tt[origPtr] >>> 8;
        for (let k = 0; k < n; k++) {
            const e = tt[tPos];
            bytes[k] = e & 0xff;
            tPos = e >>> 8;
        }
        const out = [];
        let total = 0;
        const chunk = new Uint8Array(65536);
        let c = 0;
        const put = (b) => { chunk[c++] = b; if (c === chunk.length) { out.push(chunk.slice()); total += c; c = 0; } };
        let same = 0;
        let prev = -1;
        for (let k = 0; k < n; k++) {
            const b = bytes[k];
            if (same === 4) {
                for (let r = 0; r < b; r++) put(prev);
                same = 0;
                prev = -1;
                continue;
            }
            same = b === prev ? same + 1 : 1;
            prev = b;
            put(b);
        }
        out.push(chunk.slice(0, c));
        total += c;
        const result = new Uint8Array(total);
        let at = 0;
        for (const part of out) { result.set(part, at); at += part.length; }
        return result;
    }

    return { isBzip2, decompress };
});
