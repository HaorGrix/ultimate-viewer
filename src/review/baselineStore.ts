/**
 * Keeps the earlier versions of open documents in memory for "Review changes". Nothing is written to disk by
 * this module. The total size is capped; when it is exceeded the oldest versions are dropped first.
 *
 * Per document there are up to five slots:
 *  - current: the content the viewer last loaded (needed to become "previous" at the next reload)
 *  - previous: the content before the last live reload
 *  - saved: the content when the document was opened or last saved by the person, or last accepted
 *  - undo: the content a revert replaced, so the revert can be undone in this session
 *  - git: the content at HEAD read from the Git extension, kept briefly so it is not read again for every message
 * A buffer held by several slots is counted once.
 */

export type SlotName = 'current' | 'previous' | 'saved' | 'undo' | 'git';

interface Slot {
    bytes: Uint8Array;
    seq: number;
}

type Slots = Partial<Record<SlotName, Slot>>;

/** Slots that are dropped before `current`, oldest first. */
const DROP_FIRST: readonly SlotName[] = ['git', 'undo', 'previous', 'saved'];

export class BaselineStore {
    private readonly docs = new Map<string, Slots>();
    private seq = 0;

    /** `capBytes` is the limit for all documents together. A single document may use at most half of it. */
    constructor(private capBytes: number) {}

    setCap(capBytes: number): void {
        this.capBytes = Math.max(0, capBytes);
        this.evict(undefined);
    }

    get cap(): number {
        return this.capBytes;
    }

    /** Bytes held now, counting a shared buffer once. */
    get totalBytes(): number {
        const seen = new Set<Uint8Array>();
        let total = 0;
        for (const slots of this.docs.values()) total += this.unique(slots, seen);
        return total;
    }

    private unique(slots: Slots, seen: Set<Uint8Array>): number {
        let total = 0;
        for (const slot of Object.values(slots)) {
            if (!slot || seen.has(slot.bytes)) continue;
            seen.add(slot.bytes);
            total += slot.bytes.byteLength;
        }
        return total;
    }

    private docBytes(slots: Slots): number {
        return this.unique(slots, new Set());
    }

    /** Stores `bytes` in a slot. Returns false when the content is larger than one document may keep (the slot is then empty). */
    set(key: string, name: SlotName, bytes: Uint8Array): boolean {
        const slots = this.docs.get(key) ?? {};
        this.docs.set(key, slots);
        delete slots[name];
        if (bytes.byteLength > this.capBytes / 2) return false;
        slots[name] = { bytes, seq: ++this.seq };
        // Drop this document's own oldest extras until it fits in its half.
        while (this.docBytes(slots) > this.capBytes / 2) {
            const victim = this.oldest(slots, name);
            if (!victim) {
                delete slots[name];
                return false;
            }
            delete slots[victim];
        }
        this.evict(key);
        return slots[name] !== undefined;
    }

    get(key: string, name: SlotName): Uint8Array | undefined {
        return this.docs.get(key)?.[name]?.bytes;
    }

    has(key: string, name: SlotName): boolean {
        return this.get(key, name) !== undefined;
    }

    clear(key: string, name: SlotName): void {
        const slots = this.docs.get(key);
        if (slots) delete slots[name];
    }

    drop(key: string): void {
        this.docs.delete(key);
    }

    private oldest(slots: Slots, keep: SlotName): SlotName | undefined {
        let best: SlotName | undefined;
        for (const name of DROP_FIRST) {
            const slot = slots[name];
            if (!slot || name === keep) continue;
            if (!best || slot.seq < (slots[best] as Slot).seq) best = name;
        }
        return best;
    }

    /** Brings the total under the cap: other documents' droppable slots first, oldest first, then their current content. */
    private evict(protectedKey: string | undefined): void {
        while (this.totalBytes > this.capBytes) {
            let victim: { key: string; name: SlotName; seq: number } | undefined;
            for (const pass of [DROP_FIRST, ['current'] as readonly SlotName[]]) {
                for (const [key, slots] of this.docs) {
                    if (key === protectedKey && pass === DROP_FIRST) continue;
                    for (const name of pass) {
                        const slot = slots[name];
                        if (slot && (!victim || slot.seq < victim.seq)) victim = { key, name, seq: slot.seq };
                    }
                }
                if (victim) break;
            }
            if (!victim) {
                // Only the protected document is left and it fits its own half, so the total cannot exceed the cap.
                return;
            }
            delete this.docs.get(victim.key)?.[victim.name];
        }
    }
}
