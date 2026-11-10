/* Document converters, part 7: readers for tables (csv, tsv, json), notebooks (ipynb), mail (eml, mbox) and calendar or contact files
 * (ics, vcf). Mail, calendar and contact files also produce flat summaries as CSV or JSON. Every reader caps input size and output
 * rows, refuses nothing it cannot read without saying so, and never runs or fetches anything. Classic script (window.UVDocData) and
 * CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./docModel.js'), require('./docMd.js'), require('./docHtml.js'));
    else root.UVDocData = factory(root.UVDocModel, root.UVDocMd, root.UVDocHtml);
})(typeof self !== 'undefined' ? self : this, function (M, Md, H) {
    'use strict';

    const MAX_MESSAGES = 5000;
    const MAX_PARTS = 200;
    const MAX_MIME_DEPTH = 8;
    const cellRun = (v) => (v === '' || v === null || v === undefined ? [] : [{ s: String(v) }]);

    // ---- tables ----
    function parseDelimited(text, delimiter, ctx) {
        const rows = [];
        let row = [];
        let cur = '';
        let quoted = false;
        const n = text.length;
        for (let i = 0; i < n; i++) {
            ctx.tick();
            const c = text[i];
            if (quoted) {
                if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else quoted = false; } else cur += c;
            } else if (c === '"' && cur === '') quoted = true;
            else if (c === delimiter) { row.push(cur); cur = ''; } else if (c === '\n' || c === '\r') {
                if (c === '\r' && text[i + 1] === '\n') i++;
                row.push(cur); cur = '';
                rows.push(row); row = [];
                if (rows.length > M.LIMITS.tableRows) { ctx.warn('Only the first ' + M.LIMITS.tableRows + ' rows are written; the rest are left out.'); break; }
            } else cur += c;
        }
        if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
        if (quoted) ctx.warn('A quoted value was never closed, so the rest of the file was read as one value.');
        return rows.filter((r) => r.length > 1 || r[0] !== '');
    }

    function stringify(v) {
        if (v === null || v === undefined) return '';
        if (typeof v === 'object') return JSON.stringify(v).slice(0, 200);
        return String(v);
    }

    /** csv, tsv or json bytes to a grid of strings (first row is the header). */
    function grid(ext, bytes, ctx) {
        const text = M.decodeText(bytes);
        let rows;
        if (ext === 'json') {
            let data;
            try { data = JSON.parse(text); } catch { return M.fail('The JSON could not be read. It is damaged or not valid JSON.'); }
            if (Array.isArray(data) && data.length && data.every((x) => x && typeof x === 'object' && !Array.isArray(x))) {
                const cols = [];
                for (const o of data.slice(0, M.LIMITS.tableRows + 1)) for (const k of Object.keys(o)) if (!cols.includes(k) && cols.length < M.LIMITS.tableCols) cols.push(k);
                rows = [cols].concat(data.slice(0, M.LIMITS.tableRows + 1).map((o) => cols.map((k) => stringify(o[k]))));
                if (data.some((o) => Object.keys(o).some((k) => !cols.includes(k)))) ctx.warn('Only the first ' + M.LIMITS.tableCols + ' distinct keys became columns.');
                if (data.some((o) => Object.values(o).some((v) => v && typeof v === 'object'))) ctx.warn('Nested objects and lists are written as short JSON text in their cell.');
            } else if (Array.isArray(data) && data.length && data.every(Array.isArray)) rows = data.slice(0, M.LIMITS.tableRows + 1).map((r) => r.map(stringify));
            else if (Array.isArray(data)) { rows = [['value']].concat(data.slice(0, M.LIMITS.tableRows).map((v) => [stringify(v)])); } else if (data && typeof data === 'object') { rows = [['key', 'value']].concat(Object.entries(data).slice(0, M.LIMITS.tableRows).map(([k, v]) => [k, stringify(v)])); ctx.warn('The JSON object was written as key and value rows; nested values are short JSON text.'); } else return M.fail('This JSON is a single value, not a list or an object, so there is no table to write.');
        } else rows = parseDelimited(text, ext === 'tsv' ? '\t' : ',', ctx);
        if (!rows.length) M.fail('The file holds no rows.', 'empty');
        if (rows.length > M.LIMITS.tableRows + 1) { rows = rows.slice(0, M.LIMITS.tableRows + 1); ctx.warn('Only the first ' + M.LIMITS.tableRows + ' rows are written; the rest are left out.'); }
        if (rows[0].length > M.LIMITS.tableCols) { rows = rows.map((r) => r.slice(0, M.LIMITS.tableCols)); ctx.warn('Only the first ' + M.LIMITS.tableCols + ' columns are written.'); }
        return rows;
    }

    const tableBlocks = (rows) => [{ t: 'table', rows: rows.map((r) => r.map(cellRun)) }];

    // ---- notebooks ----
    const srcText = (s) => (Array.isArray(s) ? s.join('') : typeof s === 'string' ? s : '');

    function notebook(bytes, ctx, mode) {
        let nb;
        try { nb = JSON.parse(M.decodeText(bytes)); } catch { return M.fail('The notebook could not be read. It is damaged or not valid JSON.'); }
        if (!nb || !Array.isArray(nb.cells)) M.fail('This is not a Jupyter notebook (it has no cells list).', 'not-doc');
        const lang = (nb.metadata && ((nb.metadata.language_info && nb.metadata.language_info.name) || (nb.metadata.kernelspec && nb.metadata.kernelspec.language))) || 'python';
        const cells = nb.cells.slice(0, 20000);
        let rich = 0;
        if (mode === 'py') {
            if (!/^python/i.test(lang)) ctx.warn('This notebook is written in ' + String(lang).slice(0, 30) + ', not Python; the code cells are written as they are.');
            const out = ['# Converted from a notebook. Each "# %%" line starts a cell.', ''];
            let magics = false;
            for (const c of cells) {
                const src = srcText(c.source).replace(/\r\n?/g, '\n');
                if (c.cell_type === 'code') {
                    out.push('# %%');
                    for (const line of src.split('\n')) { if (/^\s*[%!]/.test(line)) { magics = true; out.push('# ' + line); } else out.push(line); }
                    out.push('');
                } else if (c.cell_type === 'markdown') {
                    out.push('# %% [markdown]');
                    for (const line of src.split('\n')) out.push('# ' + line);
                    out.push('');
                }
            }
            ctx.warn('Outputs, images and execution counts are not written; only the code and the text cells are.');
            if (magics) ctx.warn('Lines starting with % or ! (notebook commands) were turned into comments so the script still runs.');
            return out.join('\n');
        }
        const blocks = [];
        for (const c of cells) {
            ctx.tick();
            const src = srcText(c.source).replace(/\r\n?/g, '\n');
            if (c.cell_type === 'markdown') for (const b of Md.parse(src, ctx)) ctx.push(blocks, b);
            else if (c.cell_type === 'code') {
                if (src.trim()) ctx.push(blocks, { t: 'code', text: src.replace(/\n*$/, '\n'), lang });
                for (const o of Array.isArray(c.outputs) ? c.outputs : []) {
                    const t = o.output_type === 'stream' ? srcText(o.text) : o.data && o.data['text/plain'] ? srcText(o.data['text/plain']) : o.output_type === 'error' ? String(o.ename || 'Error') + ': ' + String(o.evalue || '') : '';
                    if (t.trim()) ctx.push(blocks, { t: 'code', text: t.slice(0, 20000).replace(/\n*$/, '\n') });
                    if (o.data && Object.keys(o.data).some((k) => k !== 'text/plain')) rich++;
                }
            } else if (c.cell_type === 'raw' && src.trim()) ctx.push(blocks, { t: 'code', text: src.replace(/\n*$/, '\n') });
        }
        if (rich) ctx.warn('Rich outputs (pictures, plots, HTML and widgets) in ' + rich + ' cell output(s) are not kept; their plain text is.');
        ctx.warn('Error tracebacks are reduced to the error name and message; execution counts and cell metadata are not written.');
        return blocks;
    }

    // ---- mail ----
    function decodeQP(s, charset) {
        const bytes = [];
        const t = s.replace(/=\r?\n/g, '');
        for (let i = 0; i < t.length; i++) {
            if (t[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(t.substr(i + 1, 2))) { bytes.push(parseInt(t.substr(i + 1, 2), 16)); i += 2; } else bytes.push(t.charCodeAt(i) & 0xff);
        }
        return decodeCharset(Uint8Array.from(bytes), charset);
    }
    function decodeCharset(bytes, charset) {
        try { return new TextDecoder((charset || 'utf-8').toLowerCase().replace(/^"|"$/g, '')).decode(bytes); } catch { return new TextDecoder('utf-8').decode(bytes); }
    }
    function fromBase64(s) {
        try { const bin = atob(s.replace(/[^A-Za-z0-9+/=]/g, '')); return Uint8Array.from(bin, (c) => c.charCodeAt(0)); } catch { return new Uint8Array(0); }
    }
    function decodeWords(v) {
        return v.replace(/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g, (_, cs, enc, data) => (enc.toLowerCase() === 'b' ? decodeCharset(fromBase64(data), cs) : decodeQP(data.replace(/_/g, ' '), cs)));
    }

    function parseHeaders(raw) {
        const headers = new Map();
        const unfolded = raw.replace(/\r?\n[ \t]+/g, ' ');
        for (const line of unfolded.split(/\r?\n/)) {
            const k = line.indexOf(':');
            if (k > 0 && /^[\w-]+$/.test(line.slice(0, k))) { const name = line.slice(0, k).toLowerCase(); if (!headers.has(name)) headers.set(name, decodeWords(line.slice(k + 1).trim())); }
        }
        return headers;
    }
    const param = (value, name) => { const m = new RegExp(name + '\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))', 'i').exec(value || ''); return m ? m[1] !== undefined ? m[1] : m[2] : ''; };

    /** One message: { headers, text, html, attachments[] }. */
    function parseMessage(raw, ctx) {
        const out = { headers: new Map(), text: '', html: '', attachments: [] };
        let parts = 0;
        (function part(chunk, depth) {
            ctx.tick();
            if (depth > MAX_MIME_DEPTH || ++parts > MAX_PARTS) { ctx.warn('Some message parts were skipped because the message is nested too deeply or has too many parts.'); return; }
            const split = /\r?\n\r?\n/.exec(chunk);
            const head = split ? chunk.slice(0, split.index) : chunk;
            const body = split ? chunk.slice(split.index + split[0].length) : '';
            const h = parseHeaders(head);
            if (depth === 0) out.headers = h;
            const type = (h.get('content-type') || 'text/plain').toLowerCase();
            const boundary = param(h.get('content-type'), 'boundary');
            if (type.startsWith('multipart/') && boundary) {
                const pieces = body.split(new RegExp('\\r?\\n?--' + boundary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:--)?[ \\t]*\\r?\\n?'));
                for (const p of pieces.slice(1)) if (p.trim()) part(p, depth + 1);
                return;
            }
            const enc = (h.get('content-transfer-encoding') || '7bit').toLowerCase();
            const disp = h.get('content-disposition') || '';
            const filename = param(disp, 'filename') || param(h.get('content-type'), 'name');
            if (/^attachment/i.test(disp) || (filename && !type.startsWith('text/'))) { out.attachments.push(decodeWords(filename || 'unnamed') + ' (' + (type.split(';')[0]) + ')'); return; }
            if (!type.startsWith('text/plain') && !type.startsWith('text/html')) { out.attachments.push((filename ? decodeWords(filename) : 'part') + ' (' + type.split(';')[0] + ')'); return; }
            const charset = param(h.get('content-type'), 'charset');
            const text = enc === 'base64' ? decodeCharset(fromBase64(body), charset) : enc === 'quoted-printable' ? decodeQP(body, charset) : decodeCharset(Uint8Array.from(body, (c) => c.charCodeAt(0) & 0xff), charset);
            if (type.startsWith('text/html')) { if (!out.html) out.html = text; } else if (!out.text) out.text = text;
        })(raw, 0);
        return out;
    }

    function splitMbox(text, ctx) {
        const parts = text.split(/^From [^\n]*\n/m);
        const msgs = parts.filter((p) => p.trim());
        if (msgs.length > MAX_MESSAGES) { ctx.warn('Only the first ' + MAX_MESSAGES + ' messages are converted.'); return msgs.slice(0, MAX_MESSAGES); }
        return msgs.map((m) => m.replace(/^>(>*From )/gm, '$1'));
    }

    function messages(ext, bytes, ctx) {
        const text = new TextDecoder('latin1').decode(bytes);
        const raws = ext === 'mbox' ? splitMbox(text, ctx) : [text];
        if (!raws.length) M.fail('The file holds no messages.', 'empty');
        return raws.map((r) => parseMessage(r, ctx));
    }

    const HEAD_FIELDS = [['from', 'From'], ['to', 'To'], ['cc', 'Cc'], ['date', 'Date'], ['subject', 'Subject']];
    function mailBlocks(msgs, ctx) {
        const blocks = [];
        let usedHtml = false;
        msgs.forEach((m, idx) => {
            if (msgs.length > 1) ctx.push(blocks, { t: 'h', l: 2, c: [{ s: 'Message ' + (idx + 1) + (m.headers.get('subject') ? ': ' + m.headers.get('subject').slice(0, 200) : '') }] });
            const rows = HEAD_FIELDS.filter(([k]) => m.headers.get(k)).map(([k, label]) => [cellRun(label), cellRun(m.headers.get(k).slice(0, 1000))]);
            if (rows.length) ctx.push(blocks, { t: 'table', rows: [[cellRun('Header'), cellRun('Value')]].concat(rows) });
            if (m.text.trim()) for (const para of m.text.replace(/\r\n?/g, '\n').trim().split(/\n{2,}/)) ctx.push(blocks, { t: 'p', c: para.split('\n').flatMap((l, i) => (i ? [{ br: true }, { s: l }] : [{ s: l }])) });
            else if (m.html.trim()) { usedHtml = true; for (const b of H.parse(m.html, ctx)) ctx.push(blocks, b); } else ctx.push(blocks, { t: 'p', c: [{ s: '(no text in this message)' }] });
            if (m.attachments.length) ctx.push(blocks, { t: 'p', c: [{ s: 'Attachments (not extracted): ' + m.attachments.slice(0, 50).join(', ') }] });
        });
        if (usedHtml) ctx.warn('Messages with only an HTML body were converted from that HTML; remote images and styles were not loaded.');
        ctx.warn('Attachments are listed by name, not extracted. Only the main headers (From, To, Cc, Date, Subject) are kept.');
        return blocks;
    }

    function mailSummary(msgs) {
        return msgs.map((m, i) => ({ index: i + 1, date: m.headers.get('date') || '', from: m.headers.get('from') || '', to: m.headers.get('to') || '', cc: m.headers.get('cc') || '', subject: m.headers.get('subject') || '', message_id: m.headers.get('message-id') || '', attachments: m.attachments.length, body_chars: (m.text || m.html).length }));
    }

    // ---- calendar and contacts ----
    function unfold(text) { return text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, ''); }
    const unesc = (v) => v.replace(/\\([nN,;\\])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c));

    function propLines(text) {
        const out = [];
        for (const line of unfold(text).split('\n')) {
            const k = line.indexOf(':');
            if (k < 1) continue;
            const left = line.slice(0, k).split(';');
            out.push({ name: left[0].toUpperCase(), params: left.slice(1).join(';'), value: line.slice(k + 1) });
        }
        return out;
    }

    function calendar(bytes, ctx) {
        const props = propLines(M.decodeText(bytes));
        const items = [];
        let cur = null;
        for (const p of props) {
            if (p.name === 'BEGIN' && /^(VEVENT|VTODO|VJOURNAL)$/i.test(p.value)) { cur = { type: p.value.toUpperCase().slice(1) }; if (items.length >= M.LIMITS.tableRows) { ctx.warn('Only the first ' + M.LIMITS.tableRows + ' entries are converted.'); break; } } else if (p.name === 'END' && cur && /^V(EVENT|TODO|JOURNAL)$/i.test(p.value)) { items.push(cur); cur = null; } else if (cur) {
                const map = { SUMMARY: 'summary', DTSTART: 'start', DTEND: 'end', DUE: 'end', LOCATION: 'location', ORGANIZER: 'organizer', STATUS: 'status', UID: 'uid', DESCRIPTION: 'description', RRULE: 'repeats' };
                const key = map[p.name];
                if (key && cur[key] === undefined) cur[key] = unesc(p.value).slice(0, key === 'description' ? 1000 : 300);
            }
        }
        if (!items.length) M.fail('No events, tasks or notes were found in this calendar file.', 'empty');
        ctx.warn('Times are written as they appear in the file (for example 20261110T090000Z); time zones are not converted. Alarms, attendees and attachments are not included.');
        return items.map((x) => ({ type: x.type || '', summary: x.summary || '', start: x.start || '', end: x.end || '', location: x.location || '', organizer: x.organizer || '', status: x.status || '', repeats: x.repeats || '', uid: x.uid || '', description: x.description || '' }));
    }

    function contacts(bytes, ctx) {
        const props = propLines(M.decodeText(bytes));
        const cards = [];
        let cur = null;
        for (const p of props) {
            if (p.name === 'BEGIN' && /^VCARD$/i.test(p.value)) { cur = { emails: [], phones: [] }; if (cards.length >= M.LIMITS.tableRows) { ctx.warn('Only the first ' + M.LIMITS.tableRows + ' contacts are converted.'); break; } } else if (p.name === 'END' && cur && /^VCARD$/i.test(p.value)) { cards.push(cur); cur = null; } else if (cur) {
                const v = unesc(p.value).slice(0, 300);
                if (p.name === 'FN') cur.name = cur.name || v;
                else if (p.name === 'N') cur.n = cur.n || v.split(';').filter(Boolean).join(' ');
                else if (p.name === 'ORG') cur.org = cur.org || v.replace(/;/g, ' ').trim();
                else if (p.name === 'TITLE') cur.title = cur.title || v;
                else if (p.name === 'EMAIL' && cur.emails.length < 10) cur.emails.push(v);
                else if (p.name === 'TEL' && cur.phones.length < 10) cur.phones.push(v);
                else if (p.name === 'ADR') cur.address = cur.address || v.split(';').filter(Boolean).join(', ');
                else if (p.name === 'URL') cur.url = cur.url || v;
                else if (p.name === 'BDAY') cur.birthday = cur.birthday || v;
                else if (p.name === 'NOTE') cur.note = cur.note || v;
            }
        }
        if (!cards.length) M.fail('No contacts were found in this file.', 'empty');
        ctx.warn('Photos, other attached data and quoted-printable values are not decoded; at most 10 emails and 10 phone numbers per contact are written.');
        return cards.map((c) => ({ name: c.name || c.n || '', organization: c.org || '', title: c.title || '', emails: c.emails.join('; '), phones: c.phones.join('; '), address: c.address || '', url: c.url || '', birthday: c.birthday || '', note: c.note || '' }));
    }

    // ---- summaries as CSV and JSON ----
    function csvCell(v) {
        // eslint-disable-next-line no-control-regex -- control characters are exactly what is being removed
        let s = String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
        if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
        return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }
    function summaryCsv(rows, ctx) {
        const cols = Object.keys(rows[0]);
        if (rows.some((r) => Object.values(r).some((v) => /^[=+\-@\t\r]/.test(String(v))))) ctx.warn("Cells that start with = + - or @ were given a leading apostrophe so a spreadsheet does not run them as formulas.");
        return cols.join(',') + '\n' + rows.map((r) => cols.map((c) => csvCell(r[c])).join(',')).join('\n') + '\n';
    }
    const summaryJson = (rows) => JSON.stringify(rows, null, 2) + '\n';

    return { grid, tableBlocks, notebook, messages, mailBlocks, mailSummary, calendar, contacts, summaryCsv, summaryJson, parseDelimited, parseMessage, decodeWords };
});
