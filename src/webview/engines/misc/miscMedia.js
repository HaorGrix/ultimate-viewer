/* Binary media-adjacent readers: ICC colour profiles, PDF.js binary CMaps (.bcmap), clang serialized diagnostics (.dia)
 * and animated Windows cursors (.ani). Header and structure only: colour tables, frame pixels and source ranges are
 * labelled "not decoded". Loaded as a classic script (window.UVMiscMedia) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./miscBytes.js'));
    else root.UVMiscMedia = factory(root.UVMiscBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    // ---- ICC profile ----------------------------------------------------------------------------------------------

    const ICC_CLASS = { scnr: 'Input device', mntr: 'Display device', prtr: 'Output device', link: 'Device link', spac: 'Colour space conversion', abst: 'Abstract', nmcl: 'Named colour' };
    const ICC_INTENT = ['Perceptual', 'Media-relative colorimetric', 'Saturation', 'ICC-absolute colorimetric'];
    const ICC_TAGS = { desc: 'Profile description', cprt: 'Copyright', dmnd: 'Device manufacturer', dmdd: 'Device model', wtpt: 'Media white point', bkpt: 'Media black point', rXYZ: 'Red colorant', gXYZ: 'Green colorant', bXYZ: 'Blue colorant', rTRC: 'Red tone curve', gTRC: 'Green tone curve', bTRC: 'Blue tone curve', kTRC: 'Grey tone curve', A2B0: 'Device to PCS, perceptual', A2B1: 'Device to PCS, relative', A2B2: 'Device to PCS, saturation', B2A0: 'PCS to device, perceptual', B2A1: 'PCS to device, relative', B2A2: 'PCS to device, saturation', gamt: 'Gamut', chad: 'Chromatic adaptation', lumi: 'Luminance', meas: 'Measurement', tech: 'Technology', targ: 'Characterisation target', chrm: 'Chromaticity', vued: 'Viewing conditions description', view: 'Viewing conditions', clro: 'Colorant order', cicp: 'Coding-independent code points' };
    const MAX_ICC_TAGS = 1000;

    const s15 = (dv, o) => (dv.getInt32(o) / 65536).toFixed(4);

    function iccText(bytes, dv, offset, size) {
        if (offset + 8 > bytes.length || size < 8) return '';
        const type = B.fourcc(bytes, offset);
        const end = Math.min(bytes.length, offset + size);
        if (type === 'text') return B.clean(B.ascii(bytes, offset + 8, end).replace(/\.+$/, ''), 500);
        if (type === 'desc' && offset + 12 <= end) {
            const n = dv.getUint32(offset + 8);
            return B.clean(B.ascii(bytes, offset + 12, Math.min(end, offset + 12 + Math.max(0, n - 1))), 500);
        }
        if (type === 'mluc' && offset + 28 <= end) {
            const count = dv.getUint32(offset + 8);
            if (count < 1) return '';
            const length = dv.getUint32(offset + 20); const at = dv.getUint32(offset + 24);
            if (offset + at + length > end) return '';
            return B.clean(B.utf16(bytes, offset + at, offset + at + length, false), 500);
        }
        return '';
    }

    function parseIcc(bytes) {
        const m = B.model('ICC colour profile');
        m.rows.push(['File size', B.formatBytes(bytes.length)]);
        if (bytes.length < 132) throw new Error('The file is smaller than the 128-byte profile header and tag count.');
        const dv = B.view(bytes);
        if (B.fourcc(bytes, 36) !== 'acsp') throw new Error('The header does not contain the profile signature (acsp) at byte 36.');
        const size = dv.getUint32(0);
        m.rows.push(['Declared size', size + ' bytes' + (size === bytes.length ? '' : ' (the file is ' + bytes.length + ' bytes)')]);
        m.rows.push(['Preferred CMM', B.clean(B.fourcc(bytes, 4)) || 'none']);
        m.rows.push(['Version', bytes[8] + '.' + (bytes[9] >> 4) + '.' + (bytes[9] & 15)]);
        const cls = B.fourcc(bytes, 12);
        m.rows.push(['Profile class', (ICC_CLASS[cls] || 'Unknown') + ' (' + cls + ')']);
        m.rows.push(['Colour space', B.clean(B.fourcc(bytes, 16)).trim()]);
        m.rows.push(['Connection space', B.clean(B.fourcc(bytes, 20)).trim()]);
        const when = [dv.getUint16(24), dv.getUint16(26), dv.getUint16(28), dv.getUint16(30), dv.getUint16(32), dv.getUint16(34)];
        const p2 = (n) => String(n).padStart(2, '0');
        m.rows.push(['Created', when[0] + '-' + p2(when[1]) + '-' + p2(when[2]) + ' ' + p2(when[3]) + ':' + p2(when[4]) + ':' + p2(when[5])]);
        m.rows.push(['Primary platform', B.clean(B.fourcc(bytes, 40)) || 'none']);
        m.rows.push(['Device manufacturer', B.clean(B.fourcc(bytes, 48))]);
        m.rows.push(['Device model', B.clean(B.fourcc(bytes, 52))]);
        m.rows.push(['Rendering intent', ICC_INTENT[dv.getUint32(64)] || String(dv.getUint32(64))]);
        m.rows.push(['Illuminant (XYZ)', s15(dv, 68) + ' ' + s15(dv, 72) + ' ' + s15(dv, 76)]);
        m.rows.push(['Creator', B.clean(B.fourcc(bytes, 80))]);
        const id = B.hex(bytes, 84, 100);
        m.rows.push(['Profile ID (MD5)', /^0+$/.test(id) ? 'not set' : id]);
        const count = Math.min(dv.getUint32(128), MAX_ICC_TAGS);
        if (dv.getUint32(128) > MAX_ICC_TAGS) m.notes.push('The tag table claims ' + dv.getUint32(128) + ' tags; only the first ' + MAX_ICC_TAGS + ' are read.');
        const tags = [];
        for (let i = 0; i < count; i++) {
            const at = 132 + i * 12;
            if (at + 12 > bytes.length) { m.notes.push('The tag table is cut off after ' + i + ' tags.'); break; }
            const sig = B.fourcc(bytes, at); const offset = dv.getUint32(at + 4); const length = dv.getUint32(at + 8);
            const inside = offset + length <= bytes.length && length >= 8;
            let value = '';
            if (inside) {
                if (B.fourcc(bytes, offset) === 'XYZ ' && length >= 20) value = s15(dv, offset + 8) + ' ' + s15(dv, offset + 12) + ' ' + s15(dv, offset + 16);
                else value = iccText(bytes, dv, offset, length);
            }
            tags.push([sig, ICC_TAGS[sig] || '', inside ? B.clean(B.fourcc(bytes, offset)) : 'outside the file', String(offset), String(length), value]);
            if (sig === 'desc' && value) m.rows.splice(1, 0, ['Description', value]);
            if (sig === 'cprt' && value) m.rows.push(['Copyright', value]);
        }
        B.addTable(m, 'Tags', ['Signature', 'Meaning', 'Type', 'Offset', 'Size', 'Value'], tags, dv.getUint32(128));
        m.notes.push('Colour tables and tone curves are not decoded.');
        return m;
    }

    // ---- PDF.js binary CMap ---------------------------------------------------------------------------------------

    const MAX_CMAP_ENTRIES = 2000000;

    function parseBcmap(bytes) {
        const m = B.model('PDF binary CMap');
        m.rows.push(['File size', B.formatBytes(bytes.length)]);
        if (bytes.length < 2) throw new Error('The file is too small to be a binary CMap.');
        let p = 0;
        const byte = () => { if (p >= bytes.length) throw new RangeError('truncated'); return bytes[p++]; };
        const num = () => { let n = 0; let b; do { b = byte(); n = n * 128 + (b & 127); } while (b & 128); return n; };
        const signed = () => { const n = num(); return n % 2 === 1 ? -Math.floor(n / 2) - 1 : Math.floor(n / 2); };
        const raw = (size) => { let v = 0; for (let i = 0; i < size; i++) v = v * 256 + byte(); return v; };
        const str = () => { const n = num(); if (n > 4096) throw new Error('A string in the file is too long.'); let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(num() & 0xffff); return s; };
        m.rows.push(['Writing mode', byte() & 1 ? 'vertical' : 'horizontal']);
        const KINDS = ['Code space range', 'Not-defined range', 'CID character', 'CID range', 'Unicode character', 'Unicode range'];
        const counts = [0, 0, 0, 0, 0, 0]; const rows = []; let total = 0; let usecmap = ''; const comments = [];
        const hexOf = (v, size) => v.toString(16).toUpperCase().padStart((size + 1) * 2, '0');
        const add = (kind, from, to, target, size) => { counts[kind]++; total++; if (rows.length < B.MAX_ROWS) rows.push([KINDS[kind], hexOf(from, size), to === null ? '' : hexOf(to, size), String(target)]); };
        const rawBig = (size) => { let v = 0n; for (let i = 0; i <= size; i++) v = v * 256n + BigInt(byte()); return v; };
        const uni = (v, size) => { const h = v.toString(16).toUpperCase().padStart((size + 1) * 2, '0'); const out = []; for (let i = 0; i + 4 <= h.length; i += 4) out.push('U+' + h.slice(i, i + 4)); return out.join(' ') || 'U+' + h; };
        while (p < bytes.length) {
            const head = byte();
            const type = head >> 5;
            if (type === 7) {
                const kind = head & 31;
                if (kind === 0) comments.push(B.clean(str(), 200)); else if (kind === 1) usecmap = B.clean(str(), 100); else throw new Error('Unknown metadata record ' + kind + '.');
                continue;
            }
            const sequence = (head & 16) !== 0; const size = head & 15;
            if (type > 5 || size > (type >= 4 ? 15 : 4)) throw new Error('The file has a record this reader does not know (type ' + type + ', size ' + size + ').');
            const n = num();
            if (total + n > MAX_CMAP_ENTRIES) { m.notes.push('Reading stopped at ' + MAX_CMAP_ENTRIES + ' entries.'); break; }
            let a = 0; let b = 0; let c = 0;
            for (let i = 0; i < n; i++) {
                if (type <= 1) { if (i === 0) { a = raw(size + 1); b = a + num(); } else { b += 1; a = b + num(); b = a + num(); } if (type === 1) c = num(); add(type, a, b, type === 1 ? c : '', size); } else if (type === 2) {
                    if (i === 0) { a = raw(size + 1); c = num(); } else { a += 1; if (!sequence) a += num(); c = signed() + c + 1; }
                    add(2, a, null, c, size);
                } else if (type === 3) {
                    if (i === 0) { a = raw(size + 1); b = a + num(); } else { b += 1; a = sequence ? b : b + num(); b = a + num(); }
                    c = num(); add(3, a, b, c, size);
                } else if (type === 4) {
                    if (i === 0) { a = raw(2); b = rawBig(size); } else { a += 1; if (!sequence) a += num(); const wrap = 1n << BigInt(8 * (size + 1)); b = (((b + 1n + BigInt(signed())) % wrap) + wrap) % wrap; }
                    add(4, a, null, uni(b, size), 1);
                } else {
                    if (i === 0) { a = raw(2); b = a + num(); c = rawBig(size); } else { b += 1; a = sequence ? b : b + num(); b = a + num(); c = rawBig(size); }
                    add(5, a, b, uni(c, size), 1);
                }
            }
        }
        if (usecmap) m.rows.push(['Uses CMap', usecmap]);
        if (comments.length) m.rows.push(['Comments', comments.join(' | ')]);
        KINDS.forEach((k, i) => { if (counts[i]) m.rows.push([k + 's', String(counts[i])]); });
        m.rows.push(['Entries read', String(total)]);
        B.addTable(m, 'Entries', ['Kind', 'From (hex)', 'To (hex)', 'Maps to'], rows, total, 'The map name is not stored in the file; it is the file name.');
        return m;
    }

    // ---- clang serialized diagnostics (LLVM bitstream) ------------------------------------------------------------

    const MAX_DIA_RECORDS = 500000;
    const SEVERITY = ['Ignored', 'Note', 'Warning', 'Error', 'Fatal', 'Remark'];
    const CHAR6 = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._';

    function bitReader(bytes, startByte) {
        let bit = startByte * 8;
        const limit = bytes.length * 8;
        const read = (n) => {
            if (n === 0) return 0;
            if (bit + n > limit) throw new RangeError('truncated');
            let v = 0; let got = 0;
            while (got < n) {
                const byteIndex = bit >> 3; const offset = bit & 7;
                const take = Math.min(8 - offset, n - got);
                v += ((bytes[byteIndex] >> offset) & ((1 << take) - 1)) * Math.pow(2, got);
                bit += take; got += take;
            }
            return v;
        };
        const vbr = (w) => {
            const hi = Math.pow(2, w - 1); let v = 0; let scale = 1;
            for (let i = 0; i < 12; i++) { const piece = read(w); v += (piece % hi) * scale; if (piece < hi) return v; scale *= hi; }
            throw new Error('A number in the file is not valid.');
        };
        const align = () => { bit = (bit + 31) & ~31; if (bit > limit) throw new RangeError('truncated'); };
        return { read, vbr, align, done: () => bit >= limit, bit: () => bit };
    }

    function readDefine(r) {
        const ops = []; const n = r.vbr(5);
        for (let i = 0; i < n; i++) {
            if (r.read(1)) ops.push({ literal: r.vbr(8) });
            else { const enc = r.read(3); ops.push(enc === 1 || enc === 2 ? { enc, width: r.vbr(5) } : { enc }); }
        }
        return ops;
    }

    function readAbbrevRecord(r, ops) {
        const out = [];
        const one = (op) => {
            if (op.literal !== undefined) return op.literal;
            if (op.enc === 1) return r.read(op.width);
            if (op.enc === 2) return r.vbr(op.width);
            if (op.enc === 4) return CHAR6[r.read(6)];
            throw new Error('The stream uses an abbreviation form that is not supported.');
        };
        for (let i = 0; i < ops.length; i++) {
            const op = ops[i];
            if (op.enc === 3) {
                const n = r.vbr(6); const element = ops[++i]; const items = [];
                for (let k = 0; k < n; k++) items.push(one(element));
                out.push(items);
            } else if (op.enc === 5) {
                const n = r.vbr(6); r.align();
                const blob = new Uint8Array(n); for (let k = 0; k < n; k++) blob[k] = r.read(8);
                r.align(); out.push(blob);
            } else out.push(one(op));
        }
        return out;
    }

    /** Reads every record of an LLVM bitstream as { block, code, values }. */
    function bitstreamRecords(bytes, startByte) {
        const r = bitReader(bytes, startByte);
        const records = []; const info = {};
        const stack = [{ id: -1, width: 2, abbrevs: [] }];
        let currentInfo = -1;
        while (!r.done() && records.length < MAX_DIA_RECORDS) {
            const top = stack[stack.length - 1];
            if (stack.length === 1 && r.done()) break;
            let id;
            try { id = r.read(top.width); } catch (error) { if (stack.length === 1) break; throw error; }
            if (id === 0) { r.align(); stack.pop(); if (!stack.length) break; if (stack.length === 1 && r.done()) break; continue; }
            if (id === 1) {
                const blockId = r.vbr(8); const width = r.vbr(4); r.align(); r.read(32);
                if (stack.length > 8) throw new Error('Blocks are nested deeper than 8 levels.');
                stack.push({ id: blockId, width, abbrevs: (info[blockId] || []).slice() });
                continue;
            }
            if (id === 2) {
                const ops = readDefine(r);
                if (top.id === 0) (info[currentInfo] = info[currentInfo] || []).push(ops); else top.abbrevs.push(ops);
                continue;
            }
            if (id === 3) {
                const code = r.vbr(6); const n = r.vbr(6); const values = [];
                if (n > 100000) throw new Error('A record claims too many values.');
                for (let i = 0; i < n; i++) values.push(r.vbr(6));
                if (top.id === 0 && code === 1) currentInfo = values[0];
                else records.push({ block: top.id, code, values });
                continue;
            }
            const ops = top.abbrevs[id - 4];
            if (!ops) throw new Error('A record uses an abbreviation that was never defined.');
            const all = readAbbrevRecord(r, ops);
            records.push({ block: top.id, code: all[0], values: all.slice(1) });
        }
        return records;
    }

    const blobText = (v) => (v instanceof Uint8Array ? B.utf8(v, 0, v.length) : '');
    const lastBlob = (values) => { for (let i = values.length - 1; i >= 0; i--) if (values[i] instanceof Uint8Array) return values[i]; return null; };

    function parseDia(bytes) {
        const m = B.model('Serialized diagnostics');
        m.rows.push(['File size', B.formatBytes(bytes.length)]);
        if (bytes.length < 8 || B.ascii(bytes, 0, 4) !== 'DIAG') throw new Error('The file does not start with the DIAG signature.');
        let records;
        try { records = bitstreamRecords(bytes, 4); } catch (error) {
            if (!(error instanceof RangeError)) throw error;
            records = null;
        }
        if (records === null) { m.notes.push('The stream ends in the middle of a record; nothing before it could be kept.'); return m; }
        const files = {}; const categories = {}; const diags = []; const counts = {};
        let version = ''; let fixits = 0; let ranges = 0;
        for (const rec of records) {
            if (rec.block === 8 && rec.code === 1) version = String(rec.values[0]);
            else if (rec.block === 9 && rec.code === 2) {
                const v = rec.values;
                const level = SEVERITY[v[0]] || String(v[0]);
                counts[level] = (counts[level] || 0) + 1;
                diags.push({ level, file: v[1], line: v[2], column: v[3], category: v[5], message: B.clean(blobText(lastBlob(v)), 400) });
            } else if (rec.code === 6 && rec.block === 9) files[rec.values[0]] = B.clean(blobText(lastBlob(rec.values)), 300);
            else if (rec.code === 5 && rec.block === 9) categories[rec.values[0]] = B.clean(blobText(lastBlob(rec.values)), 100);
            else if (rec.code === 7 && rec.block === 9) fixits++;
            else if (rec.code === 3 && rec.block === 9) ranges++;
        }
        m.rows.push(['Format version', version || 'not found']);
        m.rows.push(['Diagnostics', String(diags.length)]);
        Object.keys(counts).forEach((k) => m.rows.push([k + 's', String(counts[k])]));
        m.rows.push(['Fix-it hints', String(fixits)]);
        m.rows.push(['Source ranges', String(ranges)]);
        B.addTable(m, 'Diagnostics', ['#', 'Severity', 'File', 'Line', 'Column', 'Category', 'Message'],
            diags.map((d, i) => [String(i + 1), d.level, files[d.file] || (d.file ? 'file ' + d.file : ''), String(d.line), String(d.column), categories[d.category] || '', d.message]), diags.length);
        m.notes.push('This reader is best effort: the file is a bitstream whose layout belongs to clang, and the fields are read by their usual positions. Fix-its and source ranges are counted, not decoded.');
        return m;
    }

    // ---- animated cursor ------------------------------------------------------------------------------------------

    const MAX_ANI_CHUNKS = 100000;

    function parseAni(bytes) {
        const m = B.model('Animated cursor');
        m.rows.push(['File size', B.formatBytes(bytes.length)]);
        if (bytes.length < 12 || B.ascii(bytes, 0, 4) !== 'RIFF' || B.ascii(bytes, 8, 12) !== 'ACON') throw new Error('The file is not a RIFF animated cursor (ACON).');
        const dv = B.view(bytes);
        let header = null; let rates = []; let seq = []; const frames = []; const info = {};
        const walk = (start, end, depth, inFram) => {
            let p = start; let chunks = 0;
            while (p + 8 <= end && chunks++ < MAX_ANI_CHUNKS) {
                const id = B.fourcc(bytes, p); const size = dv.getUint32(p + 4, true);
                const body = p + 8; const stop = Math.min(body + size, end);
                if (id === 'LIST' && depth < 3 && size >= 4) walk(body + 4, stop, depth + 1, B.fourcc(bytes, body) === 'fram');
                else if (id === 'anih' && size >= 36) header = { frames: dv.getUint32(body + 4, true), steps: dv.getUint32(body + 8, true), width: dv.getUint32(body + 12, true), height: dv.getUint32(body + 16, true), bits: dv.getUint32(body + 20, true), planes: dv.getUint32(body + 24, true), rate: dv.getUint32(body + 28, true), flags: dv.getUint32(body + 32, true) };
                else if (id === 'rate') for (let i = 0; i + 4 <= stop - body && rates.length < B.MAX_ROWS; i += 4) rates.push(dv.getUint32(body + i, true));
                else if (id === 'seq ') for (let i = 0; i + 4 <= stop - body && seq.length < B.MAX_ROWS; i += 4) seq.push(dv.getUint32(body + i, true));
                else if (id === 'icon' && inFram && frames.length < B.MAX_ROWS) frames.push({ start: body, size: stop - body });
                else if (depth > 0 && (id === 'INAM' || id === 'IART')) info[id] = B.clean(B.ascii(bytes, body, stop).replace(/\.+$/, ''), 200);
                p = body + size + (size & 1);
            }
        };
        walk(12, Math.min(bytes.length, 8 + dv.getUint32(4, true)), 0, false);
        if (!header) throw new Error('The animation header (anih) is missing.');
        if (info.INAM) m.rows.push(['Title', info.INAM]);
        if (info.IART) m.rows.push(['Author', info.IART]);
        m.rows.push(['Frames', String(header.frames) + ' declared, ' + frames.length + ' found']);
        m.rows.push(['Steps', String(header.steps)]);
        m.rows.push(['Size', header.width && header.height ? header.width + ' x ' + header.height + ' pixels' : 'set per frame']);
        m.rows.push(['Colour depth', header.bits ? header.bits + ' bits' : 'set per frame']);
        m.rows.push(['Default rate', header.rate + ' jiffies (' + Math.round((header.rate * 1000) / 60) + ' ms; a jiffy is 1/60 second)']);
        m.rows.push(['Frames are', header.flags & 1 ? 'icon or cursor images' : 'raw data (not shown)']);
        m.rows.push(['Sequence', header.flags & 2 ? 'custom order' : 'frames in file order']);
        const frameRows = frames.map((f, i) => {
            const type = f.size >= 6 ? dv.getUint16(f.start + 2, true) : 0;
            const at = f.start + 6;
            let dim = '';
            if (f.size >= 22) { dim = (bytes[at] || 256) + ' x ' + (bytes[at + 1] || 256); }
            return [String(i), type === 2 ? 'cursor' : type === 1 ? 'icon' : 'unknown', dim, type === 2 && f.size >= 22 ? dv.getUint16(at + 4, true) + ', ' + dv.getUint16(at + 6, true) : '', String(f.size)];
        });
        B.addTable(m, 'Frames', ['Frame', 'Kind', 'Size', 'Hotspot (x, y)', 'Bytes'], frameRows, frames.length);
        const steps = Math.max(header.steps, 0);
        const stepRows = [];
        for (let i = 0; i < Math.min(steps, B.MAX_ROWS); i++) {
            const rate = i < rates.length ? rates[i] : header.rate;
            stepRows.push([String(i + 1), String(seq.length ? seq[i] : i), String(rate), String(Math.round((rate * 1000) / 60))]);
        }
        const totalJiffies = stepRows.reduce((n, r) => n + Number(r[2]), 0);
        if (stepRows.length) m.rows.push(['One loop lasts', Math.round((totalJiffies * 1000) / 60) + ' ms']);
        B.addTable(m, 'Playback steps', ['Step', 'Frame', 'Jiffies', 'Milliseconds'], stepRows, steps);
        m.notes.push('Frame pixels are not decoded.');
        return m;
    }

    return { parseIcc, parseBcmap, parseDia, parseAni, bitstreamRecords };
});
