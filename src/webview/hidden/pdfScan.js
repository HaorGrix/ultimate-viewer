/* PDF scanner.
 *
 * Reads the PDF structure itself (objects, object streams, the page tree, content streams) so it runs in Node and in the page without pdf.js and
 * without running anything from the file. It reports annotations and their text, embedded files, JavaScript and other actions, XFA forms, layers
 * that are switched off, document information and XMP metadata, form field values and tooltips, and text that a reader does not see: drawn with
 * text rendering mode 3 (invisible), in white, smaller than 2 pt, outside the page box, or on a hidden layer.
 *
 * What it cannot determine is listed in the coverage: encrypted files are not read; text covered by an image or a shape cannot be told apart from
 * visible text; fonts without a ToUnicode map (CID fonts) cannot be turned into letters; white text is reported without knowing what lies behind it.
 *
 * Classic script (window.UVHiddenPdf) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./textScan.js'));
    else root.UVHiddenPdf = factory(root.UVHiddenCore, root.UVHiddenText);
})(typeof self !== 'undefined' ? self : this, function (Core, Text) {
    'use strict';

    const MAX_OBJECTS = 2000000;
    const MAX_STREAM = 32 * 1024 * 1024;
    const MAX_DECODED_TOTAL = 160 * 1024 * 1024;
    const MAX_PAGES = 3000;
    const MAX_DEPTH = 48;
    const EXECUTABLE = /\.(?:exe|dll|scr|com|bat|cmd|ps1|vbs|vbe|js|jse|wsf|hta|jar|msi|lnk|sh|py|docm|xlsm|pptm)$/i;
    const RISKY_JS = /\b(?:app\.launchURL|submitForm|importDataObject|exportDataObject|getURL|launchURL|mailDoc|mailForm|SOAP\.|Collab\.|XMLHttp|exportAsText|exportAsFDF|exportAsXFDF)\b|\beval\s*\(|\bunescape\s*\(/i;

    // ---- bytes to a string and back ----------------------------------------------------------

    function latin1(bytes) {
        let out = '';
        const step = 32768;
        for (let i = 0; i < bytes.length; i += step) out += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(bytes.length, i + step)));
        return out;
    }

    /** Like latin1, handing the thread back between pieces for a large file. */
    async function latin1Async(bytes, run) {
        const parts = [];
        const step = 4 * 1024 * 1024;
        for (let i = 0; i < bytes.length; i += step) {
            parts.push(latin1(bytes.subarray(i, Math.min(bytes.length, i + step))));
            await run.tick();
        }
        return parts.join('');
    }

    function toBytes(str) {
        const out = new Uint8Array(str.length);
        for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 255;
        return out;
    }

    /** A PDF text string (UTF-16 with a byte order mark, UTF-8 with a mark, or PDFDocEncoding which is close to Latin-1) as readable text. */
    function textString(str) {
        if (str.startsWith('\xFE\xFF')) return new TextDecoder('utf-16be').decode(toBytes(str.slice(2)));
        if (str.startsWith('\xFF\xFE')) return new TextDecoder('utf-16le').decode(toBytes(str.slice(2)));
        if (str.startsWith('\xEF\xBB\xBF')) return Core.decodeUtf8(toBytes(str.slice(3)));
        return str;
    }

    // ---- object parser -----------------------------------------------------------------------

    const isWs = (c) => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0;
    const isDelim = (c) => isWs(c) || c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;

    function makeParser(s) {
        let tokens = 0;
        function ws(i) {
            while (i < s.length) {
                const c = s.charCodeAt(i);
                if (isWs(c)) i++;
                else if (c === 37) { while (i < s.length && s.charCodeAt(i) !== 10 && s.charCodeAt(i) !== 13) i++; } else break;
            }
            return i;
        }
        function name(i) {
            let j = i;
            while (j < s.length && !isDelim(s.charCodeAt(j))) j++;
            const raw = s.slice(i, j);
            return { v: { t: 'n', v: raw.indexOf('#') < 0 ? raw : raw.replace(/#([0-9a-fA-F]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))) }, i: j };
        }
        function literal(i) {
            let depth = 1;
            let out = '';
            let j = i;
            while (j < s.length && depth > 0) {
                const ch = s[j];
                if (ch === '\\') {
                    const n = s[j + 1];
                    j += 2;
                    if (n === 'n') out += '\n'; else if (n === 'r') out += '\r'; else if (n === 't') out += '\t'; else if (n === 'b') out += '\b'; else if (n === 'f') out += '\f';
                    else if (n >= '0' && n <= '7') {
                        let oct = n;
                        while (oct.length < 3 && s[j] >= '0' && s[j] <= '7') oct += s[j++];
                        out += String.fromCharCode(parseInt(oct, 8) & 255);
                    } else if (n === '\r') { if (s[j] === '\n') j++; } else if (n === '\n') { /* continuation */ } else if (n !== undefined) out += n;
                } else {
                    if (ch === '(') depth++;
                    else if (ch === ')') { depth--; if (depth === 0) { j++; break; } }
                    out += ch;
                    j++;
                }
                if (out.length > 4000000) break;
            }
            return { v: { t: 's', v: out }, i: j };
        }
        function hex(i) {
            const end = s.indexOf('>', i);
            const stop = end < 0 ? s.length : end;
            let h = s.slice(i, stop).replace(/[^0-9a-fA-F]/g, '');
            if (h.length % 2) h += '0';
            let out = '';
            for (let k = 0; k < h.length; k += 2) out += String.fromCharCode(parseInt(h.slice(k, k + 2), 16));
            return { v: { t: 's', v: out }, i: end < 0 ? s.length : end + 1 };
        }
        function value(i, depth) {
            i = ws(i);
            if (i >= s.length || ++tokens > 400000 || depth > MAX_DEPTH) return { v: null, i: s.length };
            const c = s[i];
            if (c === '<') {
                if (s[i + 1] !== '<') return hex(i + 1);
                const dict = Object.create(null);
                let j = i + 2;
                for (;;) {
                    j = ws(j);
                    if (j >= s.length) break;
                    if (s[j] === '>' && s[j + 1] === '>') { j += 2; break; }
                    if (s[j] === '/') {
                        const key = name(j + 1);
                        const val = value(key.i, depth + 1);
                        dict[key.v.v] = val.v;
                        j = val.i;
                    } else j++;
                    if (++tokens > 400000) break;
                }
                return { v: { t: 'd', m: dict }, i: j };
            }
            if (c === '[') {
                const list = [];
                let j = i + 1;
                for (;;) {
                    j = ws(j);
                    if (j >= s.length) break;
                    if (s[j] === ']') { j++; break; }
                    const val = value(j, depth + 1);
                    list.push(val.v);
                    if (val.i <= j) j++; else j = val.i;
                    if (++tokens > 400000) break;
                }
                return { v: { t: 'a', v: list }, i: j };
            }
            if (c === '(') return literal(i + 1);
            if (c === '/') return name(i + 1);
            const ref = /(\d{1,10})\s+(\d{1,5})\s+R(?![\w])/y;
            ref.lastIndex = i;
            const m = ref.exec(s);
            if (m) return { v: { t: 'r', n: parseInt(m[1], 10) }, i: ref.lastIndex };
            let j = i;
            while (j < s.length && !isDelim(s.charCodeAt(j))) j++;
            if (j === i) return { v: null, i: i + 1 };
            const word = s.slice(i, j);
            if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(word)) return { v: parseFloat(word), i: j };
            if (word === 'true') return { v: true, i: j };
            if (word === 'false') return { v: false, i: j };
            if (word === 'null') return { v: null, i: j };
            return { v: { t: 'k', v: word }, i: j };
        }
        return { value, ws };
    }

    // ---- the document --------------------------------------------------------------------------

    const isDict = (v) => v && v.t === 'd';
    const isName = (v, n) => v && v.t === 'n' && (n === undefined || v.v === n);

    async function open(bytes, libs, run) {
        const s = await latin1Async(bytes, run);
        const objects = new Map(); // number -> { value, stream: {start,end} | null, order }
        const trailers = [];
        const header = /(\d{1,10})\s+(\d{1,5})\s+obj\b/g;
        let m;
        let count = 0;
        let order = 0;
        while ((m = header.exec(s)) && count++ < MAX_OBJECTS) {
            if (count % 400 === 0) await run.tick();
            const parser = makeParser(s);
            const parsed = parser.value(header.lastIndex, 0);
            let stream = null;
            let end = parsed.i;
            if (isDict(parsed.v)) {
                let j = parser.ws(parsed.i);
                if (s.startsWith('stream', j)) {
                    j += 6;
                    if (s[j] === '\r') j++;
                    if (s[j] === '\n') j++;
                    const lengthValue = parsed.v.m.Length;
                    let stop = -1;
                    if (typeof lengthValue === 'number' && lengthValue >= 0 && /^\s*endstream/.test(s.slice(j + lengthValue, j + lengthValue + 16))) stop = j + lengthValue;
                    if (stop < 0) { stop = s.indexOf('endstream', j); if (stop < 0) stop = s.length; }
                    stream = { start: j, end: stop };
                    end = stop;
                }
            }
            objects.set(parseInt(m[1], 10), { value: parsed.v, stream, order: order++ });
            if (end > header.lastIndex) header.lastIndex = end;
        }
        const trailerRe = /\btrailer\b/g;
        let guard = 0;
        while (trailerRe.exec(s) && guard++ < 5000) {
            const parsed = makeParser(s).value(trailerRe.lastIndex, 0);
            if (isDict(parsed.v)) trailers.push(parsed.v);
        }
        const doc = { s, objects, trailers, libs, run, decoded: 0, order };
        doc.get = (v) => {
            let cur = v;
            for (let hops = 0; cur && cur.t === 'r' && hops < 16; hops++) {
                const o = objects.get(cur.n);
                cur = o ? o.value : null;
            }
            return cur && cur.t === 'r' ? null : cur;
        };
        doc.dict = (v) => { const d = doc.get(v); return isDict(d) ? d.m : null; };
        doc.list = (v) => { const a = doc.get(v); return a && a.t === 'a' ? a.v : []; };
        doc.name = (v) => { const n = doc.get(v); return n && n.t === 'n' ? n.v : ''; };
        doc.str = (v) => { const x = doc.get(v); return x && x.t === 's' ? textString(x.v) : ''; };
        return doc;
    }

    /** The decoded bytes of a stream object (or reference), or null when it uses a filter this scanner does not support or is too large. */
    function streamBytes(doc, v, cap) {
        const target = v && v.t === 'r' ? doc.objects.get(v.n) : null;
        const obj = target;
        if (!obj || !obj.stream || !isDict(obj.value)) return null;
        const limit = cap || MAX_STREAM;
        const raw = toBytes(doc.s.slice(obj.stream.start, obj.stream.end));
        if (raw.length > limit * 2) return null;
        const d = obj.value.m;
        let filters = doc.get(d.Filter);
        filters = !filters ? [] : filters.t === 'a' ? filters.v.map((f) => doc.name(f)) : [filters.v];
        let parms = doc.get(d.DecodeParms) || doc.get(d.DP);
        parms = !parms ? [] : parms.t === 'a' ? parms.v.map((p) => doc.dict(p)) : [parms.m];
        let data = raw;
        for (let i = 0; i < filters.length; i++) {
            const f = filters[i];
            const p = parms[i];
            if (p && typeof p.Predictor === 'number' && p.Predictor > 1) return null;
            if (f === 'FlateDecode' || f === 'Fl') {
                data = Core.inflateCapped(doc.libs && doc.libs.fflate, data, limit, false);
                if (!data) return null;
            } else if (f === 'ASCIIHexDecode' || f === 'AHx') {
                const text = latin1(data).replace(/>.*$/s, '').replace(/[^0-9a-fA-F]/g, '');
                data = new Uint8Array(Math.floor(text.length / 2));
                for (let k = 0; k < data.length; k++) data[k] = parseInt(text.slice(k * 2, k * 2 + 2), 16);
            } else return null;
        }
        doc.decoded += data.length;
        if (doc.decoded > MAX_DECODED_TOTAL) return null;
        return data;
    }

    /** Parses the objects stored inside object streams and adds them to the table. */
    async function expandObjectStreams(doc) {
        for (const [number, obj] of Array.from(doc.objects)) {
            await doc.run.tick();
            if (!obj.stream || !isDict(obj.value) || !isName(obj.value.m.Type, 'ObjStm')) continue;
            const data = streamBytes(doc, { t: 'r', n: number });
            if (!data) { doc.unreadObjectStreams = (doc.unreadObjectStreams || 0) + 1; continue; }
            const text = latin1(data);
            const n = typeof obj.value.m.N === 'number' ? obj.value.m.N : 0;
            const first = typeof obj.value.m.First === 'number' ? obj.value.m.First : 0;
            const head = text.slice(0, first).trim().split(/\s+/).map((x) => parseInt(x, 10));
            for (let i = 0; i < Math.min(n, 100000) && i * 2 + 1 < head.length; i++) {
                const num = head[i * 2];
                const offset = head[i * 2 + 1];
                if (!Number.isFinite(num) || !Number.isFinite(offset)) continue;
                const existing = doc.objects.get(num);
                if (existing && existing.order > obj.order) continue;
                const parsed = makeParser(text).value(first + offset, 0);
                doc.objects.set(num, { value: parsed.v, stream: null, order: obj.order });
            }
        }
    }

    function findRoot(doc) {
        let root = null;
        let encrypt = null;
        let info = null;
        const sources = doc.trailers.slice();
        for (const [, o] of doc.objects) if (o.stream && isDict(o.value) && isName(o.value.m.Type, 'XRef')) sources.push(o.value);
        for (const t of sources) {
            const d = t.m;
            if (d.Root) root = d.Root;
            if (d.Encrypt) encrypt = d.Encrypt;
            if (d.Info) info = d.Info;
        }
        if (!root) {
            for (const [n, o] of doc.objects) if (isDict(o.value) && isName(o.value.m.Type, 'Catalog')) root = { t: 'r', n };
        }
        return { root, encrypt, info };
    }

    // ---- page tree -------------------------------------------------------------------------------

    function collectPages(doc, catalog) {
        const pages = [];
        const seen = new Set();
        const walk = (node, inherited, depth) => {
            const ref = node;
            const d = doc.dict(node);
            if (!d || depth > MAX_DEPTH || pages.length >= MAX_PAGES + 1) return;
            if (ref && ref.t === 'r') { if (seen.has(ref.n)) return; seen.add(ref.n); }
            const inh = Object.assign({}, inherited);
            for (const k of ['Resources', 'MediaBox', 'CropBox']) if (d[k] !== undefined) inh[k] = d[k];
            if (isName(doc.get(d.Type), 'Pages') || d.Kids) {
                for (const kid of doc.list(d.Kids)) walk(kid, inh, depth + 1);
            } else pages.push({ d, inh, ref });
        };
        walk(catalog.Pages, {}, 0);
        if (!pages.length) {
            const found = [];
            for (const [n, o] of doc.objects) if (isDict(o.value) && isName(o.value.m.Type, 'Page')) found.push([n, o]);
            found.sort((a, b) => a[0] - b[0]);
            for (const [n, o] of found.slice(0, MAX_PAGES + 1)) pages.push({ d: o.value.m, inh: {}, ref: { t: 'r', n } });
        }
        return pages;
    }

    function nameTree(doc, root, cb) {
        const seen = new Set();
        let count = 0;
        const walk = (node, depth) => {
            const d = doc.dict(node);
            if (!d || depth > 24 || count > 20000) return;
            if (node && node.t === 'r') { if (seen.has(node.n)) return; seen.add(node.n); }
            const names = doc.list(d.Names);
            for (let i = 0; i + 1 < names.length; i += 2) { count++; cb(doc.str(names[i]), names[i + 1]); }
            for (const kid of doc.list(d.Kids)) walk(kid, depth + 1);
        };
        walk(root, 0);
    }

    // ---- content stream interpretation -----------------------------------------------------------

    /** Decodes a ToUnicode CMap to { codes: Map(code -> text), width }. */
    function parseToUnicode(text) {
        const map = new Map();
        let width = 0;
        const space = /begincodespacerange\s*<([0-9a-fA-F]+)>/.exec(text);
        if (space) width = space[1].length / 2;
        const chars = /beginbfchar([\s\S]*?)endbfchar/g;
        let m;
        let guard = 0;
        while ((m = chars.exec(text)) && guard++ < 2000) {
            const re = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g;
            let p;
            while ((p = re.exec(m[1]))) map.set(parseInt(p[1], 16), utf16Hex(p[2]));
        }
        const ranges = /beginbfrange([\s\S]*?)endbfrange/g;
        guard = 0;
        while ((m = ranges.exec(text)) && guard++ < 2000) {
            const re = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:<([0-9a-fA-F]+)>|\[([^\]]*)\])/g;
            let p;
            let rows = 0;
            while ((p = re.exec(m[1])) && rows++ < 20000) {
                const lo = parseInt(p[1], 16);
                const hi = Math.min(parseInt(p[2], 16), lo + 65535);
                if (p[3] !== undefined) {
                    const base = parseInt(p[3], 16);
                    const tail = p[3].length > 4 ? p[3].slice(0, -4) : '';
                    for (let c = lo; c <= hi; c++) map.set(c, tail ? utf16Hex(tail + (base + (c - lo)).toString(16).padStart(4, '0').slice(-4)) : String.fromCharCode((base + (c - lo)) & 0xffff));
                } else {
                    const items = (p[4].match(/<[0-9a-fA-F]+>/g) || []).map((x) => utf16Hex(x.slice(1, -1)));
                    for (let c = lo; c <= hi && c - lo < items.length; c++) map.set(c, items[c - lo]);
                }
            }
        }
        return { map, width };
    }

    function utf16Hex(h) {
        if (h.length <= 2) return String.fromCharCode(parseInt(h, 16) || 0);
        let out = '';
        for (let i = 0; i + 3 < h.length; i += 4) out += String.fromCharCode(parseInt(h.slice(i, i + 4), 16));
        return out;
    }

    function multiply(a, b) {
        return [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
    }

    const IDENTITY = [1, 0, 0, 1, 0, 0];
    const numbers = (list) => list.filter((x) => typeof x === 'number');

    /** Reads content stream tokens and calls handler(operator, operands). Inline images are skipped. */
    function runContent(s, handler, budget) {
        const stack = [];
        let i = 0;
        let ops = 0;
        while (i < s.length && ops < budget) {
            const c = s.charCodeAt(i);
            if (isWs(c)) { i++; continue; }
            if (c === 37) { while (i < s.length && s.charCodeAt(i) !== 10 && s.charCodeAt(i) !== 13) i++; continue; }
            if (c === 47) { let j = i + 1; while (j < s.length && !isDelim(s.charCodeAt(j))) j++; stack.push({ t: 'n', v: s.slice(i + 1, j) }); i = j; }
            else if (c === 40 || c === 60 || c === 91) {
                const parser = makeParser(s);
                const parsed = parser.value(i, 0);
                stack.push(parsed.v);
                i = Math.max(parsed.i, i + 1);
            } else if (c === 93 || c === 62 || c === 41 || c === 123 || c === 125) i++;
            else {
                let j = i;
                while (j < s.length && !isDelim(s.charCodeAt(j))) j++;
                const word = s.slice(i, j);
                i = Math.max(j, i + 1);
                if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(word)) { stack.push(parseFloat(word)); if (stack.length > 256) stack.shift(); continue; }
                ops++;
                if (word === 'BI') {
                    const id = s.indexOf('ID', i);
                    if (id < 0) break;
                    const ei = /[\s]EI(?=[\s]|$)/g;
                    ei.lastIndex = id + 2;
                    const hit = ei.exec(s);
                    i = hit ? hit.index + 3 : s.length;
                    handler('BI', []);
                    stack.length = 0;
                    continue;
                }
                handler(word, stack);
                stack.length = 0;
            }
        }
    }

    function isWhiteComponents(space, comps) {
        const n = comps.length;
        if (!n) return false;
        if (n === 1) return comps[0] >= 0.99 && !/Pattern/i.test(space || '');
        if (n === 3) return comps.every((x) => x >= 0.99);
        if (n === 4) return comps.every((x) => x <= 0.01);
        return false;
    }

    function interpretPage(doc, page, offLayers) {
        const resourcesOf = (d, fallback) => doc.dict(d && d.Resources) || fallback;
        const mediaBox = numbers(doc.list(page.inh.CropBox || page.inh.MediaBox)).length === 4 ? numbers(doc.list(page.inh.CropBox || page.inh.MediaBox)) : numbers(doc.list(page.inh.MediaBox));
        const box = mediaBox.length === 4 ? [Math.min(mediaBox[0], mediaBox[2]), Math.min(mediaBox[1], mediaBox[3]), Math.max(mediaBox[0], mediaBox[2]), Math.max(mediaBox[1], mediaBox[3])] : null;
        const fontCache = new Map();
        const fontFor = (resources, name) => {
            const fonts = doc.dict(resources && resources.Font);
            const ref = fonts && fonts[name];
            if (!ref) return { simple: true, map: null, width: 1 };
            const key = ref.t === 'r' ? ref.n : name;
            if (fontCache.has(key)) return fontCache.get(key);
            const fd = doc.dict(ref) || {};
            const type0 = doc.name(fd.Subtype) === 'Type0';
            let map = null;
            let width = type0 ? 2 : 1;
            if (fd.ToUnicode) {
                const data = streamBytes(doc, fd.ToUnicode, 2 * 1024 * 1024);
                if (data) { const parsed = parseToUnicode(latin1(data)); map = parsed.map; if (parsed.width) width = parsed.width; }
            }
            const font = { simple: !type0, map, width };
            fontCache.set(key, font);
            return font;
        };
        const hidden = new Map();
        let hasImage = false;
        let undecoded = 0;
        const note = (reason, text) => {
            const trimmed = text.replace(/\s+/g, ' ');
            if (!trimmed.trim()) return;
            const entry = hidden.get(reason) || { text: '', chars: 0 };
            entry.chars += trimmed.length;
            if (entry.text.length < 20000) entry.text += trimmed + ' ';
            hidden.set(reason, entry);
        };
        const interpret = (data, resources, startCtm, depth, layerHidden) => {
            const states = [];
            let st = { ctm: startCtm, fill: 'gray1', fillWhite: false, tr: 0, size: 0, font: null };
            let tm = IDENTITY;
            let tlm = IDENTITY;
            let leading = 0;
            let fillSpace = 'DeviceGray';
            const marked = [];
            const show = (bytes) => {
                const font = st.font || { simple: true, map: null, width: 1 };
                let text = '';
                const width = font.width || 1;
                for (let k = 0; k + width <= bytes.length; k += width) {
                    let code = 0;
                    for (let w = 0; w < width; w++) code = code * 256 + bytes.charCodeAt(k + w);
                    if (font.map && font.map.has(code)) text += font.map.get(code);
                    else if (font.simple && code >= 32 && code < 127) text += String.fromCharCode(code);
                    else if (font.simple && code >= 160) text += String.fromCharCode(code);
                    else if (font.simple && (code === 10 || code === 13)) text += ' ';
                    else if (!font.simple) undecoded++;
                }
                if (!text.trim()) return;
                const full = multiply(tm, st.ctm);
                const scale = Math.sqrt(Math.abs(full[0] * full[3] - full[1] * full[2])) * (st.size || 1);
                let reason = '';
                if (layerHidden || marked.some(Boolean)) reason = 'on a layer that is switched off';
                else if (st.tr === 3 || st.tr === 7) reason = 'drawn with text rendering mode ' + st.tr + ' (invisible)';
                else if (st.size && scale < 2) reason = 'drawn smaller than 2 pt';
                else if (st.fillWhite && (st.tr === 0 || st.tr === 2)) reason = 'drawn in white';
                else if (box && (full[4] < box[0] - 5 || full[4] > box[2] + 5 || full[5] < box[1] - 5 || full[5] > box[3] + 5)) reason = 'positioned outside the page';
                if (reason) note(reason, text);
            };
            runContent(data, (op, a) => {
                switch (op) {
                    case 'q': states.push(Object.assign({}, st)); break;
                    case 'Q': if (states.length) st = states.pop(); break;
                    case 'cm': { const n = numbers(a); if (n.length === 6) st.ctm = multiply(n, st.ctm); break; }
                    case 'BT': tm = IDENTITY; tlm = IDENTITY; break;
                    case 'Tf': { const nm = a.find((x) => x && x.t === 'n'); const sz = numbers(a)[0]; st.size = Math.abs(sz || 0); st.font = nm ? fontFor(resources, nm.v) : null; break; }
                    case 'Tr': st.tr = numbers(a)[0] || 0; break;
                    case 'TL': leading = numbers(a)[0] || 0; break;
                    case 'Tm': { const n = numbers(a); if (n.length === 6) { tm = n; tlm = n; } break; }
                    case 'Td': case 'TD': { const n = numbers(a); if (n.length === 2) { if (op === 'TD') leading = -n[1]; tlm = multiply([1, 0, 0, 1, n[0], n[1]], tlm); tm = tlm; } break; }
                    case 'T*': tlm = multiply([1, 0, 0, 1, 0, -leading], tlm); tm = tlm; break;
                    case 'Tj': { const sv = a.find((x) => x && x.t === 's'); if (sv) show(sv.v); break; }
                    case "'": case '"': { tlm = multiply([1, 0, 0, 1, 0, -leading], tlm); tm = tlm; const sv = a.find((x) => x && x.t === 's'); if (sv) show(sv.v); break; }
                    case 'TJ': { const arr = a.find((x) => x && x.t === 'a'); if (arr) { let joined = ''; for (const part of arr.v) if (part && part.t === 's') joined += part.v; if (joined) show(joined); } break; }
                    case 'g': st.fillWhite = isWhiteComponents('DeviceGray', numbers(a)); break;
                    case 'rg': st.fillWhite = isWhiteComponents('DeviceRGB', numbers(a)); break;
                    case 'k': st.fillWhite = isWhiteComponents('DeviceCMYK', numbers(a)); break;
                    case 'cs': { const nm = a.find((x) => x && x.t === 'n'); fillSpace = nm ? nm.v : ''; if (/^(?:DeviceGray|G|DeviceRGB|RGB|DeviceCMYK|CMYK)$/.test(fillSpace)) st.fillWhite = false; break; }
                    case 'sc': case 'scn': st.fillWhite = isWhiteComponents(fillSpace, numbers(a)); break;
                    case 'BMC': marked.push(false); break;
                    case 'BDC': {
                        let off = false;
                        if (a[0] && a[0].t === 'n' && a[0].v === 'OC' && a[1] && a[1].t === 'n') {
                            const props = doc.dict(resources && resources.Properties);
                            const ref = props && props[a[1].v];
                            if (ref && ref.t === 'r' && offLayers.has(ref.n)) off = true;
                        }
                        marked.push(off);
                        break;
                    }
                    case 'EMC': marked.pop(); break;
                    case 'Do': {
                        const nm = a.find((x) => x && x.t === 'n');
                        const xobjects = doc.dict(resources && resources.XObject);
                        const ref = nm && xobjects ? xobjects[nm.v] : null;
                        const xd = ref ? doc.dict(ref) : null;
                        if (!xd) break;
                        const subtype = doc.name(xd.Subtype);
                        if (subtype === 'Image') { hasImage = true; break; }
                        if (subtype === 'Form' && depth < 3 && ref.t === 'r') {
                            const data2 = streamBytes(doc, ref);
                            if (!data2) { doc.unreadContent = (doc.unreadContent || 0) + 1; break; }
                            const matrix = numbers(doc.list(xd.Matrix));
                            const oc = xd.OC && xd.OC.t === 'r' && offLayers.has(xd.OC.n);
                            interpret(latin1(data2), resourcesOf(xd, resources), matrix.length === 6 ? multiply(matrix, st.ctm) : st.ctm, depth + 1, layerHidden || Boolean(oc) || marked.some(Boolean));
                        }
                        break;
                    }
                    default: break;
                }
            }, 400000);
        };
        const contents = page.d.Contents;
        const parts = contents && doc.get(contents) && doc.get(contents).t === 'a' ? doc.get(contents).v : contents ? [contents] : [];
        let data = '';
        let readable = true;
        for (const part of parts) {
            const bytes = streamBytes(doc, part);
            if (!bytes) { readable = false; continue; }
            data += latin1(bytes) + '\n';
            if (data.length > MAX_STREAM) break;
        }
        if (data) interpret(data, resourcesOf(page.d, resourcesOf(page.inh, null)), IDENTITY, 0, false);
        return { hidden, hasImage, undecoded, readable };
    }

    // ---- actions -----------------------------------------------------------------------------------

    function actionText(doc, js) {
        const v = doc.get(js);
        if (!v) return '';
        if (v.t === 's') return textString(v.v);
        if (js && js.t === 'r') { const data = streamBytes(doc, js, 4 * 1024 * 1024); return data ? Core.decodeText(data) : ''; }
        return '';
    }

    async function inspectAction(doc, run, action, where, location, depth, uris) {
        const d = doc.dict(action);
        if (!d || depth > 6) return;
        const type = doc.name(d.S);
        if (type === 'JavaScript') {
            const code = actionText(doc, d.JS);
            const risky = RISKY_JS.exec(code);
            run.add({
                severity: risky ? 'suspicious' : 'warning',
                category: 'javascript',
                where, location,
                summary: 'JavaScript action (' + Core.plural(code.length, 'character') + ')' + (risky ? ' that calls ' + risky[0].trim() : '') + '. The viewer never runs it.',
                excerpt: code,
            });
            await Text.scanText(code, run, { where, location, hidden: true, label: 'in a JavaScript action' });
        } else if (type === 'Launch') {
            const file = doc.str(d.F) || doc.str((doc.dict(d.F) || {}).F) || doc.str((doc.dict(d.Win) || {}).F);
            run.add({ severity: 'suspicious', category: 'action', where, location, summary: 'Launch action: asks the reader app to start a program or open a file', excerpt: file });
        } else if (type === 'URI') {
            const uri = doc.str(d.URI);
            const scheme = Core.urlScheme(uri);
            if (scheme === 'javascript' || scheme === 'data' || scheme === 'vbscript' || scheme === 'file') {
                run.add({ severity: scheme === 'data' || scheme === 'file' ? 'warning' : 'suspicious', category: 'dangerous-url', where, location, summary: scheme + ': address in a link', excerpt: uri });
            } else uris.push({ uri, where, location });
        } else if (type === 'GoToR' || type === 'GoToE') {
            run.add({ severity: 'warning', category: 'action', where, location, summary: 'Action that opens another file (' + type + ')', excerpt: doc.str(d.F) || doc.str((doc.dict(d.F) || {}).F) });
        } else if (type === 'SubmitForm') {
            run.add({ severity: 'warning', category: 'action', where, location, summary: 'Action that sends the form to an address (SubmitForm)', excerpt: doc.str(d.F) || doc.str((doc.dict(d.F) || {}).F) });
        } else if (type === 'ImportData') {
            run.add({ severity: 'warning', category: 'action', where, location, summary: 'Action that imports data from a file (ImportData)', excerpt: doc.str(d.F) });
        }
        const next = doc.get(d.Next);
        if (next && next.t === 'a') for (const n of next.v) await inspectAction(doc, run, n, where, location, depth + 1, uris);
        else if (next) await inspectAction(doc, run, d.Next, where, location, depth + 1, uris);
    }

    async function inspectAdditional(doc, run, aa, where, location, uris) {
        const d = doc.dict(aa);
        if (!d) return;
        for (const key of Object.keys(d)) await inspectAction(doc, run, d[key], where + ' (' + key + ' event)', location, 0, uris);
    }

    // ---- main ---------------------------------------------------------------------------------------

    function attachment(doc, run, spec, where, location) {
        const d = doc.dict(spec);
        if (!d) return;
        const name = doc.str(d.UF) || doc.str(d.F) || '(unnamed)';
        const desc = doc.str(d.Desc);
        const ef = doc.dict(d.EF);
        const streamRef = ef && (ef.UF || ef.F);
        const so = streamRef && streamRef.t === 'r' ? doc.objects.get(streamRef.n) : null;
        const size = so && so.stream ? so.stream.end - so.stream.start : 0;
        run.add({
            severity: EXECUTABLE.test(name) ? 'suspicious' : 'warning',
            category: 'attachment',
            where, location,
            summary: 'Embedded file "' + name + '"' + (size ? ' (about ' + Core.plural(size, 'byte') + ' stored)' : '') + '. It travels inside the PDF and is not opened here.',
            excerpt: desc || name,
        });
        return desc;
    }

    async function scanPdf(input, run) {
        run.scanner = 'pdf';
        const bytes = input.bytes;
        if (!bytes || bytes.length < 8) { run.cover({ notChecked: ['the file is too short to be a PDF'] }); return; }
        const doc = await open(bytes, input.libs, run);
        await expandObjectStreams(doc);
        const { root, encrypt, info } = findRoot(doc);
        const gaps = [];
        const catalog = doc.dict(root);
        if (encrypt) {
            run.add({ severity: 'info', category: 'coverage', where: 'Document', location: {}, summary: 'The PDF is encrypted, so its text, comments and scripts cannot be read here', excerpt: '', detail: 'The scan found no content it could check. Open the file with its password in a PDF app and save an unprotected copy to check it.' });
            run.cover({ notChecked: ['everything: the file is encrypted'] });
            return;
        }
        if (!catalog) {
            run.cover({ notChecked: ['the document catalog could not be found; the PDF may be damaged'] });
            if (!doc.objects.size) return;
        }
        const cat = catalog || {};
        const uris = [];

        // Document information and XMP.
        const infoDict = doc.dict(info);
        if (infoDict) {
            const fields = Object.keys(infoDict).map((k) => [k, doc.str(infoDict[k])]).filter(([, v]) => v);
            if (fields.length) {
                run.add({ severity: 'info', category: 'metadata', where: 'Document information', location: {}, summary: 'Document information: ' + fields.map((f) => f[0]).join(', '), excerpt: fields.map((f) => f[0] + ': ' + f[1]).join('; ') });
                for (const [k, v] of fields) await Text.scanText(v, run, { where: 'Document information, ' + k, location: {}, hidden: true, label: 'in document information' });
            }
        }
        const xmp = cat.Metadata ? streamBytes(doc, cat.Metadata, 4 * 1024 * 1024) : null;
        if (xmp) {
            const text = Core.decodeUtf8(xmp).replace(/<\?[\s\S]*?\?>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
            if (text) {
                run.add({ severity: 'info', category: 'metadata', where: 'XMP metadata', location: {}, summary: 'XMP metadata (' + Core.plural(text.length, 'character') + ' of text)', excerpt: text });
                await Text.scanText(text, run, { where: 'XMP metadata', location: {}, hidden: true, label: 'in XMP metadata' });
            }
        }

        // Names: attachments and document-level JavaScript.
        const names = doc.dict(cat.Names);
        if (names) {
            if (names.EmbeddedFiles) {
                const items = [];
                nameTree(doc, names.EmbeddedFiles, (key, spec) => items.push([key, spec]));
                for (const [key, spec] of items.slice(0, 200)) {
                    const desc = attachment(doc, run, spec, 'Attachment ' + key, { entry: key });
                    if (desc) await Text.scanText(desc, run, { where: 'Attachment ' + key, location: { entry: key }, hidden: true, label: 'in an attachment description' });
                }
            }
            if (names.JavaScript) {
                const items = [];
                nameTree(doc, names.JavaScript, (key, action) => items.push([key, action]));
                for (const [key, action] of items.slice(0, 200)) await inspectAction(doc, run, action, 'Document script ' + key, {}, 0, uris);
            }
        }
        if (cat.OpenAction && doc.get(cat.OpenAction) && doc.get(cat.OpenAction).t === 'd') await inspectAction(doc, run, cat.OpenAction, 'Document open action', {}, 0, uris);
        if (cat.AA) await inspectAdditional(doc, run, cat.AA, 'Document event', {}, uris);

        // Outline actions.
        const outlines = doc.dict(cat.Outlines);
        if (outlines) {
            const seen = new Set();
            let item = outlines.First;
            let steps = 0;
            while (item && steps++ < 5000) {
                if (item.t === 'r') { if (seen.has(item.n)) break; seen.add(item.n); }
                const d = doc.dict(item);
                if (!d) break;
                if (d.A) await inspectAction(doc, run, d.A, 'Bookmark "' + Core.clip(doc.str(d.Title), 60) + '"', {}, 0, uris);
                item = d.First && steps % 7 === 0 ? d.First : d.Next;
            }
        }

        // Layers.
        const offLayers = new Set();
        const ocp = doc.dict(cat.OCProperties);
        if (ocp) {
            const config = doc.dict(ocp.D) || {};
            for (const ref of doc.list(config.OFF)) if (ref && ref.t === 'r') offLayers.add(ref.n);
            if (doc.name(config.BaseState) === 'OFF') for (const ref of doc.list(ocp.OCGs)) if (ref && ref.t === 'r') offLayers.add(ref.n);
            for (const ref of doc.list(ocp.OCGs)) {
                if (!ref || ref.t !== 'r' || !offLayers.has(ref.n)) continue;
                const name = doc.str((doc.dict(ref) || {}).Name) || '(unnamed)';
                run.add({ severity: 'warning', category: 'layer', where: 'Layer "' + name + '"', location: {}, summary: 'Layer "' + name + '" is switched off. Its content is still in the file and text extraction can read it.', excerpt: name });
                await Text.scanText(name, run, { where: 'Layer "' + name + '"', location: {}, hidden: true, label: 'in a layer name' });
            }
        }

        // Forms.
        const acro = doc.dict(cat.AcroForm);
        if (acro) {
            if (acro.XFA) {
                const xfa = doc.get(acro.XFA);
                let text = '';
                if (xfa && xfa.t === 'a') for (let i = 1; i < xfa.v.length; i += 2) { const b = streamBytes(doc, xfa.v[i], 2 * 1024 * 1024); if (b) text += Core.decodeUtf8(b) + '\n'; }
                else if (acro.XFA.t === 'r') { const b = streamBytes(doc, acro.XFA, 2 * 1024 * 1024); if (b) text = Core.decodeUtf8(b); }
                const plain = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
                run.add({ severity: 'warning', category: 'form-field', where: 'XFA form', location: {}, summary: 'The PDF carries an XFA form (an XML form description that can hold scripts and data)' + (plain ? ' with ' + Core.plural(plain.length, 'character') + ' of text' : ''), excerpt: plain });
                await Text.scanText(plain, run, { where: 'XFA form', location: {}, hidden: true, label: 'in an XFA form' });
                for (const script of text.match(/<script\b[\s\S]{0,20000}?<\/script>/gi) || []) {
                    const code = script.replace(/<[^>]*>/g, '').trim();
                    if (code) run.add({ severity: RISKY_JS.test(code) ? 'suspicious' : 'warning', category: 'javascript', where: 'XFA form', location: {}, summary: 'Script inside an XFA form (' + Core.plural(code.length, 'character') + ')', excerpt: code });
                }
            }
            const seen = new Set();
            let fields = 0;
            const walkField = async (node, path, depth) => {
                const d = doc.dict(node);
                if (!d || depth > 20 || fields > 5000) return;
                if (node.t === 'r') { if (seen.has(node.n)) return; seen.add(node.n); }
                const fieldName = path + (doc.str(d.T) ? (path ? '.' : '') + doc.str(d.T) : '');
                const kids = doc.list(d.Kids);
                if (kids.length) for (const k of kids) await walkField(k, fieldName, depth + 1);
                if (d.FT || d.V !== undefined || d.TU) {
                    fields++;
                    const v = doc.get(d.V);
                    const value = v && (v.t === 's' || v.t === 'n') ? (v.t === 's' ? textString(v.v) : v.v) : '';
                    const tip = doc.str(d.TU);
                    const where = 'Form field ' + (fieldName || '(unnamed)');
                    if (tip && (tip.length >= 60 || Text.matchingPatterns(tip).length)) run.add({ severity: 'info', category: 'form-field', where, location: {}, summary: 'Form field tooltip of ' + Core.plural(tip.length, 'character') + ' (shown only on hover)', excerpt: tip });
                    if (tip) await Text.scanText(tip, run, { where, location: {}, hidden: true, label: 'in a form field tooltip' });
                    if (value && String(value).length >= 200) run.add({ severity: 'info', category: 'form-field', where, location: {}, summary: 'Form field value of ' + Core.plural(String(value).length, 'character'), excerpt: String(value) });
                    if (value) await Text.scanText(String(value), run, { where, location: {}, hidden: false });
                    if (d.AA) await inspectAdditional(doc, run, d.AA, where, {}, uris);
                    if (d.A) await inspectAction(doc, run, d.A, where, {}, 0, uris);
                }
            };
            for (const f of doc.list(acro.Fields)) await walkField(f, '', 0);
        }

        // Pages: annotations and content.
        const pages = collectPages(doc, cat);
        if (pages.length > MAX_PAGES) { gaps.push('pages after the first ' + MAX_PAGES); pages.length = MAX_PAGES; }
        let pageNumber = 0;
        let undecodedTotal = 0;
        let unreadPages = 0;
        for (const page of pages) {
            pageNumber++;
            await run.tick();
            if (run.full()) { gaps.push('pages after ' + pageNumber + ' (the list of findings is full)'); break; }
            const where = 'Page ' + pageNumber;
            const location = { page: pageNumber };
            if (page.d.AA) await inspectAdditional(doc, run, page.d.AA, where, location, uris);
            for (const annotRef of doc.list(page.d.Annots).slice(0, 5000)) {
                const a = doc.dict(annotRef);
                if (!a) continue;
                const subtype = doc.name(a.Subtype);
                const flags = typeof a.F === 'number' ? a.F : 0;
                const hiddenFlag = (flags & 2) !== 0 || (flags & 32) !== 0;
                const contents = doc.str(a.Contents);
                let rich = '';
                if (a.RC) rich = (actionText(doc, a.RC) || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
                const text = [contents, rich && rich !== contents ? rich : ''].filter(Boolean).join(' | ');
                const author = doc.str(a.T);
                if (subtype === 'FileAttachment') {
                    const desc = attachment(doc, run, a.FS, where + ', file attachment annotation', location);
                    if (desc) await Text.scanText(desc, run, { where, location, hidden: true, label: 'in an attachment description' });
                } else if (subtype !== 'Widget' && subtype !== 'Link' && subtype !== 'Popup' && (text || hiddenFlag)) {
                    if (text || hiddenFlag) {
                        run.add({
                            severity: hiddenFlag ? 'warning' : 'info',
                            category: 'annotation',
                            where, location,
                            summary: (hiddenFlag ? 'Hidden ' : '') + subtype + ' annotation' + (author ? ' by ' + author : '') + (text ? ' with ' + Core.plural(text.length, 'character') + ' of text that is not part of the page' : ' that is not shown'),
                            excerpt: text || subtype,
                        });
                        if (text) await Text.scanText(text, run, { where, location, hidden: true, label: 'in an annotation' });
                    }
                } else if (subtype === 'Widget' && hiddenFlag) {
                    const v = doc.get(a.V);
                    const value = v && v.t === 's' ? textString(v.v) : '';
                    run.add({ severity: 'warning', category: 'form-field', where, location, summary: 'Hidden form field' + (doc.str(a.T) ? ' "' + doc.str(a.T) + '"' : '') + (value ? ' with a value' : ''), excerpt: value });
                    if (value) await Text.scanText(value, run, { where, location, hidden: true, label: 'in a hidden form field' });
                }
                if (a.A) await inspectAction(doc, run, a.A, where + ', ' + subtype + ' annotation', location, 0, uris);
                if (a.AA) await inspectAdditional(doc, run, a.AA, where + ', ' + subtype + ' annotation', location, uris);
            }
            const result = interpretPage(doc, page, offLayers);
            undecodedTotal += result.undecoded;
            if (!result.readable) unreadPages++;
            for (const [reason, entry] of result.hidden) {
                const imageLayer = reason.includes('mode 3') && result.hasImage;
                run.add({
                    severity: imageLayer ? 'info' : 'warning',
                    category: reason === 'on a layer that is switched off' ? 'layer' : 'hidden-text',
                    where, location,
                    summary: 'Text ' + reason + ' (' + Core.plural(entry.chars, 'character') + ')' + (imageLayer ? '. The page also has an image, so this is probably an OCR text layer over a scan.' : ''),
                    excerpt: entry.text.trim(),
                });
                await Text.scanText(entry.text, run, { where, location, hidden: true, label: 'in hidden text' });
            }
        }
        if (uris.length) {
            const hosts = Array.from(new Set(uris.map((u) => Core.hostOf(u.uri) || u.uri))).slice(0, 12);
            run.add({ severity: 'info', category: 'action', where: 'Page ' + (uris[0].location.page || 1), location: uris[0].location, summary: Core.plural(uris.length, 'link') + ' to web addresses or other targets (' + hosts.join(', ') + (hosts.length < new Set(uris.map((u) => Core.hostOf(u.uri) || u.uri)).size ? ', ...' : '') + ')', excerpt: uris[0].uri });
        }
        // Data after the last end-of-file marker.
        const eof = doc.s.lastIndexOf('%%EOF');
        if (eof > 0 && doc.s.length - (eof + 5) > 1024 && /\S/.test(doc.s.slice(eof + 5, eof + 5 + 4096))) {
            const tail = doc.s.length - (eof + 5);
            run.add({ severity: 'warning', category: 'appended-data', where: 'End of file', location: { offset: eof + 5 }, summary: Core.plural(tail, 'byte') + ' follow the last end-of-file marker. A PDF reader ignores them.', excerpt: Core.decodeUtf8(bytes.subarray(eof + 5, eof + 5 + 200)) });
        }
        if (doc.unreadObjectStreams) gaps.push(Core.plural(doc.unreadObjectStreams, 'object stream') + ' with a filter or predictor this scanner does not support');
        if (undecodedTotal) gaps.push(Core.plural(undecodedTotal, 'character') + ' drawn with fonts that have no ToUnicode map (their letters cannot be read, so they were not checked for hidden wording)');
        if (unreadPages || doc.unreadContent) gaps.push((unreadPages ? Core.plural(unreadPages, 'page') : 'some content') + ' with content streams this scanner cannot decode');
        run.cover({
            checked: ['annotations and their text', 'embedded files', 'JavaScript, launch, URI, remote and submit actions', 'XFA forms', 'layers that are switched off', 'document information and XMP metadata', 'form field values and tooltips', 'text drawn invisibly (mode 3), in white, under 2 pt, outside the page or on a hidden layer', 'data after the end of the file'],
            notChecked: ['text covered by an image or a shape (it looks like visible text to this check)', 'white text is reported without knowing what lies behind it', 'the contents of embedded files', 'layer membership rules (only layers that are switched off are used)', 'rich media and 3D content'].concat(gaps),
        });
    }

    return { scanPdf, textString, parseToUnicode };
});
