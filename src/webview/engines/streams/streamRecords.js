/* Intel HEX (.hex) and Motorola S-record readers. Both are text formats of one record per line that place bytes at
 * addresses. The reader checks every record checksum, merges the data into address ranges and reports the entry point.
 * Returns the small-format viewer model { title, rows, tables, notes }. Only the first 32 MiB is read and at most 200
 * checksum errors are listed. No DOM. Loaded as a classic script (window.UVStreamRecords) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('../misc/miscBytes.js'));
    else root.UVStreamRecords = factory(root.UVMiscBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    const MAX_READ = 32 * 1048576;
    const MAX_ERRORS = 200;

    const hex8 = (n) => '0x' + (n >>> 0).toString(16).toUpperCase().padStart(8, '0');

    /** Hex digits of `s` as bytes, or null when the text is not an even run of hex digits. */
    function hexToBytes(s) {
        if (s.length % 2 || !/^[0-9A-Fa-f]*$/.test(s)) return null;
        const out = new Uint8Array(s.length / 2);
        for (let i = 0; i < out.length; i++) out[i] = parseInt(s.substr(i * 2, 2), 16);
        return out;
    }

    /** Which record format the text is, from its first non-blank line: 'ihex', 'srec' or null. */
    function detect(bytes) {
        const head = B.ascii(bytes, 0, Math.min(bytes.length, 256)).replace(/^[\s.]+/, '');
        if (/^:[0-9A-Fa-f]{2}/.test(head)) return 'ihex';
        if (/^S[0-9]/.test(head)) return 'srec';
        return null;
    }

    /** Sorts the placed segments [start, length] and merges the ones that touch or overlap. */
    function mergeRanges(segments) {
        const sorted = segments.slice().sort((a, b) => a[0] - b[0]);
        const ranges = [];
        let overlap = 0;
        for (const [start, length] of sorted) {
            const last = ranges[ranges.length - 1];
            if (last && start <= last[1]) {
                if (start < last[1]) overlap += Math.min(last[1], start + length) - start;
                last[1] = Math.max(last[1], start + length);
            } else ranges.push([start, start + length]);
        }
        return { ranges, overlap };
    }

    function finish(m, kind, state) {
        const { ranges, overlap } = mergeRanges(state.segments);
        const covered = ranges.reduce((a, r) => a + (r[1] - r[0]), 0);
        m.rows.push(['Records', String(state.records)], ['Data bytes', String(state.bytes)], ['Address ranges', String(ranges.length)],
            ['Bytes covered', String(covered)], ['Checksum errors', String(state.errors.length + state.errorOverflow)],
            ['Other errors', String(state.malformed.length)]);
        if (state.entry !== null) m.rows.push(['Entry point', state.entry]);
        if (ranges.length) m.rows.push(['Lowest address', hex8(ranges[0][0])], ['Highest address', hex8(ranges[ranges.length - 1][1] - 1)]);
        if (overlap) m.rows.push(['Overlapping bytes', String(overlap)]);
        B.addTable(m, 'Address ranges', ['Start', 'End', 'Length'], ranges.map((r) => [hex8(r[0]), hex8(r[1] - 1), String(r[1] - r[0])]), ranges.length);
        if (state.errors.length) B.addTable(m, 'Checksum errors', ['Line', 'Stored', 'Expected'], state.errors, state.errors.length + state.errorOverflow);
        if (state.malformed.length) B.addTable(m, 'Lines that are not valid records', ['Line', 'Problem'], state.malformed, state.malformed.length);
        if (state.truncated) m.notes.push('Only the first 32 MiB was read.');
        if (!state.ended) m.notes.push(kind === 'ihex' ? 'The file has no end-of-file record (type 01).' : 'The file has no termination record (S7, S8 or S9).');
        if (overlap) m.notes.push('Some records write to the same address twice. The later record would win when the image is loaded.');
        m.notes.push('Only the record structure is read. The data bytes are not interpreted as code.');
        return m;
    }

    const newState = (bytes) => ({ segments: [], records: 0, bytes: 0, errors: [], errorOverflow: 0, malformed: [], entry: null, ended: false, truncated: bytes.length > MAX_READ });

    function lineList(bytes) {
        const text = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, MAX_READ)));
        return text.split(/\r\n|\n|\r/);
    }

    function noteError(state, line, stored, expected) {
        if (state.errors.length < MAX_ERRORS) state.errors.push([String(line), stored, expected]); else state.errorOverflow++;
    }

    function noteBad(state, line, why) {
        if (state.malformed.length < MAX_ERRORS) state.malformed.push([String(line), why]);
    }

    function parseIntelHex(bytes) {
        const m = B.model('Intel HEX file');
        const state = newState(bytes);
        let upper = 0;
        let segmentShift = 0;
        lineList(bytes).forEach((raw, index) => {
            const line = raw.trim();
            if (!line) return;
            const n = index + 1;
            if (state.ended) { noteBad(state, n, 'a record after the end-of-file record'); return; }
            if (line[0] !== ':') { noteBad(state, n, 'the line does not start with a colon'); return; }
            const rec = hexToBytes(line.slice(1));
            if (!rec || rec.length < 5) { noteBad(state, n, 'not a whole number of hex bytes, or shorter than 5 bytes'); return; }
            const count = rec[0];
            if (rec.length !== count + 5) { noteBad(state, n, 'the length field says ' + count + ' data bytes but the line has ' + (rec.length - 5)); return; }
            state.records++;
            let sum = 0;
            for (let i = 0; i < rec.length - 1; i++) sum = (sum + rec[i]) & 0xff;
            const expected = (256 - sum) & 0xff;
            if (expected !== rec[rec.length - 1]) noteError(state, n, rec[rec.length - 1].toString(16).toUpperCase().padStart(2, '0'), expected.toString(16).toUpperCase().padStart(2, '0'));
            const address = (rec[1] << 8) | rec[2];
            const type = rec[3];
            const data = rec.subarray(4, 4 + count);
            if (type === 0) {
                state.segments.push([(upper + segmentShift + address) >>> 0, count]);
                state.bytes += count;
            } else if (type === 1) state.ended = true;
            else if (type === 2 && count === 2) { segmentShift = ((data[0] << 8) | data[1]) * 16; upper = 0; }
            else if (type === 4 && count === 2) { upper = ((data[0] << 8) | data[1]) * 65536; segmentShift = 0; }
            else if (type === 3 && count === 4) state.entry = 'CS:IP ' + ((data[0] << 8) | data[1]).toString(16).toUpperCase().padStart(4, '0') + ':' + ((data[2] << 8) | data[3]).toString(16).toUpperCase().padStart(4, '0');
            else if (type === 5 && count === 4) state.entry = 'EIP ' + hex8(((data[0] << 24) | (data[1] << 16) | (data[2] << 8) | data[3]) >>> 0);
            else if (type > 5 || [2, 3, 4, 5].includes(type)) noteBad(state, n, 'record type ' + type + ' with ' + count + ' data bytes is not valid');
        });
        if (!state.records && !state.malformed.length) throw new Error('The file has no Intel HEX records.');
        return finish(m, 'ihex', state);
    }

    const SREC_ADDRESS = { 0: 2, 1: 2, 2: 3, 3: 4, 5: 2, 6: 3, 7: 4, 8: 3, 9: 2 };

    function parseSrec(bytes) {
        const m = B.model('Motorola S-record file');
        const state = newState(bytes);
        let header = '';
        lineList(bytes).forEach((raw, index) => {
            const line = raw.trim();
            if (!line) return;
            const n = index + 1;
            if (!/^S[0-9]/.test(line)) { noteBad(state, n, 'the line does not start with S and a digit'); return; }
            const type = Number(line[1]);
            const rec = hexToBytes(line.slice(2));
            if (!rec || rec.length < 3 || !(type in SREC_ADDRESS)) { noteBad(state, n, 'not a valid S-record'); return; }
            if (rec.length !== rec[0] + 1) { noteBad(state, n, 'the count field says ' + rec[0] + ' bytes but the line has ' + (rec.length - 1)); return; }
            const width = SREC_ADDRESS[type];
            if (rec.length < 1 + width + 1) { noteBad(state, n, 'too short for its address'); return; }
            state.records++;
            let sum = 0;
            for (let i = 0; i < rec.length - 1; i++) sum += rec[i];
            const expected = ~sum & 0xff;
            if (expected !== rec[rec.length - 1]) noteError(state, n, rec[rec.length - 1].toString(16).toUpperCase().padStart(2, '0'), expected.toString(16).toUpperCase().padStart(2, '0'));
            let address = 0;
            for (let i = 0; i < width; i++) address = address * 256 + rec[1 + i];
            const data = rec.subarray(1 + width, rec.length - 1);
            if (type === 0) header = B.ascii(data, 0, data.length);
            else if (type >= 1 && type <= 3) { state.segments.push([address, data.length]); state.bytes += data.length; }
            else if (type >= 7) { state.entry = hex8(address); state.ended = true; }
        });
        if (!state.records && !state.malformed.length) throw new Error('The file has no S-records.');
        if (header) m.rows.push(['Header text', B.clean(header, 100)]);
        return finish(m, 'srec', state);
    }

    function parseHexFile(bytes) {
        const kind = detect(bytes);
        if (kind === 'ihex') return parseIntelHex(bytes);
        if (kind === 'srec') return parseSrec(bytes);
        throw new Error('The file does not start like an Intel HEX or Motorola S-record file.');
    }

    return { parseHexFile, parseIntelHex, parseSrec, detect, mergeRanges };
});
