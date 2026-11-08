import { type Timers, realTimers } from './saveCoordinator';

/** How an open viewer reacts when its file changes on disk. */
export type AutoRefreshMode = 'always' | 'unlessEdited' | 'off';

export const DEFAULT_AUTO_REFRESH: AutoRefreshMode = 'unlessEdited';

/** Reads the setting value. Anything unknown (a typo in settings.json) falls back to the default. */
export function parseAutoRefreshMode(value: unknown): AutoRefreshMode {
    return value === 'always' || value === 'unlessEdited' || value === 'off' ? value : DEFAULT_AUTO_REFRESH;
}

/** What to do with one settled change on disk. */
export type ReloadAction = 'reload' | 'notify' | 'ignore';

/**
 * - off: never touch the page on its own (the Refresh button still works).
 * - always: reload even when the page has unsaved edits (they are discarded).
 * - unlessEdited: reload a clean page, but only tell the person about a changed file when they have edits.
 */
export function decideAutoRefresh(mode: AutoRefreshMode, dirty: boolean): ReloadAction {
    if (mode === 'off') return 'ignore';
    if (mode === 'always') return 'reload';
    return dirty ? 'notify' : 'reload';
}

/** Size and modification time of a file. Two equal stamps mean the file is unchanged for our purposes. */
export interface FileStamp {
    readonly size: number;
    readonly mtime: number;
}

export function sameStamp(a: FileStamp | undefined, b: FileStamp | undefined): boolean {
    return a !== undefined && b !== undefined && a.size === b.size && a.mtime === b.mtime;
}

/** Characters that mean something in a VS Code glob. A file name with one of them is matched by listening to its folder instead. */
const GLOB_SPECIALS = /[*?[\]{}!()@+,\\]/;

/**
 * The glob a watcher uses inside the file's folder: the exact file name, or "*" when the name contains glob
 * characters (the handler then keeps only events for the exact file). Never recursive.
 */
export function watchPatternFor(fileName: string): string {
    return GLOB_SPECIALS.test(fileName) ? '*' : fileName;
}

export interface RefreshTimings {
    /** Quiet time after the last file event before looking at the file. */
    readonly debounceMs: number;
    /** Gap between the two stats that must agree before the file is read. */
    readonly stabilityMs: number;
    /** Smallest time between the starts of two reloads. */
    readonly minIntervalMs: number;
    /** How many times the file may still be changing before the attempt is postponed. */
    readonly maxStabilityChecks: number;
}

export const DEFAULT_TIMINGS: RefreshTimings = {
    debounceMs: 300,
    stabilityMs: 150,
    minIntervalMs: 1000,
    maxStabilityChecks: 40,
};

export interface SchedulerDeps {
    /** Stamp of the file now, or null when it does not exist. */
    stat(): Promise<FileStamp | null>;
    /** The file is stable at `stamp`: read it and update the viewer. The scheduler waits for the promise. */
    onChange(stamp: FileStamp): Promise<void>;
    /** The file does not exist (deleted, or moved away). */
    onMissing(): void;
    onError(error: Error): void;
    now?(): number;
    timers?: Timers;
}

/**
 * Turns a noisy stream of file events into at most one reload at a time.
 * - Bursts are coalesced: the check starts after `debounceMs` without a new event.
 * - The file is only read once two stats `stabilityMs` apart agree, so a half-written file is never read.
 * - Reloads start at least `minIntervalMs` apart.
 * - While a reload runs, any number of new events collapse into one follow-up run (latest wins).
 */
export class RefreshScheduler {
    private readonly timings: RefreshTimings;
    private readonly timers: Timers;
    private readonly now: () => number;
    private timer: unknown;
    private sleeping: { handle: unknown; wake: () => void } | undefined;
    private running = false;
    private again = false;
    private disposed = false;
    private lastStart = Number.NEGATIVE_INFINITY;

    constructor(private readonly deps: SchedulerDeps, timings: Partial<RefreshTimings> = {}) {
        this.timings = { ...DEFAULT_TIMINGS, ...timings };
        this.timers = deps.timers ?? realTimers;
        this.now = deps.now ?? Date.now;
    }

    /** Call for every file event (change, create, delete). */
    notify(): void {
        if (this.disposed) return;
        if (this.running) {
            this.again = true;
            return;
        }
        this.schedule();
    }

    dispose(): void {
        this.disposed = true;
        this.timers.clear(this.timer);
        this.timer = undefined;
        if (this.sleeping) {
            this.timers.clear(this.sleeping.handle);
            this.sleeping.wake();
            this.sleeping = undefined;
        }
    }

    private schedule(): void {
        this.timers.clear(this.timer);
        const sinceLast = this.now() - this.lastStart;
        const wait = Math.max(this.timings.debounceMs, this.timings.minIntervalMs - sinceLast);
        this.timer = this.timers.set(() => {
            this.timer = undefined;
            void this.run();
        }, wait);
    }

    private async run(): Promise<void> {
        if (this.disposed) return;
        this.running = true;
        this.lastStart = this.now();
        try {
            const settled = await this.settle();
            if (this.disposed) return;
            if (settled === 'unstable') this.again = true;
            else if (settled === null) this.deps.onMissing();
            else await this.deps.onChange(settled);
        } catch (error) {
            this.deps.onError(error instanceof Error ? error : new Error(String(error)));
        } finally {
            this.running = false;
        }
        if (this.again && !this.disposed) {
            this.again = false;
            this.schedule();
        }
    }

    /** The stamp once two stats agree, null when the file is missing, or 'unstable' when it keeps changing. */
    private async settle(): Promise<FileStamp | null | 'unstable'> {
        let previous = await this.deps.stat();
        if (previous === null) return null;
        for (let check = 0; check < this.timings.maxStabilityChecks; check++) {
            await this.sleep(this.timings.stabilityMs);
            if (this.disposed) return 'unstable';
            const next = await this.deps.stat();
            if (next === null) return null;
            if (sameStamp(previous, next)) return next;
            previous = next;
        }
        return 'unstable';
    }

    private sleep(ms: number): Promise<void> {
        return new Promise<void>((resolve) => {
            const wake = (): void => {
                this.sleeping = undefined;
                resolve();
            };
            this.sleeping = { handle: this.timers.set(wake, ms), wake };
        });
    }
}
