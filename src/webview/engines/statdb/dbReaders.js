/* Readers for database files that are described, not browsed: Apache ORC (footer and schema), DuckDB (file header and
 * version) and Microsoft Access .mdb / .accdb (Jet header, format and the object names stored in the catalog).
 * Row data of these formats is not decoded; every result says so. Loaded as window.UVDbReaders and through
 * module.exports in Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./statCore.js'));
    else root.UVDbReaders = factory(root.UVStatCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
    'use strict';
    const { LIMITS, StatError, ByteReader, clip, inflate, sizeText } = Core;

    const plain = (name, columns, rows) => ({ name, plain: true, columns, variables: [], rows, totalRows: rows.length });

    // ---------------------------------------------------------------- ORC

    const ORC_KINDS = ['boolean', 'tinyint', 'smallint', 'int', 'bigint', 'float', 'double', 'string', 'binary', 'timestamp', 'list', 'map', 'struct', 'union', 'decimal', 'date', 'varchar', 'char', 'timestamp with local time zone'];
    const ORC_COMPRESSION = ['none', 'zlib', 'snappy', 'lzo', 'lz4', 'zstd'];

    function orcDetect(bytes) {
        return bytes.length >= 16 && bytes[0] === 0x4f && bytes[1] === 0x52 && bytes[2] === 0x43;
    }

    /** A protobuf message as a map from field number to the list of its raw values (numbers or byte arrays). */
    function protoFields(bytes) {
        const out = new Map();
        let pos = 0;
        const varint = () => {
            let value = 0;
            let scale = 1;
            for (let i = 0; i < 10; i++) {
                if (pos >= bytes.length) throw new StatError('The ORC metadata ends too soon.', 'truncated');
                const b = bytes[pos++];
                value += (b & 0x7f) * scale;
                scale *= 128;
                if (!(b & 0x80)) return value;
            }
            throw new StatError('The ORC metadata is not valid.', 'invalid');
        };
        let guard = 0;
        while (pos < bytes.length) {
            if (++guard > 1000000) throw new StatError('The ORC metadata is too large.', 'too-large');
            const key = varint();
            const field = Math.floor(key / 8);
            const wire = key % 8;
            let value;
            if (wire === 0) value = varint();
            else if (wire === 2) {
                const len = varint();
                if (pos + len > bytes.length) throw new StatError('The ORC metadata ends too soon.', 'truncated');
                value = bytes.subarray(pos, pos + len);
                pos += len;
            } else if (wire === 1) { pos += 8; value = 0; } else if (wire === 5) { pos += 4; value = 0; } else throw new StatError('The ORC metadata is not valid.', 'invalid');
            if (!out.has(field)) out.set(field, []);
            out.get(field).push(value);
        }
        return out;
    }

    function packedVarints(bytes) {
        const out = [];
        let value = 0;
        let scale = 1;
        for (const b of bytes) {
            value += (b & 0x7f) * scale;
            scale *= 128;
            if (!(b & 0x80)) { out.push(value); value = 0; scale = 1; }
        }
        return out;
    }

    /** Joins the chunks of a compressed ORC stream (3 byte headers) into plain bytes. */
    async function orcUnchunk(bytes, kind) {
        if (kind === 0) return bytes;
        if (kind !== 1) throw new StatError('The ORC footer uses ' + ORC_COMPRESSION[kind] + ' compression, which is not decoded.', 'unsupported');
        const parts = [];
        let pos = 0;
        let total = 0;
        while (pos < bytes.length) {
            if (pos + 3 > bytes.length) throw new StatError('The ORC footer ends too soon.', 'truncated');
            const header = bytes[pos] | (bytes[pos + 1] << 8) | (bytes[pos + 2] << 16);
            const len = header >>> 1;
            pos += 3;
            if (pos + len > bytes.length) throw new StatError('The ORC footer ends too soon.', 'truncated');
            const chunk = bytes.subarray(pos, pos + len);
            pos += len;
            const part = header & 1 ? chunk : await inflate(chunk, 'deflate-raw', 64 * 1048576);
            total += part.length;
            if (total > 64 * 1048576) throw new StatError('The ORC footer is larger than the viewer reads.', 'too-large');
            parts.push(part);
        }
        const out = new Uint8Array(total);
        let at = 0;
        for (const p of parts) { out.set(p, at); at += p.length; }
        return out;
    }

    async function orcParse(bytes) {
        if (!orcDetect(bytes)) throw new StatError('The file is not an ORC file.', 'invalid');
        const psLen = bytes[bytes.length - 1];
        if (psLen === 0 || psLen + 1 > bytes.length) throw new StatError('The ORC postscript is not valid.', 'invalid');
        const ps = protoFields(bytes.subarray(bytes.length - 1 - psLen, bytes.length - 1));
        const first = (m, f, d) => (m.has(f) ? m.get(f)[0] : d);
        const footerLen = first(ps, 1, 0);
        const comp = first(ps, 2, 0);
        const blockSize = first(ps, 3, 0);
        const magic = first(ps, 8000, null);
        const writer = first(ps, 6, null);
        const notes = ['Row data is not decoded; this view shows the file structure.'];
        const meta = [['Compression', ORC_COMPRESSION[comp] || 'unknown (' + comp + ')'], ['Compression block size', String(blockSize)], ['Footer length', String(footerLen)], ['Writer version', writer === null ? 'not recorded' : String(writer)], ['Magic', magic ? clip(Core.decode(magic)) : 'missing'], ['Size', sizeText(bytes.length)]];
        const tables = [];
        if (footerLen === 0 || footerLen + psLen + 1 > bytes.length) throw new StatError('The ORC footer length is not valid.', 'invalid');
        try {
            const raw = bytes.subarray(bytes.length - 1 - psLen - footerLen, bytes.length - 1 - psLen);
            const footer = protoFields(await orcUnchunk(raw, comp));
            const rows = first(footer, 6, 0);
            meta.push(['Rows', String(rows)], ['Stripes', String((footer.get(3) || []).length)], ['Row index stride', String(first(footer, 8, 0))]);
            const types = (footer.get(4) || []).map((t) => protoFields(t)).slice(0, 100000);
            const schemaRows = [];
            const walk = (id, name, depth, seen) => {
                if (id >= types.length || depth > 32 || schemaRows.length > LIMITS.maxVars) return;
                if (seen.has(id)) return;
                seen.add(id);
                const t = types[id];
                const kind = ORC_KINDS[first(t, 1, 0)] || 'unknown';
                let extra = '';
                if (kind === 'decimal') extra = 'precision ' + first(t, 5, 0) + ', scale ' + first(t, 6, 0);
                else if (kind === 'varchar' || kind === 'char') extra = 'max length ' + first(t, 4, 0);
                schemaRows.push(['  '.repeat(depth) + name, kind, extra]);
                const subs = t.has(2) ? t.get(2).flatMap((v) => (typeof v === 'number' ? [v] : packedVarints(v))) : [];
                const names = (t.get(3) || []).map((n) => clip(Core.decode(n)));
                subs.forEach((sub, i) => walk(sub, names[i] || (kind === 'list' ? 'element' : kind === 'map' ? (i === 0 ? 'key' : 'value') : 'item ' + i), depth + 1, seen));
            };
            if (types.length) walk(0, 'root', 0, new Set());
            tables.push(plain('Schema', ['Column', 'Type', 'Detail'], schemaRows));
            const stripes = (footer.get(3) || []).slice(0, 1000).map((s, i) => {
                const f = protoFields(s);
                return [String(i + 1), String(first(f, 1, 0)), String(first(f, 5, 0)), String(first(f, 3, 0)), String(first(f, 2, 0) + first(f, 4, 0))];
            });
            if (stripes.length) tables.push(plain('Stripes', ['Stripe', 'Offset', 'Rows', 'Data bytes', 'Index and footer bytes'], stripes));
            const user = (footer.get(5) || []).slice(0, 100).map((m) => { const f = protoFields(m); return [clip(Core.decode(first(f, 1, new Uint8Array(0))), 200), clip(Core.decode(first(f, 2, new Uint8Array(0))), 200)]; });
            if (user.length) tables.push(plain('Metadata', ['Key', 'Value'], user));
        } catch (error) {
            if (!(error instanceof StatError)) throw error;
            notes.push('The footer could not be read: ' + error.message);
        }
        return { format: 'ORC', title: 'Apache ORC file', meta, notes, tables };
    }

    // ---------------------------------------------------------------- DuckDB

    function duckDetect(bytes) {
        return bytes.length >= 16 && bytes[8] === 0x44 && bytes[9] === 0x55 && bytes[10] === 0x43 && bytes[11] === 0x4b;
    }

    function duckParse(bytes) {
        if (!duckDetect(bytes)) throw new StatError('The file is not a DuckDB database.', 'invalid');
        const r = new ByteReader(bytes, true);
        const version = r.u64(12);
        const strings = [];
        let run = '';
        for (let i = 20; i < Math.min(bytes.length, 4096) && strings.length < 8; i++) {
            const b = bytes[i];
            if (b >= 0x20 && b < 0x7f) run += String.fromCharCode(b);
            else { if (run.length >= 4) strings.push(run); run = ''; }
        }
        if (run.length >= 4 && strings.length < 8) strings.push(run);
        const meta = [['Storage format version', String(version)], ['Size', sizeText(bytes.length)], ['Header text', strings.join(' | ') || 'none found']];
        return {
            format: 'DuckDB', title: 'DuckDB database', meta,
            notes: ['Table names and rows are not decoded. A DuckDB file stores its catalog in a binary checkpoint that only DuckDB itself reads; this view shows the file header.'], tables: [],
        };
    }

    // ---------------------------------------------------------------- Access (Jet / ACE)

    const JET_VERSIONS = { 0: 'Jet 3 (Access 97)', 1: 'Jet 4 (Access 2000 to 2003)', 2: 'ACE 12 (Access 2007)', 3: 'ACE 14 (Access 2010)', 4: 'ACE 15 (Access 2013)', 5: 'ACE 16 (Access 2016 and later)' };

    function jetDetect(bytes) {
        if (bytes.length < 0x80 || bytes[0] !== 0 || bytes[1] !== 1 || bytes[2] !== 0 || bytes[3] !== 0) return false;
        const id = String.fromCharCode.apply(null, bytes.subarray(4, 19));
        return id === 'Standard Jet DB' || id === 'Standard ACE DB';
    }

    function jetNames(bytes, pageSize, jet3) {
        const r = new ByteReader(bytes, true);
        const names = [];
        const pages = Math.min(Math.floor(bytes.length / pageSize), 200000);
        const countAt = jet3 ? 8 : 12;
        const first = countAt + 2;
        for (let p = 3; p < pages && names.length < 5000; p++) {
            const base = p * pageSize;
            if (bytes[base] !== 1 || r.u32(base + 4) !== 2) continue;
            const rows = r.u16(base + countAt);
            if (rows > (pageSize - first) / 2) continue;
            let prevEnd = pageSize;
            for (let i = 0; i < rows; i++) {
                const raw = r.u16(base + first + i * 2);
                const start = raw & 0x1fff;
                const end = prevEnd;
                prevEnd = start;
                if (raw & 0xc000) continue;
                const name = jetRowName(bytes, base + start, base + end, jet3);
                if (name) names.push(name);
            }
        }
        return names;
    }

    /** Reads the first variable length column (the object name) of one catalog row; null when the row does not fit. */
    function jetRowName(bytes, start, end, jet3) {
        const len = end - start;
        if (len < 12 || end > bytes.length) return null;
        const r = new ByteReader(bytes, true);
        const cols = jet3 ? r.u8(start) : r.u16(start);
        const nullBytes = Math.ceil(cols / 8);
        const varCount = jet3 ? r.u8(end - nullBytes - 1) : r.u16(end - nullBytes - 2);
        if (varCount < 1 || varCount > 255) return null;
        const w = jet3 ? 1 : 2;
        const table = end - nullBytes - w;
        const at = (i) => (jet3 ? r.u8(table - 1 - i) : r.u16(table - 2 - 2 * i));
        const from = at(0);
        const to = varCount > 1 ? at(1) : (jet3 ? r.u8(table - 1 - varCount) : r.u16(table - 2 - 2 * varCount));
        if (to <= from || to > len || from < 2 || to - from > 512) return null;
        const slice = bytes.subarray(start + from, start + to);
        let text;
        if (jet3) text = Core.decode(slice, 'windows-1252');
        else if (slice[0] === 0xff && slice[1] === 0xfe) text = Core.decode(slice.subarray(2).filter((b) => b !== 0), 'windows-1252');
        else if (slice.length % 2 === 0) text = Core.decode(slice, 'utf-16le');
        else return null;
        return text.length >= 1 && text.length <= 64 && Array.from(text).every((ch) => ch.charCodeAt(0) >= 0x20 && ch.charCodeAt(0) !== 0xfffd) ? text : null;
    }

    function jetParse(bytes) {
        if (!jetDetect(bytes)) throw new StatError('The file is not a Microsoft Access database.', 'invalid');
        const versionCode = bytes[0x14];
        const jet3 = versionCode === 0;
        const pageSize = jet3 ? 2048 : 4096;
        const id = String.fromCharCode.apply(null, bytes.subarray(4, 19));
        const meta = [['Engine', id === 'Standard ACE DB' ? 'ACE (accdb)' : 'Jet (mdb)'], ['Format', JET_VERSIONS[versionCode] || 'unknown (code ' + versionCode + ')'], ['Page size', String(pageSize)], ['Pages', String(Math.floor(bytes.length / pageSize))], ['Size', sizeText(bytes.length)]];
        const notes = ['Table contents are not decoded.'];
        const tables = [];
        try {
            const names = jetNames(bytes, pageSize, jet3);
            if (names.length) {
                const unique = Array.from(new Set(names));
                tables.push(plain('Objects in the catalog', ['Name', 'Kind'], unique.map((n) => [n, /^(MSys|~)/.test(n) ? 'system' : 'user object'])));
                notes.push('Names come from the database catalog. Whether an object is a table, query or form, and any hidden flag, is not decoded.');
            } else notes.push('No object names could be read from the catalog (the file may be encrypted or use an unsupported variant).');
        } catch (error) {
            if (!(error instanceof StatError)) throw error;
            notes.push('The catalog could not be read: ' + error.message);
        }
        return { format: 'Access', title: 'Microsoft Access database', meta, notes, tables };
    }

    return { orcDetect, orcParse, duckDetect, duckParse, jetDetect, jetParse, protoFields };
});
