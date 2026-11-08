import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { type FileStamp, RefreshScheduler, decideAutoRefresh, parseAutoRefreshMode, sameStamp, watchPatternFor } from '../src/liveRefresh';

describe('auto refresh mode', () => {
    it('accepts the three modes and falls back to unlessEdited for anything else', () => {
        expect(parseAutoRefreshMode('always')).toBe('always');
        expect(parseAutoRefreshMode('off')).toBe('off');
        expect(parseAutoRefreshMode('unlessEdited')).toBe('unlessEdited');
        for (const bad of [undefined, null, '', 'Always', 1, true, {}]) expect(parseAutoRefreshMode(bad)).toBe('unlessEdited');
    });

    it('decides what to do for every mode and edit state', () => {
        expect(decideAutoRefresh('off', false)).toBe('ignore');
        expect(decideAutoRefresh('off', true)).toBe('ignore');
        expect(decideAutoRefresh('always', false)).toBe('reload');
        expect(decideAutoRefresh('always', true)).toBe('reload');
        expect(decideAutoRefresh('unlessEdited', false)).toBe('reload');
        expect(decideAutoRefresh('unlessEdited', true)).toBe('notify');
    });
});

describe('file stamps and watch patterns', () => {
    it('treats equal size and time as the same file state, and an unknown stamp as different', () => {
        expect(sameStamp({ size: 1, mtime: 2 }, { size: 1, mtime: 2 })).toBe(true);
        expect(sameStamp({ size: 1, mtime: 2 }, { size: 1, mtime: 3 })).toBe(false);
        expect(sameStamp({ size: 1, mtime: 2 }, { size: 2, mtime: 2 })).toBe(false);
        expect(sameStamp(undefined, { size: 1, mtime: 2 })).toBe(false);
        expect(sameStamp(undefined, undefined)).toBe(false);
    });

    it('names the exact file, and watches the folder when the name has glob characters', () => {
        expect(watchPatternFor('report.md')).toBe('report.md');
        expect(watchPatternFor('my notes 2024.csv')).toBe('my notes 2024.csv');
        for (const name of ['a[1].md', 'a{b}.md', 'what?.md', 'star*.md', '!bang.md', 'a+b.md', 'x(1).md', 'a,b.md']) expect(watchPatternFor(name)).toBe('*');
    });
});

describe('RefreshScheduler', () => {
    let stamp: FileStamp | null;
    let changes: FileStamp[];
    let missing: number;
    let errors: Error[];
    let statCalls: number;
    let hold: Promise<void> | undefined;

    const make = (timings = {}): RefreshScheduler => new RefreshScheduler({
        stat: async () => { statCalls++; return stamp; },
        onChange: async (s) => { changes.push(s); if (hold) await hold; },
        onMissing: () => { missing++; },
        onError: (e) => { errors.push(e); },
    }, timings);

    beforeEach(() => {
        vi.useFakeTimers();
        stamp = { size: 10, mtime: 100 };
        changes = [];
        missing = 0;
        errors = [];
        statCalls = 0;
        hold = undefined;
    });
    afterEach(() => { vi.useRealTimers(); });

    it('waits for a quiet period and then reports one stable change for a burst of events', async () => {
        const scheduler = make();
        for (let i = 0; i < 20; i++) { scheduler.notify(); await vi.advanceTimersByTimeAsync(20); }
        expect(changes).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(300 + 150 + 10);
        expect(changes).toEqual([{ size: 10, mtime: 100 }]);
        scheduler.dispose();
    });

    it('does not read while the file is still growing, and reads once two stats agree', async () => {
        const scheduler = make();
        scheduler.notify();
        await vi.advanceTimersByTimeAsync(300);
        // The writer is still going: the stat changes during the stability window.
        stamp = { size: 20, mtime: 110 };
        await vi.advanceTimersByTimeAsync(150);
        expect(changes).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(150);
        expect(changes).toEqual([{ size: 20, mtime: 110 }]);
        scheduler.dispose();
    });

    it('gives up on a file that never settles and tries again later', async () => {
        let n = 0;
        const scheduler = new RefreshScheduler({
            stat: async () => ({ size: ++n, mtime: n }),
            onChange: async (s) => { changes.push(s); },
            onMissing: () => { missing++; },
            onError: (e) => { errors.push(e); },
        }, { maxStabilityChecks: 3 });
        scheduler.notify();
        await vi.advanceTimersByTimeAsync(300 + 3 * 150 + 10);
        expect(changes).toHaveLength(0);
        expect(missing).toBe(0);
        scheduler.dispose();
    });

    it('starts reloads at least one second apart', async () => {
        const scheduler = make();
        scheduler.notify();
        await vi.advanceTimersByTimeAsync(500);
        expect(changes).toHaveLength(1);
        stamp = { size: 11, mtime: 101 };
        scheduler.notify();
        await vi.advanceTimersByTimeAsync(400);
        expect(changes).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(600);
        expect(changes).toHaveLength(2);
        scheduler.dispose();
    });

    it('keeps only the latest change while a reload is busy', async () => {
        let release: () => void = () => undefined;
        hold = new Promise<void>((resolve) => { release = resolve; });
        const scheduler = make();
        scheduler.notify();
        await vi.advanceTimersByTimeAsync(500);
        expect(changes).toHaveLength(1);
        for (let v = 1; v <= 5; v++) { stamp = { size: 10 + v, mtime: 100 + v }; scheduler.notify(); }
        await vi.advanceTimersByTimeAsync(5000);
        expect(changes).toHaveLength(1);
        hold = undefined;
        release();
        await vi.advanceTimersByTimeAsync(2000);
        expect(changes).toHaveLength(2);
        expect(changes[1]).toEqual({ size: 15, mtime: 105 });
        scheduler.dispose();
    });

    it('reports a missing file, and a file that comes back', async () => {
        const scheduler = make();
        stamp = null;
        scheduler.notify();
        await vi.advanceTimersByTimeAsync(500);
        expect(missing).toBe(1);
        expect(changes).toHaveLength(0);
        stamp = { size: 5, mtime: 7 };
        scheduler.notify();
        await vi.advanceTimersByTimeAsync(1600);
        expect(changes).toEqual([{ size: 5, mtime: 7 }]);
        scheduler.dispose();
    });

    it('reports a failing stat and keeps working', async () => {
        let fail = true;
        const scheduler = new RefreshScheduler({
            stat: async () => { if (fail) throw new Error('permission denied'); return stamp; },
            onChange: async (s) => { changes.push(s); },
            onMissing: () => { missing++; },
            onError: (e) => { errors.push(e); },
        });
        scheduler.notify();
        await vi.advanceTimersByTimeAsync(500);
        expect(errors.map((e) => e.message)).toEqual(['permission denied']);
        fail = false;
        scheduler.notify();
        await vi.advanceTimersByTimeAsync(1600);
        expect(changes).toHaveLength(1);
        scheduler.dispose();
    });

    it('does nothing after dispose, even for a check already waiting', async () => {
        const scheduler = make();
        scheduler.notify();
        await vi.advanceTimersByTimeAsync(350);
        scheduler.dispose();
        await vi.advanceTimersByTimeAsync(5000);
        expect(changes).toHaveLength(0);
        scheduler.notify();
        await vi.advanceTimersByTimeAsync(5000);
        expect(changes).toHaveLength(0);
    });
});
