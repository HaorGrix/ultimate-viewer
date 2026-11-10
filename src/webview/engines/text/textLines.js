/* Text engine line tools: a line index over one big string, the window of lines to paint, highlight.js output cut into
 * lines, search, and the marks for hidden and control characters. Pure functions, no DOM.
 * Loaded as a classic script (window.UVTextLines) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVTextLines = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** More lines than this are not indexed (the file opens in the preview page instead). */
    const MAX_LINES = 3000000;
    /** A line longer than this is cut on screen; the rest stays in the file. */
    const MAX_LINE_CHARS = 20000;
    /** Most matches kept for one search. */
    const MAX_MATCHES = 20000;
    /** Most lines painted at once: the visible ones plus a margin. */
    const MAX_PAINTED = 400;

    /**
     * Offsets where each line starts. The text uses "\n" only (see textCodec.splitBreaks).
     * @param {string} text
     * @returns {Uint32Array} one entry per line; a text with no content has one empty line
     */
    function buildIndex(text) {
        let count = 1;
        for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) {
            count++;
            if (count > MAX_LINES) throw new Error('The file has more than ' + MAX_LINES.toLocaleString('en-US') + ' lines.');
        }
        const starts = new Uint32Array(count);
        let line = 1;
        for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts[line++] = i + 1;
        return starts;
    }

    /** The text of a line (1-based), without its break. Empty for a line that does not exist. */
    function lineText(text, starts, line) {
        if (line < 1 || line > starts.length) return '';
        const from = starts[line - 1];
        const to = line < starts.length ? starts[line] - 1 : text.length;
        return text.slice(from, to);
    }

    /** The line (1-based) that holds a character offset. */
    function lineOfOffset(starts, offset) {
        let lo = 0;
        let hi = starts.length - 1;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (starts[mid] <= offset) lo = mid; else hi = mid - 1;
        }
        return lo + 1;
    }

    /**
     * The lines to paint for a scroll position: first and last line (1-based, inclusive), never more than MAX_PAINTED.
     * @param {number} scrollTop
     * @param {number} viewport height in pixels
     * @param {number} rowHeight
     * @param {number} count number of lines
     * @param {number} [overscan] extra lines above and below
     */
    function windowRange(scrollTop, viewport, rowHeight, count, overscan) {
        const extra = overscan === undefined ? 20 : overscan;
        if (count <= 0 || rowHeight <= 0) return { first: 1, last: 0 };
        const firstVisible = Math.floor(Math.max(0, scrollTop) / rowHeight);
        const lastVisible = Math.ceil((Math.max(0, scrollTop) + Math.max(0, viewport)) / rowHeight);
        let first = Math.max(0, firstVisible - extra);
        let last = Math.min(count - 1, lastVisible + extra);
        if (last - first + 1 > MAX_PAINTED) last = first + MAX_PAINTED - 1;
        if (first > count - 1) first = count - 1;
        return { first: first + 1, last: last + 1 };
    }

    /** Cuts a line for display. Returns the shown text and how many characters were left out. */
    function clipLine(line) {
        if (line.length <= MAX_LINE_CHARS) return { text: line, hidden: 0 };
        return { text: line.slice(0, MAX_LINE_CHARS), hidden: line.length - MAX_LINE_CHARS };
    }

    const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'", '&#39;': "'" };

    /**
     * Cuts highlight.js output into lines. Each line is a list of [class, text] pieces; the class is the innermost
     * highlight class ('' for plain text). No HTML is kept, so the page builds text nodes only.
     * @param {string} html output of hljs.highlight(...).value for a text with "\n" breaks
     * @returns {Array<Array<[string, string]>>}
     */
    function splitHighlighted(html) {
        const lines = [[]];
        const stack = [];
        const re = /<span class="([^"]*)">|<\/span>|([^<]+)/g;
        let m;
        while ((m = re.exec(html)) !== null) {
            if (m[1] !== undefined) { stack.push(m[1]); continue; }
            if (m[2] === undefined) { stack.pop(); continue; }
            const text = m[2].replace(/&(?:amp|lt|gt|quot|#x27|#39);/g, (e) => ENTITIES[e]);
            const cls = stack.length ? stack[stack.length - 1] : '';
            const parts = text.split('\n');
            for (let i = 0; i < parts.length; i++) {
                if (i > 0) lines.push([]);
                if (parts[i] !== '') lines[lines.length - 1].push([cls, parts[i]]);
            }
        }
        return lines;
    }

    /** Plain lines in the same shape as splitHighlighted, for text that is not highlighted. */
    function plainPieces(line) {
        return line === '' ? [] : [['', line]];
    }

    /** Cuts a line's pieces to a number of characters. Returns the pieces kept and how many characters were left out. */
    function clipPieces(pieces, max) {
        const limit = max === undefined ? MAX_LINE_CHARS : max;
        const kept = [];
        let used = 0;
        let total = 0;
        for (const piece of pieces) total += piece[1].length;
        if (total <= limit) return { pieces, hidden: 0 };
        for (const piece of pieces) {
            if (used >= limit) break;
            const room = limit - used;
            kept.push(piece[1].length <= room ? piece : [piece[0], piece[1].slice(0, room)]);
            used += Math.min(room, piece[1].length);
        }
        return { pieces: kept, hidden: total - limit };
    }

    /**
     * Splits a line's pieces where search matches begin and end.
     * @param {Array<[string, string]>} pieces
     * @param {Array<{ from: number, to: number, current: boolean }>} ranges positions inside the line, sorted, not overlapping
     * @returns {Array<{ text: string, cls: string, hit: '' | 'hit' | 'current' }>}
     */
    function decorate(pieces, ranges) {
        const out = [];
        let offset = 0;
        let r = 0;
        for (const [cls, text] of pieces) {
            let pos = 0;
            while (pos < text.length) {
                while (r < ranges.length && ranges[r].to <= offset + pos) r++;
                const range = ranges[r];
                if (!range || range.from >= offset + text.length) { out.push({ text: text.slice(pos), cls, hit: '' }); break; }
                if (range.from > offset + pos) {
                    out.push({ text: text.slice(pos, range.from - offset), cls, hit: '' });
                    pos = range.from - offset;
                    continue;
                }
                const end = Math.min(text.length, range.to - offset);
                out.push({ text: text.slice(pos, end), cls, hit: range.current ? 'current' : 'hit' });
                pos = end;
            }
            offset += text.length;
        }
        return out;
    }

    const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    /**
     * Finds every place a search text occurs. A plain text search (not a pattern), so no search can run away.
     * @returns {{ matches: number[], truncated: boolean }} offsets of the starts
     */
    function findMatches(text, query, caseSensitive) {
        if (!query) return { matches: [], truncated: false };
        const re = new RegExp(escapeRegExp(query), caseSensitive ? 'g' : 'gi');
        const matches = [];
        let m;
        while ((m = re.exec(text)) !== null) {
            matches.push(m.index);
            if (matches.length >= MAX_MATCHES) return { matches, truncated: true };
            if (m[0].length === 0) re.lastIndex++;
        }
        return { matches, truncated: false };
    }

    /** Index of the match to move to from a position, wrapping around. direction is 1 (next) or -1 (previous). */
    function stepMatch(matches, current, direction) {
        if (matches.length === 0) return -1;
        if (current < 0) return direction > 0 ? 0 : matches.length - 1;
        return (current + direction + matches.length) % matches.length;
    }

    /** The first match at or after a character offset, or 0 when there is none after it. */
    function matchFrom(matches, offset) {
        for (let i = 0; i < matches.length; i++) if (matches[i] >= offset) return i;
        return matches.length ? 0 : -1;
    }

    const COUNT_CAP = 100000;
    const CONTROL_PICTURES_START = 0x2400;

    /** Hidden characters that are not line breaks: zero-width, bidirectional controls, the mark, no-break and other odd spaces. */
    // eslint-disable-next-line no-control-regex
    const HIDDEN_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00a0\u00ad\u061c\u1680\u180e\u2000-\u200f\u2028\u2029\u202a-\u202f\u205f-\u206f\u3000\ufeff\ufff9-\ufffb]/g;
    /** The characters that can change the order text is shown in (Trojan Source). */
    const BIDI_RE = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

    /** What to draw in place of one character: a control picture for the low controls, <U+XXXX> for the rest. */
    function visibleName(ch) {
        const c = ch.codePointAt(0);
        if (c < 0x20) return String.fromCharCode(CONTROL_PICTURES_START + c);
        if (c === 0x7f) return '\u2421';
        return '<U+' + c.toString(16).toUpperCase().padStart(4, '0') + '>';
    }

    /** Count of hidden characters in a text, and how many of them can reorder the display. Counting stops at COUNT_CAP each. */
    function countHidden(text) {
        const count = (re) => {
            re.lastIndex = 0;
            let n = 0;
            while (n < COUNT_CAP && re.exec(text) !== null) n++;
            return n;
        };
        return { hidden: count(HIDDEN_RE), bidi: count(BIDI_RE) };
    }

    /**
     * Cuts a piece of text into parts for "show hidden characters": plain text, a space or tab mark, or a hidden character.
     * @returns {Array<{ text: string, mark: '' | 'space' | 'tab' | 'hidden' }>}
     */
    function markHidden(piece) {
        const out = [];
        let plain = '';
        const flush = () => { if (plain) { out.push({ text: plain, mark: '' }); plain = ''; } };
        for (const ch of piece) {
            if (ch === ' ') { flush(); out.push({ text: '\u00b7', mark: 'space' }); continue; }
            if (ch === '\t') { flush(); out.push({ text: '\u2192', mark: 'tab' }); continue; }
            HIDDEN_RE.lastIndex = 0;
            if (HIDDEN_RE.test(ch)) { flush(); out.push({ text: visibleName(ch), mark: 'hidden' }); continue; }
            plain += ch;
        }
        flush();
        return out;
    }

    return { MAX_LINES, MAX_LINE_CHARS, MAX_MATCHES, MAX_PAINTED, buildIndex, lineText, lineOfOffset, windowRange, clipLine, splitHighlighted, plainPieces, clipPieces, decorate, findMatches, stepMatch, matchFrom, countHidden, markHidden, visibleName };
});
