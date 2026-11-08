/* Hidden-content inspector: the registry that picks the scanners for a file and combines their findings.
 *
 *   UVHidden.scan(input, options)   -> Promise<Result>
 *   UVHidden.scanSnippet(text, options)   a piece of text on its own (for example text about to be sent to an AI assistant)
 *   UVHidden.detect(input)          -> { family, label } without scanning
 *
 * input:   { bytes: Uint8Array, name, ext?, libs?: { JSZip, fflate, XLSX }, entries? }
 * options: { maxFindings = 500, maxBytes, isCancelled, onProgress, sliceMs, yieldFn, now }
 * Result:  { fileName, family, findings, counts: { suspicious, warning, info, total }, capped, dropped, maxFindings,
 *            coverage: [{ scanner, checked, notChecked }], skipped, cancelled, durationMs, bytes }
 *
 * Nothing here reads outside the bytes it is given, runs code from them, or uses the network. A scanner that fails is reported in the coverage
 * and never stops the others. See documentation/Overview.md, "Hidden content inspector".
 *
 * Classic script (window.UVHidden) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./core.js'), require('./textScan.js'), require('./markupScan.js'), require('./wordScan.js'), require('./excelScan.js'), require('./pptxScan.js'), require('./pdfScan.js'), require('./archiveScan.js'), require('./imageScan.js'), require('./sqliteScan.js'));
    } else {
        root.UVHidden = factory(root.UVHiddenCore, root.UVHiddenText, root.UVHiddenMarkup, root.UVHiddenWord, root.UVHiddenExcel, root.UVHiddenPptx, root.UVHiddenPdf, root.UVHiddenArchive, root.UVHiddenImage, root.UVHiddenSqlite);
    }
})(typeof self !== 'undefined' ? self : this, function (Core, Text, Markup, Word, Excel, Pptx, Pdf, Archive, Image, Sqlite) {
    'use strict';

    const LIMITS = { binary: 128 * 1024 * 1024, pdf: 96 * 1024 * 1024, text: 32 * 1024 * 1024 };
    const MARKDOWN_EXT = new Set(['md', 'markdown', 'mdx', 'mdown', 'mkd']);
    const HTML_EXT = new Set(['html', 'htm', 'xhtml', 'svg', 'xml', 'xsl', 'xslt', 'rss', 'atom', 'plist', 'vue', 'svelte']);
    const WORD_EXT = new Set(['docx', 'dotx', 'docm', 'dotm']);
    const SHEET_EXT = new Set(['xlsx', 'xlsm', 'xltx', 'xltm', 'xlam']);
    const OPEN_PACKAGES = new Set(['odt', 'odp', 'odg', 'ott', 'otp', 'epub', 'vsdx', 'xps']);
    const SLIDE_EXT = new Set(['pptx', 'pptm', 'ppsx', 'ppsm', 'potx', 'potm']);

    const LABELS = {
        markdown: 'Markdown', html: 'HTML', word: 'Word document', excel: 'spreadsheet', ods: 'OpenDocument spreadsheet', xls: 'legacy Excel workbook', pptx: 'PowerPoint presentation',
        pdf: 'PDF', archive: 'archive', image: 'image', sqlite: 'SQLite database', text: 'text', office: 'Office file', binary: 'binary file',
    };

    const startsWith = (b, sig, at) => sig.every((v, i) => b[(at || 0) + i] === v);

    function extensionOf(input) {
        const fromExt = String(input.ext || '').toLowerCase().replace(/^\./, '');
        if (fromExt) return fromExt;
        const m = /\.([A-Za-z0-9]+)$/.exec(String(input.name || ''));
        return m ? m[1].toLowerCase() : '';
    }

    function looksLikeText(bytes) {
        if (bytes.length >= 2 && ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))) return true;
        const n = Math.min(bytes.length, 8192);
        for (let i = 0; i < n; i++) if (bytes[i] === 0) return false;
        return true;
    }

    /** What kind of file this is and which scanner family applies. Looks at the content first and the extension second. */
    function detect(input) {
        const bytes = input.bytes || new Uint8Array(0);
        const ext = extensionOf(input);
        const head = bytes.subarray(0, 1024);
        const pdfAt = String.fromCharCode.apply(null, head).indexOf('%PDF-');
        let family = 'binary';
        let kind = '';
        if (pdfAt >= 0) family = 'pdf';
        else if (startsWith(bytes, [0x50, 0x4b, 3, 4]) || startsWith(bytes, [0x50, 0x4b, 5, 6])) {
            const listing = Archive.listZip(bytes);
            const names = new Set((listing.entries || []).map((e) => e.name));
            if (names.has('word/document.xml')) family = 'word';
            else if (names.has('xl/workbook.xml')) family = 'excel';
            else if (names.has('ppt/presentation.xml')) family = 'pptx';
            else if (names.has('content.xml') && (ext === 'ods' || ext === 'ots' || names.has('mimetype'))) family = ext === 'odt' || ext === 'odp' || ext === 'odg' ? 'archive' : 'ods';
            else if (WORD_EXT.has(ext)) family = 'word';
            else if (SHEET_EXT.has(ext)) family = 'excel';
            else if (SLIDE_EXT.has(ext)) family = 'pptx';
            else family = 'archive';
        } else if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) family = ext === 'xls' || ext === 'xlt' ? 'xls' : 'office';
        else if (startsWith(bytes, [0x37, 0x7a, 0xbc, 0xaf]) || (bytes.length >= 512 && Core.decodeUtf8(bytes.subarray(257, 262)) === 'ustar') || startsWith(bytes, [0x1f, 0x8b])) family = 'archive';
        else if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) { family = 'image'; kind = 'png'; }
        else if (startsWith(bytes, [0xff, 0xd8, 0xff])) { family = 'image'; kind = 'jpeg'; }
        else if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) { family = 'image'; kind = 'gif'; }
        else if (bytes.length > 12 && Core.decodeUtf8(bytes.subarray(0, 4)) === 'RIFF' && Core.decodeUtf8(bytes.subarray(8, 12)) === 'WEBP') { family = 'image'; kind = 'webp'; }
        else if (Core.decodeUtf8(bytes.subarray(0, 15)) === 'SQLite format 3') family = 'sqlite';
        else if (looksLikeText(bytes)) family = MARKDOWN_EXT.has(ext) ? 'markdown' : HTML_EXT.has(ext) ? 'html' : 'text';
        return { family, kind, label: LABELS[family] || 'file', ext };
    }

    function limitFor(family) {
        if (family === 'pdf') return LIMITS.pdf;
        if (family === 'text' || family === 'markdown' || family === 'html') return LIMITS.text;
        return LIMITS.binary;
    }

    function finish(findings) {
        const exact = new Map();
        for (const f of findings) {
            const key = f.category + '|' + f.where + '|' + f.excerpt.slice(0, 120) + '|' + f.summary.slice(0, 80);
            const seen = exact.get(key);
            if (!seen || Core.RANK[f.severity] > Core.RANK[seen.severity]) exact.set(key, f);
        }
        const kept = Array.from(exact.values());
        // A visible-text note about wording is redundant when a hidden carrier already reported the same wording.
        const wording = (f) => { const m = /^Pattern: (\S+?)\. Matched wording: "(.*?)"\./.exec(f.detail || ''); return m ? m[1] + '|' + m[2] : ''; };
        const hiddenWording = new Set(kept.filter((f) => f.category === 'agent-instructions' && f.severity === 'suspicious').map(wording));
        const pruned = kept.filter((f) => !(f.category === 'agent-instructions' && f.severity === 'info' && hiddenWording.has(wording(f))));
        const order = Object.keys(Core.CATEGORIES);
        return pruned
            .map((f, index) => ({ f, index }))
            .sort((a, b) => Core.RANK[b.f.severity] - Core.RANK[a.f.severity] || order.indexOf(a.f.category) - order.indexOf(b.f.category) || a.index - b.index)
            .map((x) => x.f);
    }

    function counts(findings) {
        const c = { suspicious: 0, warning: 0, info: 0, total: findings.length };
        findings.forEach((f) => { c[f.severity]++; });
        return c;
    }

    async function guarded(run, name, task) {
        try {
            await task();
        } catch (error) {
            if (error && error.code === 'cancelled') throw error;
            run.scanner = name;
            run.cover({ notChecked: ['this check stopped because of an unexpected problem (' + Core.clip(error && error.message ? error.message : String(error), 100) + ')'] });
        }
    }

    function decodeForText(bytes, run, cap) {
        const slice = bytes.length > cap ? bytes.subarray(0, cap) : bytes;
        if (bytes.length > cap) run.cover({ notChecked: ['text after the first ' + Math.round(cap / 1048576) + ' MB'] });
        return Core.decodeText(slice);
    }

    /** Scans one file. Never throws for hostile input; a cancelled scan returns what it found so far with cancelled: true. */
    async function scan(input, options) {
        const o = options || {};
        const started = (o.now || Date.now)();
        const run = Core.createRun({ maxFindings: o.maxFindings, sliceMs: o.sliceMs, isCancelled: o.isCancelled, now: o.now, yieldFn: o.yieldFn });
        const bytes = input.bytes instanceof Uint8Array ? input.bytes : new Uint8Array(0);
        const found = detect(Object.assign({}, input, { bytes }));
        const result = { fileName: input.name || '', family: found.family, label: found.label, skipped: null, cancelled: false, bytes: bytes.length };
        const cap = o.maxBytes || limitFor(found.family);
        const wrapped = Object.assign({}, input, { bytes, kind: found.kind, libs: input.libs || {} });
        try {
            if (bytes.length > cap && found.family !== 'text' && found.family !== 'markdown' && found.family !== 'html') {
                result.skipped = 'The file is larger than the scan limit (' + Math.round(cap / 1048576) + ' MB), so it was not scanned.';
                run.scanner = 'limit';
                run.cover({ notChecked: [result.skipped] });
            } else {
                const f = found.family;
                if (f === 'text') await guarded(run, 'text', async () => { run.scanner = 'text'; await Text.scanText(decodeForText(bytes, run, cap), run, { hidden: false }); run.cover({ checked: ['invisible and zero-width characters', 'Unicode tag characters', 'text direction controls', 'look-alike letters in one word', 'long runs of blank space', 'instruction-like wording'], notChecked: ['anything a person cannot see that is not text (this file has no layers, comments or styles)'] }); });
                else if (f === 'markdown') await guarded(run, 'markdown', () => Markup.scanMarkdown(decodeForText(bytes, run, cap), run));
                else if (f === 'html') await guarded(run, 'html', () => Markup.scanHtml(decodeForText(bytes, run, cap), run));
                else if (f === 'word') await guarded(run, 'word', () => Word.scanDocx(wrapped, run));
                else if (f === 'excel') await guarded(run, 'excel', () => Excel.scanXlsx(wrapped, run));
                else if (f === 'ods') await guarded(run, 'excel', () => Excel.scanOds(wrapped, run));
                else if (f === 'xls') await guarded(run, 'excel', () => Excel.scanXls(wrapped, run));
                else if (f === 'pptx') await guarded(run, 'pptx', () => Pptx.scanPptx(wrapped, run));
                else if (f === 'pdf') await guarded(run, 'pdf', () => Pdf.scanPdf(Object.assign({}, wrapped, { bytes: pdfAtStart(bytes) }), run));
                else if (f === 'archive') {
                    await guarded(run, 'archive', () => Archive.scanArchive(wrapped, run));
                    if (OPEN_PACKAGES.has(found.ext)) { run.scanner = 'archive'; run.cover({ notChecked: ['the text, comments and hidden formatting inside this ' + found.ext.toUpperCase() + ' file: only the entry names were checked'] }); }
                }
                else if (f === 'image') await guarded(run, 'image', () => Image.scanImage(wrapped, run));
                else if (f === 'sqlite') await guarded(run, 'sqlite', () => Sqlite.scanSqlite(wrapped, run));
                else {
                    run.scanner = 'none';
                    run.cover({ notChecked: [f === 'office' ? 'this is an old binary Word or PowerPoint file; only .xls workbooks are read in the old format' : 'this kind of file has no scanner (it is binary)'] });
                }
                if (['word', 'excel', 'ods', 'pptx'].includes(f)) {
                    const listing = Archive.listZip(bytes);
                    if (listing.entries) Archive.scanPackageNames(listing.entries.map((e) => e.name), run);
                }
            }
        } catch (error) {
            if (error && error.code === 'cancelled') result.cancelled = true;
            else throw error;
        }
        result.findings = finish(run.findings);
        result.counts = counts(result.findings);
        result.capped = run.capped;
        result.dropped = run.dropped;
        result.maxFindings = run.maxFindings;
        result.coverage = run.coverage;
        result.durationMs = (o.now || Date.now)() - started;
        return result;
    }

    /** A PDF may start with junk before the header; scanners read offsets from the header, so hand them the bytes from there. */
    function pdfAtStart(bytes) {
        const at = String.fromCharCode.apply(null, bytes.subarray(0, 1024)).indexOf('%PDF-');
        return at > 0 ? bytes.subarray(at) : bytes;
    }

    /** Scans a piece of text on its own. `hidden: true` says the text came from somewhere a person does not normally read. */
    async function scanSnippet(text, options) {
        const o = options || {};
        const started = (o.now || Date.now)();
        const run = Core.createRun({ maxFindings: o.maxFindings, sliceMs: o.sliceMs, isCancelled: o.isCancelled, now: o.now, yieldFn: o.yieldFn });
        const result = { fileName: o.name || '', family: 'snippet', label: 'text', skipped: null, cancelled: false, bytes: String(text).length };
        try {
            run.scanner = 'text';
            await Text.scanText(String(text), run, { hidden: Boolean(o.hidden) });
            run.cover({ checked: ['invisible and zero-width characters', 'Unicode tag characters', 'text direction controls', 'look-alike letters in one word', 'long runs of blank space', 'instruction-like wording'], notChecked: ['where the text came from: only the characters are checked'] });
        } catch (error) {
            if (error && error.code === 'cancelled') result.cancelled = true;
            else throw error;
        }
        result.findings = finish(run.findings);
        result.counts = counts(result.findings);
        result.capped = run.capped;
        result.dropped = run.dropped;
        result.maxFindings = run.maxFindings;
        result.coverage = run.coverage;
        result.durationMs = (o.now || Date.now)() - started;
        return result;
    }

    return { scan, scanSnippet, detect, LIMITS, finish, counts };
});
