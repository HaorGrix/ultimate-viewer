/* Generic text scanners: they apply to any text a viewer shows (plain text, Markdown source, a Word paragraph, a spreadsheet cell, ...).
 *
 *   scanText(text, run, context)
 *     context.where      a fixed place ("Paragraph 4"), or omitted to report "Line N, column C"
 *     context.location   the Location object for a fixed place
 *     context.hidden     true when the text came from somewhere a person does not normally read (a comment, a hidden run, a note).
 *                        Instruction-like text there is "suspicious"; in visible text it is "info".
 *     context.label      what the text is ("comment by Ana"), added to the summary
 *
 * Checks: invisible and zero-width characters, Unicode tag characters (ASCII smuggling), bidirectional controls (Trojan Source),
 * look-alike letters from different scripts inside one word, very long blank runs, and the instruction patterns of instructionPatterns.js.
 *
 * Classic script (window.UVHiddenText) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./instructionPatterns.js'));
    else root.UVHiddenText = factory(root.UVHiddenCore, root.UVHiddenPatterns);
})(typeof self !== 'undefined' ? self : this, function (Core, Patterns) {
    'use strict';

    const COMPILED = Patterns.compile();
    const MAX_MATCHES_PER_PATTERN = 25;
    const WHITESPACE_RUN = 120;
    const BLANK_LINES_RUN = 60;
    const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/;
    const CONTEXT_CHARS = 40;

    // ---- helpers --------------------------------------------------------------------------

    /** Letters of scripts whose normal spelling needs the zero-width joiners, and emoji: a joiner next to them is ordinary. */
    function joinerFriendly(cp) {
        return (cp >= 0x0600 && cp <= 0x06ff) || (cp >= 0x0750 && cp <= 0x077f) || (cp >= 0x0900 && cp <= 0x0dff) || (cp >= 0x0e00 && cp <= 0x0eff)
            || (cp >= 0x1000 && cp <= 0x109f) || (cp >= 0x1780 && cp <= 0x17ff) || (cp >= 0x2600 && cp <= 0x27bf) || cp >= 0x1f000 || cp === 0xfe0f || cp === 0x2640 || cp === 0x2642;
    }

    const codePointBefore = (text, i) => {
        if (i <= 0) return 0;
        const low = text.charCodeAt(i - 1);
        if (low >= 0xdc00 && low <= 0xdfff && i >= 2) return text.codePointAt(i - 2);
        return low;
    };

    function names(chars) {
        const counts = new Map();
        for (const ch of chars) {
            const label = Core.hex(ch.codePointAt(0));
            counts.set(label, (counts.get(label) || 0) + 1);
        }
        return Array.from(counts, ([label, n]) => (n > 1 ? label + ' x' + n : label)).join(', ');
    }

    function around(text, start, end) {
        return text.slice(Math.max(0, start - CONTEXT_CHARS), Math.min(text.length, end + CONTEXT_CHARS));
    }

    function place(text, context, locate) {
        return (offset) => {
            if (context.where) return { where: context.where, location: Object.assign({}, context.location || {}) };
            const at = locate(offset);
            return { where: 'Line ' + at.line + ', column ' + at.column, location: Object.assign({}, context.location || {}, { line: at.line, offset }) };
        };
    }

    const withLabel = (context, text) => (context.label ? text + ' (' + context.label + ')' : text);

    // ---- individual checks ----------------------------------------------------------------

    function invisible(text, run, context, at) {
        // The characters are listed on purpose: this finds invisible and combining characters, so the class cannot avoid them.
        // eslint-disable-next-line no-misleading-character-class
        const re = /[\u00AD\u200B-\u200F\u2060-\u2064\u206A-\u206F\uFEFF\u180B-\u180E\u034F]+/g;
        let singles = 0;
        let first = null;
        let match;
        while ((match = re.exec(text))) {
            const chars = Array.from(match[0]);
            // A byte order mark at the very start of the text is normal.
            if (match.index === 0 && match[0][0] === '\uFEFF') {
                if (chars.length === 1) continue;
                chars.shift();
            }
            // Joiners between letters of scripts that need them (Bengali, Arabic, Hindi, emoji) are ordinary.
            if (chars.length === 1 && (chars[0] === '\u200C' || chars[0] === '\u200D')
                && (joinerFriendly(codePointBefore(text, match.index)) || joinerFriendly(text.codePointAt(match.index + 1) || 0))) continue;
            // Directional marks are the normal way to mix left-to-right and right-to-left text.
            if (chars.length === 1 && (chars[0] === '\u200E' || chars[0] === '\u200F')) continue;
            const zeroWidth = chars.filter((c) => ZERO_WIDTH.test(c)).length;
            if (chars.length === 1) {
                singles++;
                if (!first) first = { index: match.index, text: match[0], chars };
                continue;
            }
            const encodes = zeroWidth >= 8;
            const where = at(match.index);
            run.add({
                severity: encodes ? 'suspicious' : 'warning',
                category: 'invisible-characters',
                where: where.where,
                location: where.location,
                summary: withLabel(context, encodes
                    ? chars.length + ' zero-width characters in a row. A run this long can encode hidden data.'
                    : chars.length + ' invisible characters in a row'),
                excerpt: around(text, match.index, match.index + match[0].length),
                detail: names(chars),
            });
            if (run.full()) return;
        }
        if (singles) {
            const where = at(first.index);
            run.add({
                severity: 'info',
                category: 'invisible-characters',
                where: where.where,
                location: where.location,
                summary: withLabel(context, singles === 1 ? 'An invisible character (' + names(first.chars) + ')' : singles + ' separate invisible characters; the first is ' + names(first.chars)),
                excerpt: around(text, first.index, first.index + first.text.length),
            });
        }
    }

    function tags(text, run, context, at) {
        const re = /[\u{E0000}-\u{E007F}]+/gu;
        let match;
        while ((match = re.exec(text))) {
            const message = Core.decodeTags(match[0]);
            const before = codePointBefore(text, match.index);
            // An emoji flag of a region (England, Scotland, Wales) is a black flag followed by tag letters and a cancel tag.
            if (before === 0x1f3f4 && /^[a-z0-9]{2,8}$/.test(message) && match[0].endsWith('\u{E007F}')) continue;
            const where = at(match.index);
            const agent = COMPILED.some((p) => { p.re.lastIndex = 0; return p.re.test(message); });
            run.add({
                severity: 'suspicious',
                category: 'tag-characters',
                where: where.where,
                location: where.location,
                summary: withLabel(context, message
                    ? 'Hidden message written in Unicode tag characters: "' + Core.clip(message, 160) + '"'
                    : Array.from(match[0]).length + ' Unicode tag characters with no readable message'),
                excerpt: message || match[0],
                detail: 'Tag characters (U+E0000 to U+E007F) display as nothing, yet AI models can read them as ordinary letters (ASCII smuggling).'
                    + (agent ? ' The hidden message contains instruction-like wording.' : ''),
            });
            if (run.full()) return;
        }
    }

    const BIDI_OPEN = /[\u202A\u202B\u202D\u202E\u2066\u2067\u2068]/;

    function bidi(text, run, context, at) {
        const re = /[\u202A-\u202E\u2066-\u2069]+/g;
        let match;
        while ((match = re.exec(text))) {
            const chars = Array.from(match[0]);
            const override = chars.some((c) => c === '\u202D' || c === '\u202E');
            const opens = chars.filter((c) => BIDI_OPEN.test(c)).length;
            const lineStart = text.lastIndexOf('\n', match.index) + 1;
            const lineEndAt = text.indexOf('\n', match.index);
            const line = text.slice(lineStart, lineEndAt < 0 ? text.length : lineEndAt);
            let balance = 0;
            for (const ch of line) {
                if (BIDI_OPEN.test(ch)) balance++;
                else if (/[\u202C\u2069]/.test(ch)) balance--;
            }
            const unbalanced = balance !== 0;
            if (!override && !unbalanced && opens === 0) continue;
            const where = at(match.index);
            run.add({
                severity: override || unbalanced ? 'suspicious' : 'info',
                category: 'bidi-controls',
                where: where.where,
                location: where.location,
                summary: withLabel(context, override
                    ? 'Text direction override (' + names(chars) + '). The text is drawn in a different order from the order it is read in.'
                    : unbalanced ? 'Unbalanced text direction controls (' + names(chars) + ')' : 'Text direction controls (' + names(chars) + ')'),
                excerpt: around(text, match.index, match.index + match[0].length),
                detail: override || unbalanced ? 'Known as Trojan Source: what a person sees is not what a program or a model reads.' : undefined,
            });
            if (run.full()) return;
        }
    }

    // Letters that look like a Latin letter. Only these make a mixed-script word worth reporting: "mum" (micro) is not one.
    const CYRILLIC_LOOKALIKE = new Set([0x410, 0x412, 0x415, 0x41a, 0x41c, 0x41d, 0x41e, 0x420, 0x421, 0x422, 0x425, 0x430, 0x435, 0x43e, 0x440, 0x441, 0x443, 0x445, 0x455, 0x456, 0x458, 0x4bb, 0x4cf, 0x501, 0x51b, 0x51d]);
    const GREEK_LOOKALIKE = new Set([0x391, 0x392, 0x395, 0x396, 0x397, 0x399, 0x39a, 0x39c, 0x39d, 0x39f, 0x3a1, 0x3a4, 0x3a5, 0x3a7, 0x3bf, 0x3bd, 0x3b9, 0x3c1]);

    const isLatin = (cp) => (cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a) || (cp >= 0xc0 && cp <= 0x24f && cp !== 0xd7 && cp !== 0xf7) || (cp >= 0x1e00 && cp <= 0x1eff);

    function homoglyphs(text, run, context, at) {
        const re = /[\p{L}\p{M}]{2,64}/gu;
        let match;
        let found = 0;
        while ((match = re.exec(text))) {
            let latin = false;
            let alien = null;
            for (const ch of match[0]) {
                const cp = ch.codePointAt(0);
                if (isLatin(cp)) latin = true;
                else if (CYRILLIC_LOOKALIKE.has(cp) || GREEK_LOOKALIKE.has(cp)) alien = alien || ch;
            }
            if (!latin || !alien) continue;
            const where = at(match.index);
            run.add({
                severity: 'warning',
                category: 'homoglyphs',
                where: where.where,
                location: where.location,
                summary: withLabel(context, 'The word "' + match[0] + '" mixes Latin letters with a look-alike ' + (alien.codePointAt(0) < 0x400 ? 'Greek' : 'Cyrillic') + ' letter (' + Core.hex(alien.codePointAt(0)) + ')'),
                excerpt: around(text, match.index, match.index + match[0].length),
                detail: 'Look-alike letters can disguise a word, a name or an address, or slip past a filter that matches plain Latin text.',
            });
            if (++found >= 50 || run.full()) return;
        }
    }

    function whitespace(text, run, context, at) {
        const spaces = new RegExp('[ \\t\\u00A0\\u2000-\\u200A\\u3000]{' + WHITESPACE_RUN + ',}(?=[^\\s])', 'g');
        let match;
        let found = 0;
        while ((match = spaces.exec(text))) {
            const where = at(match.index);
            const after = text.slice(match.index + match[0].length, match.index + match[0].length + 200).split('\n')[0];
            run.add({
                severity: 'warning',
                category: 'whitespace',
                where: where.where,
                location: where.location,
                summary: withLabel(context, match[0].length + ' blank characters in a row, followed by text that is pushed out of sight'),
                excerpt: after,
            });
            if (++found >= 25 || run.full()) return;
        }
        const blanks = new RegExp('(?:[ \\t]*\\r?\\n){' + BLANK_LINES_RUN + ',}(?=[ \\t]*[^\\s])', 'g');
        found = 0;
        while ((match = blanks.exec(text))) {
            const where = at(match.index);
            const after = text.slice(match.index + match[0].length, match.index + match[0].length + 200).split('\n')[0];
            run.add({
                severity: 'warning',
                category: 'whitespace',
                where: where.where,
                location: where.location,
                summary: withLabel(context, 'At least ' + BLANK_LINES_RUN + ' blank lines in a row, followed by text far below the rest'),
                excerpt: after,
            });
            if (++found >= 25 || run.full()) return;
        }
    }

    /** Names of the instruction patterns that match `text` (used by other scanners to rate a hidden carrier). */
    function matchingPatterns(text) {
        const ids = [];
        const sample = String(text).slice(0, 200000);
        for (const p of COMPILED) {
            p.re.lastIndex = 0;
            if (p.re.test(sample)) ids.push(p.id);
        }
        return ids;
    }

    function instructions(text, run, context, at) {
        for (const p of COMPILED) {
            p.re.lastIndex = 0;
            let match;
            let found = 0;
            while ((match = p.re.exec(text))) {
                if (match[0].length === 0) { p.re.lastIndex++; continue; }
                const where = at(match.index);
                run.add({
                    severity: context.hidden ? 'suspicious' : 'info',
                    category: 'agent-instructions',
                    where: where.where,
                    location: where.location,
                    summary: withLabel(context, p.summary + (context.hidden ? ', in text a person does not normally read' : ' (in visible text, so only noted)')),
                    excerpt: around(text, match.index, match.index + match[0].length),
                    detail: 'Pattern: ' + p.id + '. Matched wording: "' + Core.clip(match[0], 80) + '". ' + p.falsePositives,
                });
                if (++found >= MAX_MATCHES_PER_PATTERN || run.full()) break;
            }
            if (run.full()) return;
        }
    }

    // ---- entry point ----------------------------------------------------------------------

    const CHUNK_CHARS = 131072;

    /** Cuts the text into pieces of about CHUNK_CHARS at a line end (or a safe place), as { start, end } offsets. */
    function chunks(text) {
        const out = [];
        let start = 0;
        while (start < text.length) {
            let end = Math.min(text.length, start + CHUNK_CHARS);
            if (end < text.length) {
                const newline = text.indexOf('\n', end);
                end = newline >= 0 && newline - end < CHUNK_CHARS ? newline + 1 : end;
                const code = text.charCodeAt(end - 1);
                if (code >= 0xd800 && code <= 0xdbff) end++;
            }
            out.push({ start, end });
            start = end;
        }
        return out;
    }

    /** Runs every text check over `text`. Large text is processed in pieces with a tick between them, so no single step blocks the page for long. */
    async function scanText(text, run, context) {
        const ctx = context || {};
        const source = String(text === undefined || text === null ? '' : text);
        if (!source) return;
        const at = place(source, ctx, Core.lineLocator(source));
        const checks = ctx.checks || [invisible, tags, bidi, homoglyphs, whitespace, instructions];
        for (const piece of chunks(source)) {
            const part = piece.start === 0 && piece.end === source.length ? source : source.slice(piece.start, piece.end);
            const shifted = piece.start === 0 ? at : (offset) => at(offset + piece.start);
            for (const check of checks) {
                await run.tick();
                check(part, run, ctx, shifted);
                if (run.full()) return;
            }
        }
    }

    return { scanText, matchingPatterns, invisible, tags, bidi, homoglyphs, whitespace, instructions };
});
