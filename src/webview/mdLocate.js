/* Line helpers for jumping to a place in text: pure functions shared by the Markdown, text and Word viewers.
 * Classic script (window.UVMdLocate) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVMdLocate = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Number of lines in a text. A final line break does not start a new line. An empty text has one line. */
    function lineCount(text) {
        if (text.length === 0) return 1;
        let count = 1;
        for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) count += 1;
        return text.charCodeAt(text.length - 1) === 10 ? count - 1 : count;
    }

    /** Offset of the first character of a one based line, or -1 when the text has no such line. */
    function lineStart(text, line) {
        if (!Number.isInteger(line) || line < 1) return -1;
        if (line > lineCount(text)) return -1;
        let offset = 0;
        for (let current = 1; current < line; current++) offset = text.indexOf('\n', offset) + 1;
        return offset;
    }

    /** One based line that holds a character offset. */
    function lineOfOffset(text, offset) {
        let line = 1;
        const end = Math.min(Math.max(0, offset), text.length);
        for (let i = 0; i < end; i++) if (text.charCodeAt(i) === 10) line += 1;
        return line;
    }

    /** Offsets that select a whole line (without its line break) and an optional last line. */
    function lineRange(text, line, endLine) {
        const start = lineStart(text, line);
        if (start < 0) return null;
        const last = endLine !== undefined ? Math.min(endLine, lineCount(text)) : line;
        const next = lineStart(text, last + 1);
        let end = next < 0 ? text.length : next - 1;
        if (end > start && text.charCodeAt(end - 1) === 10) end -= 1;
        if (end > start && text.charCodeAt(end - 1) === 13) end -= 1;
        return { start, end: Math.max(start, end) };
    }

    /** Heading text compared loosely: trimmed, spaces collapsed, lower case, trailing # marks and simple Markdown marks removed. */
    function normaliseHeading(text) {
        return String(text).replace(/\s+#+\s*$/, '').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
    }

    /** The one based line of a heading in Markdown source (ATX "# Title" or a Setext underline), skipping fenced code. 0 when absent. */
    function findHeadingLine(text, heading) {
        const wanted = normaliseHeading(heading);
        const lines = text.split('\n');
        let fence = null;
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i].replace(/\r$/, '');
            const marker = /^ {0,3}(```+|~~~+)/.exec(line);
            if (marker) {
                if (fence === null) fence = marker[1][0];
                else if (marker[1][0] === fence) fence = null;
                continue;
            }
            if (fence !== null) continue;
            const atx = /^ {0,3}#{1,6}\s+(.*)$/.exec(line);
            if (atx && normaliseHeading(atx[1]) === wanted) return i + 1;
            if (i > 0 && /^ {0,3}(=+|-+)\s*$/.test(line) && lines[i - 1].trim() !== '' && !/^\s*[-*+]\s/.test(lines[i - 1]) && normaliseHeading(lines[i - 1]) === wanted) return i;
        }
        return 0;
    }

    /**
     * Where each top-level block of a Markdown document starts and ends, from the tokens a Markdown lexer made.
     * Blank-line tokens are skipped, so the list lines up with the elements the page draws, one to one in the common case.
     * @returns {{type: string, startLine: number, endLine: number}[]}
     */
    function blockLines(tokens) {
        const blocks = [];
        let line = 1;
        for (const token of tokens) {
            const raw = String(token.raw || '');
            const breaks = (raw.match(/\n/g) || []).length;
            if (token.type !== 'space') {
                const trimmed = raw.replace(/\n+$/, '');
                blocks.push({ type: token.type, startLine: line, endLine: line + (trimmed.match(/\n/g) || []).length });
            }
            line += breaks;
        }
        return blocks;
    }

    /** Index of the block that holds a line, or the last block that starts before it. -1 when there are no blocks. */
    function blockForLine(blocks, line) {
        let found = -1;
        for (let i = 0; i < blocks.length; i++) {
            if (blocks[i].startLine <= line) found = i;
            else break;
        }
        return found;
    }

    return { lineCount, lineStart, lineOfOffset, lineRange, normaliseHeading, findHeadingLine, blockLines, blockForLine };
});
