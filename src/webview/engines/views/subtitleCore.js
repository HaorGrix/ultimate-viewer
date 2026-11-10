/* Subtitle parsers (SubRip .srt, WebVTT .vtt, Advanced SubStation .ass, lyrics .lrc, MicroDVD and SubViewer .sub) and a
 * simple timing check. Every parser returns the same cue list: { start, end, text, line } with times in milliseconds (end is
 * null when the format has none, as in .lrc). The text is hostile input: a cue cap, no markup is interpreted (override tags
 * are stripped, never executed). Loaded as a classic script (window.UVSubtitleCore) and in Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVSubtitleCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_CUES = 200000;
    /** Frame rate assumed for MicroDVD files that do not state one. */
    const DEFAULT_FPS = 25;
    const TOO_SHORT_MS = 300;
    const TOO_LONG_MS = 10000;

    const clock = (h, m, s, frac) => (((Number(h || 0) * 60 + Number(m)) * 60 + Number(s)) * 1000) + Math.round(Number('0.' + (frac || '0')) * 1000);

    /** "1:02:03.456", "02:03,456" and "02:03.4" to milliseconds; NaN when the text is not a time. */
    function parseClock(text) {
        const m = /^(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,9}))?$/.exec(String(text).trim());
        return m ? clock(m[1], m[2], m[3], m[4]) : NaN;
    }

    /** Milliseconds to "h:mm:ss.mmm". */
    function formatTime(ms) {
        if (!Number.isFinite(ms)) return '';
        const total = Math.max(0, Math.round(ms));
        const pad = (n, w) => String(n).padStart(w, '0');
        return Math.floor(total / 3600000) + ':' + pad(Math.floor(total / 60000) % 60, 2) + ':' + pad(Math.floor(total / 1000) % 60, 2) + '.' + pad(total % 1000, 3);
    }

    const stripTags = (s) => s.replace(/<[^>]{0,200}>/g, '').replace(/\{\\[^}]{0,200}\}/g, '');

    function parseBlocks(lines, timing, startAt) {
        const cues = [];
        let i = startAt;
        while (i < lines.length && cues.length < MAX_CUES) {
            while (i < lines.length && lines[i].trim() === '') i++;
            if (i >= lines.length) break;
            const first = i;
            const body = [];
            while (i < lines.length && lines[i].trim() !== '') body.push(lines[i++]);
            const at = body.findIndex((l) => timing.test(l));
            if (at < 0 || at > 1) continue;
            const m = timing.exec(body[at]);
            cues.push({ start: parseClock(m[1]), end: parseClock(m[2]), text: stripTags(body.slice(at + 1).join('\n')), line: first + at + 1 });
        }
        return cues;
    }

    const SRT_TIME = /^\s*(\d{1,3}:\d{2}:\d{2}[.,]\d{1,3})\s*-->\s*(\d{1,3}:\d{2}:\d{2}[.,]\d{1,3})/;
    const VTT_TIME = /^\s*((?:\d{1,3}:)?\d{2}:\d{2}[.,]\d{1,3})\s*-->\s*((?:\d{1,3}:)?\d{2}:\d{2}[.,]\d{1,3})/;

    function parseSrt(lines) {
        return { cues: parseBlocks(lines, SRT_TIME, 0), notes: [] };
    }

    function parseVtt(lines) {
        const notes = [];
        if (!/^\uFEFF?WEBVTT/.test(lines[0] || '')) notes.push('The file does not start with WEBVTT.');
        const cues = [];
        let i = 1;
        while (i < lines.length && cues.length < MAX_CUES) {
            while (i < lines.length && lines[i].trim() === '') i++;
            if (i >= lines.length) break;
            const first = i;
            const body = [];
            while (i < lines.length && lines[i].trim() !== '') body.push(lines[i++]);
            if (/^(NOTE|STYLE|REGION)(\s|$)/.test(body[0])) continue;
            const at = body.findIndex((l) => VTT_TIME.test(l));
            if (at < 0 || at > 1) continue;
            const m = VTT_TIME.exec(body[at]);
            cues.push({ start: parseClock(m[1]), end: parseClock(m[2]), text: stripTags(body.slice(at + 1).join('\n')), line: first + at + 1 });
        }
        return { cues, notes };
    }

    function parseAss(lines) {
        const notes = [];
        let inEvents = false;
        let columns = null;
        const cues = [];
        for (let i = 0; i < lines.length && cues.length < MAX_CUES; i++) {
            const line = lines[i].replace(/^\uFEFF/, '').trim();
            if (/^\[.+\]$/.test(line)) { inEvents = /^\[events\]$/i.test(line); continue; }
            if (!inEvents) continue;
            const f = /^Format:\s*(.*)$/i.exec(line);
            if (f) { columns = f[1].split(',').map((c) => c.trim().toLowerCase()); continue; }
            const d = /^Dialogue:\s*(.*)$/i.exec(line);
            if (!d || !columns) continue;
            const parts = d[1].split(',');
            const textAt = columns.indexOf('text');
            if (textAt < 0 || parts.length <= textAt) continue;
            const fields = parts.slice(0, textAt);
            const raw = parts.slice(textAt).join(',');
            const startAt = columns.indexOf('start');
            const endAt = columns.indexOf('end');
            cues.push({
                start: parseClock(fields[startAt]),
                end: parseClock(fields[endAt]),
                text: stripTags(raw).replace(/\\N/g, '\n').replace(/\\n/g, ' ').replace(/\\h/g, ' '),
                line: i + 1,
            });
        }
        if (!columns) notes.push('No [Events] Format line was found, so no cues could be read.');
        return { cues, notes };
    }

    function parseLrc(lines) {
        const notes = [];
        const raw = [];
        for (let i = 0; i < lines.length && raw.length < MAX_CUES; i++) {
            const line = lines[i].replace(/^\uFEFF/, '');
            const stamps = [];
            let rest = line;
            let m;
            while ((m = /^\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/.exec(rest))) {
                stamps.push(clock(0, m[1], m[2], m[3]));
                rest = rest.slice(m[0].length);
            }
            if (!stamps.length) continue;
            const text = rest.replace(/<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g, '').trim();
            for (const start of stamps) raw.push({ start, end: null, text, line: i + 1 });
        }
        const cues = raw.slice(0, MAX_CUES).sort((a, b) => a.start - b.start || a.line - b.line);
        return { cues, notes };
    }

    function parseSub(lines) {
        const notes = [];
        const micro = /^\{(\d+)\}\{(\d*)\}(.*)$/;
        if (lines.some((l) => micro.test(l))) {
            let fps = DEFAULT_FPS;
            let assumed = true;
            const cues = [];
            for (let i = 0; i < lines.length && cues.length < MAX_CUES; i++) {
                const m = micro.exec(lines[i].replace(/^\uFEFF/, ''));
                if (!m) continue;
                if (cues.length === 0 && m[3] && /^\d+(\.\d+)?$/.test(m[3].trim()) && Number(m[1]) <= 1) {
                    const stated = Number(m[3]);
                    if (stated > 0 && stated < 1000) { fps = stated; assumed = false; continue; }
                }
                const start = Math.round((Number(m[1]) / fps) * 1000);
                const end = m[2] === '' ? null : Math.round((Number(m[2]) / fps) * 1000);
                cues.push({ start, end, text: stripTags(m[3]).replace(/\|/g, '\n').replace(/\{[a-zA-Z]:[^}]*\}/g, ''), line: i + 1 });
            }
            notes.push(assumed ? 'MicroDVD times are frames; ' + DEFAULT_FPS + ' frames per second is assumed because the file does not state one.' : 'MicroDVD times are frames, converted at ' + fps + ' frames per second.');
            return { cues, notes };
        }
        const viewer = /^\s*(\d{1,2}:\d{2}:\d{2}[.,]\d{1,3})\s*,\s*(\d{1,2}:\d{2}:\d{2}[.,]\d{1,3})\s*$/;
        const cues = [];
        for (let i = 0; i < lines.length && cues.length < MAX_CUES; i++) {
            const m = viewer.exec(lines[i]);
            if (!m) continue;
            const text = [];
            let j = i + 1;
            while (j < lines.length && lines[j].trim() !== '') text.push(lines[j++]);
            cues.push({ start: parseClock(m[1]), end: parseClock(m[2]), text: stripTags(text.join('\n')).replace(/\[br\]/gi, '\n'), line: i + 1 });
            i = j;
        }
        if (!cues.length) notes.push('This .sub file is not MicroDVD or SubViewer text, so no cues were read. Image-based DVD subtitles are not decoded.');
        return { cues, notes };
    }

    const PARSERS = { srt: parseSrt, vtt: parseVtt, ass: parseAss, lrc: parseLrc, sub: parseSub };

    /**
     * @param {string} ext 'srt', 'vtt', 'ass', 'lrc' or 'sub'
     * @param {string} text the file text with "\n" line breaks
     * @returns {{ cues: object[], notes: string[], truncated: boolean }}
     */
    function parseSubtitles(ext, text) {
        const parser = PARSERS[ext];
        if (!parser) return { cues: [], notes: ['This subtitle format is not supported.'], truncated: false };
        const result = parser(String(text).split('\n').map((l) => l.replace(/\r$/, '')));
        const valid = result.cues.filter((c) => Number.isFinite(c.start));
        const dropped = result.cues.length - valid.length;
        const notes = result.notes.slice();
        if (dropped > 0) notes.push(dropped + ' cue(s) with an unreadable time were left out.');
        return { cues: valid, notes, truncated: valid.length >= MAX_CUES };
    }

    /**
     * Simple timing check. Returns one list of problem codes per cue (same order):
     * 'reversed' (end before start), 'empty' (zero length), 'overlap' (starts before the previous cue ends),
     * 'order' (starts before the previous cue starts), 'short', 'long'.
     */
    function checkTiming(cues) {
        const issues = cues.map(() => []);
        let latestEnd = -Infinity;
        for (let i = 0; i < cues.length; i++) {
            const c = cues[i];
            const hasEnd = c.end !== null && Number.isFinite(c.end);
            if (hasEnd) {
                const length = c.end - c.start;
                if (length < 0) issues[i].push('reversed');
                else if (length === 0) issues[i].push('empty');
                else if (length < TOO_SHORT_MS) issues[i].push('short');
                else if (length > TOO_LONG_MS) issues[i].push('long');
            }
            if (i > 0 && c.start < cues[i - 1].start) issues[i].push('order');
            else if (c.start < latestEnd) issues[i].push('overlap');
            if (hasEnd && c.end > latestEnd) latestEnd = c.end;
        }
        return issues;
    }

    return { MAX_CUES, TOO_SHORT_MS, TOO_LONG_MS, parseClock, formatTime, parseSubtitles, checkTiming };
});
