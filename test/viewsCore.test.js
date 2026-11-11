import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Diff = require('../src/webview/engines/views/diffCore.js');
const Log = require('../src/webview/engines/views/logCore.js');
const Sub = require('../src/webview/engines/views/subtitleCore.js');
const Http = require('../src/webview/engines/views/httpCore.js');
const Prof = require('../src/webview/engines/views/profileCore.js');
const Html = require('../src/webview/engines/views/htmlCore.js');
const Kit = require('../src/webview/engines/views/viewKit.js');
const Types = require('../src/webview/engines/views/viewTypes.js');

describe('view types', () => {
    it('lists each extension once', () => {
        expect(new Set(Types.ALL).size).toBe(Types.ALL.length);
        expect(Types.ALL).toEqual(expect.arrayContaining(['html', 'htm', 'diff', 'patch', 'log', 'trace', 'err', 'out', 'srt', 'vtt', 'ass', 'lrc', 'sub', 'http', 'rest', 'cpuprofile', 'heapprofile', 'heapsnapshot']));
    });
});

describe('diff parser', () => {
    const patch = [
        'diff --git a/src/a.js b/src/a.js', 'index 111..222 100644', '--- a/src/a.js', '+++ b/src/a.js',
        '@@ -1,3 +1,3 @@ function f()', ' keep', '-old', '+new', ' tail',
        '@@ -10,1 +10,2 @@', ' x', '+added',
        'diff --git a/new.txt b/new.txt', 'new file mode 100644', '--- /dev/null', '+++ b/new.txt', '@@ -0,0 +1,1 @@', '+hello',
    ].join('\n');
    it('finds files, hunks and counts', () => {
        const d = Diff.parseDiff(patch);
        expect(d.files.map((f) => [f.name, f.status, f.added, f.removed])).toEqual([['src/a.js', 'modified', 2, 1], ['new.txt', 'added', 1, 0]]);
        expect(d.hunks).toHaveLength(3);
        expect(d.hunks[0].section).toBe('function f()');
        expect(d.added).toBe(3);
        expect(d.removed).toBe(1);
        const del = d.rows.find((r) => r.type === 'del');
        expect([del.text, del.oldNo]).toEqual(['old', 2]);
    });
    it('keeps a removed line that starts with dashes inside a hunk', () => {
        const d = Diff.parseDiff('--- a/x\n+++ b/x\n@@ -1,2 +1,1 @@\n--- comment\n ok');
        expect(d.rows.filter((r) => r.type === 'del').map((r) => r.text)).toEqual(['-- comment']);
        expect(d.files).toHaveLength(1);
    });
    it('reads plain unified diffs, renames and binary notices', () => {
        const d = Diff.parseDiff('--- a.txt\t2020\n+++ b.txt\t2021\n@@ -1 +1 @@\n-a\n+b\n\\ No newline at end of file\ndiff --git a/o b/n\nrename from o\nrename to n\nBinary files a/p and b/p differ');
        expect(d.files[0].name).toBe('b.txt');
        expect(d.rows.some((r) => r.type === 'note')).toBe(true);
        expect(d.files[1]).toMatchObject({ status: 'renamed', name: 'n', oldName: 'o' });
    });
    it('survives truncated, empty and oversized input', () => {
        expect(Diff.parseDiff('').rows).toEqual([]);
        expect(Diff.parseDiff('@@ -1,5 +1,5 @@\n a\n-b').hunks).toHaveLength(1);
        expect(Diff.parseDiff('@@ -1,2 +1,2 @@\nplain text, not a diff line').rows.length).toBeGreaterThan(0);
        const big = Diff.parseDiff('@@ -1 +1 @@\n'.repeat(Diff.MAX_HUNKS + 5));
        expect(big.truncated).toBe(true);
        expect(big.hunks.length).toBeLessThanOrEqual(Diff.MAX_HUNKS);
        const long = Diff.parseDiff('x'.repeat(Diff.MAX_LINE_CHARS * 3));
        expect(long.rows[0].text.length).toBe(Diff.MAX_LINE_CHARS);
    });
});

