/* global MessageChannel, performance */
/* Log analysis: line index, level and timestamp detection, filtering and search. Pure functions over typed arrays so a
 * log of millions of lines stays cheap. A line with no level of its own that continues an earlier one (a stack trace
 * line, an indented line) takes that line's level. Loaded as a classic script (window.UVLogCore) and in Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVLogCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** Most lines indexed; the rest of the file is not read. */
    const MAX_LINES = 2000000;
    /** Characters of a line shown; a longer line is cut on screen. */
    const MAX_LINE_CHARS = 2000;
    const LEVELS = ['error', 'warn', 'info', 'debug'];
    /** Level codes in the levels array: 0 none, 1 error, 2 warn, 3 info, 4 debug. */
    const CODE = { error: 1, warn: 2, info: 3, debug: 4 };
    const WORD_LEVEL = {
        fatal: 'error', critical: 'error', crit: 'error', severe: 'error', error: 'error', err: 'error', emerg: 'error', alert: 'error',
        warn: 'warn', warning: 'warn', info: 'info', notice: 'info', information: 'info', debug: 'debug', trace: 'debug', verbose: 'debug', fine: 'debug', finer: 'debug', finest: 'debug',
    };
    const LEVEL_RE = /(?:^|[\s[(<|:=,{"'])(fatal|critical|crit|severe|emerg|alert|error|err|warning|warn|notice|information|info|debug|trace|verbose|finest|finer|fine)(?=$|[\s\])>|:=,}"'.])/i;
    const TIME_PATTERNS = [
        { kind: 'iso', re: /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d{1,9})?(?:Z|[+-]\d{2}:?\d{2})?/ },
        { kind: 'slash', re: /\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}(?:[.,]\d{1,9})?/ },
        { kind: 'syslog', re: /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) {1,2}\d{1,2} \d{2}:\d{2}:\d{2}\b/ },
        { kind: 'clock', re: /^\W{0,2}\d{2}:\d{2}:\d{2}(?:[.,]\d{1,9})?\b/ },
        { kind: 'epoch', re: /(?:^|[[(\s])(\d{13}|\d{10})(?=[\])\s]|$)/ },
    ];
    const TIME_HEAD = 80;
    const LEVEL_HEAD = 160;

    /** Start offset of every line, as an Int32Array, and whether the file had more lines than MAX_LINES. */
    function buildIndex(text) {
        let starts = new Int32Array(1024);
        let n = 0;
        let pos = 0;
        const len = text.length;
        let truncated = false;
        while (pos <= len) {
            if (n >= MAX_LINES) { truncated = true; break; }
            if (n === starts.length) {
                const bigger = new Int32Array(Math.min(starts.length * 2, MAX_LINES + 1));
                bigger.set(starts);
                starts = bigger;
            }
            starts[n++] = pos;
            const next = text.indexOf('\n', pos);
            if (next < 0) break;
            pos = next + 1;
            if (pos === len) break;
        }
        return { starts: starts.subarray(0, n), count: n, truncated };
    }

    /** The text of line i (zero based) without its line break. */
    function lineAt(text, starts, i) {
        const end = i + 1 < starts.length ? starts[i + 1] - 1 : text.length;
        return text.slice(starts[i], end);
    }

    /** The time found near the front of a line: { kind, index, length, ms } or null. ms is set when the time can be placed on a timeline. */
    function findTime(line) {
        const head = line.length > TIME_HEAD ? line.slice(0, TIME_HEAD) : line;
        for (const { kind, re } of TIME_PATTERNS) {
            const m = re.exec(head);
            if (!m) continue;
            const value = kind === 'epoch' ? m[1] : m[0];
            const index = kind === 'epoch' ? m.index + m[0].indexOf(m[1]) : m.index;
            let ms = null;
            if (kind === 'iso' || kind === 'slash') {
                const zoned = /[zZ]|[+-]\d{2}:?\d{2}$/.test(value);
                const iso = value.replace(/\//g, '-').replace(' ', 'T').replace(',', '.').replace(/([+-]\d{2})(\d{2})$/, '$1:$2') + (zoned ? '' : 'Z');
                const parsed = Date.parse(iso);
                ms = Number.isFinite(parsed) ? parsed : null;
            } else if (kind === 'epoch') {
                ms = value.length === 13 ? Number(value) : Number(value) * 1000;
            } else if (kind === 'clock') {
                const [h, mi, s] = value.replace(/^\W+/, '').split(/[:.,]/);
                ms = ((Number(h) * 60 + Number(mi)) * 60 + Number(s)) * 1000;
            }
            return { kind, index, length: value.length, ms };
        }
        return null;
    }

    /** The level named in a line: 'error', 'warn', 'info', 'debug' or '' when it names none. */
    function findLevel(line) {
        const time = findTime(line);
        let rest = line.length > LEVEL_HEAD ? line.slice(0, LEVEL_HEAD) : line;
        if (time && time.index < 40) rest = rest.slice(0, time.index) + ' '.repeat(time.length) + rest.slice(time.index + time.length);
        const m = LEVEL_RE.exec(rest);
        return m ? WORD_LEVEL[m[1].toLowerCase()] : '';
    }

    const isContinuation = (line) => line.length > 0 && /^(\s|at |Caused by:|\.\.\. \d+ more|Traceback|File ")/.test(line);

    /**
     * Reads every line once. Typed arrays keep memory small: levels (Uint8Array of level codes) and times (Float64Array of
     * milliseconds, NaN when a line has none), plus counts per level and the first and last time found.
     */
    function createAnalyser(text, index) {
        const { starts, count } = index;
        const levels = new Uint8Array(count);
        const times = new Float64Array(count).fill(NaN);
        const kinds = {};
        const counts = { error: 0, warn: 0, info: 0, debug: 0, none: 0 };
        let previous = 0;
        let first = NaN;
        let last = NaN;
        let stamped = 0;
        const step = (from, to) => {
            for (let i = from; i < to; i++) {
                const line = lineAt(text, starts, i);
                const level = findLevel(line);
                let code = level ? CODE[level] : 0;
                if (!code && previous && isContinuation(line)) code = previous;
                levels[i] = code;
                if (code) counts[LEVELS[code - 1]]++; else counts.none++;
                if (level || !isContinuation(line)) previous = code;
                const time = findTime(line);
                if (time) {
                    stamped++;
                    kinds[time.kind] = (kinds[time.kind] || 0) + 1;
                    if (time.ms !== null) {
                        times[i] = time.ms;
                        if (Number.isNaN(first) || time.ms < first) first = time.ms;
                        if (Number.isNaN(last) || time.ms > last) last = time.ms;
                    }
                }
            }
        };
        const finish = () => {
            const timeKind = Object.keys(kinds).sort((a, b) => kinds[b] - kinds[a])[0] || '';
            return { levels, times, counts, timeKind, stamped, first, last };
        };
        return { count, step, finish };
    }

    function analyse(text, index) {
        const analyser = createAnalyser(text, index);
        analyser.step(0, analyser.count);
        return analyser.finish();
    }

    /** Hands the thread back to the page without the 4 ms floor that nested timers get. */
    function nextTurn() {
        return new Promise((resolve) => {
            const channel = new MessageChannel();
            channel.port1.onmessage = () => { channel.port1.close(); resolve(); };
            channel.port2.postMessage(0);
        });
    }

    /** Same result as analyse, but works in slices of about 20 ms and lets the page breathe between them, so a huge log never blocks input. */
    async function analyseAsync(text, index) {
        const analyser = createAnalyser(text, index);
        const SLICE_MS = 20;
        const LINES_PER_CHECK = 256;
        let from = 0;
        while (from < analyser.count) {
            const sliceStart = performance.now();
            while (from < analyser.count && performance.now() - sliceStart < SLICE_MS) {
                const to = Math.min(analyser.count, from + LINES_PER_CHECK);
                analyser.step(from, to);
                from = to;
            }
            if (from < analyser.count) await nextTurn();
        }
        return analyser.finish();
    }

    /**
     * Line numbers (zero based) that pass the level filter and the text search, in order.
     * @param {Set<string>} shown levels to show: any of 'error','warn','info','debug','none'
     * @param {string} query text that must be in the line (case-insensitive); empty means no search
     */
    function filterLines(text, index, info, shown, query) {
        const { starts, count } = index;
        const needle = query.toLowerCase();
        const out = new Int32Array(count);
        let n = 0;
        const all = shown.size === 5;
        for (let i = 0; i < count; i++) {
            if (!all) {
                const code = info.levels[i];
                if (!shown.has(code ? LEVELS[code - 1] : 'none')) continue;
            }
            if (needle && lineAt(text, starts, i).toLowerCase().indexOf(needle) < 0) continue;
            out[n++] = i;
        }
        return out.subarray(0, n);
    }

    /** Position in `visible` (line numbers, ascending) of the next line with `code` after position `from` going forward (direction 1) or back (-1), wrapping round; -1 when none. */
    function nextWithLevel(visible, levels, code, from, direction) {
        const n = visible.length;
        for (let step = 1; step <= n; step++) {
            const pos = (((from + direction * step) % n) + n) % n;
            if (levels[visible[pos]] === code) return pos;
        }
        return -1;
    }

    return { MAX_LINES, MAX_LINE_CHARS, LEVELS, CODE, buildIndex, lineAt, findTime, findLevel, analyse, analyseAsync, filterLines, nextWithLevel };
});
