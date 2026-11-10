/* Tree reader for .env files and Java .properties files, and the line scanners the editor shares with it. Both formats are a flat
 * list of keys with text values, so the tree is one object of strings. A .env value may be in quotes (a double quoted value
 * can span lines and reads \n \r \t \" \\); an unquoted value stops at " #". A .properties value ends at a line that does not
 * end in a backslash and reads the usual escapes. Nothing is run or expanded: "$VAR" stays text.
 * Pure functions, no DOM. Loaded as a classic script (window.UVTreeKeyValue) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./treeCore.js'), require('./treeEditKit.js'));
    else root.UVTreeKeyValue = factory(root.UVTreeCore, root.UVTreeEditKit);
})(typeof self !== 'undefined' ? self : this, function (Core, Kit) {
    'use strict';

    const ENV_LINE = /^([ \t]*(?:export[ \t]+)?)([A-Za-z_][A-Za-z0-9_.-]*)[ \t]*=[ \t]*/;
    const ENV_ESCAPES = { n: '\n', r: '\r', t: '\t', '"': '"', '\\': '\\' };
    const PROP_ESCAPES = { n: '\n', r: '\r', t: '\t', f: '\f' };

    /**
     * Entries of a .env text: { key, value, quote, keyStart, valStart, valEnd, lineStart, lineEnd }. `valStart`/`valEnd` include
     * the quotes. `problem` is set when a quote is never closed (the entries before it are still returned).
     */
    function scanEnv(text) {
        const lines = Kit.lineTable(text);
        const entries = [];
        let problem = null;
        for (let n = 0; n < lines.length; n++) {
            const L = lines[n];
            const m = ENV_LINE.exec(text.slice(L.start, Math.min(L.end, L.start + Kit.LIMITS.maxKey + 64)));
            if (!m) continue;
            const valStart = L.start + m[0].length;
            const first = text[valStart];
            let valEnd;
            let quote = '';
            let value;
            let lastLine = n;
            if (valStart < L.end && (first === '"' || first === "'")) {
                let j = valStart + 1;
                while (j < text.length && text[j] !== first) j += first === '"' && text[j] === '\\' ? 2 : 1;
                if (j >= text.length) { problem = { message: 'Line ' + (n + 1) + ': a quote is not closed', line: n + 1 }; break; }
                quote = first;
                valEnd = j + 1;
                const raw = text.slice(valStart + 1, j);
                value = first === '"' ? raw.replace(/\\([nrt"\\])/g, (all, c) => ENV_ESCAPES[c]) : raw;
                while (lastLine + 1 < lines.length && lines[lastLine].next <= j) lastLine++;
            } else {
                let rest = text.slice(valStart, L.end);
                const hash = rest.search(/\s#/);
                if (hash >= 0) rest = rest.slice(0, hash);
                rest = rest.replace(/\s+$/, '');
                valEnd = valStart + rest.length;
                value = rest;
            }
            entries.push({ key: m[2], value, quote, keyStart: L.start + m[1].length, valStart, valEnd, lineStart: L.start, lineEnd: lines[lastLine].end });
            n = lastLine;
        }
        return { entries, problem };
    }

    function unescapeProperty(s) {
        return s.replace(/\\(u[0-9a-fA-F]{4}|[\s\S])/g, (all, c) => (c.length === 5 ? String.fromCharCode(parseInt(c.slice(1), 16)) : Object.prototype.hasOwnProperty.call(PROP_ESCAPES, c) ? PROP_ESCAPES[c] : c));
    }

    const oddBackslashes = (s) => { let k = 0; for (let i = s.length - 1; i >= 0 && s[i] === '\\'; i--) k++; return k % 2 === 1; };

    /** Entries of a .properties text: { key, value, keyStart, keyEnd, valStart, valEnd, lineStart, lineEnd }. A value that continues on the next line spans both. */
    function scanProperties(text) {
        const lines = Kit.lineTable(text);
        const entries = [];
        for (let n = 0; n < lines.length; n++) {
            const L = lines[n];
            let i = L.start;
            while (i < L.end && (text[i] === ' ' || text[i] === '\t' || text[i] === '\f')) i++;
            if (i >= L.end || text[i] === '#' || text[i] === '!') continue;
            const keyStart = i;
            while (i < L.end && text[i] !== '=' && text[i] !== ':' && text[i] !== ' ' && text[i] !== '\t' && text[i] !== '\f') i += text[i] === '\\' ? 2 : 1;
            i = Math.min(i, L.end);
            const keyEnd = i;
            while (i < L.end && (text[i] === ' ' || text[i] === '\t' || text[i] === '\f')) i++;
            if (i < L.end && (text[i] === '=' || text[i] === ':')) i++;
            while (i < L.end && (text[i] === ' ' || text[i] === '\t' || text[i] === '\f')) i++;
            const valStart = i;
            let last = n;
            let piece = text.slice(valStart, L.end);
            let joined = '';
            while (oddBackslashes(piece) && last + 1 < lines.length) {
                joined += piece.slice(0, -1);
                last++;
                piece = text.slice(lines[last].start, lines[last].end).replace(/^[ \t\f]+/, '');
            }
            joined += piece;
            entries.push({ key: unescapeProperty(text.slice(keyStart, keyEnd)), value: unescapeProperty(joined), keyStart, keyEnd, valStart, valEnd: lines[last].end, lineStart: L.start, lineEnd: lines[last].end });
            n = last;
        }
        return { entries };
    }

    /** Builds the tree: one object whose children are the entries in file order. Returns a problem (or null). */
    function readKeyValue(text, kind, b) {
        const scan = kind === 'env' ? scanEnv(text.replace(/^\uFEFF/, '')) : scanProperties(text.replace(/^\uFEFF/, ''));
        if (scan.entries.length) {
            const rootNode = b.node('object', null, null);
            for (const entry of scan.entries) b.leaf('string', entry.key, rootNode, entry.value);
        } else b.node('null', null, null, 'no entries');
        return scan.problem ? new Core.SyntaxFail(scan.problem.message, 0) : null;
    }

    return { scanEnv, scanProperties, readKeyValue, unescapeProperty };
});
