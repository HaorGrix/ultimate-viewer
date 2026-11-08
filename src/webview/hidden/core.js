/* Hidden-content inspector, shared core: the finding shape, the run that collects findings, and small helpers.
 *
 * A finding is { id, scanner, severity: 'info'|'warning'|'suspicious', category, where, location, summary, excerpt, detail? }.
 *   where     a human readable place ("Page 3", "Sheet Data, cell B7", "Line 12")
 *   location  the same place for the citation syntax: any of { page, sheet, cell, line, slide, paragraph, entry, offset }
 *   excerpt   at most 300 characters, control and invisible characters made visible as <U+XXXX>
 *
 * A run (createRun) is what every scanner writes into. It caps the number of findings (and says so), lets a long scan
 * hand the thread back every few milliseconds (tick) and stops cleanly when cancelled. Scanners never throw for hostile
 * input: they report what they could not check through run.cover().
 *
 * Classic script (window.UVHiddenCore) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVHiddenCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const RANK = { info: 0, warning: 1, suspicious: 2 };
    const SEVERITIES = ['suspicious', 'warning', 'info'];
    const EXCERPT_MAX = 300;
    const DEFAULT_MAX_FINDINGS = 500;

    /** English names of the categories, in the order the panel lists them. The panel translates them. */
    const CATEGORIES = {
        'agent-instructions': 'Text aimed at AI agents',
        'tag-characters': 'Hidden message in Unicode tag characters',
        'invisible-characters': 'Invisible characters',
        'bidi-controls': 'Text direction controls',
        homoglyphs: 'Look-alike letters from different scripts',
        whitespace: 'Long runs of blank space',
        'hidden-text': 'Hidden, tiny or same-colour text',
        'hidden-element': 'Hidden elements',
        comment: 'Comments',
        'tracked-change': 'Tracked changes',
        'speaker-notes': 'Speaker notes',
        'hidden-sheet': 'Hidden sheets',
        'hidden-row-column': 'Hidden rows and columns',
        'hidden-slide': 'Hidden slides',
        'off-slide': 'Shapes outside the slide',
        'far-cells': 'Cells far from the data',
        'cell-format': 'Cells whose format hides the value',
        layer: 'Hidden layers',
        annotation: 'Annotations',
        'form-field': 'Form fields and content controls',
        attachment: 'Embedded files',
        javascript: 'Scripts',
        action: 'Actions and external references',
        macro: 'Macros and embedded objects',
        'external-reference': 'External references',
        'link-mismatch': 'Links that differ from their text',
        'dangerous-url': 'Risky link types',
        'alt-text': 'Alternative text',
        collapsed: 'Collapsed content',
        'unused-reference': 'Unused link definitions',
        'front-matter': 'Front matter',
        metadata: 'Document properties and metadata',
        'hidden-entry': 'Hidden archive entries',
        'path-traversal': 'Unsafe archive paths',
        'nested-archive': 'Nested archives',
        'odd-name': 'Unusual file names',
        'image-metadata': 'Image metadata',
        'appended-data': 'Data after the end of the file',
        'database-internal': 'Database internals',
        coverage: 'Check coverage',
    };

    class CancelledError extends Error {
        constructor() {
            super('The scan was cancelled.');
            this.name = 'CancelledError';
            this.code = 'cancelled';
        }
    }

    // ---- making text visible ------------------------------------------------------------

    const hex = (cp) => 'U+' + cp.toString(16).toUpperCase().padStart(4, '0');

    function isInvisibleCodePoint(cp) {
        return cp < 0x20 || (cp >= 0x7f && cp <= 0x9f) || cp === 0xad || (cp >= 0x200b && cp <= 0x200f)
            || (cp >= 0x2028 && cp <= 0x202e) || (cp >= 0x2060 && cp <= 0x2064) || (cp >= 0x2066 && cp <= 0x206f)
            || cp === 0xfeff || (cp >= 0xfff9 && cp <= 0xfffb) || (cp >= 0xe0000 && cp <= 0xe007f) || (cp >= 0x180b && cp <= 0x180e) || cp === 0x34f;
    }

    /** Text with control and invisible characters written as <U+XXXX> (newline, tab and return as \n \t \r), cut to `max` characters. */
    function visible(text, max) {
        const limit = max === undefined ? EXCERPT_MAX : max;
        const source = String(text === undefined || text === null ? '' : text);
        let out = '';
        for (const ch of source) {
            const cp = ch.codePointAt(0);
            if (cp === 10) out += '\\n';
            else if (cp === 9) out += '\\t';
            else if (cp === 13) out += '\\r';
            else if (isInvisibleCodePoint(cp)) out += '<' + hex(cp) + '>';
            else out += ch;
            if (out.length > limit + 12) break;
        }
        return out.length > limit ? out.slice(0, limit - 3) + '...' : out;
    }

    /** The ASCII message hidden in Unicode tag characters (U+E0020 to U+E007E), or '' when there is none. */
    function decodeTags(text) {
        let message = '';
        for (const ch of String(text)) {
            const cp = ch.codePointAt(0);
            if (cp >= 0xe0020 && cp <= 0xe007e) message += String.fromCharCode(cp - 0xe0000);
        }
        return message;
    }

    /** Collapses white space and cuts to `max` characters, for a short readable label of some text. */
    function clip(text, max) {
        const flat = String(text === undefined || text === null ? '' : text).replace(/\s+/g, ' ').trim();
        const limit = max || EXCERPT_MAX;
        return flat.length > limit ? flat.slice(0, limit - 3) + '...' : flat;
    }

    // ---- the run -------------------------------------------------------------------------

    /**
     * @param {object} [options]
     * @param {number} [options.maxFindings]  default 500
     * @param {number} [options.sliceMs]      work time before the thread is handed back, default 12
     * @param {() => boolean} [options.isCancelled]
     * @param {() => number} [options.now]
     * @param {() => Promise<void>} [options.yieldFn]
     */
    function createRun(options) {
        const given = {};
        Object.keys(options || {}).forEach((k) => { if (options[k] !== undefined) given[k] = options[k]; });
        const o = Object.assign({
            maxFindings: DEFAULT_MAX_FINDINGS,
            sliceMs: 12,
            isCancelled: () => false,
            now: () => Date.now(),
            yieldFn: () => new Promise((resolve) => setTimeout(resolve, 0)),
        }, given);
        const findings = [];
        const coverage = [];
        const ranks = [0, 0, 0];
        let dropped = 0;
        let counter = 0;
        let last = o.now();
        const run = {
            scanner: 'core',
            findings,
            coverage,
            get capped() { return dropped > 0; },
            get dropped() { return dropped; },
            maxFindings: o.maxFindings,
            /** Hands the thread back when the current slice is used up, and throws CancelledError when the person cancelled. */
            async tick() {
                if (o.isCancelled()) throw new CancelledError();
                if (o.now() - last >= o.sliceMs) {
                    await o.yieldFn();
                    last = o.now();
                    if (o.isCancelled()) throw new CancelledError();
                }
            },
            /** True when the list is full of suspicious findings, so nothing more can be added: a scanner may stop early. */
            full() { return findings.length >= o.maxFindings && ranks[0] === 0 && ranks[1] === 0; },
            /** Adds a finding. Returns false when it was dropped because the list is full. A more serious finding replaces a less serious one. */
            add(partial) {
                const severity = RANK[partial.severity] === undefined ? 'info' : partial.severity;
                const rank = RANK[severity];
                if (findings.length >= o.maxFindings) {
                    const lowest = ranks[0] > 0 ? 0 : ranks[1] > 0 ? 1 : 2;
                    dropped++;
                    if (rank <= lowest) return false;
                    for (let i = findings.length - 1; i >= 0; i--) {
                        if (RANK[findings[i].severity] === lowest) { ranks[lowest]--; findings.splice(i, 1); break; }
                    }
                }
                const finding = {
                    id: run.scanner + '-' + (++counter),
                    scanner: run.scanner,
                    severity,
                    category: partial.category || 'metadata',
                    where: String(partial.where || ''),
                    location: partial.location && typeof partial.location === 'object' ? partial.location : {},
                    summary: clip(partial.summary, 400),
                    excerpt: visible(partial.excerpt === undefined ? '' : partial.excerpt),
                };
                if (partial.detail) finding.detail = String(partial.detail).slice(0, 2000);
                findings.push(finding);
                ranks[rank]++;
                return true;
            },
            /** Records what the current scanner looked at and what it could not look at. */
            cover(entry) {
                const existing = coverage.find((c) => c.scanner === run.scanner);
                const checked = (entry && entry.checked) || [];
                const notChecked = (entry && entry.notChecked) || [];
                if (existing) {
                    checked.forEach((c) => { if (!existing.checked.includes(c)) existing.checked.push(c); });
                    notChecked.forEach((c) => { if (!existing.notChecked.includes(c)) existing.notChecked.push(c); });
                } else coverage.push({ scanner: run.scanner, checked: checked.slice(), notChecked: notChecked.slice() });
            },
        };
        return run;
    }

    /** A UTF-8 decode that never throws; invalid bytes become U+FFFD. */
    function decodeUtf8(bytes) {
        return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    }

    /** Decodes text bytes: UTF-8 (with or without BOM) or UTF-16 with a BOM. */
    function decodeText(bytes) {
        if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
        if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
        if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return decodeUtf8(bytes.subarray(3));
        return decodeUtf8(bytes);
    }

    /** Inflates zlib (default), raw deflate (`raw` true) or gzip (`raw` 'gzip') data with fflate, refusing to produce more than `cap` bytes. Returns null when it fails or the cap is passed. */
    function inflateCapped(fflate, data, cap, raw) {
        if (!fflate) return null;
        const chunks = [];
        let total = 0;
        let failed = false;
        try {
            const sink = (chunk) => { if (!failed) { total += chunk.length; if (total > cap) failed = true; else chunks.push(chunk); } };
            const stream = raw === 'gzip' ? new fflate.Gunzip(sink) : raw ? new fflate.Inflate(sink) : new fflate.Unzlib(sink);
            const slice = 4096;
            for (let i = 0; i < data.length && !failed; i += slice) stream.push(data.subarray(i, Math.min(data.length, i + slice)), i + slice >= data.length);
        } catch {
            if (!chunks.length) return null;
        }
        if (failed) return null;
        const out = new Uint8Array(total);
        let at = 0;
        for (const c of chunks) { out.set(c, at); at += c.length; }
        return out;
    }

    const lineStarts = (text) => {
        const starts = [0];
        let at = text.indexOf('\n');
        while (at >= 0 && starts.length < 5000000) { starts.push(at + 1); at = text.indexOf('\n', at + 1); }
        return starts;
    };

    /** Maps a character offset to a 1-based line and column, with a binary search over the line starts. */
    function lineLocator(text) {
        let starts = null;
        return (offset) => {
            if (!starts) starts = lineStarts(text);
            let lo = 0;
            let hi = starts.length - 1;
            while (lo < hi) {
                const mid = (lo + hi + 1) >> 1;
                if (starts[mid] <= offset) lo = mid; else hi = mid - 1;
            }
            return { line: lo + 1, column: offset - starts[lo] + 1 };
        };
    }

    /** Column letters to a 1-based number ("A" is 1, "AA" is 27). */
    function columnNumber(letters) {
        let n = 0;
        for (const ch of String(letters).toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
        return n;
    }

    function columnLetters(n) {
        let s = '';
        let v = n;
        while (v > 0) { const r = (v - 1) % 26; s = String.fromCharCode(65 + r) + s; v = Math.floor((v - 1) / 26); }
        return s;
    }

    // ---- web addresses ------------------------------------------------------------------

    /** The host of an http(s) or protocol-relative address, lower case without "www.", or '' for anything else. */
    function hostOf(url) {
        const m = /^\s*(?:https?:)?\/\/(?:[^/?#\s@]+@)?([^/?#\s:]+)/i.exec(url || '');
        return m ? m[1].toLowerCase().replace(/^www\./, '') : '';
    }

    /** The scheme of an address ("javascript", "data", "https"), ignoring control characters used to disguise it, or ''. */
    function urlScheme(url) {
        // Control characters are removed on purpose: browsers ignore them inside a scheme, so "java\tscript:" is still javascript.
        // eslint-disable-next-line no-control-regex
        const m = /^\s*([a-z][a-z0-9+.-]*):/i.exec(String(url).replace(/[\u0000-\u0020]/g, ''));
        return m ? m[1].toLowerCase() : '';
    }

    /**
     * When a link's visible text is itself a web address that names a different host from the link target, returns
     * { shown, target }; otherwise null. "example.com" linking to "evil.test" is the case.
     */
    function linkMismatch(text, url) {
        const m = /^(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:[/?#]\S*)?$/i.exec(String(text).trim());
        const target = hostOf(url);
        if (!m || !target) return null;
        const shown = m[1].toLowerCase();
        if (shown === target || target.endsWith('.' + shown) || shown.endsWith('.' + target)) return null;
        return { shown, target };
    }

    const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');

    return {
        RANK, SEVERITIES, CATEGORIES, EXCERPT_MAX, DEFAULT_MAX_FINDINGS, CancelledError,
        visible, decodeTags, clip, createRun, decodeUtf8, decodeText, inflateCapped, lineLocator,
        columnNumber, columnLetters, plural, hostOf, urlScheme, linkMismatch, isInvisibleCodePoint, hex,
    };
});
