/* Report converters, part 3: metadata reports (JSON and text) for machine-learning models, databases, packages, executables, crypto
 * containers and a few small formats. Each report serialises the display model the file's own viewer builds (summary, sections,
 * tables), so the report says what the viewer says and nothing more. Private key material is never written: the viewers do not
 * show it, and UVReportCore.safeText removes anything that looks like it before any text is written. Nothing is executed.
 * Classic script (window.UVReportModels) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        const paths = {
            UVMlDetect: '../ml/mlDetect.js', UVStatParse: '../statdb/statParse.js', UVPkgCore: '../packages/pkgCore.js', UVBinAnalyze: '../binaries/binAnalyze.js',
            UVStreamInspect: '../streams/streamInspect.js', UVSmallFormats: '../small/smallFormats.js', UVKeysAnalyze: '../crypto/analyze.js',
        };
        module.exports = factory(require('./reportCore.js'), (name) => require(paths[name]), require('./reportArrays.js').inflateRaw);
    } else {
        root.UVReportModels = factory(root.UVReportCore, (name) => root[name], (b, max) => root.UVReportArrays.inflateRaw(b, max));
    }
})(typeof self !== 'undefined' ? self : this, function (C, get, inflateRaw) {
    'use strict';

    const { fail } = C;
    const need = (name) => {
        const m = get(name);
        if (!m) fail('FileGrix was updated and this window still has the old version. Reload the window and try again.', 'stale-window');
        return m;
    };

    const ML = ['safetensors', 'onnx', 'tflite', 'gguf', 'pt', 'pth', 'ckpt', 'pkl', 'mlmodel'];
    const STAT = ['duckdb', 'accdb', 'mdb'];
    const BIN = ['so', 'dll', 'exe', 'elf', 'class', 'wasm', 'lib', 'core'];
    const KEYS = ['age', 'asc', 'p12', 'pfx'];
    const EXTENSIONS = Object.freeze(ML.concat(STAT, BIN, KEYS, ['snap', 'dump', 'rsc', 'sha256']));

    const HASH_LINE = /^([A-Fa-f0-9]{32,128})\s+[* ]?(.+)$/;
    const BSD_LINE = /^([A-Za-z0-9-]+) ?\((.+)\) = ([A-Fa-f0-9]{32,128})$/;

    /** A checksum list: "hash  name" (GNU) or "SHA256 (name) = hash" (BSD) lines. */
    function checksumReport(bytes) {
        const text = new TextDecoder('utf-8').decode(bytes.subarray(0, Math.min(bytes.length, 4 * 1024 * 1024)));
        const rows = []; let other = 0;
        for (const line of text.split(/\r?\n/, 50000)) {
            if (!line.trim() || line.startsWith('#')) continue;
            const g = HASH_LINE.exec(line.trim());
            const b = g ? null : BSD_LINE.exec(line.trim());
            if (g) rows.push([g[1].toLowerCase(), g[2], g[1].length * 4 + ' bits']);
            else if (b) rows.push([b[3].toLowerCase(), b[2], b[1]]);
            else other++;
        }
        if (!rows.length) fail('The file has no checksum lines (a hash followed by a file name).');
        const r = C.newReport('Checksum list', 'Checksum list');
        r.summary.push(['Entries', String(rows.length)], ['Lines that are not checksums', String(other)]);
        C.addSection(r, 'Checksums', ['Hash', 'File', 'Algorithm or size'], rows);
        r.notes.push('The hashes are listed as written; the files they name are not read or checked.');
        return r;
    }

    /** The report for a file, or throws a ReportError. */
    async function report(ext, bytes) {
        if (!(bytes instanceof Uint8Array) || !bytes.length) fail('The file is empty.');
        if (bytes.length > C.LIMITS.MAX_BYTES) fail('The file is larger than the ' + Math.round(C.LIMITS.MAX_BYTES / 1048576) + ' MB report limit.', 'too-large');
        const e = String(ext).toLowerCase();
        try {
            if (ML.includes(e)) return C.fromMl(await need('UVMlDetect').analyze(e, bytes, typeof DecompressionStream === 'function' ? inflateRaw : null));
            if (STAT.includes(e)) return C.fromStat(await need('UVStatParse').parse(bytes, e));
            if (e === 'snap') {
                const r = await need('UVPkgCore').open(e, bytes);
                if (!r.ok) fail(r.message);
                return C.fromPkg(r.result);
            }
            if (BIN.includes(e)) return C.fromBin(need('UVBinAnalyze').analyze(bytes, e).model);
            if (e === 'dump') return C.fromMisc(need('UVStreamInspect').inspect(bytes));
            if (e === 'rsc') return C.fromMisc(need('UVSmallFormats').inspect(bytes, 'file.rsc'));
            if (KEYS.includes(e)) {
                const m = await need('UVKeysAnalyze').analyze(bytes);
                if (m.error && !(m.items || []).length) fail(m.error);
                return C.fromCrypto(m);
            }
            if (e === 'sha256') return checksumReport(bytes);
        } catch (err) {
            if (err instanceof C.ReportError) throw err;
            fail(err instanceof Error && err.message ? err.message.slice(0, 300) : 'The file could not be read.');
        }
        return fail('Files of this type have no report.', 'unsupported');
    }

    async function convert(ext, format, bytes) {
        const r = await report(ext, bytes);
        const warnings = ['The report holds the summary and tables the viewer shows. Data inside the file (rows, tensors, code, payloads) is not exported.'].concat(r.warnings.length ? ['The file raised warnings; they are listed in the report.'] : []);
        if (KEYS.includes(String(ext).toLowerCase())) warnings.push('Private key material is never written to a report.');
        return format === 'report-text' ? { data: C.utf8(C.toText(r)), ext: 'txt', warnings } : { data: C.utf8(C.toJson(r)), ext: 'json', warnings };
    }

    return { EXTENSIONS, report, convert, checksumReport };
});
