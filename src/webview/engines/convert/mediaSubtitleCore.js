/* Subtitle conversion between SubRip (.srt), WebVTT (.vtt), lyrics (.lrc), Advanced SubStation (.ass, plain dialogue lines) and
 * MicroDVD (.sub). Reading is the subtitle viewer's own parser (UVSubtitleCore), so a file converts only if the viewer can show
 * it; this file adds the writers and the plain sentences about what each target cannot hold. Cue times are milliseconds. Pure
 * logic, no DOM. Classic script (window.UVMediaSubtitleCore) and CommonJS for the Node tests. Needs UVSubtitleCore. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('../views/subtitleCore.js'));
    else root.UVMediaSubtitleCore = factory(root.UVSubtitleCore);
})(typeof self !== 'undefined' ? self : this, function (Sub) {
    'use strict';

    const MAX_BYTES = 16 * 1024 * 1024;
    const GAP_MS = 3000;
    const SOURCES = Object.freeze(['srt', 'vtt', 'lrc', 'ass', 'sub']);
    const FPS = Object.freeze({ '23.976': 23.976, 24: 24, 25: 25, '29.97': 29.97, 30: 30 });
    const FPS_ORDER = Object.freeze(['23.976', '24', '25', '29.97', '30']);

    class SubtitleError extends Error { constructor(code, message) { super(message); this.name = 'SubtitleError'; this.code = code; } }
    const fail = (message, code) => { throw new SubtitleError(code || 'invalid', message); };

    const pad = (n, w) => String(n).padStart(w, '0');
    function parts(ms) {
        const t = Math.max(0, Math.round(ms));
        return { h: Math.floor(t / 3600000), m: Math.floor(t / 60000) % 60, s: Math.floor(t / 1000) % 60, ms: t % 1000 };
    }
    const lines = (text) => String(text).split('\n').map((l) => l.trim()).filter((l) => l !== '');
    /** The end time of a cue: its own, else the next cue's start (at most 3 seconds later), else 3 seconds. */
    const endOf = (cues, i) => {
        const c = cues[i];
        if (c.end !== null && c.end > c.start) return c.end;
        const next = cues[i + 1];
        return next && next.start > c.start ? Math.min(next.start, c.start + GAP_MS) : c.start + GAP_MS;
    };

    function writeSrt(cues) {
        return cues.map((c, i) => {
            const a = parts(c.start); const b = parts(endOf(cues, i));
            return (i + 1) + '\n' + pad(a.h, 2) + ':' + pad(a.m, 2) + ':' + pad(a.s, 2) + ',' + pad(a.ms, 3) + ' --> ' + pad(b.h, 2) + ':' + pad(b.m, 2) + ':' + pad(b.s, 2) + ',' + pad(b.ms, 3) + '\n' + lines(c.text).join('\n') + '\n';
        }).join('\n');
    }

    function writeVtt(cues) {
        const body = cues.map((c, i) => {
            const a = parts(c.start); const b = parts(endOf(cues, i));
            const text = lines(c.text).map((l) => l.replace(/&/g, '&amp;').replace(/</g, '&lt;')).join('\n');
            return pad(a.h, 2) + ':' + pad(a.m, 2) + ':' + pad(a.s, 2) + '.' + pad(a.ms, 3) + ' --> ' + pad(b.h, 2) + ':' + pad(b.m, 2) + ':' + pad(b.s, 2) + '.' + pad(b.ms, 3) + '\n' + text.replace(/-->/g, '--&gt;') + '\n';
        }).join('\n');
        return 'WEBVTT\n\n' + body;
    }

    function writeLrc(cues) {
        const out = [];
        for (const c of cues) {
            const t = Math.round(c.start / 10);
            const stamp = '[' + pad(Math.floor(t / 6000), 2) + ':' + pad(Math.floor(t / 100) % 60, 2) + '.' + pad(t % 100, 2) + ']';
            const ls = lines(c.text);
            for (const l of ls.length ? ls : ['']) out.push(stamp + l);
        }
        return out.join('\n') + '\n';
    }

    function writeAss(cues, notes) {
        const clock = (ms) => { const t = Math.round(ms / 10); return Math.floor(t / 360000) + ':' + pad(Math.floor(t / 6000) % 60, 2) + ':' + pad(Math.floor(t / 100) % 60, 2) + '.' + pad(t % 100, 2); };
        let braces = false;
        const events = cues.map((c, i) => {
            const text = lines(c.text).join('\\N');
            if (/[{}]/.test(text)) braces = true;
            return 'Dialogue: 0,' + clock(c.start) + ',' + clock(endOf(cues, i)) + ',Default,,0,0,0,,' + text.replace(/\{/g, '(').replace(/\}/g, ')');
        });
        if (braces) notes.push('Curly braces in the text were changed to round brackets, because ASS reads them as style codes.');
        return ['[Script Info]', 'ScriptType: v4.00+', 'WrapStyle: 0', 'PlayResX: 384', 'PlayResY: 288', '', '[V4+ Styles]',
            'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
            'Style: Default,Arial,20,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,2,2,10,10,10,1', '', '[Events]',
            'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text'].concat(events).join('\n') + '\n';
    }

    function writeSub(cues, fps, notes) {
        let bars = false;
        const rows = cues.map((c, i) => {
            const text = lines(c.text).map((l) => { if (l.includes('|')) bars = true; return l.replace(/\|/g, '/'); }).join('|');
            return '{' + Math.round((c.start / 1000) * fps) + '}{' + Math.round((endOf(cues, i) / 1000) * fps) + '}' + text;
        });
        if (bars) notes.push('A vertical bar in the text was changed to a slash, because MicroDVD uses it for a line break.');
        return '{1}{1}' + fps + '\n' + rows.join('\n') + '\n';
    }

    const WRITERS = Object.freeze({
        srt: { label: 'SubRip (.srt)', ext: 'srt' },
        vtt: { label: 'WebVTT (.vtt)', ext: 'vtt' },
        lrc: { label: 'Lyrics (.lrc)', ext: 'lrc' },
        ass: { label: 'Advanced SubStation (.ass)', ext: 'ass' },
    });

    /** The targets a source extension can become, as [{ format, label, ext }]. */
    function targetsFor(ext) {
        const from = String(ext || '').toLowerCase();
        if (!SOURCES.includes(from)) return [];
        const out = Object.keys(WRITERS).filter((k) => k !== from).map((k) => ({ format: k, label: WRITERS[k].label, ext: WRITERS[k].ext }));
        for (const key of FPS_ORDER) out.push({ format: 'sub-' + key, label: 'MicroDVD (.sub) at ' + key + ' frames per second', ext: 'sub' });
        return out;
    }

    function decode(bytes, notes) {
        try {
            return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
        } catch {
            notes.push('The file is not valid UTF-8, so it was read as Windows-1252 and non-Latin letters may be wrong.');
            return new TextDecoder('windows-1252').decode(bytes);
        }
    }

    /** Converts subtitle bytes. Returns { ok: true, data, ext, warnings, cues } or { ok: false, error: { code, message } }. Never throws. */
    function convert(ext, target, bytes) {
        try {
            const from = String(ext || '').toLowerCase();
            if (!SOURCES.includes(from)) fail('Files of this type cannot be converted here.', 'unsupported');
            if (!(bytes instanceof Uint8Array)) fail('The file has no data to convert.');
            if (bytes.length > MAX_BYTES) fail('The file is larger than the ' + MAX_BYTES / 1048576 + ' MB conversion limit.', 'too-large');
            const subMatch = /^sub-(.+)$/.exec(target);
            const fps = subMatch ? FPS[subMatch[1]] : undefined;
            if (!WRITERS[target] && fps === undefined) fail('Choose a different target format.', 'unsupported');
            const notes = [];
            const text = decode(bytes, notes).replace(/\r\n?/g, '\n');
            const parsed = Sub.parseSubtitles(from, text);
            if (!parsed.cues.length) fail('No subtitle lines could be read from this file.');
            if (parsed.truncated) notes.push('Only the first ' + parsed.cues.length + ' lines were converted.');
            notes.push(...parsed.notes);
            const cues = parsed.cues;
            if (from !== 'lrc' && from !== 'sub' && target === 'lrc') notes.push('Lyrics files have a start time only, so end times are dropped.');
            if (from === 'lrc' && target !== 'lrc') notes.push('Lyrics files have no end times, so each line ends when the next one starts (at most 3 seconds after it begins).');
            if (cues.some((c) => c.end === null) && from === 'sub') notes.push('Some MicroDVD lines have no end frame; each ends when the next one starts (at most 3 seconds after it begins).');
            if (from === 'ass' || from === 'vtt') notes.push('Styling, positions, colours and effects are not kept; only the text and the times are.');
            if (from === 'srt') notes.push('Font and colour tags are not kept; only the text and the times are.');
            if (target === 'ass') notes.push('The new file uses one plain default style.');
            if (target === 'ass' || target === 'lrc') notes.push('Times are rounded to 10 milliseconds.');
            if (fps !== undefined) notes.push('MicroDVD stores frame numbers, not times; the times were converted at ' + subMatch[1] + ' frames per second and must be played at that rate. Times are rounded to whole frames.');
            let out;
            if (target === 'srt') out = writeSrt(cues);
            else if (target === 'vtt') out = writeVtt(cues);
            else if (target === 'lrc') out = writeLrc(cues);
            else if (target === 'ass') out = writeAss(cues, notes);
            else out = writeSub(cues, fps, notes);
            return { ok: true, data: new TextEncoder().encode(out), ext: fps !== undefined ? 'sub' : WRITERS[target].ext, warnings: Array.from(new Set(notes)), cues: cues.length };
        } catch (e) {
            if (e instanceof SubtitleError) return { ok: false, error: { code: e.code, message: e.message } };
            return { ok: false, error: { code: 'internal', message: 'The conversion failed unexpectedly.' } };
        }
    }

    return { MAX_BYTES, SOURCES, FPS, targetsFor, convert };
});