describe('log analysis', () => {
    const text = [
        '2024-05-01T10:00:00Z INFO server started',
        '2024-05-01T10:00:01Z [WARN] slow request',
        '2024-05-01 10:00:02,123 ERROR boom',
        '    at Object.fn (file.js:1:1)',
        'level=debug msg="x"',
        'plain line',
        'May  1 10:00:09 host app: error: bad',
    ].join('\n');
    it('indexes lines and detects levels, continuations and times', () => {
        const index = Log.buildIndex(text);
        expect(index.count).toBe(7);
        expect(Log.lineAt(text, index.starts, 2)).toBe('2024-05-01 10:00:02,123 ERROR boom');
        const info = Log.analyse(text, index);
        expect(Array.from(info.levels)).toEqual([3, 2, 1, 1, 4, 0, 1]);
        expect(info.counts).toMatchObject({ error: 3, warn: 1, info: 1, debug: 1, none: 1 });
        expect(info.timeKind).toBe('iso');
        expect(info.last - info.first).toBe(2123);
    });
    it('does not read a level out of a timestamp or message text', () => {
        expect(Log.findLevel('2024-05-01T10:00:00Z the information is fine')).toBe('info');
        expect(Log.findLevel('everything worked, no problems')).toBe('');
        expect(Log.findLevel('errors everywhere')).toBe('');
    });
    it('filters by level and text and jumps between errors', () => {
        const index = Log.buildIndex(text);
        const info = Log.analyse(text, index);
        const errorsOnly = Log.filterLines(text, index, info, new Set(['error']), '');
        expect(Array.from(errorsOnly)).toEqual([2, 3, 6]);
        expect(Array.from(Log.filterLines(text, index, info, new Set(['error', 'warn', 'info', 'debug', 'none']), 'SLOW'))).toEqual([1]);
        const all = Log.filterLines(text, index, info, new Set(['error', 'warn', 'info', 'debug', 'none']), '');
        expect(Log.nextWithLevel(all, info.levels, Log.CODE.error, 2, 1)).toBe(3);
        expect(Log.nextWithLevel(all, info.levels, Log.CODE.error, 2, -1)).toBe(6);
        expect(Log.nextWithLevel(all, info.levels, 9, 0, 1)).toBe(-1);
    });
    it('handles empty, single-line and trailing-newline files', () => {
        expect(Log.buildIndex('').count).toBe(1);
        expect(Log.buildIndex('a\n').count).toBe(1);
        expect(Log.buildIndex('a\n\nb').count).toBe(3);
    });
});

