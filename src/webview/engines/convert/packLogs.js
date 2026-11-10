/* Log, HAR and packet capture converters for the pack converter: a log file to CSV (line, timestamp, level, message), a HAR file
 * to CSV or a JSON summary, and a pcap or pcapng file to a CSV of its packet summary. Pure logic, no DOM, no network.
 * Time and level detection is the log viewer's (UVLogCore); the packet summary is the capture viewer's (UVStreamPcap), so the
 * CSV holds exactly the packets the viewer lists.
 *
 * Classic script (window.UVPackLogs) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(() => require('../views/logCore.js'), () => require('../streams/streamPcap.js'), () => require('../text/textCodec.js'));
    else root.UVPackLogs = factory(() => root.UVLogCore, () => root.UVStreamPcap, () => root.UVTextCodec);
})(typeof self !== 'undefined' ? self : this, function (logOf, pcapOf, codecOf) {
    'use strict';

    const MIB = 1024 * 1024;
    const MAX_LOG_BYTES = 64 * MIB;
    const MAX_ROWS = 1000000;
    const MAX_HAR_BYTES = 64 * MIB;
    const MAX_HAR_ENTRIES = 100000;
    const MAX_CELL = 4096;
    const MAX_PCAP_BYTES = 128 * MIB;

    class LogPackError extends Error { constructor(message, code) { super(message); this.name = 'LogPackError'; this.code = code || 'invalid'; } }
    const fail = (message, code) => { throw new LogPackError(message, code); };

    function need(getter, message) {
        const lib = getter();
        if (!lib) fail(message, 'unsupported');
        return lib;
    }

    /** CSV text with a guard against spreadsheet formulas: a cell that starts with = + - @ or a tab gets a leading apostrophe. */
    function csv(rows) {
        let guarded = 0;
        let cut = 0;
        const cell = (value) => {
            let text = value === null || value === undefined ? '' : String(value);
            if (text.length > MAX_CELL) { text = text.slice(0, MAX_CELL); cut++; }
            if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) { text = "'" + text; guarded++; }
            return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
        };
        const body = rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
        const warnings = [];
        if (guarded) warnings.push(guarded + ' cell(s) started with = + - or @ and got a leading apostrophe so a spreadsheet does not run them as formulas.');
        if (cut) warnings.push(cut + ' cell(s) were cut at ' + MAX_CELL + ' characters.');
        return { text: body, warnings };
    }

    const result = (rows, extra) => {
        const out = csv(rows);
        return { data: new TextEncoder().encode(out.text), ext: 'csv', warnings: (extra || []).concat(out.warnings) };
    };

    // ---- log -------------------------------------------------------------------------------------------------------------

    const CONTINUATION = /^(\s|at |Caused by:|\.\.\. \d+ more|Traceback|File ")/;

    function logToCsv(bytes) {
        if (!(bytes instanceof Uint8Array) || bytes.length === 0) fail('The file is empty.');
        if (bytes.length > MAX_LOG_BYTES) fail('The file is larger than the conversion limit.', 'too-large');
        const Log = need(logOf, 'The log reader is not available in this editor.');
        const codec = need(codecOf, 'The text reader is not available in this editor.');
        const info = codec.detect(bytes);
        if (info.kind !== 'text') fail(info.kind === 'binary' ? 'This file has binary content, so it is not read as a log.' : info.note || 'This text encoding is not supported.');
        const text = codec.splitBreaks(codec.decode(bytes, info)).text;
        const index = Log.buildIndex(text);
        const records = [];
        let timed = 0;
        let capped = false;
        for (let i = 0; i < index.count; i++) {
            const line = Log.lineAt(text, index.starts, i);
            if (line === '') continue;
            if (records.length && CONTINUATION.test(line) && !Log.findTime(line)) { records[records.length - 1][3] += '\n' + line; continue; }
            if (records.length >= MAX_ROWS) { capped = true; break; }
            const time = Log.findTime(line);
            let message = line;
            let stamp = '';
            if (time) {
                stamp = line.slice(time.index, time.index + time.length);
                message = (line.slice(0, time.index) + line.slice(time.index + time.length)).replace(/^[\s\-:|,[\]]+/, '').trim();
                timed++;
            }
            records.push([i + 1, stamp, Log.findLevel(line), message]);
        }
        if (records.length === 0) fail('The file holds no log lines.');
        const warnings = [];
        if (timed === 0) warnings.push('No timestamps were found, so the timestamp column is empty.');
        if (index.truncated || capped) warnings.push('Only the first ' + records.length + ' log entries were converted.');
        warnings.push('Timestamps are written as they appear in the log, in the log\'s own time zone. Stack trace lines are joined to the entry before them. The level is the one the log viewer detects, empty when a line names none.');
        if (info.lossy) warnings.push('The file is not valid UTF-8, so it was read as Windows-1252.');
        return result([['line', 'timestamp', 'level', 'message']].concat(records), warnings);
    }

    // ---- HAR -------------------------------------------------------------------------------------------------------------

    function readHar(bytes) {
        if (!(bytes instanceof Uint8Array) || bytes.length === 0) fail('The file is empty.');
        if (bytes.length > MAX_HAR_BYTES) fail('The file is larger than the conversion limit.', 'too-large');
        let data;
        try { data = JSON.parse(new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '')); } catch { fail('This file is not valid JSON, so it is not a HAR file.'); }
        const entries = data && data.log && data.log.entries;
        if (!Array.isArray(entries)) fail('This JSON file is not a HAR capture (it has no log.entries list).');
        if (entries.length === 0) fail('The HAR file holds no requests.');
        const warnings = [];
        const list = entries.length > MAX_HAR_ENTRIES ? entries.slice(0, MAX_HAR_ENTRIES) : entries;
        if (entries.length > MAX_HAR_ENTRIES) warnings.push('Only the first ' + MAX_HAR_ENTRIES + ' of ' + entries.length + ' requests were converted.');
        const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
        const rows = list.map((e) => {
            const entry = e && typeof e === 'object' ? e : {};
            const request = entry.request || {};
            const response = entry.response || {};
            const body = num(response.bodySize);
            const content = response.content && num(response.content.size);
            return {
                url: typeof request.url === 'string' ? request.url : '',
                method: typeof request.method === 'string' ? request.method : '',
                status: num(response.status),
                time: num(entry.time) === null ? null : Math.round(entry.time * 100) / 100,
                size: body !== null && body >= 0 ? body : content !== null && content >= 0 ? content : null,
                started: typeof entry.startedDateTime === 'string' ? entry.startedDateTime : '',
            };
        });
        warnings.push('Size is the response body size as stored (after compression); where the capture has none, the decoded content size is used. Empty means the capture did not record it.');
        return { rows, warnings };
    }

    function harToCsv(bytes) {
        const { rows, warnings } = readHar(bytes);
        return result([['url', 'method', 'status', 'time_ms', 'size_bytes', 'started_at']].concat(rows.map((r) => [r.url, r.method, r.status, r.time, r.size, r.started])), warnings);
    }

    function harToJson(bytes) {
        const { rows, warnings } = readHar(bytes);
        const count = (key) => rows.reduce((acc, r) => { const k = String(r[key] === null || r[key] === '' ? 'unknown' : r[key]); acc[k] = (acc[k] || 0) + 1; return acc; }, Object.create(null));
        const top = (key) => rows.filter((r) => r[key] !== null).sort((a, b) => b[key] - a[key]).slice(0, 5).map((r) => ({ url: r.url.slice(0, 500), [key]: r[key] }));
        const started = rows.map((r) => r.started).filter(Boolean).sort();
        const summary = {
            requests: rows.length,
            totalTimeMs: Math.round(rows.reduce((a, r) => a + (r.time || 0), 0) * 100) / 100,
            totalBytes: rows.reduce((a, r) => a + (r.size || 0), 0),
            firstStarted: started[0] || null,
            lastStarted: started[started.length - 1] || null,
            byStatus: count('status'),
            byMethod: count('method'),
            slowest: top('time'),
            largest: top('size'),
        };
        warnings.push('Total time adds up each request\'s own time, so overlapping requests are counted in full.');
        return { data: new TextEncoder().encode(JSON.stringify(summary, null, 2) + '\n'), ext: 'json', warnings };
    }

    // ---- packet capture --------------------------------------------------------------------------------------------------

    function pcapToCsv(bytes) {
        if (!(bytes instanceof Uint8Array) || bytes.length === 0) fail('The file is empty.');
        if (bytes.length > MAX_PCAP_BYTES) fail('The file is larger than the conversion limit.', 'too-large');
        const Pcap = need(pcapOf, 'The packet capture reader is not available in this editor.');
        let model;
        try { model = Pcap.parsePcap(bytes); } catch (error) {
            fail(error instanceof RangeError ? 'The capture is cut short before its first packet.' : error && error.message ? error.message : 'The capture could not be read.', 'corrupt');
        }
        const table = model.tables.find((t) => /packets/i.test(t.title));
        if (!table || table.rows.length === 0) fail('The capture holds no packets.');
        const warnings = [];
        if (table.total > table.rows.length) warnings.push('Only the first ' + table.rows.length + ' of ' + table.total + ' packets are listed, the same as in the viewer.');
        warnings.push('This is a summary of the headers (time, length, protocol, addresses and a short info text). Packet contents are not included.');
        return result([table.columns.slice()].concat(table.rows), warnings);
    }

    return { LogPackError, csv, logToCsv, harToCsv, harToJson, pcapToCsv };
});
