import { type Timers, realTimers } from './saveCoordinator';

/**
 * Keeps the latest bytes of an edited document on the host, so a hidden (destroyed)
 * webview can be rebuilt with its edits. Fetches are debounced and run one at a time.
 */
export class PendingBytes {
    private latest: Uint8Array | undefined;
    private edits = 0;
    private epoch = 0;
    private timer: unknown;
    private inFlight = false;
    private again = false;
    private closed = false;
    private cleared = true;

    constructor(
        private readonly fetch: () => Promise<Uint8Array>,
        private readonly onError: (error: Error) => void,
        private readonly debounceMs = 500,
        private readonly timers: Timers = realTimers
    ) {}

    /** The last bytes fetched since the most recent edit, if any. */
    get bytes(): Uint8Array | undefined { return this.latest; }

    /** Counts edits. Compare before and after a save to learn whether the user typed meanwhile. */
    get revision(): number { return this.edits; }

    /** True when edits were reported and not yet saved or reverted. */
    get dirty(): boolean { return !this.cleared; }

    /** Call on every contentChanged message. */
    markChanged(): void {
        if (this.closed) return;
        this.edits++;
        this.cleared = false;
        this.timers.clear(this.timer);
        this.timer = this.timers.set(() => { void this.run(); }, this.debounceMs);
    }

    /** Fetches now instead of waiting for the debounce (e.g. when the tab is being hidden). */
    async flush(): Promise<void> {
        if (this.closed || this.cleared) return;
        this.timers.clear(this.timer);
        this.timer = undefined;
        await this.run();
    }

    /**
     * Drops the cache after a save or revert. With `atRevision`, does nothing when edits
     * arrived since that revision, so a newer edit is never thrown away.
     */
    clear(atRevision?: number): boolean {
        if (atRevision !== undefined && atRevision !== this.edits) return false;
        this.timers.clear(this.timer);
        this.timer = undefined;
        this.latest = undefined;
        this.cleared = true;
        this.again = false;
        this.epoch++;
        return true;
    }

    dispose(): void {
        this.closed = true;
        this.clear();
    }

    private async run(): Promise<void> {
        if (this.closed || this.cleared) return;
        if (this.inFlight) {
            this.again = true;
            return;
        }
        this.inFlight = true;
        const epoch = this.epoch;
        try {
            const bytes = await this.fetch();
            if (epoch === this.epoch && !this.closed) this.latest = bytes;
        } catch (error) {
            this.onError(error instanceof Error ? error : new Error(String(error)));
        } finally {
            this.inFlight = false;
        }
        if (this.again && !this.closed && !this.cleared) {
            this.again = false;
            await this.run();
        }
    }
}