describe('subtitles', () => {
    it('reads SRT with and without indexes and flags timing problems', () => {
        const r = Sub.parseSubtitles('srt', '1\n00:00:01,000 --> 00:00:02,500\nHello\n<i>there</i>\n\n00:00:02,000 --> 00:00:01,000\nbad\n\n3\n00:00:05,000 --> 00:00:05,100\nshort');
        expect(r.cues.map((c) => [c.start, c.end, c.text])).toEqual([[1000, 2500, 'Hello\nthere'], [2000, 1000, 'bad'], [5000, 5100, 'short']]);
        expect(Sub.checkTiming(r.cues)).toEqual([[], ['reversed', 'overlap'], ['short']]);
    });
    it('reads WebVTT and skips notes and styles', () => {
        const r = Sub.parseSubtitles('vtt', 'WEBVTT\n\nNOTE hi\n\nSTYLE\n::cue{}\n\nid1\n01:00.000 --> 01:02.000 align:start\nText');
        expect(r.cues).toHaveLength(1);
        expect(r.cues[0]).toMatchObject({ start: 60000, end: 62000, text: 'Text' });
        expect(Sub.parseSubtitles('vtt', 'no header\n\n00:01.000 --> 00:02.000\nx').notes[0]).toMatch(/WEBVTT/);
    });
    it('reads ASS dialogue with commas in the text', () => {
        const r = Sub.parseSubtitles('ass', '[Script Info]\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.50,0:00:03.00,Default,,0,0,0,,{\\i1}Hi, there\\Nfriend');
        expect(r.cues[0]).toMatchObject({ start: 1500, end: 3000, text: 'Hi, there\nfriend' });
        expect(Sub.parseSubtitles('ass', 'Dialogue: 0,0:00:01.00,0:00:02.00,x').cues).toEqual([]);
    });
    it('reads LRC with several stamps per line', () => {
        const r = Sub.parseSubtitles('lrc', '[ar:Artist]\n[00:12.00][00:05.5]La la <00:06.0>la\n[01:00]end');
        expect(r.cues.map((c) => [c.start, c.text])).toEqual([[5500, 'La la la'], [12000, 'La la la'], [60000, 'end']]);
        expect(r.cues[0].end).toBeNull();
    });
    it('reads MicroDVD and SubViewer .sub files and refuses the rest', () => {
        const micro = Sub.parseSubtitles('sub', '{1}{1}25\n{25}{50}One|Two');
        expect(micro.cues[0]).toMatchObject({ start: 1000, end: 2000, text: 'One\nTwo' });
        expect(Sub.parseSubtitles('sub', '{25}{50}x').notes[0]).toMatch(/assumed/);
        expect(Sub.parseSubtitles('sub', '00:00:01.00,00:00:02.00\nhello[br]you').cues[0].text).toBe('hello\nyou');
        const none = Sub.parseSubtitles('sub', '\u0000\u0001 binary');
        expect(none.cues).toEqual([]);
        expect(none.notes[0]).toMatch(/not MicroDVD/);
    });
    it('is safe on junk input', () => {
        expect(Sub.parseSubtitles('srt', '').cues).toEqual([]);
        expect(Sub.parseSubtitles('srt', '00:00:01,000 --> garbage').cues).toEqual([]);
        expect(Sub.parseSubtitles('zzz', 'x').notes).toHaveLength(1);
        expect(Sub.formatTime(3723004)).toBe('1:02:03.004');
        expect(Sub.checkTiming([{ start: 0, end: 20000, text: '' }, { start: 100, end: 200, text: '' }])).toEqual([['long'], ['short', 'overlap']]);
    });
});

describe('http files', () => {
    const text = [
        '@host = https://api.example.com', '', '### Create user', '# @name create', 'POST {{host}}/users HTTP/1.1', 'Content-Type: application/json', 'Authorization: Bearer {{token}}', '',
        '{"name": "x"}', '', '> {% client.global.set("a", 1); %}', '', '###', '', 'https://example.com/health', '', '### stray', 'this is not a request line',
        '### multi', 'GET https://example.com/search', '  ?q=1', '  &p=2', 'Accept: */*',
    ].join('\n');
    it('lists requests with headers, bodies and variables, and runs nothing', () => {
        const r = Http.parseHttp(text);
        expect(r.variables).toEqual([{ name: 'host', value: 'https://api.example.com', line: 1 }]);
        expect(r.requests.map((x) => [x.method, x.url])).toEqual([['POST', '{{host}}/users'], ['GET', 'https://example.com/health'], ['GET', 'https://example.com/search?q=1&p=2']]);
        const first = r.requests[0];
        expect(first.name).toBe('create');
        expect(first.version).toBe('HTTP/1.1');
        expect(first.headers).toEqual([{ name: 'Content-Type', value: 'application/json' }, { name: 'Authorization', value: 'Bearer {{token}}' }]);
        expect(first.body).toBe('{"name": "x"}');
        expect(first.script).toContain('client.global.set');
        expect(first.variables).toEqual(['host', 'token']);
        expect(r.skipped).toBe(1);
    });
    it('caps requests, headers and body size', () => {
        const many = Http.parseHttp('### a\nGET http://x/\n'.repeat(Http.MAX_REQUESTS + 3));
        expect(many.requests).toHaveLength(Http.MAX_REQUESTS);
        expect(many.truncated).toBe(true);
        const heads = Http.parseHttp('GET http://x/\n' + Array.from({ length: Http.MAX_HEADERS + 5 }, (_, i) => `H${i}: v`).join('\n'));
        expect(heads.requests[0].headers).toHaveLength(Http.MAX_HEADERS);
        expect(heads.requests[0].headerCap).toBe(true);
        const body = Http.parseHttp('POST http://x/\n\n' + 'a'.repeat(Http.MAX_BODY_CHARS + 10));
        expect(body.requests[0].bodyTruncated).toBe(true);
        expect(Http.parseHttp('').requests).toEqual([]);
    });
});

