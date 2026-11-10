/* Small XML helpers shared by the Office editors: text escaping and decoding, element scanning without a DOM and a
 * guard for hostile XML. Scanning uses indexOf, never a backtracking pattern over the whole document, so a crafted file
 * cannot make it slow. Pure. Loaded as a classic script (window.UVOfficeXml) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVOfficeXml = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_XML_CHARS = 16 * 1024 * 1024;

    class OfficeError extends Error {
        constructor(code, message) {
            super(message);
            this.name = 'OfficeError';
            this.code = code;
        }
    }

    /** Refuses XML with a DOCTYPE or entity declaration (entity bombs, external entities) or over the size cap. */
    function assertSafeXml(xml, what) {
        if (typeof xml !== 'string') throw new OfficeError('xml', 'The ' + what + ' part is not text.');
        if (xml.length > MAX_XML_CHARS) throw new OfficeError('xml-size', 'The ' + what + ' part is larger than 16 million characters.');
        if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new OfficeError('xml-hostile', 'The ' + what + ' part declares an entity or document type, which is not allowed.');
        return xml;
    }

    function codePointText(n) {
        if (!Number.isInteger(n) || n < 0 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return '';
        return String.fromCodePoint(n);
    }

    /** Decodes the five predefined entities and numeric references. Any other entity stays as written (none are defined). */
    function decode(text) {
        return String(text).replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|amp|lt|gt|quot|apos);/g, (all, body) => {
            if (body === 'amp') return '&';
            if (body === 'lt') return '<';
            if (body === 'gt') return '>';
            if (body === 'quot') return '"';
            if (body === 'apos') return '\'';
            return codePointText(body[1] === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10));
        });
    }

    /** Removes characters XML 1.0 cannot hold: control characters except tab, newline and return, lone surrogates, U+FFFE and U+FFFF. */
    function cleanXmlText(text) {
        let out = '';
        const s = String(text);
        for (let i = 0; i < s.length; i++) {
            const c = s.charCodeAt(i);
            if (c >= 0xd800 && c <= 0xdbff) {
                const next = s.charCodeAt(i + 1);
                if (next >= 0xdc00 && next <= 0xdfff) { out += s[i] + s[i + 1]; i++; }
            } else if (c >= 0xdc00 && c <= 0xdfff) {
                // lone low surrogate: dropped
            } else if (c === 9 || c === 10 || c === 13 || (c >= 32 && c !== 0xfffe && c !== 0xffff)) {
                out += s[i];
            }
        }
        return out;
    }

    function escapeText(text) {
        return cleanXmlText(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    function escapeAttr(text) {
        return escapeText(text).replace(/"/g, '&quot;');
    }

    /** Index of the next `<tag>` or `<tag ` or `<tag/` at or after `from`, or -1. Does not match longer names such as `<a:pPr` for `a:p`. */
    function findOpen(xml, tag, from) {
        const needle = '<' + tag;
        let at = xml.indexOf(needle, from);
        while (at !== -1) {
            const ch = xml.charCodeAt(at + needle.length);
            if (ch === 62 || ch === 32 || ch === 47 || ch === 9 || ch === 10 || ch === 13) return at;
            at = xml.indexOf(needle, at + 1);
        }
        return -1;
    }

    /**
     * End index (exclusive) of the element that opens at `start`, counting nested elements with the same name.
     * Returns -1 when it never closes. Self-closing elements end at their `/>`.
     */
    function elementEnd(xml, tag, start) {
        const gt = xml.indexOf('>', start);
        if (gt === -1) return -1;
        if (xml.charCodeAt(gt - 1) === 47) return gt + 1;
        const closeTag = '</' + tag + '>';
        let depth = 1;
        let at = gt + 1;
        while (depth > 0) {
            const open = findOpen(xml, tag, at);
            const close = xml.indexOf(closeTag, at);
            if (close === -1) return -1;
            if (open !== -1 && open < close) {
                const g = xml.indexOf('>', open);
                if (g === -1) return -1;
                if (xml.charCodeAt(g - 1) !== 47) depth++;
                at = g + 1;
            } else {
                depth--;
                at = close + closeTag.length;
            }
        }
        return at;
    }

    /** Every top-level element named `tag` between `from` and `to`, as { start, end }. Stops at `limit` elements and throws past it. */
    function elements(xml, tag, from, to, limit) {
        const out = [];
        let at = from || 0;
        const stop = to === undefined ? xml.length : to;
        for (;;) {
            const start = findOpen(xml, tag, at);
            if (start === -1 || start >= stop) return out;
            const end = elementEnd(xml, tag, start);
            if (end === -1 || end > stop) throw new OfficeError('xml-broken', 'An element <' + tag + '> is not closed.');
            out.push({ start, end });
            if (out.length > limit) throw new OfficeError('too-many', 'There are more than ' + limit + ' <' + tag + '> elements.');
            at = end;
        }
    }

    /** Value of an attribute in the opening tag that starts at `start`, decoded, or ''. */
    function attr(xml, start, name) {
        const gt = xml.indexOf('>', start);
        const head = xml.slice(start, gt === -1 ? start + 2048 : Math.min(gt, start + 4096));
        const m = new RegExp('[\\s]' + name.replace(/[:.]/g, '\\$&') + '\\s*=\\s*("([^"]*)"|\'([^\']*)\')').exec(head);
        return m ? decode(m[2] !== undefined ? m[2] : m[3]) : '';
    }

    /** Inflates one zip member and stops with an error as soon as it passes `maxBytes`, so a compressed bomb never fills memory. */
    function readCapped(file, maxBytes) {
        return new Promise((resolve, reject) => {
            const chunks = [];
            let total = 0;
            const stream = file.internalStream('uint8array');
            stream.on('data', (chunk) => {
                total += chunk.length;
                if (total > maxBytes) {
                    stream.pause();
                    reject(new OfficeError('part-size', 'A part of the file is larger than ' + Math.round(maxBytes / (1024 * 1024)) + ' MB when unpacked.'));
                    return;
                }
                chunks.push(chunk);
            });
            stream.on('error', () => reject(new OfficeError('part-damaged', 'A part of the file is damaged.')));
            stream.on('end', () => {
                const out = new Uint8Array(total);
                let at = 0;
                for (const chunk of chunks) { out.set(chunk, at); at += chunk.length; }
                resolve(out);
            });
            stream.resume();
        });
    }

    /** A zip member read as UTF-8 text, capped, then checked with assertSafeXml. */
    async function readXml(zip, path, maxBytes, what) {
        const file = zip.file(path);
        if (!file) throw new OfficeError('missing', 'The file has no ' + path + '.');
        const bytes = await readCapped(file, maxBytes);
        return assertSafeXml(new TextDecoder('utf-8').decode(bytes), what || path);
    }

    return { readCapped, readXml, OfficeError, assertSafeXml, decode, escapeText, escapeAttr, cleanXmlText, findOpen, elementEnd, elements, attr, MAX_XML_CHARS };
});
