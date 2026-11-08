import { describe, it, expect, vi, afterEach } from 'vitest';
import { resolveReference, isInside, normalisePath } from '../src/linkPaths';
import { findReferences, MAX_SCAN_LINE } from '../src/linkScan';
import { buildFileLink, buildOpenUri, parseOpenQuery } from '../src/linkUri';
import { GoToCoordinator } from '../src/goToCoordinator';

const folders = [{ path: '/work/project' }, { path: '/work/other' }];

describe('resolving a path from a link against the open folders', () => {
    it('resolves relative paths against every folder and keeps them inside', () => {
        expect(resolveReference('docs/report.pdf', folders)).toEqual({ kind: 'inside', candidates: ['/work/project/docs/report.pdf', '/work/other/docs/report.pdf'] });
        expect(resolveReference('./a/../b.md', folders)).toEqual({ kind: 'inside', candidates: ['/work/project/b.md', '/work/other/b.md'] });
        expect(resolveReference('a\\b\\c.csv', folders)).toEqual({ kind: 'inside', candidates: ['/work/project/a/b/c.csv', '/work/other/a/b/c.csv'] });
    });

    it('knows absolute paths inside and outside the workspace', () => {
        expect(resolveReference('/work/project/x/report.pdf', folders)).toEqual({ kind: 'inside', candidates: ['/work/project/x/report.pdf'] });
        expect(resolveReference('/etc/passwd', folders)).toEqual({ kind: 'outside', candidates: ['/etc/passwd'] });
        expect(resolveReference('/work/project/../secret/a.pdf', folders)).toEqual({ kind: 'outside', candidates: ['/work/secret/a.pdf'] });
        expect(resolveReference('/work/projectile/a.pdf', folders).kind).toBe('outside');
        expect(resolveReference('/work/project', folders).kind).toBe('outside');
    });

    it('refuses traversal out of a folder, schemes, network paths, control characters and size abuse', () => {
        expect(resolveReference('../../etc/passwd', folders)).toEqual({ kind: 'invalid', reason: 'traversal' });
        expect(resolveReference('a/../../b.pdf', folders)).toEqual({ kind: 'invalid', reason: 'traversal' });
        expect(resolveReference('/../x.pdf', folders)).toEqual({ kind: 'invalid', reason: 'traversal' });
        for (const bad of ['http://evil.example/a.pdf', 'https://x/y.pdf', 'file:///etc/passwd', 'command:workbench.action.reloadWindow', 'javascript:alert(1)', 'vscode://x/y', 'ftp://h/a', '//server/share/a.pdf', '\\\\server\\share\\a.pdf']) {
            expect(resolveReference(bad, folders).kind, bad).toBe('invalid');
        }
        expect(resolveReference('a\u0000.pdf', folders)).toEqual({ kind: 'invalid', reason: 'characters' });
        expect(resolveReference('a\nb.pdf', folders)).toEqual({ kind: 'invalid', reason: 'characters' });
        expect(resolveReference('', folders)).toEqual({ kind: 'invalid', reason: 'empty' });
        expect(resolveReference('a'.repeat(2000) + '.pdf', folders)).toEqual({ kind: 'invalid', reason: 'too-long' });
        expect(resolveReference('docs/a.pdf', [])).toEqual({ kind: 'invalid', reason: 'no-workspace' });
    });

    it('handles Windows drive paths, ignoring case on drive style paths only', () => {
        const windows = [{ path: '/c:/Work/Project' }];
        expect(resolveReference('C:\\Work\\Project\\a\\b.pdf', windows)).toEqual({ kind: 'inside', candidates: ['/c:/Work/Project/a/b.pdf'] });
        expect(resolveReference('c:/work/project/b.pdf', windows).kind).toBe('inside');
        expect(resolveReference('D:\\x\\b.pdf', windows).kind).toBe('outside');
        expect(isInside('/Work/Project/a', '/work/project')).toBe(false);
        expect(normalisePath('/a/./b//c/..')).toBe('/a/b');
    });
});

