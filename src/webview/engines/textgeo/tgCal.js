/* Calendar (.ics) and contact (.vcf) editor logic. The text is read as content lines (folded lines are joined); a change
 * rewrites only the property lines it touches and folds them at 75 octets. Every other line, unknown properties, parameters
 * and the file's line breaks stay byte for byte. Values with line breaks are escaped, so a value can never add a property.
 * No DOM. view(text, ext) describes the form; apply(text, ext, op) returns { ok, text, warnings } or { ok: false, error }. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./tgKit.js'));
    else root.UVTgCal = factory(root.UVTgKit);
})(typeof self !== 'undefined' ? self : this, function (Kit) {
    'use strict';

    const { fail, ok, guard, field, splice } = Kit;
    const EXTENSIONS = ['ics', 'vcf'];
    const SPEC = {
        ics: { wrap: 'VCALENDAR', item: 'VEVENT', addLabel: 'Add event' },
        vcf: { wrap: null, item: 'VCARD', addLabel: 'Add contact' },
    };
    const FIELDS = {
        ics: [
            { key: 'SUMMARY', label: 'Summary', escape: true }, { key: 'DTSTART', label: 'Start', date: true }, { key: 'DTEND', label: 'End', date: true },
            { key: 'LOCATION', label: 'Location', escape: true }, { key: 'DESCRIPTION', label: 'Description', escape: true, multi: true, area: true },
        ],
        vcf: [
            { key: 'FN', label: 'Name', escape: true }, { key: 'TEL', label: 'Phones (one per line)', escape: true, multi: true, area: true },
            { key: 'EMAIL', label: 'Emails (one per line)', escape: true, multi: true, area: true }, { key: 'ORG', label: 'Organisation', org: true },
            { key: 'ADR', label: 'Address (parts split by semicolons)', raw: true },
        ],
    };
    const DATE = /^\d{8}(T\d{6}Z?)?$/;

    /** Reads content lines: { start, end (before the line break), next, name, params, value, depth, comp }. */
    function lines(text) {
        Kit.checkSize(text);
        const out = [];
        const stack = [];
        let pos = 0;
        while (pos < text.length) {
            const start = pos;
            let end;
            let next;
            for (;;) {
                const nl = text.indexOf('\n', pos);
                const lineEnd = nl < 0 ? text.length : nl;
                end = lineEnd > 0 && text[lineEnd - 1] === '\r' && nl >= 0 ? lineEnd - 1 : lineEnd;
                next = nl < 0 ? text.length : nl + 1;
                if (next < text.length && (text[next] === ' ' || text[next] === '\t')) { pos = next; continue; }
                break;
            }
            pos = next;
            if (end === start) continue;
            const logical = text.slice(start, end).replace(/\r?\n[ \t]/g, '');
            const m = /^([A-Za-z0-9.-]+)((?:;[^:]*?(?:"[^"]*"[^:;]*)*)*):(.*)$/s.exec(logical);
            const line = { start, end, next, name: m ? m[1].toUpperCase().replace(/^[A-Z0-9-]+\./, '') : '', params: m ? m[2] : '', value: m ? m[3] : '', comp: stack[stack.length - 1] || null, depth: stack.length };
            if (line.name === 'BEGIN') { if (stack.length >= Kit.LIMITS.maxDepth) fail('Components are nested too deeply.'); stack.push(line.value.toUpperCase()); line.comp = stack[stack.length - 1]; } else if (line.name === 'END') {
                if (stack.pop() !== line.value.toUpperCase()) fail('An END line does not match its BEGIN line.');
            }
            out.push(line);
            if (out.length > 2000000) fail('The file has too many lines to edit.');
        }
        if (stack.length) fail('A component is not closed.');
        return out;
    }

    /** The components of the given type at the right level: { begin, end, props }. */
    function components(ls, ext) {
        const spec = SPEC[ext];
        const wantDepth = spec.wrap ? 1 : 0;
        const found = [];
        let open = null;
        for (const l of ls) {
            if (l.name === 'BEGIN' && l.value.toUpperCase() === spec.item && l.depth === wantDepth && !open) open = { begin: l, props: [] };
            else if (open && l.name === 'END' && l.value.toUpperCase() === spec.item && l.depth - 1 === wantDepth) { open.end = l; found.push(open); open = null; if (found.length > Kit.LIMITS.maxItems) break; } else if (open && l.depth === wantDepth + 1 && l.name !== 'BEGIN') open.props.push(l);
        }
        return found;
    }

    function unescapeText(v) { return v.replace(/\\([nN,;\\])/g, (m, c) => (c === 'n' || c === 'N' ? '\n' : c)); }
    function escapeText(v, spec) {
        let s = v.replace(/\\/g, '\\\\').replace(/\r\n?|\n/g, '\\n').replace(/,/g, '\\,');
        if (!spec.org) s = s.replace(/;/g, '\\;');
        return s;
    }
    const encoded = (l) => /ENCODING=|CHARSET=|VALUE=BINARY/i.test(l.params);

    function valuesOf(c, spec) {
        const ps = c.props.filter((p) => p.name === spec.key);
        return ps.map((p) => (spec.raw || spec.org ? p.value : spec.escape ? unescapeText(p.value) : p.value));
    }

    function view(text, ext) {
        return guard(() => {
            const ls = lines(text);
            const comps = components(ls, ext);
            return {
                ok: true, kind: 'form', canAdd: true, canDelete: true, canMove: false, addLabel: SPEC[ext].addLabel, global: [], actions: [],
                notes: ['Unknown properties and all other lines are kept as they are. Long lines are folded at 75 octets.'],
                total: comps.length, truncated: comps.length >= Kit.LIMITS.maxItems,
                items: comps.map((c, i) => ({
                    title: (ext === 'ics' ? 'Event ' : 'Contact ') + (i + 1),
                    actions: [],
                    fields: FIELDS[ext].map((f) => {
                        const locked = c.props.some((p) => p.name === f.key && encoded(p));
                        const vals = valuesOf(c, f);
                        return field(f.key, f.label, f.multi && !f.area ? vals.join('\n') : f.multi ? vals.join('\n') : (vals[0] || ''), { kind: f.area ? 'textarea' : 'text', readOnly: locked, hint: locked ? 'This property uses an encoding that is not edited here.' : f.date ? 'Format 20260131 or 20260131T093000Z' : undefined });
                    }),
                })),
            };
        });
    }

    function propLine(f, params, value, eol) {
        return Kit.foldLine(f.key + params + ':' + value, eol);
    }

    function setField(text, ext, comp, spec, input) {
        const eol = Kit.eolOf(text);
        const label = spec.label.replace(/ \(.*$/, '');
        const raw = spec.multi ? Kit.textValue(input, label) : Kit.lineValue(input, label);
        let entries = spec.multi && spec.area && spec.key !== 'DESCRIPTION' ? raw.split(/\r?\n/).map((x) => x.trim()).filter(Boolean) : [raw];
        if (spec.date) {
            const v = raw.trim();
            if (v !== '' && !DATE.test(v)) fail(label + ' must look like 20260131 or 20260131T093000Z.');
            entries = [v];
        }
        const encodedValues = entries.map((e) => (spec.raw || spec.date ? e : escapeText(e, spec)));
        const existing = comp.props.filter((p) => p.name === spec.key);
        if (existing.some(encoded)) fail('That property uses an encoding that is not edited here.');
        const edits = [];
        const keep = existing.length;
        encodedValues.forEach((v, i) => {
            if (i < keep) {
                const p = existing[i];
                if (v === '' && !spec.date && spec.key !== 'SUMMARY' && spec.key !== 'FN') edits.push({ from: p.start, to: p.next, insert: '' });
                else edits.push({ from: p.start, to: p.end, insert: propLine(spec, p.params, v, eol) });
            } else if (v !== '') edits.push({ from: comp.end.start, to: comp.end.start, insert: propLine(spec, '', v, eol) + eol });
        });
        for (let i = encodedValues.length; i < keep; i++) edits.push({ from: existing[i].start, to: existing[i].next, insert: '' });
        if (keep === 0 && encodedValues.every((v) => v === '')) return text;
        edits.sort((a, b) => b.from - a.from);
        let out = text;
        for (const e of edits) out = splice(out, e.from, e.to, e.insert);
        return out;
    }

    function newComponent(ext, eol) {
        const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
        const body = ext === 'ics'
            ? ['BEGIN:VEVENT', 'UID:' + Kit.randomId(8) + '-' + Kit.randomId(8) + '@filegrix', 'DTSTAMP:' + stamp, 'DTSTART:' + stamp.slice(0, 8), 'SUMMARY:New event', 'END:VEVENT']
            : ['BEGIN:VCARD', 'VERSION:3.0', 'FN:New contact', 'N:contact;New;;;', 'END:VCARD'];
        return body.join(eol) + eol;
    }

    function apply(text, ext, op) {
        return guard(() => {
            if (!SPEC[ext]) fail('This file type is not supported here.');
            const ls = lines(text);
            const comps = components(ls, ext);
            const eol = Kit.eolOf(text);
            const pick = () => { if (!Number.isInteger(op.item) || !comps[op.item]) fail('That entry does not exist.'); return comps[op.item]; };
            const warnings = [];
            let out;
            switch (op.type) {
                case 'set': {
                    const spec = FIELDS[ext].find((f) => f.key === op.key);
                    if (!spec) fail('That field cannot be edited.');
                    out = setField(text, ext, pick(), spec, op.value);
                    if (ext === 'ics') {
                        const after = components(lines(out), ext)[op.item];
                        const get = (k) => (after.props.find((p) => p.name === k) || {}).value || '';
                        const s = get('DTSTART'); const e = get('DTEND');
                        if (s && e && /^\d{8}/.test(s) && /^\d{8}/.test(e) && e.slice(0, 15) < s.slice(0, 15) && e.length === s.length) warnings.push('The end is before the start.');
                    } else if (op.key === 'FN' && comps[op.item].props.some((p) => p.name === 'N')) warnings.push('The structured name (N) was not changed.');
                    break;
                }
                case 'add': {
                    const spec = SPEC[ext];
                    const wrapEnd = spec.wrap ? ls.find((l) => l.name === 'END' && l.value.toUpperCase() === spec.wrap && l.depth === 1) : null;
                    if (spec.wrap && !wrapEnd) fail('The file has no ' + spec.wrap + ' to add to.');
                    let at = wrapEnd ? wrapEnd.start : text.length;
                    let lead = '';
                    if (!wrapEnd && text.length && !/\n$/.test(text)) lead = eol;
                    out = splice(text, at, at, lead + newComponent(ext, eol));
                    break;
                }
                case 'delete': { const c = pick(); out = splice(text, c.begin.start, c.end.next, ''); break; }
                default: fail('Unknown change.');
            }
            return ok(out, warnings);
        });
    }

    return { EXTENSIONS, view, apply, lines, components };
});
