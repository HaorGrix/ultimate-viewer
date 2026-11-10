/* Subtitle timing editor logic for SubRip (.srt), WebVTT (.vtt), Advanced SubStation (.ass), lyrics (.lrc) and .sub (MicroDVD
 * and SubViewer text). The file is read into a list of items: cues the editor can change, and everything else (headers, notes,
 * styles, other sections) kept as it was. Writing the model back gives the same text for an unedited file; only the timing
 * and text of cues that changed are rewritten, and cues that were not touched keep their original time text. Blank lines
 * between cues in .srt and .vtt are normalised to one. The text works on "\n" line breaks; the page restores the file's own.
 * Loaded as a classic script (window.UVSubtitleEdit) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVSubtitleEdit = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_CUES = 200000;
    const MAX_CHARS = 20000000;
    const EXTENSIONS = ['srt', 'vtt', 'ass', 'lrc', 'sub'];
    const DEFAULT_FPS = 25;

    class SubtitleEditError extends Error {
        constructor(message) {
            super(message);
            this.name = 'SubtitleEditError';
        }
    }

    const pad = (n, w) => String(n).padStart(w, '0');

    /** "1:02:03.456", "02:03,456", "3.5" -> milliseconds, NaN when it is not a time. */
    function parseClock(text) {
        const s = String(text).trim();
        let m = /^(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})(?:[.,:](\d{1,9}))?$/.exec(s);
        if (m) return ((Number(m[1] || 0) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000 + Math.round(Number('0.' + (m[4] || '0')) * 1000);
        m = /^(\d{1,7})(?:[.,](\d{1,9}))?$/.exec(s);
        return m ? Number(m[1]) * 1000 + Math.round(Number('0.' + (m[2] || '0')) * 1000) : NaN;
    }
    /** "+1.5", "-0.25", "250ms", "-1:02.5" -> signed milliseconds, NaN when it is not an offset. */
    function parseOffset(text) {
        const s = String(text).trim();
        const m = /^([+-]?)\s*(.+?)\s*(ms)?$/i.exec(s);
        if (!m) return NaN;
        const sign = m[1] === '-' ? -1 : 1;
        if (m[3]) return /^\d+(?:\.\d+)?$/.test(m[2]) ? sign * Math.round(Number(m[2])) : NaN;
        const v = parseClock(m[2]);
        return Number.isFinite(v) ? sign * v : NaN;
    }
    /** Milliseconds to "h:mm:ss.mmm" (what the table shows and accepts). */
    function formatTime(ms) {
        if (!Number.isFinite(ms)) return '';
        const total = Math.max(0, Math.round(ms));
        return Math.floor(total / 3600000) + ':' + pad(Math.floor(total / 60000) % 60, 2) + ':' + pad(Math.floor(total / 1000) % 60, 2) + '.' + pad(total % 1000, 3);
    }
    function clockText(ms, sep) {
        const total = Math.max(0, Math.round(ms));
        return pad(Math.floor(total / 3600000), 2) + ':' + pad(Math.floor(total / 60000) % 60, 2) + ':' + pad(Math.floor(total / 1000) % 60, 2) + sep + pad(total % 1000, 3);
    }
    function assTime(ms) {
        const cs = Math.max(0, Math.round(ms / 10));
        return Math.floor(cs / 360000) + ':' + pad(Math.floor(cs / 6000) % 60, 2) + ':' + pad(Math.floor(cs / 100) % 60, 2) + '.' + pad(cs % 100, 2);
    }
    function lrcTime(ms, digits) {
        const unit = digits === 3 ? 1 : 10;
        const t = Math.max(0, Math.round(ms / unit));
        const per = 1000 / unit;
        return '[' + pad(Math.floor(t / (60 * per)), 2) + ':' + pad(Math.floor(t / per) % 60, 2) + '.' + pad(t % per, digits === 3 ? 3 : 2) + ']';
    }
    const lrcMs = (mm, ss, frac) => (Number(mm) * 60 + Number(ss)) * 1000 + Math.round(Number('0.' + (frac || '0')) * 1000);

    // ---- SubRip and WebVTT ----------------------------------------------------------------------
    const TIMING = /^(\s*)((?:\d{1,3}:)?\d{1,2}:\d{2}[.,]\d{1,3})(\s*-->\s*)((?:\d{1,3}:)?\d{1,2}:\d{2}[.,]\d{1,3})(.*)$/;

    function parseBlocks(lines, format, model) {
        const items = [];
        let i = 0;
        const n = lines.length;
        while (i < n) {
            if (lines[i].trim() === '') { i++; continue; }
            const block = [];
            while (i < n && lines[i].trim() !== '') block.push(lines[i++]);
            const head = block[0].trim();
            const special = format === 'vtt' && (/^WEBVTT/.test(head) || /^(NOTE|STYLE|REGION)(\s|$)/.test(head));
            const at = special ? -1 : block.findIndex((l, k) => k < 2 && TIMING.test(l));
            if (at < 0 || (at === 1 && block[0].includes('-->'))) { items.push({ raw: block }); continue; }
            const m = TIMING.exec(block[at]);
            if (model.cues.length >= MAX_CUES) throw new SubtitleEditError('The file has more than ' + MAX_CUES + ' cues, which is more than the editor handles.');
            const cue = { start: parseClock(m[2]), end: parseClock(m[4]), text: block.slice(at + 1).join('\n'), id: at === 1 ? block[0] : null, lead: m[1], arrow: m[3], trail: m[5], startTok: m[2], endTok: m[4] };
            cue._s = cue.start; cue._e = cue.end;
            if (!Number.isFinite(cue.start) || !Number.isFinite(cue.end)) { items.push({ raw: block }); continue; }
            items.push({ cue });
            model.cues.push(cue);
        }
        return items;
    }
    function writeBlocks(model) {
        const sep = model.format === 'srt' ? ',' : '.';
        const out = [];
        for (const item of model.items) {
            if (out.length) out.push('');
            if (item.raw) { out.push(...item.raw); continue; }
            const c = item.cue;
            if (c.id !== null && c.id !== undefined) out.push(c.id);
            const s = c.start === c._s ? c.startTok : clockText(c.start, sep);
            const e = c.end === c._e ? c.endTok : clockText(c.end, sep);
            out.push(c.lead + s + c.arrow + e + c.trail);
            out.push(...(c.text === '' ? [] : c.text.split('\n')));
        }
        return out;
    }

    // ---- ASS ---------------------------------------------------------------------------------------
    function splitFields(value, count) {
        const parts = [];
        let from = 0;
        for (let k = 0; k < count - 1; k++) {
            const at = value.indexOf(',', from);
            if (at < 0) break;
            parts.push(value.slice(from, at));
            from = at + 1;
        }
        parts.push(value.slice(from));
        return parts;
    }
    const assMs = (s) => { const m = /^\s*(\d+):(\d{1,2}):(\d{1,2})[.:](\d{1,3})\s*$/.exec(s); return m ? ((Number(m[1]) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000 + Math.round(Number('0.' + m[4]) * 1000) : NaN; };
    function parseAss(lines, model) {
        const items = [];
        let inEvents = false;
        let fields = null;
        for (const line of lines) {
            const header = /^\s*\[([^\]]+)\]\s*$/.exec(line);
            if (header) { inEvents = header[1].toLowerCase() === 'events'; items.push({ raw: [line] }); continue; }
            if (inEvents) {
                const f = /^(\s*Format:\s*)(.*)$/i.exec(line);
                if (f) { fields = f[2].split(',').map((x) => x.trim().toLowerCase()); items.push({ raw: [line] }); continue; }
                const d = /^(\s*Dialogue:\s*)(.*)$/i.exec(line);
                if (d && fields) {
                    const si = fields.indexOf('start');
                    const ei = fields.indexOf('end');
                    const ti = fields.indexOf('text');
                    const parts = splitFields(d[2], fields.length);
                    if (si >= 0 && ei >= 0 && ti >= 0 && parts.length === fields.length) {
                        const start = assMs(parts[si]);
                        const end = assMs(parts[ei]);
                        if (Number.isFinite(start) && Number.isFinite(end)) {
                            if (model.cues.length >= MAX_CUES) throw new SubtitleEditError('The file has more than ' + MAX_CUES + ' cues, which is more than the editor handles.');
                            const cue = { start, end, text: parts[ti], prefix: d[1], parts, si, ei, ti, _s: start, _e: end };
                            items.push({ cue });
                            model.cues.push(cue);
                            continue;
                        }
                    }
                }
            }
            items.push({ raw: [line] });
        }
        return items;
    }
    function writeAss(model) {
        const out = [];
        for (const item of model.items) {
            if (item.raw) { out.push(...item.raw); continue; }
            const c = item.cue;
            const parts = c.parts.slice();
            if (c.start !== c._s) parts[c.si] = assTime(c.start);
            if (c.end !== c._e) parts[c.ei] = assTime(c.end);
            parts[c.ti] = c.text;
            out.push(c.prefix + parts.join(','));
        }
        return out;
    }

    // ---- LRC ---------------------------------------------------------------------------------------
    const LRC_LINE = /^((?:\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\])+)(.*)$/;
    const LRC_STAMP = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
    const LRC_WORD = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g;
    function parseLrc(lines, model) {
        const items = [];
        for (const line of lines) {
            const m = LRC_LINE.exec(line);
            if (!m) { items.push({ raw: [line] }); continue; }
            if (model.cues.length >= MAX_CUES) throw new SubtitleEditError('The file has more than ' + MAX_CUES + ' cues, which is more than the editor handles.');
            const stamps = [];
            let digits = 2;
            m[1].replace(LRC_STAMP, (all, mm, ss, frac) => { stamps.push(lrcMs(mm, ss, frac)); if (frac && frac.length === 3) digits = 3; return all; });
            const cue = { start: stamps[0], end: null, text: m[2], stamps, digits, prefix: m[1], _s: stamps[0], _stamps: stamps.slice(), _text: m[2] };
            items.push({ cue });
            model.cues.push(cue);
        }
        return items;
    }
    function writeLrc(model) {
        return model.items.map((item) => {
            if (item.raw) return item.raw[0];
            const c = item.cue;
            const moved = c.stamps.some((s, k) => s !== c._stamps[k]);
            const prefix = moved ? c.stamps.map((s) => lrcTime(s, c.digits)).join('') : c.prefix;
            let text = c.text;
            if (moved && text === c._text) {
                const delta = c.start - c._s;
                text = text.replace(LRC_WORD, (all, mm, ss, frac) => '<' + lrcTime(lrcMs(mm, ss, frac) + delta, frac && frac.length === 3 ? 3 : 2).slice(1, -1) + '>');
            }
            return prefix + text;
        });
    }

    // ---- .sub: MicroDVD and SubViewer -------------------------------------------------------------------
    const MICRO = /^\{(\d+)\}\{(\d+)\}(.*)$/;
    const SUBVIEWER = /^(\d{1,2}:\d{2}:\d{2}[.,]\d{1,3}),(\d{1,2}:\d{2}:\d{2}[.,]\d{1,3})\s*$/;
    function parseMicro(lines, model) {
        const items = [];
        let fps = 0;
        lines.forEach((line, k) => {
            const m = MICRO.exec(line);
            if (!m) { items.push({ raw: [line] }); return; }
            if (k === 0 && m[1] === '1' && m[2] === '1' && /^\d+(?:\.\d+)?$/.test(m[3].trim())) { fps = Number(m[3]); items.push({ raw: [line] }); return; }
            items.push({ frames: [Number(m[1]), Number(m[2]), m[3]] });
        });
        model.fps = fps > 0 && fps < 1000 ? fps : DEFAULT_FPS;
        if (!fps) model.notes.push('The file does not state a frame rate, so ' + DEFAULT_FPS + ' frames per second is assumed.');
        return items.map((item) => {
            if (!item.frames) return item;
            if (model.cues.length >= MAX_CUES) throw new SubtitleEditError('The file has more than ' + MAX_CUES + ' cues, which is more than the editor handles.');
            const [a, b, text] = item.frames;
            const cue = { start: Math.round(a * 1000 / model.fps), end: Math.round(b * 1000 / model.fps), text: text.replace(/\|/g, '\n'), frameStart: a, frameEnd: b };
            cue._s = cue.start; cue._e = cue.end;
            model.cues.push(cue);
            return { cue };
        });
    }
    function writeMicro(model) {
        return model.items.map((item) => {
            if (item.raw) return item.raw[0];
            const c = item.cue;
            const a = c.start === c._s ? c.frameStart : Math.round(c.start * model.fps / 1000);
            const b = c.end === c._e ? c.frameEnd : Math.round(c.end * model.fps / 1000);
            return '{' + a + '}{' + b + '}' + c.text.replace(/\n/g, '|');
        });
    }
    function parseSubViewer(lines, model) {
        const items = [];
        let i = 0;
        while (i < lines.length) {
            const m = SUBVIEWER.exec(lines[i]);
            if (!m) { items.push({ raw: [lines[i]] }); i++; continue; }
            if (model.cues.length >= MAX_CUES) throw new SubtitleEditError('The file has more than ' + MAX_CUES + ' cues, which is more than the editor handles.');
            const body = [];
            i++;
            while (i < lines.length && lines[i].trim() !== '') body.push(lines[i++]);
            const cue = { start: parseClock(m[1]), end: parseClock(m[2]), text: body.join('\n').replace(/\[br\]/gi, '\n'), startTok: m[1], endTok: m[2] };
            cue._s = cue.start; cue._e = cue.end;
            items.push({ cue });
            model.cues.push(cue);
        }
        return items;
    }
    function writeSubViewer(model) {
        const out = [];
        for (const item of model.items) {
            if (item.raw) { out.push(item.raw[0]); continue; }
            const c = item.cue;
            const fmt = (ms) => { const cs = Math.max(0, Math.round(ms / 10)); return pad(Math.floor(cs / 360000), 2) + ':' + pad(Math.floor(cs / 6000) % 60, 2) + ':' + pad(Math.floor(cs / 100) % 60, 2) + '.' + pad(cs % 100, 2); };
            out.push((c.start === c._s ? c.startTok : fmt(c.start)) + ',' + (c.end === c._e ? c.endTok : fmt(c.end)));
            out.push(...c.text.replace(/\n/g, '[br]').split('\n'));
        }
        return out;
    }

    // ---- public ----------------------------------------------------------------------------------------
    /** Reads subtitle text (line breaks already "\n"). Throws SubtitleEditError for a type or file it cannot edit. */
    function parse(ext, text) {
        const e = String(ext).toLowerCase();
        if (!EXTENSIONS.includes(e)) throw new SubtitleEditError('Timing of ".' + e + '" files is not edited.');
        if (typeof text !== 'string' || text.length > MAX_CHARS) throw new SubtitleEditError('The file is too large to edit here (the limit is 20 million characters).');
        const model = { format: e, items: [], cues: [], notes: [], endsWithNewline: text.endsWith('\n'), fps: 0 };
        const lines = text.split('\n');
        if (model.endsWithNewline) lines.pop();
        if (e === 'srt' || e === 'vtt') model.items = parseBlocks(lines, e, model);
        else if (e === 'ass') model.items = parseAss(lines, model);
        else if (e === 'lrc') model.items = parseLrc(lines, model);
        else if (lines.some((l) => MICRO.test(l))) { model.format = 'microdvd'; model.items = parseMicro(lines, model); }
        else if (lines.some((l) => SUBVIEWER.test(l))) { model.format = 'subviewer'; model.items = parseSubViewer(lines, model); }
        else throw new SubtitleEditError('This .sub file is not text subtitles (an image based DVD subtitle file, or an unknown layout), so it cannot be edited here.');
        return model;
    }

    /** The text of the file for the model. */
    function serialize(model) {
        const lines = model.format === 'srt' || model.format === 'vtt' ? writeBlocks(model)
            : model.format === 'ass' ? writeAss(model)
                : model.format === 'lrc' ? writeLrc(model)
                    : model.format === 'microdvd' ? writeMicro(model) : writeSubViewer(model);
        return lines.join('\n') + (model.endsWithNewline ? '\n' : '');
    }

    function moveCue(model, cue, start, end) {
        if (model.format === 'lrc') {
            const delta = start - cue.start;
            cue.stamps = cue.stamps.map((s) => Math.max(0, s + delta));
            cue.start = Math.max(0, start);
            return;
        }
        cue.start = start;
        if (end !== null && end !== undefined) cue.end = end;
    }

    /** Moves cues by `deltaMs` (all cues, or the indexes given). Times cannot go below zero; returns { moved, clamped }. */
    function shift(model, deltaMs, indexes) {
        if (!Number.isFinite(deltaMs)) throw new SubtitleEditError('The offset is not a number.');
        const targets = indexes ? indexes.map((k) => model.cues[k]).filter(Boolean) : model.cues;
        let clamped = 0;
        for (const cue of targets) {
            const start = cue.start + deltaMs;
            const end = cue.end === null ? null : cue.end + deltaMs;
            if (start < 0 || (end !== null && end < 0)) clamped++;
            moveCue(model, cue, Math.max(0, start), end === null ? null : Math.max(0, end));
        }
        return { moved: targets.length, clamped };
    }
    /** Multiplies every time by `factor` (for example 25 / 23.976 when the frame rate was changed). */
    function scale(model, factor) {
        if (!Number.isFinite(factor) || factor < 0.1 || factor > 10) throw new SubtitleEditError('The scale factor must be between 0.1 and 10.');
        for (const cue of model.cues) moveCue(model, cue, Math.round(cue.start * factor), cue.end === null ? null : Math.round(cue.end * factor));
        return { moved: model.cues.length, clamped: 0 };
    }
    function setStart(model, index, ms) {
        const cue = model.cues[index];
        if (!cue || !Number.isFinite(ms) || ms < 0) throw new SubtitleEditError('That is not a valid start time.');
        moveCue(model, cue, ms, null);
    }
    function setEnd(model, index, ms) {
        const cue = model.cues[index];
        if (!cue || cue.end === null) throw new SubtitleEditError('This format has no end times.');
        if (!Number.isFinite(ms) || ms < 0) throw new SubtitleEditError('That is not a valid end time.');
        cue.end = ms;
    }
    function setText(model, index, text) {
        const cue = model.cues[index];
        if (!cue) throw new SubtitleEditError('There is no such cue.');
        if (/\n\s*\n/.test(text) && (model.format === 'srt' || model.format === 'vtt' || model.format === 'subviewer')) throw new SubtitleEditError('A cue cannot hold an empty line; it would split the cue in two.');
        if (model.format === 'ass' && /[\r\n]/.test(text)) throw new SubtitleEditError('Use \\N for a line break in an ASS cue.');
        cue.text = text;
    }
    function remove(model, index) {
        const cue = model.cues[index];
        if (!cue) throw new SubtitleEditError('There is no such cue.');
        model.cues.splice(index, 1);
        model.items = model.items.filter((item) => item.cue !== cue);
    }
    /** Numbers the cues 1, 2, 3 (.srt always; .vtt only sets an identifier on cues that have one or all, as `all`). Returns the count, or 0 when the format has no numbers. */
    function renumber(model) {
        if (model.format !== 'srt' && model.format !== 'vtt') return 0;
        model.cues.forEach((cue, k) => { cue.id = String(k + 1); });
        return model.cues.length;
    }
    /** Cue indexes whose end is not after the start, or that overlap the previous cue. */
    function problems(model) {
        const out = [];
        let prevEnd = -1;
        model.cues.forEach((cue, k) => {
            if (cue.end !== null && cue.end < cue.start) out.push({ index: k, code: 'reversed' });
            else if (cue.end !== null && prevEnd > cue.start + 1) out.push({ index: k, code: 'overlap' });
            if (cue.end !== null) prevEnd = Math.max(prevEnd, cue.end);
        });
        return out;
    }
    /** Frame-rate change factor: subtitles made for `from` frames per second played at `to`. */
    const fpsFactor = (from, to) => (from > 0 && to > 0 ? from / to : NaN);

    return { EXTENSIONS, MAX_CUES, SubtitleEditError, parse, serialize, shift, scale, setStart, setEnd, setText, remove, renumber, problems, parseClock, parseOffset, formatTime, fpsFactor };
});