describe('profiles', () => {
    const frame = (functionName, url = 'a.js', lineNumber = 0) => ({ functionName, url, lineNumber, columnNumber: 0 });
    it('reads a CPU profile and counts recursion once in the total', () => {
        const profile = {
            nodes: [
                { id: 1, callFrame: frame('(root)', ''), children: [2] },
                { id: 2, callFrame: frame('work'), children: [3, 4] },
                { id: 3, callFrame: frame('work'), children: [] },
                { id: 4, callFrame: frame('leaf', 'b.js'), children: [] },
            ],
            samples: [2, 3, 3, 4], timeDeltas: [0, 1000, 1000, 2000],
        };
        const r = Prof.parseProfile('cpuprofile', JSON.stringify(profile));
        expect(r.kind).toBe('cpu');
        const work = r.functions.find((f) => f.name === 'work');
        expect(work.own).toBeCloseTo(4, 5);
        expect(work.total).toBeCloseTo(6, 5);
        expect(work.calls).toBe(2);
        expect(r.functions[0].name).toBe('work');
        expect(r.unit).toBe('ms');
    });
    it('falls back to hit counts without samples and reads a heap profile', () => {
        const cpu = Prof.parseProfile('cpuprofile', JSON.stringify({ nodes: [{ id: 1, callFrame: frame('a'), hitCount: 4, children: [] }] }));
        expect([cpu.unit, cpu.functions[0].own]).toEqual(['hits', 4]);
        const heap = Prof.parseProfile('heapprofile', JSON.stringify({ head: { callFrame: frame('(root)'), selfSize: 0, children: [{ callFrame: frame('alloc'), selfSize: 4096, children: [] }] }, samples: [] }));
        expect(heap.kind).toBe('heap');
        expect(heap.functions[0]).toMatchObject({ name: 'alloc', own: 4096 });
    });
    const snapshot = {
        snapshot: { meta: { node_fields: ['type', 'name', 'id', 'self_size', 'edge_count', 'trace_node_id'], node_types: [['hidden', 'object', 'string']], edge_fields: ['type', 'name_or_index', 'to_node'], edge_types: [['context', 'element', 'property', 'internal', 'hidden', 'shortcut', 'weak']] }, node_count: 4, edge_count: 4 },
        // root -> A (property) ; A -> B (property) ; A -> C (property); C -> B (weak, ignored)
        nodes: [0, 0, 1, 0, 1, 0, 1, 1, 3, 10, 2, 0, 1, 2, 5, 100, 0, 0, 1, 3, 7, 50, 0, 0],
        edges: [2, 1, 6, 2, 2, 12, 2, 3, 18, 6, 4, 12],
        strings: ['root', 'A', 'B', 'C'],
    };
    it('computes retained sizes from the dominator tree and ignores weak edges', () => {
        const r = Prof.parseProfile('heapsnapshot', JSON.stringify(snapshot));
        expect(r.error).toBeUndefined();
        expect(r.retained).toBe(true);
        const byName = Object.fromEntries(r.topObjects.map((o) => [o.name, o]));
        expect(byName.A.retainedSize).toBe(10 + 100 + 50);
        expect(byName.B.retainedSize).toBe(100);
        expect(r.topObjects[0].name).toBe('A');
        expect(r.byConstructor.length).toBeGreaterThan(0);
    });
    it('reports damaged and oversized files in plain words', () => {
        expect(Prof.parseProfile('cpuprofile', '{').error).toMatch(/not valid JSON/);
        expect(Prof.parseProfile('cpuprofile', '[]').error).toBeTruthy();
        expect(Prof.parseProfile('cpuprofile', '{"x":1}').error).toMatch(/nodes/);
        expect(Prof.parseProfile('heapsnapshot', '{"snapshot":{}}').error).toMatch(/not a .heapsnapshot/);
        expect(Prof.parseProfile('heapprofile', '{}').error).toMatch(/head/);
        expect(Prof.parseProfile('cpuprofile', ' '.repeat(Prof.MAX_JSON_CHARS + 1)).error).toMatch(/too large/);
        expect(Prof.parseProfile('other', '{}').error).toBeTruthy();
    });
    it('survives a cyclic or self-referencing profile', () => {
        const cyc = { nodes: [{ id: 1, callFrame: frame('a'), children: [1] }] };
        expect(Prof.parseProfile('cpuprofile', JSON.stringify(cyc)).kind).toBe('cpu');
    });
    it('shows own size when the dominator work does not finish', () => {
        expect(Prof.dominators(3, Int32Array.from([0, 1, 2, 2]), Int32Array.from([1, 2]), 0)).toBeNull();
    });
});

