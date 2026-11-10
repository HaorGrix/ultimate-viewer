/* Text-format readers that show cards: mbox (a list of messages), iCalendar (.ics events) and vCard (.vcf contacts).
 * Size caps: 5000 messages of at most 2 MB each, 5000 events or contacts. Message parsing (headers, MIME, encodings) is the
 * existing parseEml passed in as a function. The raw text is always kept by the caller. Loaded as a classic script (window.UVMailCards). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVMailCards = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_MESSAGES = 5000;
    const MAX_MESSAGE_BYTES = 2 * 1024 * 1024;
    const MAX_CARDS = 5000;
    const MAX_BODY_CHARS = 20000;

    /** Splits an mbox file into message byte ranges at lines that start with "From " after a blank line (or at the file start). */
    function splitMbox(bytes) {
        const starts = [];
        const isFrom = (i) => bytes[i] === 0x46 && bytes[i + 1] === 0x72 && bytes[i + 2] === 0x6f && bytes[i + 3] === 0x6d && bytes[i + 4] === 0x20;
        if (isFrom(0)) starts.push(0);
        for (let i = 1; i < bytes.length - 5 && starts.length <= MAX_MESSAGES; i++) {
            if (bytes[i - 1] === 0x0a && isFrom(i)) starts.push(i);
        }
        const out = [];
        for (let k = 0; k < starts.length && out.length < MAX_MESSAGES; k++) {
            const end = k + 1 < starts.length ? starts[k + 1] : bytes.length;
            let from = starts[k];
            while (from < end && bytes[from] !== 0x0a) from++;
            out.push({ from: Math.min(from + 1, end), to: end, truncated: end - from > MAX_MESSAGE_BYTES });
        }
        return { messages: out, more: starts.length > MAX_MESSAGES };
    }

    function readMbox(bytes, parseEml) {
        const { messages, more } = splitMbox(bytes);
        const notes = [];
        if (more) notes.push('Only the first ' + MAX_MESSAGES + ' messages are listed.');
        const items = [];
        let failed = 0;
        for (const range of messages) {
            const slice = bytes.subarray(range.from, range.truncated ? range.from + MAX_MESSAGE_BYTES : range.to);
            try {
                const eml = parseEml(slice);
                const body = eml.bodyText.length > MAX_BODY_CHARS ? eml.bodyText.slice(0, MAX_BODY_CHARS) + '\n[cut: the body is longer]' : eml.bodyText;
                items.push({
                    title: eml.headers.subject || '(no subject)',
                    fields: [['From', eml.headers.from], ['To', eml.headers.to], ['Cc', eml.headers.cc], ['Date', eml.headers.date]].filter((f) => f[1]),
                    body,
                    attachments: eml.attachments.map((a) => ({ name: a.name, size: a.size })),
                    note: range.truncated ? 'This message is larger than 2 MB; only the start was read.' : '',
                });
            } catch {
                failed++;
            }
        }
        if (failed > 0) notes.push(failed + ' message' + (failed === 1 ? '' : 's') + ' could not be read.');
        return { meta: [['Messages', String(items.length)]], notes, items };
    }

    /** Joins folded lines (a line that starts with a space or tab continues the one before) and splits into content lines. */
    function unfold(text) {
        return text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
    }

    function unescapeValue(s) {
        return s.replace(/\\([nN,;\\])/g, (m, c) => (c === 'n' || c === 'N' ? '\n' : c));
    }

    /** One content line: NAME;PARAM=x;PARAM=y:value. Quoted parameter values may hold a colon. */
    function parseLine(line) {
        let inQuote = false;
        let colon = -1;
        for (let i = 0; i < line.length; i++) {
            if (line[i] === '"') inQuote = !inQuote;
            else if (line[i] === ':' && !inQuote) { colon = i; break; }
        }
        if (colon < 1) return null;
        const head = line.slice(0, colon).split(';');
        const params = {};
        for (const p of head.slice(1)) {
            const eq = p.indexOf('=');
            const key = (eq < 0 ? 'TYPE' : p.slice(0, eq)).toUpperCase();
            params[key] = ((params[key] ? params[key] + ',' : '') + (eq < 0 ? p : p.slice(eq + 1))).replace(/"/g, '');
        }
        return { name: head[0].toUpperCase().replace(/^.*\./, ''), params, value: line.slice(colon + 1) };
    }

    function blocks(text, kind) {
        const out = [];
        const stack = [];
        for (const raw of unfold(text)) {
            const line = parseLine(raw);
            if (!line) continue;
            if (line.name === 'BEGIN') { stack.push({ type: line.value.toUpperCase(), lines: [] }); continue; }
            if (line.name === 'END') {
                const done = stack.pop();
                if (done && done.type === kind && out.length < MAX_CARDS) out.push(done);
                continue;
            }
            if (stack.length > 0) stack[stack.length - 1].lines.push(line);
        }
        return out;
    }

    function formatDate(value, params) {
        const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim());
        if (!m) return value;
        const date = m[1] + '-' + m[2] + '-' + m[3];
        if (m[4] === undefined) return date;
        return date + ' ' + m[4] + ':' + m[5] + (m[7] ? ' UTC' : params && params.TZID ? ' (' + params.TZID + ')' : '');
    }

    const first = (lines, name) => lines.find((l) => l.name === name);
    const all = (lines, name) => lines.filter((l) => l.name === name);
    const person = (l) => {
        const cn = l.params.CN;
        const mail = l.value.replace(/^mailto:/i, '');
        return cn ? cn + ' <' + mail + '>' : mail;
    };

    function readIcs(text) {
        const events = blocks(text, 'VEVENT');
        const todos = blocks(text, 'VTODO');
        const items = events.concat(todos).map((b) => {
            const l = b.lines;
            const field = (label, name, fmt) => { const x = first(l, name); return x && x.value ? [label, fmt ? fmt(x) : unescapeValue(x.value)] : null; };
            const fields = [
                field('Starts', 'DTSTART', (x) => formatDate(x.value, x.params)), field('Ends', 'DTEND', (x) => formatDate(x.value, x.params)),
                field('Due', 'DUE', (x) => formatDate(x.value, x.params)), field('Repeats', 'RRULE'), field('Where', 'LOCATION'), field('Status', 'STATUS'),
                field('Organizer', 'ORGANIZER', person), field('Link', 'URL'),
            ].filter(Boolean);
            const attendees = all(l, 'ATTENDEE').slice(0, 100).map(person);
            if (attendees.length > 0) fields.push(['Attendees', attendees.join('; ')]);
            const description = first(l, 'DESCRIPTION');
            return { title: first(l, 'SUMMARY') ? unescapeValue(first(l, 'SUMMARY').value) : '(no title)', fields, body: description ? unescapeValue(description.value).slice(0, MAX_BODY_CHARS) : '', attachments: [], note: '' };
        });
        const cal = blocks(text, 'VCALENDAR')[0];
        const meta = [['Events', String(events.length)]];
        if (todos.length > 0) meta.push(['Tasks', String(todos.length)]);
        const calName = cal && (first(cal.lines, 'X-WR-CALNAME') || first(cal.lines, 'PRODID'));
        if (calName) meta.push(['Calendar', unescapeValue(calName.value)]);
        return { meta, notes: events.length + todos.length === 0 ? ['No events were found in this file.'] : [], items };
    }

    function readVcf(text) {
        const cards = blocks(text, 'VCARD');
        const notes = [];
        let photos = 0;
        const items = cards.map((b) => {
            const l = b.lines;
            const fn = first(l, 'FN');
            const n = first(l, 'N');
            const name = fn ? unescapeValue(fn.value) : n ? n.value.split(';').filter(Boolean).reverse().join(' ') : '(no name)';
            const fields = [];
            const org = first(l, 'ORG');
            if (org) fields.push(['Organisation', org.value.split(';').filter(Boolean).join(', ')]);
            const title = first(l, 'TITLE');
            if (title) fields.push(['Title', unescapeValue(title.value)]);
            for (const t of all(l, 'TEL').slice(0, 20)) fields.push(['Phone' + (t.params.TYPE ? ' (' + t.params.TYPE.toLowerCase() + ')' : ''), t.value.replace(/^tel:/i, '')]);
            for (const e of all(l, 'EMAIL').slice(0, 20)) fields.push(['Email' + (e.params.TYPE ? ' (' + e.params.TYPE.toLowerCase() + ')' : ''), e.value]);
            for (const a of all(l, 'ADR').slice(0, 10)) fields.push(['Address', a.value.split(';').filter(Boolean).join(', ')]);
            for (const u of all(l, 'URL').slice(0, 10)) fields.push(['Web', u.value]);
            const bday = first(l, 'BDAY');
            if (bday) fields.push(['Birthday', formatDate(bday.value)]);
            if (first(l, 'PHOTO')) photos++;
            const note = first(l, 'NOTE');
            return { title: name, fields, body: note ? unescapeValue(note.value).slice(0, MAX_BODY_CHARS) : '', attachments: [], note: '' };
        });
        if (photos > 0) notes.push('Contact photos are not shown.');
        if (items.length === 0) notes.push('No contacts were found in this file.');
        return { meta: [['Contacts', String(items.length)]], notes, items };
    }

    return { readMbox, readIcs, readVcf, splitMbox, unfold, parseLine };
});
