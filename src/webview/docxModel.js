/* Paragraph model of word/document.xml, used to edit a Word file in place.
 *
 * The document stays a string. A tokenizer finds every top level paragraph and the model records its span, its text
 * and whether it is safe to edit. Edits are spliced back into the string, so every byte outside a changed paragraph
 * (and every byte of a paragraph that was not touched) stays exactly as it was. A paragraph is editable only when
 * it holds nothing but plain runs (text, tabs, line breaks), bookmarks and spell-check marks. Fields, tracked
 * changes, comments, footnote references, content controls, equations, drawings, hyperlinks, text boxes and section
 * breaks make a paragraph read-only: it is kept as it is and the view marks it.
 *
 * No DOCTYPE, entity declaration or unknown entity is accepted, nesting is capped, and no network is used.
 * Loaded as a classic script (window.UVDocxModel) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVDocxModel = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Budgets: nesting depth and paragraph count (above the count the document opens read-only). */
    const LIMITS = { depth: 200, paragraphs: 100000 };

    class DocxXmlError extends Error {}
    const fail = (message) => { throw new DocxXmlError(message); };

    const TAG_RE = /<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[^\s=/>"']+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y;
    const BAD_ENTITY = /&(?!(?:#x[0-9a-fA-F]+|#[0-9]+|lt|gt|amp|quot|apos);)/;
    const NO_TRACK = new Set(['ins', 'del', 'moveFrom', 'moveTo', 'pPrChange', 'rPrChange', 'sectPr', 'sectPrChange', 'numberingChange']);
    const ANCESTOR_LOCK = new Set(['sdt', 'sdtContent', 'txbxContent', 'ins', 'del', 'moveFrom', 'moveTo', 'AlternateContent', 'Choice', 'Fallback', 'customXml']);
    const SKIP_TEXT = new Set(['del', 'delText', 'instrText', 'moveFrom', 'delInstrText']);
    const PARA_KIDS = new Set(['pPr', 'r', 'bookmarkStart', 'bookmarkEnd', 'proofErr']);
    const RPR_ORDER = ['rStyle', 'rFonts', 'b', 'bCs', 'i', 'iCs', 'caps', 'smallCaps', 'strike', 'dstrike', 'outline', 'shadow', 'emboss', 'imprint', 'noProof', 'snapToGrid', 'vanish', 'webHidden', 'color', 'spacing', 'w', 'kern', 'position', 'sz', 'szCs', 'highlight', 'u', 'effect', 'bdr', 'shd', 'fitText', 'vertAlign', 'rtl', 'cs', 'em', 'lang', 'eastAsianLayout', 'specVanish', 'oMath'];
    const AFTER_JC = ['textDirection', 'textAlignment', 'textboxTightWrap', 'outlineLvl', 'divId', 'cnfStyle', 'rPr', 'sectPr', 'pPrChange'];

    const localName = (name) => name.slice(name.indexOf(':') + 1);
    const prefixOf = (name) => (name.includes(':') ? name.slice(0, name.indexOf(':') + 1) : '');

    // ---- tokenizer ---------------------------------------------------------

    /** Calls `cb` for each token: open, close, self, text or skip (comment, processing instruction). */
    function scan(xml, cb) {
        let i = 0;
        const n = xml.length;
        while (i < n) {
            if (xml.charCodeAt(i) !== 60) {
                let j = xml.indexOf('<', i);
                if (j < 0) j = n;
                cb({ t: 'text', start: i, end: j });
                i = j;
                continue;
            }
            if (xml.startsWith('<!--', i)) {
                const j = xml.indexOf('-->', i + 4);
                if (j < 0) fail('Unterminated comment.');
                cb({ t: 'skip', start: i, end: j + 3 });
                i = j + 3;
            } else if (xml.startsWith('<![CDATA[', i)) {
                const j = xml.indexOf(']]>', i + 9);
                if (j < 0) fail('Unterminated CDATA section.');
                cb({ t: 'cdata', start: i, end: j + 3 });
                i = j + 3;
            } else if (xml.startsWith('<?', i)) {
                const j = xml.indexOf('?>', i + 2);
                if (j < 0) fail('Unterminated processing instruction.');
                cb({ t: 'skip', start: i, end: j + 2 });
                i = j + 2;
            } else if (xml.startsWith('<!', i)) {
                fail('DOCTYPE and entity declarations are not allowed.');
            } else {
                TAG_RE.lastIndex = i;
                const m = TAG_RE.exec(xml);
                if (!m) fail('Malformed tag.');
                const closing = m[1] === '/';
                if (closing && (m[4] || m[3].trim())) fail('Malformed closing tag.');
                cb({ t: closing ? 'close' : m[4] ? 'self' : 'open', name: m[2], start: i, end: i + m[0].length });
                i += m[0].length;
            }
        }
    }

    function decodeText(raw) {
        if (BAD_ENTITY.test(raw)) fail('Unknown entity.');
        return raw.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|lt|gt|amp|quot|apos);/g, (m, e) => {
            if (e === 'lt') return '<';
            if (e === 'gt') return '>';
            if (e === 'amp') return '&';
            if (e === 'quot') return '"';
            if (e === 'apos') return "'";
            const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
            if (!(code >= 0 && code <= 0x10ffff)) fail('Bad character reference.');
            return String.fromCodePoint(code);
        });
    }

    /** Text of a raw element body, resolving entities and CDATA. */
    function bodyText(raw) {
        let out = '';
        let rest = raw;
        while (rest) {
            const at = rest.indexOf('<![CDATA[');
            if (at < 0) { out += decodeText(rest); break; }
            out += decodeText(rest.slice(0, at));
            const end = rest.indexOf(']]>', at);
            if (end < 0) fail('Unterminated CDATA section.');
            out += rest.slice(at + 9, end);
            rest = rest.slice(end + 3);
        }
        return out;
    }

    /** Builds a small tree of one element (a paragraph, run or property list) from its raw text. */
    function buildTree(raw) {
        const stack = [];
        let top = null;
        scan(raw, (tok) => {
            if (tok.t === 'open' || tok.t === 'self') {
                const node = { name: tok.name, local: localName(tok.name), start: tok.start, openEnd: tok.end, closeStart: tok.t === 'self' ? tok.end : -1, end: tok.end, self: tok.t === 'self', children: [] };
                if (stack.length) stack[stack.length - 1].children.push(node);
                else if (top) fail('More than one root element.');
                else top = node;
                if (tok.t === 'open') {
                    if (stack.length >= LIMITS.depth) fail('Nesting is too deep.');
                    stack.push(node);
                }
            } else if (tok.t === 'close') {
                const node = stack.pop();
                if (!node || node.name !== tok.name) fail('Mismatched closing tag.');
                node.closeStart = tok.start;
                node.end = tok.end;
            } else if (stack.length) {
                stack[stack.length - 1].children.push({ text: true, kind: tok.t, start: tok.start, end: tok.end });
            }
        });
        if (stack.length || !top) fail('The paragraph is not well formed.');
        return top;
    }

    // ---- finding paragraphs --------------------------------------------------

    /** The prefix (with its colon, or empty) bound to the WordprocessingML namespace on the root element. */
    function wordPrefix(xml) {
        const root = /<[A-Za-z_][^>]*>/.exec(xml.replace(/^\s*<\?xml[^>]*\?>/, ''));
        const m = root && /\sxmlns(?::([\w.-]+))?\s*=\s*["']http:\/\/schemas\.openxmlformats\.org\/wordprocessingml\/2006\/main["']/.exec(root[0]);
        if (!m) fail('This is not a transitional WordprocessingML document.');
        return m[1] ? m[1] + ':' : '';
    }

    /**
     * Finds the top level paragraphs (those not inside another paragraph) of a document part.
     * @returns {Array<{start:number,end:number,ancestorLock:boolean,parentId:number,parentLocal:string}>}
     */
    function findParagraphs(xml) {
        const wp = wordPrefix(xml);
        const spans = [];
        const stack = [];
        let serial = 0;
        let paraDepth = 0;
        scan(xml, (tok) => {
            if (tok.t === 'text' || tok.t === 'skip' || tok.t === 'cdata') return;
            if (tok.t === 'close') {
                const node = stack.pop();
                if (!node || node.name !== tok.name) fail('Mismatched closing tag.');
                if (node.para) {
                    paraDepth--;
                    if (paraDepth === 0) spans.push({ start: node.paraStart, end: tok.end, ancestorLock: node.ancestorLock, parentId: node.parentId, parentLocal: node.parentLocal });
                }
                return;
            }
            const local = localName(tok.name);
            const isPara = tok.name === wp + 'p';
            const parent = stack[stack.length - 1];
            if (tok.t === 'self') {
                if (isPara && paraDepth === 0) {
                    spans.push({ start: tok.start, end: tok.end, ancestorLock: stack.some((s) => ANCESTOR_LOCK.has(s.local)), parentId: parent ? parent.id : 0, parentLocal: parent ? parent.local : '' });
                }
                return;
            }
            if (stack.length >= LIMITS.depth) fail('Nesting is too deep.');
            const node = { name: tok.name, local, id: ++serial };
            if (isPara) {
                node.para = true;
                if (paraDepth === 0) {
                    node.paraStart = tok.start;
                    node.ancestorLock = stack.some((s) => ANCESTOR_LOCK.has(s.local));
                    node.parentId = parent ? parent.id : 0;
                    node.parentLocal = parent ? parent.local : '';
                }
                paraDepth++;
            }
            stack.push(node);
        });
        if (stack.length) fail('The document is not well formed.');
        if (spans.length > LIMITS.paragraphs) fail('The document has too many paragraphs to edit.');
        return spans;
    }

    // ---- paragraph analysis --------------------------------------------------

    function allTextOf(node, raw) {
        if (node.text) return '';
        if (SKIP_TEXT.has(node.local)) return '';
        if (node.local === 't') return node.self ? '' : bodyText(raw.slice(node.openEnd, node.closeStart));
        if (node.local === 'tab') return '\t';
        if (node.local === 'br' || node.local === 'cr') return '\n';
        return node.children.map((c) => allTextOf(c, raw)).join('');
    }

    function collectNames(node, set) {
        if (node.text) return;
        set.add(node.local);
        node.children.forEach((c) => collectNames(c, set));
    }

    /** Reads a run: its open tag, properties, text parts and whether it holds only plain content. */
    function analyseRun(node, raw) {
        const run = { start: node.start, end: node.end, name: node.name, openRaw: raw.slice(node.start, node.openEnd), rPrRaw: '', parts: [], text: '', plain: true, contentStart: node.openEnd, contentEnd: node.closeStart };
        if (node.self) { run.contentEnd = node.openEnd; return run; }
        let sawElement = false;
        for (const c of node.children) {
            if (c.text) {
                if (c.kind === 'skip' || raw.slice(c.start, c.end).trim() !== '') run.plain = false;
                continue;
            }
            const first = !sawElement;
            sawElement = true;
            if (c.local === 'rPr' && first) {
                run.rPrRaw = raw.slice(c.start, c.end);
                run.contentStart = c.end;
            } else if (c.local === 't') {
                if (c.children.some((x) => !x.text)) run.plain = false;
                else run.parts.push({ k: 't', v: c.self ? '' : bodyText(raw.slice(c.openEnd, c.closeStart)) });
            } else if (c.local === 'tab' && c.self) {
                run.parts.push({ k: 'tab', v: '\t' });
            } else if (c.local === 'cr' && c.self) {
                run.parts.push({ k: 'br', v: '\n' });
            } else if (c.local === 'br' && c.self) {
                const attrs = raw.slice(c.start, c.openEnd).replace(/^<[^\s/>]+/, '').replace(/\/>$/, '').trim();
                if (attrs && !/^[\w:]*type\s*=\s*["']textWrapping["']$/.test(attrs)) run.plain = false;
                else run.parts.push({ k: 'br', v: '\n' });
            } else if (c.local === 'lastRenderedPageBreak') {
                // a cached hint from the last layout: no text, no effect
            } else {
                run.plain = false;
            }
        }
        run.text = run.parts.map((p) => p.v).join('');
        return run;
    }

    /**
     * Describes one paragraph given its raw text: where its parts are, its text and whether it can be edited.
     * @param {string} raw
     */
    function analyseParagraph(raw) {
        const p = buildTree(raw);
        const names = new Set();
        collectNames(p, names);
        let locked = [...names].some((n) => NO_TRACK.has(n));
        const pieces = [];
        let text = '';
        for (const c of p.children) {
            if (c.text) {
                if (c.kind === 'skip' || raw.slice(c.start, c.end).trim() !== '') locked = true;
                pieces.push({ kind: 'other', start: c.start, end: c.end });
            } else if (!PARA_KIDS.has(c.local)) {
                locked = true;
                pieces.push({ kind: 'other', start: c.start, end: c.end });
            } else if (c.local === 'pPr') {
                pieces.push({ kind: 'pPr', start: c.start, end: c.end });
            } else if (c.local === 'r') {
                const run = analyseRun(c, raw);
                if (!run.plain) locked = true;
                text += run.text;
                pieces.push({ kind: 'run', start: c.start, end: c.end, run });
            } else {
                pieces.push({ kind: 'other', start: c.start, end: c.end });
            }
        }
        if (text.endsWith('\n') || text.includes(' ')) locked = true;
        return {
            name: p.name, self: p.self, openRaw: p.self ? raw.slice(0, p.openEnd).replace(/\s*\/>$/, '>') : raw.slice(0, p.openEnd),
            bodyStart: p.openEnd, bodyEnd: p.self ? p.openEnd : p.closeStart, pieces, text, locked,
            allText: allTextOf(p, raw),
        };
    }

    // ---- the model ---------------------------------------------------------------

    /**
     * Parses a document part and lists its paragraphs.
     * @param {string} xml the content of word/document.xml
     * @returns {{xml: string, paras: Array<object>}}
     */
    function createModel(xml) {
        if (typeof xml !== 'string') fail('The document part is not text.');
        const spans = findParagraphs(xml);
        const paras = spans.map((s, index) => {
            const a = analyseParagraph(xml.slice(s.start, s.end));
            return { index, start: s.start, end: s.end, locked: s.ancestorLock || a.locked, text: a.text, allText: a.allText, parentId: s.parentId, parentLocal: s.parentLocal, rendered: true };
        });
        return { xml, paras };
    }

    // ---- building XML ----------------------------------------------------------

    // The control characters are the point: they are the ones XML 1.0 forbids.
    // eslint-disable-next-line no-control-regex
    const INVALID_XML_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
    const escapeText = (s) => s.replace(INVALID_XML_CHARS, '�').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    /** Run content for `text`: text in w:t (always xml:space preserve), tabs and line breaks as their own elements. */
    function contentXml(text, pre) {
        return text.split(/(\t|\n)/).filter((s) => s !== '').map((s) => (s === '\t' ? `<${pre}tab/>` : s === '\n' ? `<${pre}br/>` : `<${pre}t xml:space="preserve">${escapeText(s)}</${pre}t>`)).join('');
    }

    const runClose = (run) => `</${run.name}>`;
    const runRaw = (run, text, rPrRaw) => `${run.openRaw}${rPrRaw === undefined ? run.rPrRaw : rPrRaw}${contentXml(text, prefixOf(run.name))}${runClose(run)}`;
    const assemble = (a, parts) => `${a.openRaw}${parts.join('')}</${a.name}>`;

    function commonPrefix(a, b) {
        const m = Math.min(a.length, b.length);
        let i = 0;
        while (i < m && a.charCodeAt(i) === b.charCodeAt(i)) i++;
        if (i > 0 && (a.charCodeAt(i - 1) & 0xfc00) === 0xd800) i--;
        return i;
    }

    function commonSuffix(a, b) {
        const m = Math.min(a.length, b.length);
        let i = 0;
        while (i < m && a.charCodeAt(a.length - 1 - i) === b.charCodeAt(b.length - 1 - i)) i++;
        if (i > 0 && (a.charCodeAt(a.length - i) & 0xfc00) === 0xdc00) i--;
        return i;
    }

    /** Gives each run piece its text offsets. */
    function withOffsets(a) {
        let pos = 0;
        return a.pieces.map((piece) => {
            const out = Object.assign({}, piece, { tStart: pos });
            if (piece.kind === 'run') pos += piece.run.text.length;
            out.tEnd = pos;
            return out;
        });
    }

    /**
     * Rewrites a paragraph so its text is `newText`, changing only the runs that overlap the edit. The first affected
     * run keeps its properties and receives the inserted text. Returns `raw` itself when nothing changed.
     */
    function patchParagraph(raw, newText) {
        const a = analyseParagraph(raw);
        if (a.locked) fail('This paragraph cannot be edited.');
        const old = a.text;
        if (old === newText) return raw;
        const pre = commonPrefix(old, newText);
        const suf = commonSuffix(old.slice(pre), newText.slice(pre));
        const delEnd = old.length - suf;
        const ins = newText.slice(pre, newText.length - suf);
        const pieces = withOffsets(a);
        const runs = pieces.filter((p) => p.kind === 'run');
        let host = null;
        if (ins !== '') {
            // Replacing text takes the formatting of the first replaced character; typing takes that of the character before.
            host = (delEnd > pre ? runs.find((p) => p.tStart <= pre && pre < p.tEnd) : runs.find((p) => p.tStart < pre && pre <= p.tEnd)) || runs.find((p) => p.tEnd > p.tStart) || null;
        }
        const out = [];
        for (const piece of pieces) {
            if (piece.kind !== 'run' || piece.tEnd === piece.tStart && piece !== host) {
                out.push(raw.slice(piece.start, piece.end));
                continue;
            }
            const run = piece.run;
            const before = piece.tStart < pre ? old.slice(piece.tStart, Math.min(piece.tEnd, pre)) : '';
            const after = piece.tEnd > delEnd ? old.slice(Math.max(piece.tStart, delEnd), piece.tEnd) : '';
            const next = before + (piece === host ? ins : '') + after;
            if (next === run.text) out.push(raw.slice(piece.start, piece.end));
            else if (next !== '') out.push(runRaw(run, next));
        }
        if (ins !== '' && !host) {
            const pfx = prefixOf(a.name);
            out.push(`<${pfx}r>${contentXml(ins, pfx)}</${pfx}r>`);
        }
        return assemble(a, out);
    }

    const stripIds = (openRaw) => openRaw.replace(/\s+[\w-]+:(?:paraId|textId)="[^"]*"/g, '');

    /** Splits one paragraph at a text offset into two, dividing a run in two where needed and copying the properties. */
    function splitParagraph(raw, offset) {
        const a = analyseParagraph(raw);
        if (a.locked) fail('This paragraph cannot be edited.');
        const total = a.text.length;
        const first = [];
        const second = [];
        let pPrRaw = '';
        for (const piece of withOffsets(a)) {
            const slice = raw.slice(piece.start, piece.end);
            if (piece.kind === 'pPr') { pPrRaw = slice; first.push(slice); continue; }
            if (piece.kind !== 'run') {
                (piece.tStart < offset || offset >= total ? first : second).push(slice);
                continue;
            }
            const run = piece.run;
            if (piece.tEnd <= offset && (piece.tEnd > piece.tStart || piece.tStart < offset || offset >= total)) first.push(slice);
            else if (piece.tStart >= offset) second.push(slice);
            else {
                const cut = offset - piece.tStart;
                first.push(runRaw(run, run.text.slice(0, cut)));
                second.push(runRaw(run, run.text.slice(cut)));
            }
        }
        return [assemble(a, first), `${stripIds(a.openRaw)}${pPrRaw}${second.join('')}</${a.name}>`];
    }

    /** Appends the runs of `rawB` to `rawA`. The first paragraph keeps its properties. */
    function mergeParagraphs(rawA, rawB) {
        const a = analyseParagraph(rawA);
        const b = analyseParagraph(rawB);
        if (a.locked || b.locked) fail('This paragraph cannot be edited.');
        const parts = a.pieces.map((p) => rawA.slice(p.start, p.end));
        b.pieces.filter((p) => p.kind !== 'pPr').forEach((p) => parts.push(rawB.slice(p.start, p.end)));
        return assemble(a, parts);
    }

    // ---- formatting --------------------------------------------------------------

    function parseProps(raw, name) {
        if (!raw) return { open: `<${name}>`, close: `</${name}>`, kids: [] };
        const tree = buildTree(raw);
        const open = tree.self ? raw.replace(/\s*\/>$/, '>') : raw.slice(0, tree.openEnd);
        return { open, close: `</${tree.name}>`, kids: tree.children.filter((c) => !c.text).map((c) => ({ local: c.local, raw: raw.slice(c.start, c.end) })) };
    }

    function insertOrdered(kids, item, order) {
        const rank = (local) => { const i = order.indexOf(local); return i < 0 ? Infinity : i; };
        const mine = rank(item.local);
        const at = kids.findIndex((k) => rank(k.local) > mine);
        if (at < 0) kids.push(item); else kids.splice(at, 0, item);
    }

    const VAL_OFF = /^(0|false|off|none)$/i;
    const hasOn = (el) => { const m = /\bval\s*=\s*["']([^"']*)["']/.exec(el.raw); return !m || !VAL_OFF.test(m[1]); };
    const FLAGS = { b: ['b', 'bCs'], i: ['i', 'iCs'], strike: ['strike'], u: ['u'] };

    /** The run property elements to write for `spec`, as raw strings with their local names. */
    function runElements(spec, pre) {
        const el = (local, attrs) => ({ local, raw: `<${pre}${local}${attrs}/>` });
        if (FLAGS[spec.prop]) {
            if (spec.prop === 'u') return [el('u', ` ${pre}val="${spec.on ? 'single' : 'none'}"`)];
            return FLAGS[spec.prop].map((l) => el(l, spec.on ? '' : ` ${pre}val="0"`));
        }
        if (spec.prop === 'sz') {
            const v = Math.round(Number(spec.value));
            if (!(v >= 2 && v <= 1638)) fail('Bad font size.');
            return [el('sz', ` ${pre}val="${v}"`), el('szCs', ` ${pre}val="${v}"`)];
        }
        if (spec.prop === 'color') {
            if (!/^[0-9A-Fa-f]{6}$/.test(spec.value)) fail('Bad colour.');
            return [el('color', ` ${pre}val="${spec.value.toUpperCase()}"`)];
        }
        if (spec.prop === 'font') {
            const f = String(spec.value);
            // eslint-disable-next-line no-control-regex
            if (!/^[^<>&"'\u0000-\u001F]{1,64}$/.test(f)) fail('Bad font name.');
            return [el('rFonts', ` ${pre}ascii="${f}" ${pre}hAnsi="${f}" ${pre}eastAsia="${f}" ${pre}cs="${f}"`)];
        }
        return fail('Unknown format.');
    }

    function mutateRPr(rPrRaw, spec, pre) {
        const props = parseProps(rPrRaw, `${pre}rPr`);
        const items = runElements(spec, pre);
        const names = new Set(items.map((i) => i.local));
        props.kids = props.kids.filter((k) => !names.has(k.local));
        items.forEach((item) => insertOrdered(props.kids, item, RPR_ORDER));
        return props.open + props.kids.map((k) => k.raw).join('') + props.close;
    }

    /** Whether every character of a run in [start, end) has the property switched on directly (styles are not read). */
    function rangeHasFlag(raw, start, end, prop) {
        const a = analyseParagraph(raw);
        const runs = withOffsets(a).filter((p) => p.kind === 'run' && p.tEnd > p.tStart && p.tStart < end && p.tEnd > start);
        if (!runs.length) return false;
        return runs.every((p) => {
            const kids = parseProps(p.run.rPrRaw, 'r').kids.filter((k) => k.local === FLAGS[prop][0]);
            return kids.length > 0 && hasOn(kids[0]) && (prop !== 'u' || !/val\s*=\s*["']none["']/.test(kids[0].raw));
        });
    }

    /** Applies a run property to the characters [start, end) of a paragraph, splitting runs at the edges. */
    function formatParagraph(raw, start, end, spec) {
        const a = analyseParagraph(raw);
        if (a.locked) fail('This paragraph cannot be edited.');
        if (!(start < end)) return raw;
        const pre = prefixOf(a.name);
        const out = [];
        for (const piece of withOffsets(a)) {
            const slice = raw.slice(piece.start, piece.end);
            if (piece.kind !== 'run' || piece.tEnd <= piece.tStart || piece.tEnd <= start || piece.tStart >= end) { out.push(slice); continue; }
            const run = piece.run;
            const from = Math.max(start, piece.tStart) - piece.tStart;
            const to = Math.min(end, piece.tEnd) - piece.tStart;
            const rPr = mutateRPr(run.rPrRaw, spec, pre);
            if (from === 0 && to === run.text.length) {
                out.push(`${run.openRaw}${rPr}${raw.slice(run.contentStart, run.contentEnd)}${runClose(run)}`);
                continue;
            }
            if (from > 0) out.push(runRaw(run, run.text.slice(0, from)));
            out.push(runRaw(run, run.text.slice(from, to), rPr));
            if (to < run.text.length) out.push(runRaw(run, run.text.slice(to)));
        }
        return assemble(a, out);
    }

    const JC_VALUES = { left: 'left', center: 'center', right: 'right', justify: 'both' };

    /** Sets the alignment of a paragraph (left, center, right or justify). */
    function alignParagraph(raw, align) {
        if (!JC_VALUES[align]) fail('Unknown alignment.');
        const a = analyseParagraph(raw);
        if (a.locked) fail('This paragraph cannot be edited.');
        const pre = prefixOf(a.name);
        const jc = { local: 'jc', raw: `<${pre}jc ${pre}val="${JC_VALUES[align]}"/>` };
        const parts = a.pieces.map((p) => raw.slice(p.start, p.end));
        const at = a.pieces.findIndex((p) => p.kind === 'pPr');
        if (at < 0) {
            parts.unshift(`<${pre}pPr>${jc.raw}</${pre}pPr>`);
        } else {
            const props = parseProps(parts[at], `${pre}pPr`);
            props.kids = props.kids.filter((k) => k.local !== 'jc');
            const after = props.kids.findIndex((k) => AFTER_JC.includes(k.local));
            if (after < 0) props.kids.push(jc); else props.kids.splice(after, 0, jc);
            parts[at] = props.open + props.kids.map((k) => k.raw).join('') + props.close;
        }
        return assemble(a, parts);
    }

    // ---- matching the drawn page to the model ---------------------------------------

    const loose = (text) => text.replace(/[\s\u00a0\u2003]+/g, '');
    const WINDOW = 4;

    /**
     * Matches the paragraphs the renderer drew (their text, in order) to the model's paragraphs. A paragraph is
     * matched only when its text agrees, so an edit can never land in the wrong paragraph. Sets `rendered` on each
     * model paragraph; in the uncertain case empty paragraphs become read-only.
     * @param {{paras:Array<object>}} model
     * @param {string[]} texts text of each drawn paragraph
     * @returns {number[]} for each drawn paragraph the model index, or -1 when it could not be matched
     */
    function alignRendered(model, texts) {
        const paras = model.paras;
        const n = paras.length;
        const m = texts.length;
        const map = new Array(m).fill(-1);
        if (n === m && paras.every((p, i) => p.locked || loose(p.text) === loose(texts[i]))) {
            paras.forEach((p, i) => { map[i] = i; p.rendered = true; });
            return map;
        }
        const same = (i, j) => (paras[i].locked ? loose(paras[i].allText) === loose(texts[j]) : loose(paras[i].text) === loose(texts[j]));
        paras.forEach((p) => { p.rendered = false; });
        let i = 0;
        let j = 0;
        while (i < n && j < m) {
            if (same(i, j)) { map[j] = i; paras[i].rendered = true; i++; j++; continue; }
            let hit = false;
            for (let d = 1; d <= WINDOW && !hit; d++) {
                if (j + d < m && same(i, j + d)) { map[j + d] = i; paras[i].rendered = true; i++; j += d + 1; hit = true; }
                else if (i + d < n && !paras[i + d].locked && same(i + d, j)) { map[j] = i + d; paras[i + d].rendered = true; i += d + 1; j++; hit = true; }
            }
            if (hit) continue;
            if (paras[i].locked) { map[j] = i; paras[i].rendered = true; i++; j++; } else i++;
        }
        paras.forEach((p) => { if (p.rendered && !p.locked && p.text === '') p.locked = true; });
        return map;
    }

    // ---- applying edits to the model ------------------------------------------------

    function spliceDocument(model, replacements) {
        let out = '';
        let cursor = 0;
        model.paras.forEach((para, q) => {
            out += model.xml.slice(cursor, para.start);
            const r = replacements[q];
            out += r === null || r === undefined ? model.xml.slice(para.start, para.end) : r.join('');
            cursor = para.end;
        });
        return out + model.xml.slice(cursor);
    }

    /**
     * Brings the document in line with the paragraphs the page shows.
     * @param {{xml:string, paras:Array<object>}} model
     * @param {Array<{key:(number|null), text:string}>} items the page's paragraphs in order; `key` is the model index
     *        the page tagged it with (null when new). A split paragraph appears twice with the same key.
     * @returns {{xml:string, changed:boolean, rendered:boolean[], origin:number[]}|{error:string}} `rendered` and `origin`
     *          describe the new paragraphs in order: whether the page draws it, and the old index it came from (-1 when new)
     */
    function applyDomState(model, items) {
        const paras = model.paras;
        const n = paras.length;
        const groups = new Array(n).fill(null);
        const deleted = new Array(n).fill(false);
        const seen = new Set();
        let ptr = 0;
        let last = -1;
        const dropRange = (from, to) => {
            for (let q = from; q < to; q++) {
                if (!paras[q].rendered) continue;
                if (paras[q].locked) return false;
                deleted[q] = true;
            }
            return true;
        };
        for (const item of items) {
            const k = item.key;
            if (Number.isInteger(k) && k >= 0 && k < n && paras[k].rendered && !seen.has(k)) {
                if (k < ptr) return { error: 'order' };
                if (!dropRange(ptr, k)) return { error: 'locked' };
                ptr = k + 1;
                seen.add(k);
                last = k;
                groups[k] = [item.text];
            } else if (last >= 0 && (k === null || k === last)) {
                groups[last].push(item.text);
            } else {
                return { error: 'order' };
            }
        }
        if (!dropRange(ptr, n)) return { error: 'locked' };
        for (let q = 0; q < n; q++) {
            if (paras[q].locked && groups[q] && groups[q].length !== 1) return { error: 'locked' };
        }

        // Never leave a container (a table cell, the body) without a paragraph: empty the last one instead.
        const byParent = new Map();
        paras.forEach((p, q) => { if (!byParent.has(p.parentId)) byParent.set(p.parentId, []); byParent.get(p.parentId).push(q); });
        byParent.forEach((list) => {
            if (list.every((q) => deleted[q])) {
                const keep = list[list.length - 1];
                deleted[keep] = false;
                groups[keep] = [''];
            }
        });

        const out = new Array(n).fill(null);
        const raw = (q) => model.xml.slice(paras[q].start, paras[q].end);
        const merged = new Set();
        for (let q = 0; q < n; q++) {
            if (!deleted[q] || merged.has(q)) continue;
            let r = q;
            while (r + 1 < n && deleted[r + 1]) r++;
            const p = q - 1;
            if (p < 0 || deleted[p] || paras[p].locked || !groups[p] || groups[p].length !== 1) continue;
            let expected = paras[p].text;
            let sameParent = true;
            for (let i = q; i <= r; i++) { expected += paras[i].text; if (paras[i].parentId !== paras[p].parentId) sameParent = false; }
            if (!sameParent || groups[p][0] !== expected) continue;
            let combined = raw(p);
            for (let i = q; i <= r; i++) { combined = mergeParagraphs(combined, raw(i)); merged.add(i); }
            out[p] = [combined];
            groups[p] = null;
            for (let i = q; i <= r; i++) out[i] = [];
        }
        for (let q = 0; q < n; q++) {
            if (out[q] !== null) continue;
            if (deleted[q]) { out[q] = []; continue; }
            const texts = groups[q];
            if (!texts || paras[q].locked) continue;
            const source = raw(q);
            if (texts.length === 1) {
                const next = patchParagraph(source, texts[0]);
                if (next !== source) out[q] = [next];
                continue;
            }
            const pieces = [];
            let current = source;
            if (texts.join('') === paras[q].text) {
                for (let i = 0; i < texts.length - 1; i++) {
                    const [head, rest] = splitParagraph(current, texts[i].length);
                    pieces.push(head);
                    current = rest;
                }
                pieces.push(current);
            } else {
                const [head, rest] = splitParagraph(patchParagraph(source, texts[0]), texts[0].length);
                pieces.push(head);
                current = rest;
                for (let i = 1; i < texts.length; i++) {
                    const next = patchParagraph(current, texts[i]);
                    if (i < texts.length - 1) {
                        const [h, r] = splitParagraph(next, texts[i].length);
                        pieces.push(h);
                        current = r;
                    } else {
                        pieces.push(next);
                    }
                }
            }
            out[q] = pieces;
        }
        const xml = spliceDocument(model, out);
        const rendered = [];
        const origin = [];
        out.forEach((r, q) => {
            if (r === null) { rendered.push(paras[q].rendered); origin.push(q); } else r.forEach((_, i) => { rendered.push(true); origin.push(i === 0 ? q : -1); });
        });
        return { xml, changed: xml !== model.xml, rendered, origin };
    }

    /**
     * Applies a run property to selection ranges.
     * @param {Array<{para:number,start:number,end:number}>} ranges
     * @param {{prop:string,on?:boolean,value?:string}} spec
     */
    function formatRanges(model, ranges, spec) {
        const out = new Array(model.paras.length).fill(null);
        for (const r of ranges) {
            const para = model.paras[r.para];
            if (!para || para.locked) continue;
            const source = out[r.para] ? out[r.para][0] : model.xml.slice(para.start, para.end);
            out[r.para] = [formatParagraph(source, r.start, r.end, spec)];
        }
        const xml = spliceDocument(model, out);
        return { xml, changed: xml !== model.xml };
    }

    /** Whether every editable character in the ranges has the flag (b, i, u or strike) switched on. */
    function rangesHaveFlag(model, ranges, prop) {
        const usable = ranges.filter((r) => model.paras[r.para] && !model.paras[r.para].locked && r.end > r.start);
        return usable.length > 0 && usable.every((r) => rangeHasFlag(model.xml.slice(model.paras[r.para].start, model.paras[r.para].end), r.start, r.end, prop));
    }

    /** Sets the alignment of the listed paragraphs (indexes into the model). */
    function alignParagraphs(model, indexes, align) {
        const out = new Array(model.paras.length).fill(null);
        for (const q of indexes) {
            const para = model.paras[q];
            if (!para || para.locked) continue;
            out[q] = [alignParagraph(model.xml.slice(para.start, para.end), align)];
        }
        const xml = spliceDocument(model, out);
        return { xml, changed: xml !== model.xml };
    }

    return {
        LIMITS, DocxXmlError, createModel, applyDomState, formatRanges, rangesHaveFlag, alignParagraphs,
        wordPrefix, alignRendered, patchParagraph, splitParagraph, mergeParagraphs, formatParagraph, alignParagraph, analyseParagraph, findParagraphs, escapeText,
    };
});
