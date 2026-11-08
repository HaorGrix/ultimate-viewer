import { ExtractFault } from './errors';
import type { ExtractKind, ExtractLimits, MetadataValue, Selector, Structure } from './types';

/** Collects text up to a character cap. Extractors stop their loops when `full` turns true. */
export class TextSink {
    private readonly parts: string[] = [];
    private chars = 0;
    truncated = false;

    constructor(readonly cap: number) {}

    get full(): boolean {
        return this.truncated || this.chars >= this.cap;
    }

    get length(): number {
        return this.chars;
    }

    /** Appends text; returns false when the cap was reached (the text is cut at the cap). */
    add(text: string): boolean {
        if (this.truncated) return false;
        const room = this.cap - this.chars;
        if (text.length > room) {
            if (room > 0) this.parts.push(text.slice(0, room));
            this.chars = this.cap;
            this.truncated = true;
            return false;
        }
        this.parts.push(text);
        this.chars += text.length;
        return true;
    }

    line(text = ''): boolean {
        return this.add(text + '\n');
    }

    toString(): string {
        return this.parts.join('');
    }
}

export type CoverageValue = 'yes' | 'no' | 'partial';

/** Everything an extractor needs. Built once per call by `runner.ts`. */
export class Ctx {
    readonly warnings: string[] = [];
    readonly metadata: Record<string, MetadataValue> = {};
    structure: Structure = {};
    partial = false;
    private readonly coverageMap = new Map<string, CoverageValue>();

    constructor(
        readonly name: string,
        readonly kind: ExtractKind,
        readonly bytes: Uint8Array,
        readonly limits: ExtractLimits,
        readonly sink: TextSink,
        readonly selector: Selector,
        readonly includeComments: boolean,
        readonly libDir: string,
        private readonly deadline: number,
        private readonly signal: AbortSignal | undefined,
    ) {}

    /** Throws when the deadline passed or the caller cancelled. Call it inside every loop. */
    check(): void {
        if (this.signal?.aborted) throw new ExtractFault('cancelled', 'The extraction was cancelled.');
        if (Date.now() > this.deadline) throw new ExtractFault('timeout', `The extraction passed its ${Math.round(this.limits.timeoutMs / 1000)} second limit.`);
    }

    /** Records that the result is incomplete (a cap or window ended it) and tells the reader how to continue. */
    more(message: string): void {
        this.partial = true;
        this.warn(message);
    }

    warn(message: string): void {
        if (this.warnings.length < 50 && !this.warnings.includes(message)) this.warnings.push(message);
    }

    cover(aspect: string, value: CoverageValue | boolean): void {
        this.coverageMap.set(aspect, value === true ? 'yes' : value === false ? 'no' : value);
    }

    coverage(): string[] {
        return [...this.coverageMap].map(([k, v]) => `${k}: ${v}`);
    }

    meta(key: string, value: MetadataValue | undefined): void {
        if (value !== undefined && value !== '') this.metadata[key] = typeof value === 'string' ? value.slice(0, 2000) : value;
    }
}
