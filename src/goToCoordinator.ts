import type { Location } from './location';

/** Sends a navigation request to one viewer page. */
export type SendGoTo = (location: Location, id: number) => void;

interface Waiting {
    readonly resolve: (ok: boolean) => void;
    readonly timer: ReturnType<typeof setTimeout>;
}

interface Queued {
    readonly location: Location;
    readonly resolve: (ok: boolean) => void;
}

/**
 * Keeps track of "go to this place" requests: one that arrives before the viewer has drawn the file waits for the first render,
 * and every request is answered by the page ("navigated") or gives up after a time limit. No request can hang forever.
 */
export class GoToCoordinator {
    private nextId = 1;
    private readonly waiting = new Map<number, Waiting>();
    private readonly queued = new Map<string, Queued>();

    constructor(private readonly timeoutMs: number = 30_000) {}

    /** Sends a request now and resolves with the page's answer, or false after the time limit. */
    request(location: Location, send: SendGoTo): Promise<boolean> {
        return new Promise<boolean>((resolve) => {
            const id = this.nextId++;
            const timer = setTimeout(() => {
                this.waiting.delete(id);
                resolve(false);
            }, this.timeoutMs);
            this.waiting.set(id, { resolve, timer });
            send(location, id);
        });
    }

    /** Holds a request for a document until `flush` is called for it. A newer request for the same document replaces (and fails) the older one. */
    queue(key: string, location: Location): Promise<boolean> {
        return new Promise<boolean>((resolve) => {
            this.queued.get(key)?.resolve(false);
            this.queued.set(key, { location, resolve });
        });
    }

    /** True when a request waits for the document's first render. */
    hasQueued(key: string): boolean {
        return this.queued.has(key);
    }

    /** Called after the document is drawn: sends the held request, if any. */
    flush(key: string, send: SendGoTo): void {
        const held = this.queued.get(key);
        if (!held) return;
        this.queued.delete(key);
        void this.request(held.location, send).then(held.resolve);
    }

    /** The page's answer to a request. An unknown id (late or invented) is ignored. */
    answer(id: number | undefined, ok: boolean): void {
        if (id === undefined) return;
        const entry = this.waiting.get(id);
        if (!entry) return;
        clearTimeout(entry.timer);
        this.waiting.delete(id);
        entry.resolve(ok);
    }

    /** Fails every request of a document that closed. */
    cancel(key: string): void {
        const held = this.queued.get(key);
        this.queued.delete(key);
        held?.resolve(false);
    }

    dispose(): void {
        for (const { resolve, timer } of this.waiting.values()) {
            clearTimeout(timer);
            resolve(false);
        }
        this.waiting.clear();
        for (const { resolve } of this.queued.values()) resolve(false);
        this.queued.clear();
    }
}