const EXT = new Set(['pdf', 'xlsx', 'md', 'csv', 'pptx', 'docx', 'zip']);
const refs = (text: string): Array<{ path: string; location: unknown; text: string }> =>
    findReferences(text, EXT).map((r) => ({ path: r.path, location: r.location, text: text.slice(r.start, r.end) }));

describe('finding references in text', () => {
    it('finds the fragment forms and the line forms', () => {
        expect(refs('see report.pdf#page=12 for details')).toEqual([{ path: 'report.pdf', location: { page: 12 }, text: 'report.pdf#page=12' }]);
        expect(refs('open docs/sales.xlsx#Sheet1!B7, then')[0]).toMatchObject({ path: 'docs/sales.xlsx', location: { sheet: 'Sheet1', cell: 'B7' } });
        expect(refs('guide.md:40')[0].location).toEqual({ line: 40 });
        expect(refs('guide.md:40:7')[0].location).toEqual({ line: 40, column: 7 });
        expect(refs('guide.md#L40-52')[0].location).toEqual({ line: 40, endLine: 52 });
        expect(refs('deck.pptx#slide=3.')[0]).toMatchObject({ location: { slide: 3 }, text: 'deck.pptx#slide=3' });
        expect(refs('a%20b/my%20file.pdf#page=2')[0].path).toBe('a b/my file.pdf');
        expect(refs('(report.pdf#page=1) and [x.csv#row=2&column=3]').map((r) => r.text)).toEqual(['report.pdf#page=1', 'x.csv#row=2&column=3']);
        expect(refs('C:\\Work\\guide.md:12')[0]).toMatchObject({ path: 'C:\\Work\\guide.md', location: { line: 12 } });
    });

    it('ignores plain mentions, other types, bad places, URLs and over-long tokens', () => {
        expect(refs('just report.pdf here')).toEqual([]);
        expect(refs('main.ts:12 and a.py#L3')).toEqual([]);
        expect(refs('report.pdf#page=0 report.pdf#zoom=3 report.pdf#page=1&zoom=3')).toEqual([]);
        expect(refs('https://example.com/a.pdf#page=3')).toEqual([]);
        expect(refs('a.md:0')).toEqual([]);
        expect(refs('x'.repeat(700) + '.pdf#page=2')).toEqual([]);
        expect(refs('.pdf#page=2')).toEqual([]);
    });

    it('limits how many references and how much of a line it reads', () => {
        const many = 'a.pdf#page=1 '.repeat(500);
        expect(findReferences(many, EXT, 25)).toHaveLength(25);
        const long = 'x '.repeat(MAX_SCAN_LINE) + 'late.pdf#page=3';
        expect(findReferences(long, EXT)).toEqual([]);
    });

    it('never backtracks on hostile input (timing assertion)', () => {
        const hostile = [
            '.'.repeat(100_000), 'a.'.repeat(50_000), ':'.repeat(100_000), '#'.repeat(100_000), 'a.pdf#'.repeat(20_000), 'a.pdf:1'.repeat(20_000) + ':', '1:'.repeat(50_000),
            'a.pdf#' + 'page=1&'.repeat(10_000), "a.xlsx#'" + "''".repeat(50_000), 'a.pdf#' + '%25'.repeat(30_000), 'a.pdf#' + '!'.repeat(100_000), ('a.md:' + '9'.repeat(30) + ' ').repeat(2000),
            ' '.repeat(100_000) + 'a.pdf#page=1', '\u0000'.repeat(50_000), 'a.pdf#sheet=' + 'x'.repeat(100_000),
        ];
        const started = performance.now();
        for (const text of hostile) findReferences(text, EXT);
        expect(performance.now() - started).toBeLessThan(1500);
    });
});

