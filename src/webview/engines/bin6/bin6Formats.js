/* Parsers for seven binary or special types: Rive animation (riv), MSBuild binary log (binlog), GTA V texture
 * dictionary (ytd), NeuroExplorer data (nex), ZX Spectrum snapshot (sna) and a generic inspector for s7dcl and udt.
 * Each parser takes the file bytes and returns the small-format viewer model { title, rows, tables, notes } (see miscBytes.js).
 * Header and structure only; every result says what is not decoded. Every file is hostile input: reads are range
 * checked (a RangeError means a truncated file), loops are capped, nothing is run or fetched.
 * No DOM. Loaded as a classic script (window.UVBin6Formats) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('../misc/miscBytes.js'));
    else root.UVBin6Formats = factory(root.UVMiscBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    const MAX_RECORDS = 5000000;
    const MAX_TOC = 4096;
    const MAX_VARS = 5000;
    const MAX_STRINGS = 200;

    const fail = (message) => { throw new Error(message); };
    const need = (bytes, n) => { if (bytes.length < n) throw new RangeError('truncated'); };

    // ---- Rive animation -------------------------------------------------------------------------------------------

    /** LEB128 unsigned reader over `bytes`; returns { value, next }. Values over 2^53 are refused. */
    function leb(bytes, at) {
        let value = 0; let scale = 1;
        for (let i = 0; i < 10; i++) {
            if (at + i >= bytes.length) throw new RangeError('truncated');
            const b = bytes[at + i];
            value += (b & 0x7f) * scale;
            if (!(b & 0x80)) return { value, next: at + i + 1 };
            scale *= 128;
        }
        return fail('A variable-length number in the header is too long.');
    }

    const RIVE_FIELDS = ['unsigned integer / bool', 'string / bytes', 'float', 'colour'];

    function parseRiv(bytes) {
        if (bytes.length < 4 || B.ascii(bytes, 0, 4) !== 'RIVE') fail('The file does not start with the RIVE signature.');
        const m = B.model('Rive animation');
        const major = leb(bytes, 4);
        const minor = leb(bytes, major.next);
        const fileId = leb(bytes, minor.next);
        let at = fileId.next;
        const keys = [];
        for (;;) {
            const k = leb(bytes, at);
            at = k.next;
            if (k.value === 0) break;
            if (keys.length >= MAX_TOC) fail('The property table in the header has more than ' + MAX_TOC + ' entries.');
            keys.push(k.value);
        }
        const fieldOf = [];
        let word = 0;
        for (let i = 0; i < keys.length; i++) {
            if (i % 16 === 0) { need(bytes, at + 4); word = B.view(bytes).getUint32(at, true); at += 4; }
            fieldOf.push((word >>> ((i % 16) * 2)) & 3);
        }
        m.rows.push(['Runtime version', major.value + '.' + minor.value], ['File id', String(fileId.value)], ['Size', B.formatBytes(bytes.length)],
            ['Property keys in the header table', String(keys.length)], ['Object data starts at', 'byte ' + at + ' (' + B.formatBytes(bytes.length - at) + ')']);
        B.addTable(m, 'Property table', ['Property key', 'Stored as'], keys.map((k, i) => [String(k), RIVE_FIELDS[fieldOf[i]]]), keys.length,
            'Property keys the file uses that the reader may not know, with the storage type the header gives each one.');
        m.notes.push('The object stream (artboards, shapes, bones, state machines) is not decoded, so object counts are not shown. The header and property table above are read exactly as the Rive runtime reads them.');
        return m;
    }

    // ---- MSBuild binary log ---------------------------------------------------------------------------------------

    const KINDS = ['EndOfFile', 'BuildStarted', 'BuildFinished', 'ProjectStarted', 'ProjectFinished', 'TargetStarted', 'TargetFinished', 'TaskStarted',
        'TaskFinished', 'Error', 'Warning', 'Message', 'TaskCommandLine', 'CriticalBuildMessage', 'ProjectEvaluationStarted', 'ProjectEvaluationFinished',
        'ProjectImported', 'ProjectImportArchive', 'TargetSkipped', 'PropertyReassignment', 'UninitializedPropertyRead', 'EnvironmentVariableRead',
        'PropertyInitialValueSet', 'NameValueList', 'String', 'TaskParameter', 'ResponseFileUsed', 'AssemblyLoad', 'BuildCheckMessage', 'BuildCheckWarning',
        'BuildCheckError', 'BuildCheckTracing', 'BuildCheckAcquisition', 'BuildSubmissionStarted', 'BuildCanceled', 'LoggersRegistered',
        'MSBuildServerLifecycle', 'AssemblyResolutionSearchTrace', 'AssemblyConflictDependencyDetails', 'AssemblyConflictWarning'];
    /** First format version whose event records carry a length prefix (so unknown kinds can be skipped). */
    const FRAMED_FROM = 18;

    /** 7-bit encoded integer (as .NET BinaryWriter writes it); max five bytes. */
    function int7(bytes, at) {
        let value = 0;
        for (let i = 0; i < 5; i++) {
            if (at + i >= bytes.length) throw new RangeError('truncated');
            const b = bytes[at + i];
            value |= (b & 0x7f) << (7 * i);
            if (!(b & 0x80)) return { value: value >>> 0, next: at + i + 1 };
        }
        return fail('A 7-bit encoded number is too long.');
    }

    /**
     * `bytes` is the decompressed stream; `info` carries the gzip container facts { compressed: size, inflated: size }.
     * Walks the record frames and counts record kinds; payloads are not decoded.
     */
    function parseBinlogStream(bytes, info) {
        const m = B.model('MSBuild binary log');
        need(bytes, 4);
        const dv = B.view(bytes);
        const version = dv.getInt32(0, true);
        let at = 4;
        let minReader = null;
        if (version >= FRAMED_FROM) { need(bytes, 8); minReader = dv.getInt32(4, true); at = 8; }
        m.rows.push(['Container', 'gzip, ' + B.formatBytes(info.compressed) + ' packed, ' + B.formatBytes(info.inflated) + ' unpacked'], ['Format version', String(version)]);
        if (minReader !== null) m.rows.push(['Minimum reader version', String(minReader)]);
        if (version < 1 || version > 1000) fail('The format version ' + version + ' is not a plausible binary log version.');
        const counts = new Map();
        let total = 0; let strings = 0; let stoppedAt = null; let ended = false;
        try {
            while (at < bytes.length && total < MAX_RECORDS) {
                const kindRead = int7(bytes, at);
                const kind = kindRead.value;
                at = kindRead.next;
                if (kind === 0) { ended = true; break; }
                if (version < FRAMED_FROM) { stoppedAt = 'Records before format version ' + FRAMED_FROM + ' have no length prefix, so only the version is read.'; break; }
                if (kind === 24) {
                    const len = int7(bytes, at);
                    if (len.next + len.value > bytes.length) throw new RangeError('truncated');
                    at = len.next + len.value;
                    strings++;
                } else {
                    const len = int7(bytes, at);
                    if (len.next + len.value > bytes.length) throw new RangeError('truncated');
                    at = len.next + len.value;
                    counts.set(kind, (counts.get(kind) || 0) + 1);
                }
                total++;
            }
        } catch (error) {
            if (!(error instanceof RangeError)) throw error;
            stoppedAt = 'The log ends in the middle of a record (an interrupted build or a cut file). The counts cover the records before that point.';
        }
        if (!ended && !stoppedAt) stoppedAt = total >= MAX_RECORDS ? 'Counting stopped at ' + MAX_RECORDS + ' records.' : 'The log has no end-of-file record.';
        const events = Array.from(counts.values()).reduce((a, b) => a + b, 0);
        m.rows.push(['Event records', String(events)], ['String records', String(strings)], ['Reached end-of-file record', ended ? 'yes' : 'no']);
        const rows = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).map(([k, n]) => [KINDS[k] || 'Unknown kind ' + k, String(n)]);
        B.addTable(m, 'Events by kind', ['Record kind', 'Count'], rows, rows.length);
        if (stoppedAt) m.notes.push(stoppedAt);
        m.notes.push('Only the container, version and record kinds are read. Event content (projects, targets, tasks, messages, properties, embedded files) is not decoded; use the MSBuild Structured Log Viewer for that.');
        return m;
    }

    // ---- GTA V texture dictionary ---------------------------------------------------------------------------------

    function parseYtd(bytes) {
        need(bytes, 16);
        const dv = B.view(bytes);
        const magic = dv.getUint32(0, true);
        const m = B.model('GTA V texture dictionary (RAGE resource)');
        if (magic !== 0x37435352) fail('The file does not start with the RSC7 resource signature.');
        const version = dv.getUint32(4, true);
        const sys = dv.getUint32(8, true);
        const gfx = dv.getUint32(12, true);
        const hex = (n) => '0x' + n.toString(16).padStart(8, '0');
        m.rows.push(['Signature', 'RSC7'], ['Resource version', String(version)], ['System flags', hex(sys)], ['Graphics flags', hex(gfx)],
            ['Size', B.formatBytes(bytes.length)], ['Payload after header', B.formatBytes(bytes.length - 16)]);
        const head = bytes.length > 16 ? bytes[16] : -1;
        m.rows.push(['First payload bytes', B.hex(bytes, 16, Math.min(bytes.length, 24), ' ')]);
        m.notes.push(head === 0x78 ? 'The payload begins with a zlib marker (78), so it is probably deflate-compressed.' : 'The payload does not begin with a zlib marker; it may be raw deflate or encrypted.');
        m.notes.push('Texture count and texture names are not shown. They sit inside the compressed (and often encrypted) payload, and decoding it is not done here. Only the 16 byte resource header is read.');
        return m;
    }

    // ---- NeuroExplorer .nex (also recognises NEXUS text and ZX Spectrum Next) -----------------------------------

    const NEX_TYPES = ['Neuron', 'Event', 'Interval', 'Waveform', 'Population vector', 'Continuous', 'Marker'];

    function cstr(bytes, start, end) {
        let stop = start;
        while (stop < end && bytes[stop] !== 0) stop++;
        return B.clean(B.utf8(bytes, start, stop), 256);
    }

    function parseNex(bytes) {
        need(bytes, 4);
        const sig = B.ascii(bytes, 0, 4);
        if (sig === '#NEX') {
            const m = B.model('NEXUS file (phylogenetics, text)');
            m.rows.push(['Signature', B.ascii(bytes, 0, 6)], ['Size', B.formatBytes(bytes.length)]);
            m.notes.push('This .nex file is a NEXUS text file. It is plain text and belongs in the text editor; this view does not decode it.');
            return m;
        }
        if (sig === 'Next') {
            const m = B.model('ZX Spectrum Next executable');
            m.rows.push(['Signature', 'Next'], ['Version', B.ascii(bytes, 4, 8)], ['Size', B.formatBytes(bytes.length)]);
            m.notes.push('This .nex file is a ZX Spectrum Next program. Only the signature and version are read; the header fields and banks are not decoded.');
            return m;
        }
        if (sig !== 'NEX1') fail('The file is not a NeuroExplorer file (NEX1), a NEXUS text file or a ZX Spectrum Next program.');
        need(bytes, 284);
        const dv = B.view(bytes);
        const m = B.model('NeuroExplorer data file (NEX1)');
        const nvar = dv.getInt32(280, true);
        const freq = dv.getFloat64(260, true);
        m.rows.push(['Signature', 'NEX1'], ['Version', String(dv.getInt32(4, true))], ['Comment', cstr(bytes, 8, 264) || '(none)'],
            ['Timestamp frequency', Number.isFinite(freq) ? freq + ' Hz' : 'invalid'], ['Start tick', String(dv.getInt32(268, true))],
            ['End tick', String(dv.getInt32(272, true))], ['Variables', String(nvar)]);
        if (nvar < 0 || nvar > 1e6) fail('The variable count ' + nvar + ' is not plausible.');
        const rows = []; let truncated = false;
        const base = 544;
        for (let i = 0; i < Math.min(nvar, MAX_VARS); i++) {
            const at = base + i * 208;
            if (at + 80 > bytes.length) { truncated = true; break; }
            const type = dv.getInt32(at, true);
            rows.push([NEX_TYPES[type] || 'Type ' + type, cstr(bytes, at + 8, at + 72), String(dv.getInt32(at + 72, true)), String(dv.getInt32(at + 76, true))]);
        }
        B.addTable(m, 'Variables', ['Type', 'Name', 'Data offset', 'Count'], rows, nvar);
        if (truncated) m.notes.push('The file ends before every variable header listed in the file header.');
        m.notes.push('Variable headers are read for type, name, data offset and count. Timestamps, waveforms and the remaining header fields are not decoded.');
        return m;
    }

    // ---- ZX Spectrum SNA snapshot ---------------------------------------------------------------------------------

    function parseSna(bytes) {
        const size = bytes.length;
        const is48 = size === 49179;
        const is128 = size === 131103 || size === 147487;
        if (!is48 && !is128) fail('A SNA snapshot is 49179 bytes (48K) or 131103 or 147487 bytes (128K); this file is ' + size + ' bytes.');
        const dv = B.view(bytes);
        const m = B.model(is48 ? 'ZX Spectrum snapshot (48K SNA)' : 'ZX Spectrum snapshot (128K SNA)');
        const h = (n) => n.toString(16).toUpperCase().padStart(4, '0');
        const w = (at) => dv.getUint16(at, true);
        const flags = bytes[19];
        const im = bytes[25];
        m.rows.push(['Model', is48 ? '48K' : '128K'], ['Size', B.formatBytes(size) + ' (' + size + ' bytes)'],
            ['I', B.hex(bytes, 0, 1)], ['Alternate registers', 'HL\'=' + h(w(1)) + ' DE\'=' + h(w(3)) + ' BC\'=' + h(w(5)) + ' AF\'=' + h(w(7))],
            ['Main registers', 'HL=' + h(w(9)) + ' DE=' + h(w(11)) + ' BC=' + h(w(13)) + ' AF=' + h((bytes[22] << 8) | bytes[21])],
            ['Index registers', 'IY=' + h(w(15)) + ' IX=' + h(w(17))], ['R', String(bytes[20])], ['Interrupts enabled (IFF2)', flags & 4 ? 'yes' : 'no'],
            ['Stack pointer', h(w(23))], ['Interrupt mode', im <= 2 ? String(im) : 'invalid (' + im + ')'], ['Border colour', bytes[26] <= 7 ? String(bytes[26]) : 'invalid (' + bytes[26] + ')']);
        m.rows.push(['Memory', is48 ? '49152 bytes (16384 to 65535) held in the file' : '49152 bytes of the current mapping plus banks']);
        if (is48) {
            const sp = w(23);
            if (sp >= 16384 && sp <= 65534) m.rows.push(['Program counter', h(dv.getUint16(27 + sp - 16384, true)) + ' (stored on the stack at the stack pointer)']);
            else m.notes.push('The stack pointer is outside RAM, so the program counter cannot be read from the stack.');
        } else {
            const at = 27 + 49152;
            m.rows.push(['Program counter', h(w(at))], ['Port 7FFD (paging)', B.hex(bytes, at + 2, at + 3)], ['TR-DOS ROM paged', bytes[at + 3] ? 'yes' : 'no'],
                ['Extra 16K banks stored', String((size - at - 4) / 16384)]);
        }
        m.notes.push('Registers and memory size are shown. The memory contents are not disassembled or displayed.');
        return m;
    }

    // ---- Generic inspector (s7dcl, udt) -----------------------------------------------------------------------------

    function entropy(bytes) {
        const n = bytes.length;
        if (!n) return 0;
        const counts = new Uint32Array(256);
        for (let i = 0; i < n; i++) counts[bytes[i]]++;
        let e = 0;
        for (let i = 0; i < 256; i++) if (counts[i]) { const p = counts[i] / n; e -= p * Math.log2(p); }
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
            ? 'The content is plain text. The text editor shows it best; use Open as Text. This view makes no claim about its Siemens meaning.'
            : 'The structure of this file is not decoded. The format could not be confirmed from public documentation, so only generic facts are shown.');
        return m;
    }

    return { parseRiv, parseBinlogStream, parseYtd, parseNex, parseSna, inspect, int7, leb };
});
