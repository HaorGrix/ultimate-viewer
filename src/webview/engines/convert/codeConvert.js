/* Code and config converters: text and code types into a highlighted HTML page, Markdown with one code block, other text encodings,
 * strict JSON (from JSON, JSONC and JSON5), OpenAPI between JSON and YAML, and the records inside OPML, feeds, XLIFF, RESX, XSD, PO, strings,
 * properties and BibTeX files. This file decides which conversions exist; the work is in codeCore.js, codeRender.js, codeJson.js and codeRecords.js.
 * Contract (see convertExtras.js): targetsFor(ext, bytes) lists [{ format, label, ext }]; convert(ext, format, bytes) returns a promise of
 * { ok: true, ext, data, warnings } or { ok: false, error: { code, message } } and never rejects. Registered as a converter group at the end.
 * Classic script (window.UVCodeConvert) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./codeCore.js'), require('./codeRender.js'), require('./codeJson.js'), require('./codeRecords.js'), () => ({ text: require('./packText.js'), struct: require('../../structConvert.js'), M: require('./docModel.js') }));
    } else root.UVCodeConvert = factory(root.UVCodeCore, root.UVCodeRender, root.UVCodeJson, root.UVCodeRecords, () => ({ text: root.UVPackText, struct: root.UVStructConvert, M: root.UVDocModel }));
})(typeof self !== 'undefined' ? self : this, function (Core, Render, Json, Records, deps) {
    'use strict';

    const JSON_TYPES = Object.freeze({ json: 'json', jsonc: 'jsonc', json5: 'json5' });
    const OPENAPI = Object.freeze(['openapi', 'swagger']);
    const ENCODINGS = ['utf8', 'utf8bom', 'utf16le', 'utf16be', 'latin1', 'cp1252'];
    const ENCODING_FORMAT = /^text-(utf8|utf8bom|utf16le|utf16be|latin1|cp1252)-(lf|crlf)$/;

    const fail = (code, message) => ({ ok: false, error: { code, message } });
    const lower = (ext) => String(ext || '').toLowerCase();

    /** 'json' or 'yaml' by the first character of the file (a byte order mark and spaces are skipped), or '' when unknown. */
    function sniff(bytes) {
        if (!(bytes instanceof Uint8Array)) return '';
        const head = new TextDecoder().decode(bytes.subarray(0, 64)).replace(/^﻿/, '').trimStart();
        if (!head) return '';
        return head[0] === '{' || head[0] === '[' ? 'json' : 'yaml';
    }

    function targetsFor(ext, bytes) {
        const e = lower(ext);
        const out = [];
        const add = (format, label, to) => out.push({ format, label, ext: to });
        if (Core.isCodeType(e)) {
            add('html', 'Syntax-highlighted HTML page (.html)', 'html');
            add('md-code', 'Markdown file with one code block (.md)', 'md');
            const { text } = deps();
            if (text && !text.TEXT_SOURCES.includes(e)) {
                for (const eol of ['lf', 'crlf']) for (const enc of ENCODINGS) add('text-' + enc + '-' + eol, text.ENCODINGS[enc] + ', ' + text.EOLS[eol] + ' line endings', 'txt');
            }
        }
        if (JSON_TYPES[e]) {
            add('json-pretty', e === 'json' ? 'Formatted JSON (.json)' : 'Strict JSON, formatted (.json)', 'json');
            add('json-min', e === 'json' ? 'Minified JSON (.json)' : 'Strict JSON, minified (.json)', 'json');
        }
        if (OPENAPI.includes(e)) {
            const kind = sniff(bytes);
            if (kind !== 'json') add('json', 'JSON (.json)', 'json');
            if (kind !== 'yaml') add('yaml', 'YAML (.yaml)', 'yaml');
        }
        const noun = Records.NOUN[e];
        if (noun) {
            if (Records.CSV_OUT.includes(e)) add('csv', 'CSV of ' + noun + ' (.csv)', 'csv');
            if (Records.JSON_OUT.includes(e)) add('json', 'JSON of ' + noun + ' (.json)', 'json');
            if (Records.MD_OUT.includes(e)) add('md-list', 'Markdown list of ' + noun + ' (.md)', 'md');
        }
        return out;
    }

    function jsonText(ext, format, bytes, warn) {
        const { text, lossy } = Core.readText(bytes);
        if (lossy) warn('The file is not valid UTF-8, so it was read as Windows-1252. Check that the characters look right in the result.');
        const parsed = Json.parse(text, JSON_TYPES[ext] === 'json' ? 'jsonc' : JSON_TYPES[ext]);
        Json.warningsOf(parsed).forEach(warn);
        return Json.stringify(parsed.value, format === 'json-pretty');
    }

    function openapi(ext, format, bytes, warn) {
        const { struct } = deps();
        const { text } = Core.readText(bytes);
        const from = sniff(bytes);
        if (from === format) Core.fail('The file is already ' + format.toUpperCase() + '.', 'unsupported');
        const r = struct.convert(from, format, text);
        if (!r.ok) Core.fail(r.error.message, r.error.code);
        r.warnings.forEach(warn);
        let head = null;
        try { head = from === 'json' ? JSON.parse(text) : JSON.parse(struct.convert('yaml', 'json', text).text); } catch { head = null; }
        if (!head || typeof head !== 'object' || !('openapi' in head || 'swagger' in head)) warn('The file has no "openapi" or "swagger" version field, so it was converted as plain data.');
        return r.text;
    }

    function run(ext, format, bytes, ctxWarn) {
        const e = lower(ext);
        const enc = ENCODING_FORMAT.exec(format);
        if (enc) {
            const { text } = deps();
            const r = text.convertText(bytes, { encoding: enc[1], eol: enc[2] });
            r.warnings.forEach(ctxWarn);
            ctxWarn('The save dialog offers this file type as .txt, so rename the result to .' + e + ' if you need to.');
            return { ext: 'txt', data: r.data };
        }
        if (format === 'html' || format === 'md-code') {
            const { text, lossy } = Core.readText(bytes);
            if (lossy) ctxWarn('The file is not valid UTF-8, so it was read as Windows-1252. Check that the characters look right in the result.');
            const lang = Core.languageOf(e, text.slice(0, 200));
            if (format === 'html') {
                const page = Render.toHtml(text, e, lang);
                page.warnings.forEach(ctxWarn);
                return { ext: 'html', data: Core.encode(page.html) };
            }
            ctxWarn('Only the text is kept, inside one fenced code block. Any line ending style becomes LF.');
            return { ext: 'md', data: Core.encode(Render.toMarkdown(text, lang)) };
        }
        if (format === 'json-pretty' || format === 'json-min') return { ext: 'json', data: Core.encode(jsonText(e, format, bytes, ctxWarn)) };
        if (OPENAPI.includes(e)) return { ext: format, data: Core.encode(openapi(e, format, bytes, ctxWarn)) };
        const { text, lossy } = Core.readText(bytes);
        if (lossy) ctxWarn('The file is not valid UTF-8, so it was read as Windows-1252. Check that the characters look right in the result.');
        const result = Records.read(e, text);
        result.warnings.forEach(ctxWarn);
        if (format === 'csv') {
            const { M } = deps();
            const ctx = M.makeCtx();
            const csv = Records.toCsv(result, ctx);
            ctx.warnings().forEach(ctxWarn);
            return { ext: 'csv', data: Core.encode(csv) };
        }
        if (!result.rows && !result.map) Core.fail('No records were found in the file.', 'empty');
        if (result.rows && !result.rows.length) Core.fail('No records were found in the file.', 'empty');
        if (format === 'json') return { ext: 'json', data: Core.encode(Records.toJson(result, e)) };
        return { ext: 'md', data: Core.encode(Records.toMarkdown(result, 'Records in .' + e + ' file')) };
    }

    /** Converts file bytes. Returns a promise of { ok: true, ext, data, warnings } or { ok: false, error: { code, message } }. Never rejects. */
    async function convert(ext, format, bytes) {
        try {
            const e = lower(ext);
            if (!targetsFor(e, bytes).some((t) => t.format === format)) return fail('unsupported', 'Choose a different target format.');
            if (!(bytes instanceof Uint8Array) || bytes.length === 0) return fail('invalid', 'The file is empty.');
            if (bytes.length > Core.LIMITS.inputBytes) return fail('too-large', 'The file is larger than the conversion limit.');
            const warnings = new Set();
            const result = run(e, format, bytes, (w) => warnings.add(w));
            Core.checkOutput(result.data);
            return { ok: true, ext: result.ext, data: result.data, warnings: Array.from(warnings) };
        } catch (error) {
            if (error instanceof Core.CodeError) return fail(error.code, error.message);
            if (error && error.name === 'DocError') return fail(error.code, error.message);
            if (error && error.name === 'RangeError') return fail('too-large', 'The file is too large or too deeply nested to convert.');
            return fail('internal', 'The conversion failed unexpectedly.');
        }
    }

    const api = { targetsFor, convert };
    if (typeof window !== 'undefined') {
        if (!Array.isArray(window.UVConvertGroups)) window.UVConvertGroups = [];
        window.UVConvertGroups.push({ global: 'UVCodeConvert' });
    }
    return api;
});
