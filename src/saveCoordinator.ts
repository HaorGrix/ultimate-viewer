export interface Timers {
    set(fn: () => void, ms: number): unknown;
    clear(handle: unknown): void;
}

export const realTimers: Timers = {
    set: (fn, ms) => setTimeout(fn, ms),
    clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

interface Pending {
    resolve(data: Uint8Array): void;
    reject(error: Error): void;
    timer: unknown;
}

/**
 * Asks a webview for the current document bytes. Requests for one document run
 * one at a time, so two quick saves never overwrite each other's resolver.
 */
export class SaveCoordinator {
    private readonly tails = new Map<string, Promise<unknown>>();
    private readonly pending = new Map<string, Pending>();
    private readonly closed = new Set<string>();

    constructor(
        private readonly timeoutMs = 15000,
        private readonly timers: Timers = realTimers
    ) {}

    request(key: string, ask: () => void): Promise<Uint8Array> {
        if (this.closed.has(key)) return Promise.reject(new Error('The viewer for this document is not open.'));
        const previous = this.tails.get(key);
        const run = previous
            ? previous.catch(() => undefined).then(() => this.ask(key, ask))
            : this.ask(key, ask);
        this.tails.set(key, run);
        const cleanup = (): void => {
            if (this.tails.get(key) === run) this.tails.delete(key);
        };
        run.then(cleanup, cleanup);
        return run;
    }

    /** Called when the webview answers. Returns false when nothing was waiting. */
    deliver(key: string, data: Uint8Array): boolean {
        const entry = this.pending.get(key);
        if (!entry) return false;
        this.pending.delete(key);
        this.timers.clear(entry.timer);
        entry.resolve(data);
        return true;
    }

    /** Fails the request in flight, e.g. when the panel closes. */
    cancel(key: string, reason: string): void {
        const entry = this.pending.get(key);
        if (!entry) return;
        this.pending.delete(key);
        this.timers.clear(entry.timer);
        entry.reject(new Error(reason));
    }

    /** Marks a document's viewer as open (again). Requests are accepted until `close`. */
    open(key: string): void {
        this.closed.delete(key);
    }

    /** Fails the request in flight and every queued one, and refuses new ones until `open`. */
    close(key: string, reason: string): void {
        this.closed.add(key);
        this.cancel(key, reason);
    }

    private ask(key: string, ask: () => void): Promise<Uint8Array> {
        if (this.closed.has(key)) return Promise.reject(new Error('The viewer for this document is not open.'));
        return new Promise<Uint8Array>((resolve, reject) => {
            const timer = this.timers.set(() => {
                this.pending.delete(key);
                reject(new Error('Save timed out: the viewer did not return document data.'));
            }, this.timeoutMs);
            this.pending.set(key, { resolve, reject, timer });
            try {
                ask();
            } catch (error) {
                this.pending.delete(key);
                this.timers.clear(timer);
                reject(error instanceof Error ? error : new Error(String(error)));
            }
        });
    }
}
