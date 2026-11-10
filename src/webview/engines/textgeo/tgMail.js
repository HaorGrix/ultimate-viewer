/* Mail editor logic for .eml and .mbox: edit the Subject, To, From and Date headers and the plain text body. Headers are
 * rewritten as single (folded) lines; every other header, the encoded parts of a multipart message and the attachments stay
 * byte for byte. A body is edited only when it is plain 7bit or 8bit text in one part: a multipart or encoded body is refused.
 * Non-ASCII text is allowed in Subject only (written as an encoded word). No DOM.
 * view(text, ext) describes the form; apply(text, ext, op) returns { ok, text, warnings } or { ok: false, error }. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./tgKit.js'));
    else root.UVTgMail = factory(root.UVTgKit);
})(typeof self !== 'undefined' ? self : this, function (Kit) {
    'use strict';

    const { fail, ok, guard, field, splice } = Kit;
    const EXTENSIONS = ['eml', 'mbox'];
    const HEADERS = ['Subject', 'From', 'To', 'Date'];
    const MAX_MESSAGES = 5000;

    /** Splits the text into messages: { start, end, from } (mbox) or one message (eml). */
    function messages(text, ext) {
        Kit.checkSize(text);
        if (ext !== 'mbox') return [{ start: 0, end: text.length, intro: 0 }];
        const out = [];
        const re = /^From [^\r\n]*\r?\n/gm;
        let m;
        const starts = [];
        while ((m = re.exec(text)) !== null) {
            if (m.index === 0 || /\n\r?\n$/.test(text.slice(Math.max(0, m.index - 4), m.index)) || text[m.index - 1] === '\n') starts.push({ at: m.index, body: m.index + m[0].length });
            if (starts.length > MAX_MESSAGES) fail('The mailbox has too many messages to edit.');
        }
        if (!starts.length) fail('No message was found. A mailbox starts each message with a "From " line.');
        starts.forEach((s, i) => out.push({ start: s.body, end: i + 1 < starts.length ? starts[i + 1].at : text.length, intro: s.at }));
        return out;
    }

    /** Header lines of a message: { name, start, end (after the line break), value (unfolded) }, and where the body starts. */
    function headers(text, msg) {
        const list = [];
        let pos = msg.start;
        let bodyStart = msg.end;
        let cur = null;
        while (pos < msg.end) {
            const nl = text.indexOf('\n', pos);
            const next = nl < 0 || nl >= msg.end ? msg.end : nl + 1;
            const line = text.slice(pos, next).replace(/\r?\n$/, '');
            if (line === '') { bodyStart = next; if (cur) cur.end = pos; cur = null; break; }
            if (/^[ \t]/.test(line) && cur) cur.value += ' ' + line.trim();
            else {
                if (cur) cur.end = pos;
                const m = /^([!-9;-~]+):[ \t]*(.*)$/.exec(line);
                cur = m ? { name: m[1], start: pos, end: next, value: m[2] } : null;
                if (cur) list.push(cur);
            }
            pos = next;
            if (list.length > 2000) fail('The message has too many header lines.');
            if (pos >= msg.end) { bodyStart = msg.end; if (cur) cur.end = pos; }
        }
        if (cur) cur.end = Math.min(cur.end, msg.end);
        return { list, bodyStart };
    }

    function decodeWords(v) {
        return v.replace(/=\?([\w-]+)\?([BbQq])\?([^?]*)\?=/g, (m, cs, enc, data) => {
            try {
                if (!/^utf-?8$/i.test(cs) && !/^(us-ascii|iso-8859-1)$/i.test(cs)) return m;
                let bytes;
                if (enc.toUpperCase() === 'B') bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
                else { const s = data.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (x, h) => String.fromCharCode(parseInt(h, 16))); bytes = Uint8Array.from(s, (c) => c.charCodeAt(0)); }
                return new TextDecoder(/^utf-?8$/i.test(cs) ? 'utf-8' : 'windows-1252').decode(bytes);
            } catch { return m; }
        });
    }

    function encodeWord(value) {
        if (/^[\x20-\x7e]*$/.test(value)) return value;
        const bytes = new TextEncoder().encode(value);
        const parts = [];
        let chunk = [];
        for (const ch of value) {
            const b = Array.from(new TextEncoder().encode(ch));
            if (chunk.length + b.length > 42) { parts.push(chunk); chunk = []; }
            chunk = chunk.concat(b);
        }
        if (chunk.length || !bytes.length) parts.push(chunk);
        return parts.map((p) => '=?UTF-8?B?' + btoa(String.fromCharCode.apply(null, p)) + '?=').join(' ');
    }

    function foldHeader(line, eol) {
        if (line.length <= 78) return line;
        const words = line.split(' ');
        const out = [];
        let cur = words[0];
        for (const w of words.slice(1)) {
            if ((cur + ' ' + w).length > 76) { out.push(cur); cur = ' ' + w; } else cur += ' ' + w;
        }
        out.push(cur);
        return out.join(eol);
    }

    function bodyInfo(text, msg, hs) {
        const get = (n) => { const h = hs.list.find((x) => x.name.toLowerCase() === n); return h ? h.value.toLowerCase() : ''; };
        const type = get('content-type');
        const cte = get('content-transfer-encoding');
        if (/^multipart\//.test(type)) return { editable: false, why: 'This message has several parts. Its structure is kept and only the headers can be edited.' };
        if (type && !/^text\/plain/.test(type)) return { editable: false, why: 'The body is not plain text, so only the headers can be edited.' };
        if (cte && !/^(7bit|8bit)$/.test(cte)) return { editable: false, why: 'The body is encoded (' + cte + '), so only the headers can be edited.' };
        return { editable: true, why: '' };
    }

    function view(text, ext) {
        return guard(() => {
            const msgs = messages(text, ext);
            return {
                ok: true, kind: 'form', canAdd: false, canDelete: false, canMove: false, global: [], actions: [],
                notes: ['Other headers and attachments are kept as they are. Non-ASCII text is allowed in Subject only.'],
                total: msgs.length, truncated: msgs.length > Kit.LIMITS.maxItems,
                items: msgs.slice(0, Kit.LIMITS.maxItems).map((msg, i) => {
                    const hs = headers(text, msg);
                    const info = bodyInfo(text, msg, hs);
                    const f = HEADERS.map((n) => {
                        const h = hs.list.find((x) => x.name.toLowerCase() === n.toLowerCase());
                        return field(n, n, h ? decodeWords(h.value) : '');
                    });
                    const body = text.slice(hs.bodyStart, msg.end);
                    f.push(field('body', 'Body', info.editable ? body.slice(0, Kit.LIMITS.maxField) : '', { kind: 'textarea', readOnly: !info.editable || body.length > Kit.LIMITS.maxField, hint: info.why || undefined }));
                    return { title: ext === 'mbox' ? 'Message ' + (i + 1) : 'Message', fields: f, actions: [] };
                }),
            };
        });
    }

    function apply(text, ext, op) {
        return guard(() => {
            if (op.type !== 'set') fail('Unknown change.');
            const msgs = messages(text, ext);
            if (!Number.isInteger(op.item) || !msgs[op.item]) fail('That message does not exist.');
            const msg = msgs[op.item];
            const hs = headers(text, msg);
            const eol = text.slice(msg.start, msg.end).includes('\r\n') ? '\r\n' : '\n';
            if (op.key === 'body') {
                const info = bodyInfo(text, msg, hs);
                if (!info.editable) fail(info.why);
                let body = Kit.textValue(op.value, 'The body').replace(/\r\n?|\n/g, eol);
                if (ext === 'mbox') body = body.replace(/^(>*From )/gm, '>$1');
                if (body && !body.endsWith(eol)) body += eol;
                const hasBlank = hs.bodyStart < msg.end || /\r?\n\r?\n$/.test(text.slice(msg.start, msg.end));
                const lead = hasBlank ? '' : eol;
                return ok(splice(text, hs.bodyStart, msg.end, lead + body));
            }
            if (!HEADERS.includes(op.key)) fail('That field cannot be edited.');
            const raw = Kit.lineValue(op.value, op.key).trim();
            if (op.key !== 'Subject' && !/^[\x20-\x7e]*$/.test(raw)) fail(op.key + ' can only hold ASCII text here.');
            if (op.key === 'From' || op.key === 'To') {
                if (!raw) fail(op.key + ' cannot be empty.');
                if (!raw.split(',').every((a) => /@/.test(a))) fail('Each address in ' + op.key + ' needs an @ sign.');
            }
            if (op.key === 'Date' && raw && (Number.isNaN(Date.parse(raw)) || !/^(\w{3}, )?\d{1,2} \w{3} \d{4} \d{2}:\d{2}/.test(raw))) fail('Date must look like Tue, 3 Nov 2026 10:00:00 +0000.');
            const existing = hs.list.find((x) => x.name.toLowerCase() === op.key.toLowerCase());
            if (existing && decodeWords(existing.value) === raw) return ok(text);
            const line = existing ? foldHeader(existing.name + ': ' + encodeWord(raw), eol) + eol : foldHeader(op.key + ': ' + encodeWord(raw), eol) + eol;
            if (existing) return ok(splice(text, existing.start, existing.end, raw === '' && op.key !== 'Subject' ? '' : line));
            if (raw === '') return ok(text);
            return ok(splice(text, hs.list.length ? hs.list[hs.list.length - 1].end : msg.start, hs.list.length ? hs.list[hs.list.length - 1].end : msg.start, line));
        });
    }

    return { EXTENSIONS, view, apply, messages, headers };
});
