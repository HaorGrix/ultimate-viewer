/* Finds Markdown inline links, images and reference labels in linear time.
 *
 * A single regular expression for "[text](url "title")" has to try every "[" and run on for as long as the longest allowed address, so a hostile file made
 * of "![a](" repeated costs (number of starts x address length). This reader moves forward through the text with indexOf and remembers where the next
 * bracket, parenthesis, line break and white space are, so every character is looked at a bounded number of times.
 *
 * Classic script (window.UVHiddenMdLinks) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVHiddenMdLinks = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_LABEL = 500;
    const MAX_TITLE = 1000;
    const MAX_URL = 8 * 1024 * 1024;
    const MAX_LINKS = 20000;

    /** A function next(from) for the next index of `needle` at or after `from`. Calls must use a non-decreasing `from`; the answer is remembered between calls. */
    function finder(text, needle) {
        let pos = -2;
        return (from) => {
            if (pos === -1) return -1;
            if (pos < from) pos = text.indexOf(needle, from);
            return pos;
        };
    }

    function whitespaceFinder(text) {
        const re = /\s/g;
        let pos = -2;
        return (from) => {
            if (pos === -1) return -1;
            if (pos < from) { re.lastIndex = from; const m = re.exec(text); pos = m ? m.index : -1; }
            return pos;
        };
    }

    const isBlank = (c) => c === ' ' || c === '\t';

    /** Inline links and images: [{ index, image, label, url, title }]. `index` is where the link (or the "!" of an image) starts. */
    function inlineLinks(text) {
        const out = [];
        const nextJoin = finder(text, '](');
        const nextOpen = finder(text, '[');
        const nextNewline = finder(text, '\n');
        const nextParen = finder(text, ')');
        const nextGt = finder(text, '>');
        const nextSpace = whitespaceFinder(text);
        let from = 0;
        let open = -1;
        while (out.length < MAX_LINKS) {
            const join = nextJoin(from);
            if (join < 0) break;
            from = join + 2;
            // The nearest "[" before the join.
            for (let at = nextOpen(open + 1); at >= 0 && at < join; at = nextOpen(open + 1)) open = at;
            if (open < 0 || join - open > MAX_LABEL) continue;
            const newline = nextNewline(open);
            if (newline >= 0 && newline < join) continue;
            let j = join + 2;
            while (isBlank(text[j])) j++;
            let url;
            let k;
            if (text[j] === '<') {
                const gt = nextGt(j);
                const nl = nextNewline(j);
                if (gt < 0 || (nl >= 0 && nl < gt)) continue;
                url = text.slice(j + 1, gt);
                k = gt + 1;
            } else {
                const paren = nextParen(j);
                if (paren < 0) break;
                const space = nextSpace(j);
                const stop = space >= 0 && space < paren ? space : paren;
                if (stop === j || stop - j > MAX_URL) continue;
                url = text.slice(j, stop);
                k = stop;
            }
            while (isBlank(text[k]) || text[k] === '\n') k++;
            let title = '';
            if (text[k] === '"' || text[k] === "'") {
                const length = text.slice(k + 1, k + 1 + MAX_TITLE).indexOf(text[k]);
                if (length < 0) continue;
                title = text.slice(k + 1, k + 1 + length);
                k += length + 2;
                while (isBlank(text[k]) || text[k] === '\n') k++;
            }
            if (text[k] !== ')') continue;
            const image = text[open - 1] === '!';
            out.push({ index: image ? open - 1 : open, image, label: text.slice(open + 1, join), url, title });
        }
        return out;
    }

    /** Lower-case labels used by reference-style links: "[text][label]", "[label][]" and "[label]". */
    function referenceLabels(text) {
        const used = new Set();
        const nextOpen = finder(text, '[');
        const nextClose = finder(text, ']');
        const nextNewline = finder(text, '\n');
        let at = 0;
        let steps = 0;
        while (steps++ < 2000000) {
            const open = nextOpen(at);
            if (open < 0) break;
            at = open + 1;
            const close = nextClose(at);
            if (close < 0) break;
            const newline = nextNewline(open);
            if (close - open > 300 || (newline >= 0 && newline < close)) continue;
            const label = text.slice(open + 1, close);
            let second = '';
            if (text[close + 1] === '[') {
                const close2 = nextClose(close + 2);
                const nl2 = nextNewline(close + 1);
                if (close2 >= 0 && close2 - close <= 200 && !(nl2 >= 0 && nl2 < close2)) second = text.slice(close + 2, close2);
            }
            used.add((second || label).trim().toLowerCase());
        }
        return used;
    }

    return { inlineLinks, referenceLabels };
});
