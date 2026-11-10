/* Code and config converters, part 4: the repeated records inside text files, as flat rows.
 * Readers: OPML outlines, RSS and Atom items, XLIFF translation units, RESX entries, XSD declarations, PO and POT messages, Apple .strings,
 * Java .properties and BibTeX entries. Each reader returns { cols, rows, warnings, json? } where every row has every column as text.
 * XML is walked with the document converters' safe walker (entities refused, depth and node caps). Nothing is evaluated.
 * Classic script (window.UVCodeRecords) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./codeCore.js'), () => ({ M: require('./docModel.js'), X: require('./docXml.js'), D: require('./docData.js') }));
    else root.UVCodeRecords = factory(root.UVCodeCore, () => ({ M: root.UVDocModel, X: root.UVDocXml, D: root.UVDocData }));
})(typeof self !== 'undefined' ? self : this, function (Core, deps) {
    'use strict';

    const CELL_MAX = 20000;
    const XML_TYPES = Object.freeze(['opml', 'rss', 'atom', 'xliff', 'resx', 'xsd']);
    const TEXT_TYPES = Object.freeze(['po', 'pot', 'strings', 'properties', 'bib']);
    const NOUN = Object.freeze({ opml: 'outline nodes', rss: 'feed items', atom: 'feed items', xliff: 'translation units', resx: 'resource entries', xsd: 'schema declarations', po: 'messages', pot: 'messages', strings: 'string entries', properties: 'properties', bib: 'bibliography entries' });
    const CSV_OUT = Object.freeze(['opml', 'rss', 'atom', 'xliff', 'resx', 'xsd', 'po', 'pot', 'strings', 'bib']);
    const JSON_OUT = Object.freeze(['opml', 'rss', 'atom', 'xliff', 'resx', 'xsd', 'po', 'pot', 'strings', 'properties', 'bib']);
    const MD_OUT = Object.freeze(['opml', 'rss', 'atom', 'xliff', 'resx', 'xsd']);

    const clip = (s) => Core.cleanCell(s).slice(0, CELL_MAX);
    const tidy = (s) => clip(s).replace(/\s+/g, ' ').trim();
    const addRow = (rows, row) => {
        if (rows.length >= Core.LIMITS.rows) Core.fail('The file has more than ' + Core.LIMITS.rows.toLocaleString('en-US') + ' records, which is over the conversion limit.', 'too-large');
        rows.push(row);
    };
    const blank = (cols) => { const r = Object.create(null); for (const c of cols) r[c] = ''; return r; };
    const local = (name) => name.slice(name.indexOf(':') + 1);

    // ---- XML readers ------------------------------------------------------------------------------------------------

    /** Walks XML and groups repeated record elements. spec: { row(name, attrs), field(rel) -> key | '', attrs(rel, attrs, row, state), outer(name, attrs, state), done(row, state), sep }. */
    function collect(xml, spec, cols) {
        const { M, X } = deps();
        const ctx = M.makeCtx();
        const rows = [];
        const state = {};
        const stack = [];
        let row = null;
        let rowDepth = 0;
        let cap = null;
        X.walk(xml, {
            start(name, attrs) {
                stack.push(name);
                if (!row) {
                    spec.outer?.(name, attrs, state);
                    if (spec.row(name, attrs)) { row = blank(cols); rowDepth = stack.length; spec.begin?.(row, attrs, state); }
                    return;
                }
                const rel = stack.slice(rowDepth).join('/');
                spec.attrs?.(rel, attrs, row, state);
                const key = cap ? '' : spec.field(rel);
                if (key) cap = { key, depth: stack.length, buf: '' };
            },
            text(t) { if (cap && cap.buf.length < CELL_MAX) cap.buf += t; },
            end() {
                if (cap && stack.length === cap.depth) {
                    const v = tidy(cap.buf);
                    if (v) row[cap.key] = row[cap.key] ? row[cap.key] + (spec.sep || '; ') + v : v;
                    cap = null;
                }
                if (row && stack.length === rowDepth) { spec.done?.(row, state); addRow(rows, row); row = null; }
                stack.pop();
            },
        }, ctx);
        return { rows, warnings: ctx.warnings() };
    }

    function opml(xml) {
        const { M, X } = deps();
        const ctx = M.makeCtx();
        const cols = ['index', 'depth', 'parent', 'text', 'type', 'xml_url', 'html_url'];
        const rows = [];
        const path = [];
        X.walk(xml, {
            start(name, a, selfClosing) {
                if (name !== 'outline') { path.push(null); return; }
                const text = tidy(a.text || a.title || '');
                const r = blank(cols);
                r.index = String(rows.length + 1);
                r.depth = String(path.filter((p) => p !== null).length);
                r.parent = path.filter((p) => p !== null).slice(-1)[0] || '';
                r.text = text; r.type = tidy(a.type || ''); r.xml_url = clip(a.xmlUrl || ''); r.html_url = clip(a.htmlUrl || a.url || '');
                addRow(rows, r);
                path.push(text || '(no title)');
                if (selfClosing) return;
            },
            text() { /* outline data is in attributes */ },
            end() { path.pop(); },
        }, ctx);
        return { cols, rows, warnings: ctx.warnings() };
    }

    function feed(xml) {
        const cols = ['index', 'title', 'link', 'id', 'date', 'author', 'categories'];
        const spec = {
            row: (name) => name === 'item' || name === 'entry',
            field: (rel) => ({ title: 'title', link: 'link', guid: 'id', id: 'id', pubDate: 'date', published: 'date', updated: 'date', 'dc:date': 'date', author: 'author', 'author/name': 'author', 'dc:creator': 'author', category: 'categories' })[rel] || '',
            attrs(rel, a, row) {
                if (rel === 'link' && a.href && (!a.rel || a.rel === 'alternate') && !row.link) row.link = clip(a.href);
                if (rel === 'category' && (a.term || a.label)) row.categories = row.categories ? row.categories + '; ' + tidy(a.term || a.label) : tidy(a.term || a.label);
            },
        };
        const out = collect(xml, spec, cols);
        out.rows.forEach((r, k) => { r.index = String(k + 1); });
        out.warnings.push('Only title, link, id, date, author and categories are written. Item text (description, summary, content) and enclosures are not.');
        return { cols, rows: out.rows, warnings: out.warnings };
    }

    function xliff(xml) {
        const cols = ['index', 'file', 'id', 'source', 'target', 'state', 'notes'];
        const spec = {
            outer(name, a, state) { if (name === 'file' && a.original) state.file = clip(a.original); },
            row: (name) => name === 'trans-unit' || name === 'unit',
            begin(row, a, state) { row.id = clip(a.id || ''); row.file = state.file || ''; },
            field: (rel) => ({ source: 'source', 'segment/source': 'source', target: 'target', 'segment/target': 'target', note: 'notes', 'notes/note': 'notes' })[rel] || '',
            attrs(rel, a, row) { if ((rel === 'target' || rel === 'segment') && a.state && !row.state) row.state = tidy(a.state); },
            sep: ' | ',
        };
        const out = collect(xml, spec, cols);
        out.rows.forEach((r, k) => { r.index = String(k + 1); });
        return { cols, rows: out.rows, warnings: out.warnings };
    }

    function resx(xml) {
        const cols = ['index', 'name', 'value', 'comment', 'type'];
        const spec = {
            row: (name) => name === 'data',
            begin(row, a, state) { row.name = clip(a.name || ''); row.type = clip(a.type || a.mimetype || ''); state.binary = Boolean(a.mimetype); },
            field: (rel) => (rel === 'value' ? 'value' : rel === 'comment' ? 'comment' : ''),
            done(row, state) { if (state.binary && row.value.length > 200) row.value = '(binary data, ' + row.value.length + ' characters, not shown)'; },
        };
        const out = collect(xml, spec, cols);
        out.rows.forEach((r, k) => { r.index = String(k + 1); });
        out.warnings.push('Binary and file-reference entries are listed with their type; the encoded data is not written.');
        return { cols, rows: out.rows, warnings: out.warnings };
    }

    function xsd(xml) {
        const { M, X } = deps();
        const ctx = M.makeCtx();
        const cols = ['index', 'kind', 'name', 'type', 'min_occurs', 'max_occurs', 'parent'];
        const KINDS = ['element', 'attribute', 'complexType', 'simpleType', 'group', 'attributeGroup'];
        const rows = [];
        const stack = [];
        X.walk(xml, {
            start(name, a) {
                const kind = local(name);
                let keep = false;
                if (KINDS.includes(kind) && name !== kind ? true : KINDS.includes(kind)) keep = true;
                if (keep && (a.name || a.ref)) {
                    const r = blank(cols);
                    r.index = String(rows.length + 1);
                    r.kind = kind; r.name = clip(a.name || a.ref); r.type = clip(a.type || a.ref || '');
                    r.min_occurs = clip(a.minOccurs || ''); r.max_occurs = clip(a.maxOccurs || '');
                    r.parent = stack.filter(Boolean).slice(-1)[0] || '';
                    addRow(rows, r);
                    stack.push(r.name);
                } else stack.push(keep ? stack.filter(Boolean).slice(-1)[0] || '' : null);
            },
            text() { /* declarations are in attributes */ },
            end() { stack.pop(); },
        }, ctx);
        return { cols, rows, warnings: ctx.warnings().concat('Only named or referenced elements, attributes, types and groups are listed. Facets, annotations and documentation are not.') };
    }

    // ---- text readers -----------------------------------------------------------------------------------------------

    const PO_ESC = { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', f: '\f', v: '\v', '\\': '\\', '"': '"', "'": "'" };
    function poString(line, n) {
        const m = /^"(.*)"\s*$/.exec(line);
        if (!m) Core.fail('Line ' + n + ' is not a quoted string.', 'invalid');
        return m[1].replace(/\\(x[0-9a-fA-F]{1,2}|[0-7]{1,3}|.)/g, (all, e) => {
            if (PO_ESC[e] !== undefined) return PO_ESC[e];
            if (e[0] === 'x') return String.fromCharCode(parseInt(e.slice(1), 16));
            if (/^[0-7]+$/.test(e)) return String.fromCharCode(parseInt(e, 8));
            return e;
        });
    }

    function po(text) {
        const cols = ['index', 'context', 'msgid', 'msgid_plural', 'msgstr', 'flags', 'references', 'comments', 'obsolete'];
        const rows = [];
        const warnings = [];
        let cur = null;
        let field = '';
        let header = false;
        let plural = false;
        const start = () => ({ ctx: '', id: '', idp: '', str: [], flags: [], refs: [], cm: [], obsolete: false, any: false });
        const flush = () => {
            if (cur && cur.any) {
                if (cur.id === '' && !cur.ctx && !cur.obsolete && !header) { header = true; warnings.push('The header entry (project, language and plural rules) is not written as a row.'); } else {
                    const r = blank(cols);
                    r.index = String(rows.length + 1);
                    r.context = clip(cur.ctx); r.msgid = clip(cur.id); r.msgid_plural = clip(cur.idp); r.msgstr = clip(cur.str.join(' | '));
                    r.flags = clip(cur.flags.join(', ')); r.references = clip(cur.refs.join(' ')); r.comments = clip(cur.cm.join(' | ')); r.obsolete = cur.obsolete ? 'yes' : '';
                    if (cur.str.length > 1) plural = true;
                    addRow(rows, r);
                }
            }
            cur = null;
        };
        const lines = text.split('\n');
        for (let k = 0; k < lines.length; k++) {
            let line = lines[k].trim();
            if (!line) { flush(); continue; }
            let obsolete = false;
            if (line.startsWith('#~')) { obsolete = true; line = line.slice(2).trim(); }
            if (!cur) cur = start();
            if (obsolete) cur.obsolete = true;
            if (line[0] === '#') {
                const kind = line[1];
                const rest = line.slice(2).trim();
                if (kind === '.') cur.cm.push(rest);
                else if (kind === ':') cur.refs.push(rest);
                else if (kind === ',') cur.flags.push(...rest.split(',').map((x) => x.trim()).filter(Boolean));
                else if (kind === '|') { /* previous message text is not kept */ } else cur.cm.push(line.slice(1).trim());
                continue;
            }
            const kw = /^(msgctxt|msgid_plural|msgid|msgstr(?:\[(\d{1,3})\])?)\s*(".*)?$/.exec(line);
            if (kw) {
                if (kw[1] === 'msgid' && cur.any && cur.str.length) { const keep = cur.obsolete; flush(); cur = start(); cur.obsolete = keep; }
                cur.any = true;
                const value = kw[3] === undefined ? '' : poString(kw[3], k + 1);
                if (kw[1] === 'msgctxt') { field = 'ctx'; cur.ctx = value; } else if (kw[1] === 'msgid') { field = 'id'; cur.id = value; } else if (kw[1] === 'msgid_plural') { field = 'idp'; cur.idp = value; } else {
                    field = 'str';
                    const slot = kw[2] === undefined ? 0 : Number(kw[2]);
                    while (cur.str.length < slot) cur.str.push('');
                    cur.str[slot] = value;
                }
                continue;
            }
            if (line[0] === '"') {
                if (!field) Core.fail('Line ' + (k + 1) + ' continues a string that was never started.', 'invalid');
                const more = poString(line, k + 1);
                if (field === 'str') cur.str[cur.str.length - 1] += more; else cur[field] += more;
                continue;
            }
            Core.fail('Line ' + (k + 1) + ' is not valid PO syntax.', 'invalid');
        }
        flush();
        if (plural) warnings.push('Plural forms are joined with " | " in the msgstr column.');
        warnings.push('Previous-message comments (#|) are not written. Translator and extracted comments are joined with " | " in the comments column.');
        return { cols, rows, warnings };
    }

    function strings(text) {
        const cols = ['index', 'key', 'value', 'comment'];
        const rows = [];
        const n = text.length;
        let i = 0;
        let comment = '';
        const lineOf = (pos) => text.slice(0, pos).split('\n').length;
        const bad = (what) => Core.fail(what + ' (line ' + lineOf(i) + ').', 'invalid');
        const skip = () => {
            for (;;) {
                while (i < n && /\s/.test(text[i])) i++;
                if (text.startsWith('/*', i)) {
                    const e = text.indexOf('*/', i + 2);
                    if (e < 0) bad('A comment is never closed');
                    comment = tidy(text.slice(i + 2, e));
                    i = e + 2;
                } else if (text.startsWith('//', i)) {
                    let e = text.indexOf('\n', i);
                    if (e < 0) e = n;
                    comment = tidy(text.slice(i + 2, e));
                    i = e;
                } else return;
            }
        };
        const quoted = () => {
            i++;
            let out = '';
            for (;;) {
                if (i >= n) bad('A string is never closed');
                const c = text[i++];
                if (c === '"') return out;
                if (c !== '\\') { out += c; continue; }
                const e = text[i++];
                if (e === 'n') out += '\n'; else if (e === 't') out += '\t'; else if (e === 'r') out += '\r';
                else if (e === 'u' || e === 'U') {
                    const h = text.substr(i, 4);
                    if (!/^[0-9a-fA-F]{4}$/.test(h)) bad('A unicode escape is not valid');
                    out += String.fromCharCode(parseInt(h, 16));
                    i += 4;
                } else if (e === undefined) bad('A string is never closed'); else out += e;
            }
        };
        const token = () => {
            if (text[i] === '"') return quoted();
            const m = /^[\w.$-]+/.exec(text.slice(i, i + 500));
            if (!m) bad('Expected a quoted string');
            i += m[0].length;
            return m[0];
        };
        for (;;) {
            skip();
            if (i >= n) break;
            const key = token();
            skip();
            if (text[i] !== '=') bad('An equals sign is missing');
            i++;
            skip();
            const value = token();
            skip();
            if (text[i] !== ';') bad('A semicolon is missing');
            i++;
            const r = blank(cols);
            r.index = String(rows.length + 1); r.key = clip(key); r.value = clip(value); r.comment = comment;
            comment = '';
            addRow(rows, r);
        }
        return { cols, rows, warnings: ['Only the comment just before each entry is kept.'] };
    }

    function properties(text) {
        const map = new Map();
        let dups = 0;
        const lines = text.split('\n');
        const unesc = (s) => s.replace(/\\(u[0-9a-fA-F]{4}|.)/g, (all, e) => (e[0] === 'u' && e.length === 5 ? String.fromCharCode(parseInt(e.slice(1), 16)) : e === 'n' ? '\n' : e === 't' ? '\t' : e === 'r' ? '\r' : e === 'f' ? '\f' : e));
        for (let k = 0; k < lines.length; k++) {
            let line = lines[k].replace(/^[ \t\f]+/, '');
            if (!line || line[0] === '#' || line[0] === '!') continue;
            while (/(?:^|[^\\])(?:\\\\)*\\$/.test(line) && k + 1 < lines.length) { line = line.slice(0, -1) + lines[++k].replace(/^[ \t\f]+/, ''); }
            const m = /^((?:\\.|[^\s=:\\])*)[ \t\f]*(?:[=:][ \t\f]*|[ \t\f]+)?([\s\S]*)$/.exec(line);
            const key = unesc(m[1]);
            if (!key && !m[2]) continue;
            if (map.has(key)) dups++;
            map.set(key, unesc(m[2]));
            if (map.size > Core.LIMITS.rows) Core.fail('The file has too many properties to convert.', 'too-large');
        }
        const warnings = ['Comments are not written. Keys stay flat: a key such as "app.name" is not split into nested objects.'];
        if (dups) warnings.push(dups + ' repeated key(s): the last value is kept.');
        return { map, warnings };
    }

    function bib(text) {
        const entries = [];
        const macros = new Map();
        const warnings = [];
        const n = text.length;
        let i = 0;
        const ws = () => { while (i < n && /\s/.test(text[i])) i++; };
        const balanced = (open, close) => {
            const s = i;
            let depth = 0;
            for (; i < n; i++) {
                const c = text[i];
                if (c === '\\') { i++; continue; }
                if (c === open) depth++; else if (c === close && --depth === 0) { i++; return text.slice(s + 1, i - 1); }
                if (depth > 100) Core.fail('A BibTeX value is nested too deeply.', 'too-deep');
            }
            return Core.fail('A BibTeX entry is never closed.', 'invalid');
        };
        const value = () => {
            let out = '';
            for (;;) {
                ws();
                const c = text[i];
                if (c === '{') out += balanced('{', '}');
                else if (c === '"') {
                    const s = ++i;
                    let depth = 0;
                    for (; i < n && !(text[i] === '"' && depth === 0); i++) { if (text[i] === '\\') i++; else if (text[i] === '{') depth++; else if (text[i] === '}') depth--; }
                    if (i >= n) Core.fail('A BibTeX string is never closed.', 'invalid');
                    out += text.slice(s, i++);
                } else {
                    const m = /^[^\s,{}"#=]+/.exec(text.slice(i, i + 200));
                    if (!m) Core.fail('A BibTeX field has no value.', 'invalid');
                    i += m[0].length;
                    out += /^\d+$/.test(m[0]) ? m[0] : macros.has(m[0].toLowerCase()) ? macros.get(m[0].toLowerCase()) : m[0];
                }
                ws();
                if (text[i] === '#') i++; else return out;
            }
        };
        for (;;) {
            const at = text.indexOf('@', i);
            if (at < 0) break;
            i = at + 1;
            const m = /^([A-Za-z]+)\s*([{(])/.exec(text.slice(i, i + 80));
            if (!m) continue;
            const type = m[1].toLowerCase();
            i += m[0].length;
            const close = m[2] === '{' ? '}' : ')';
            if (type === 'comment' || type === 'preamble') { i--; if (m[2] === '{') balanced('{', '}'); continue; }
            if (type === 'string') {
                ws();
                const name = /^[^\s=]+/.exec(text.slice(i, i + 200));
                if (!name) Core.fail('A BibTeX string definition has no name.', 'invalid');
                i += name[0].length; ws();
                if (text[i] !== '=') Core.fail('A BibTeX string definition has no equals sign.', 'invalid');
                i++;
                macros.set(name[0].toLowerCase(), value());
                ws();
                if (text[i] === close) i++;
                continue;
            }
            ws();
            const k = /^[^\s,]*/.exec(text.slice(i, i + 500))[0];
            i += k.length;
            const fields = Object.create(null);
            for (;;) {
                ws();
                if (text[i] === ',') { i++; continue; }
                if (text[i] === close) { i++; break; }
                if (i >= n) Core.fail('A BibTeX entry is never closed.', 'invalid');
                const f = /^[^\s=,{}()"]+/.exec(text.slice(i, i + 200));
                if (!f) Core.fail('A BibTeX field name is missing.', 'invalid');
                i += f[0].length; ws();
                if (text[i] !== '=') Core.fail('A BibTeX field "' + f[0] + '" has no equals sign.', 'invalid');
                i++;
                fields[f[0].toLowerCase()] = tidy(value());
            }
            if (entries.length >= Core.LIMITS.rows) Core.fail('The file has too many entries to convert.', 'too-large');
            entries.push({ type, key: clip(k), fields });
        }
        const names = [];
        for (const e of entries) for (const f of Object.keys(e.fields)) if (!names.includes(f)) { names.push(f); if (names.length > Core.LIMITS.columns - 2) Core.fail('The file uses more than ' + (Core.LIMITS.columns - 2) + ' different field names.', 'too-large'); }
        const cols = ['type', 'key'].concat(names);
        const rows = entries.map((e) => { const r = blank(cols); r.type = e.type; r.key = e.key; for (const f of names) if (f in e.fields) r[f] = e.fields[f]; return r; });
        warnings.push('LaTeX markup in values (such as {\\"o} or \\&) is written as it appears; it is not turned into plain characters. @string macros are expanded.');
        return { cols, rows, warnings, json: entries.map((e) => ({ type: e.type, key: e.key, fields: e.fields })) };
    }

    // ---- writers ----------------------------------------------------------------------------------------------------

    const MD_CODE = new Set(['link', 'id', 'xml_url', 'html_url', 'references', 'msgid', 'key', 'name']);
    const mdEscape = (s) => String(s).replace(/\s+/g, ' ').replace(/[!-/:-@[-`{-~]/g, '\\$&');
    function mdCode(s) {
        const t = String(s).replace(/\s+/g, ' ');
        const run = Math.max(0, ...(t.match(/`+/g) || []).map((x) => x.length));
        const fence = '`'.repeat(run + 1);
        return fence + (t.startsWith('`') || t.endsWith('`') ? ' ' + t + ' ' : t) + fence;
    }

    /** Markdown bullet list, one bullet per record with its other fields as sub-bullets. Every value is escaped or in a code span. */
    function toMarkdown(result, title) {
        const lead = ['text', 'title', 'name', 'source', 'msgid', 'key'].find((c) => result.cols.includes(c)) || result.cols[1] || result.cols[0];
        const out = ['# ' + mdEscape(title), ''];
        for (const r of result.rows) {
            out.push('- ' + (r[lead] ? mdEscape(r[lead]) : '(empty)'));
            for (const c of result.cols) {
                if (c === lead || c === 'index' || !r[c]) continue;
                out.push('  - ' + c.replace(/_/g, ' ') + ': ' + (MD_CODE.has(c) ? mdCode(r[c]) : mdEscape(r[c])));
            }
        }
        return out.join('\n') + '\n';
    }

    function toCsv(result, ctx) {
        const { D } = deps();
        if (!result.rows.length) Core.fail('No records were found in the file.', 'empty');
        return D.summaryCsv(result.rows, ctx);
    }

    function toJson(result, ext) {
        if (ext === 'properties') {
            const body = Array.from(result.map, ([k, v]) => '  ' + JSON.stringify(k) + ': ' + JSON.stringify(v));
            return body.length ? '{\n' + body.join(',\n') + '\n}\n' : '{}\n';
        }
        return JSON.stringify(result.json || result.rows, null, 2) + '\n';
    }

    /** Reads the records of a file of the given type from decoded text. */
    function read(ext, text) {
        switch (ext) {
            case 'opml': return opml(text);
            case 'rss': case 'atom': return feed(text);
            case 'xliff': return xliff(text);
            case 'resx': return resx(text);
            case 'xsd': return xsd(text);
            case 'po': case 'pot': return po(text);
            case 'strings': return strings(text);
            case 'properties': return properties(text);
            case 'bib': return bib(text);
            default: return Core.fail('Files of this type cannot be converted here.', 'unsupported');
        }
    }

    return { XML_TYPES, TEXT_TYPES, NOUN, CSV_OUT, JSON_OUT, MD_OUT, read, toCsv, toJson, toMarkdown };
});