describe('html preview', () => {
    const fakePurify = { removed: [1, 2], sanitize: (text, options) => `${text}|${options.FORBID_TAGS.includes('script')}` };
    it('wraps sanitised markup in a document that forbids requests', () => {
        const built = Html.buildPreview(fakePurify, '<p>x</p>');
        expect(built.removed).toBe(2);
        expect(built.doc).toContain("default-src 'none'");
        expect(built.doc).toContain('<p>x</p>|true');
    });
    it('allows only anchors and inline images as addresses', () => {
        expect(Html.ALLOWED_URI.test('#top')).toBe(true);
        expect(Html.ALLOWED_URI.test('data:image/png;base64,AAAA')).toBe(true);
        for (const bad of ['http://x/', 'https://x/', 'javascript:alert(1)', 'data:text/html;base64,AAAA', '//evil/x', 'file:///etc/passwd']) expect(Html.ALLOWED_URI.test(bad), bad).toBe(false);
    });
});

describe('view kit', () => {
    it('windows rows and clamps at both ends', () => {
        expect(Kit.windowRange(0, 100, 20, 1000, 0)).toEqual({ first: 0, last: 5 });
        expect(Kit.windowRange(19980, 100, 20, 1000, 2).last).toBe(999);
        expect(Kit.windowRange(0, 100, 20, 0).last).toBe(-1);
        expect(Kit.windowRange(0, 1e9, 20, 1e6).last - 0 + 1).toBeLessThanOrEqual(Kit.MAX_PAINTED);
    });
    it('formats sizes', () => {
        expect(Kit.formatBytes(512)).toBe('512 B');
        expect(Kit.formatBytes(1536)).toBe('1.5 KB');
        expect(Kit.formatBytes(-1)).toBe('');
    });
});

describe('log analysis in slices', () => {
    it('gives the same result as the one-piece analysis, also over several slices', async () => {
        const lines = [];
        for (let i = 0; i < 20000; i++) lines.push(`2026-11-11 10:00:${String(i % 60).padStart(2, '0')}.000 ${['INFO', 'WARN', 'ERROR', 'DEBUG'][i % 4]} request ${i}`, i % 7 === 0 ? '    at Foo.bar (file.js:1)' : `plain ${i}`);
        const text = lines.join('\n');
        const index = Log.buildIndex(text);
        const whole = Log.analyse(text, index);
        const sliced = await Log.analyseAsync(text, index);
        expect(sliced.counts).toEqual(whole.counts);
        expect(Array.from(sliced.levels)).toEqual(Array.from(whole.levels));
        expect([sliced.first, sliced.last, sliced.stamped, sliced.timeKind]).toEqual([whole.first, whole.last, whole.stamped, whole.timeKind]);
    });
});