describe('open links', () => {
    it('reads the file and the place and nothing else', () => {
        expect(parseOpenQuery('file=docs/report.pdf&page=12&search=net%20income')).toEqual({ ok: true, file: 'docs/report.pdf', location: { page: 12, search: 'net income' } });
        expect(parseOpenQuery('sheet=Sales&cell=B7&file=a%20b.xlsx')).toEqual({ ok: true, file: 'a b.xlsx', location: { sheet: 'Sales', cell: 'B7' } });
        expect(parseOpenQuery('file=a.md')).toEqual({ ok: true, file: 'a.md', location: null });
    });

    it('rejects unknown keys, repeats, a missing file, bad places and abuse', () => {
        for (const bad of ['', 'page=1', 'file=a.pdf&page=1&page=2', 'file=a.pdf&file=b.pdf', 'file=a.pdf&evil=1', 'file=a.pdf&page=0', 'file=a.pdf&page=1&line=2', 'file=', 'file=%E0%A4%A', 'noequals', '=x', 'file=' + 'a'.repeat(3000), 'file=a.pdf&' + 'page=1&'.repeat(400)]) {
            expect(parseOpenQuery(bad).ok, bad.slice(0, 40)).toBe(false);
        }
    });

    it('builds links that read back the same, even when a value holds & or =', () => {
        const location = { sheet: 'Q&A = 100%', cell: 'B7' };
        const uri = buildOpenUri('vscode', 'docs/a b&c.xlsx', location);
        expect(uri.startsWith('vscode://haorgrix.ultimate-viewer/open?file=docs/a%2520b%2526c.xlsx&sheet=')).toBe(true);
        // The editor percent-decodes the query once before the extension sees it.
        const seen = decodeURIComponent(uri.split('?')[1]);
        expect(parseOpenQuery(seen)).toEqual({ ok: true, file: 'docs/a b&c.xlsx', location });
        expect(parseOpenQuery('file=docs/a b.pdf&search=net income&page=3')).toEqual({ ok: true, file: 'docs/a b.pdf', location: { page: 3, search: 'net income' } });
        expect(buildFileLink('docs/a b.pdf', { page: 3 })).toBe('docs/a%20b.pdf#page=3');
        expect(buildFileLink('x.md', { line: 4, endLine: 9 })).toBe('x.md#L4-9');
        expect(() => buildOpenUri('vscode', 'a.pdf', { page: 0 })).toThrow();
        expect(() => buildFileLink('a.pdf', { page: 0 })).toThrow();
        const text = `see ${buildFileLink('docs/a b.pdf', { page: 3 })} now`;
        expect(refs(text)[0]).toMatchObject({ path: 'docs/a b.pdf', location: { page: 3 } });
    });
});

describe('navigation requests', () => {
    afterEach(() => { vi.useRealTimers(); });

    it('holds a request until the document is drawn, then resolves with the page answer', async () => {
        const coordinator = new GoToCoordinator(1000);
        const sent: Array<[unknown, number]> = [];
        const promise = coordinator.queue('doc', { page: 4 });
        expect(coordinator.hasQueued('doc')).toBe(true);
        coordinator.flush('doc', (location, id) => sent.push([location, id]));
        expect(sent).toEqual([[{ page: 4 }, 1]]);
        coordinator.answer(1, true);
        expect(await promise).toBe(true);
        expect(coordinator.hasQueued('doc')).toBe(false);
    });

    it('answers a direct request, ignores unknown ids and gives up after the time limit', async () => {
        vi.useFakeTimers();
        const coordinator = new GoToCoordinator(500);
        const first = coordinator.request({ line: 3 }, () => undefined);
        coordinator.answer(99, true);
        coordinator.answer(undefined, true);
        coordinator.answer(1, false);
        expect(await first).toBe(false);
        const slow = coordinator.request({ line: 4 }, () => undefined);
        await vi.advanceTimersByTimeAsync(600);
        expect(await slow).toBe(false);
        coordinator.answer(2, true);
    });

    it('fails an older held request when a newer one replaces it, and fails everything on cancel and dispose', async () => {
        const coordinator = new GoToCoordinator(1000);
        const older = coordinator.queue('doc', { page: 1 });
        const newer = coordinator.queue('doc', { page: 2 });
        expect(await older).toBe(false);
        coordinator.cancel('doc');
        expect(await newer).toBe(false);
        const held = coordinator.queue('x', { page: 1 });
        const live = coordinator.request({ page: 3 }, () => undefined);
        coordinator.dispose();
        expect(await held).toBe(false);
        expect(await live).toBe(false);
    });
});
