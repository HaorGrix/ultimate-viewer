/**
 * Splits a byte stream into newline-delimited messages with a hard size cap. A message above the cap is dropped
 * without buffering it (memory stays bounded) and reported once through `onOversize` when its line ends.
 */
export class LineSplitter {
    private parts: Buffer[] = [];
    private size = 0;
    private discarding = false;

    constructor(
        private readonly maxBytes: number,
        private readonly onLine: (line: string) => void,
        private readonly onOversize: () => void
    ) {}

    push(chunk: Buffer): void {
        let start = 0;
        while (start < chunk.length) {
            const nl = chunk.indexOf(0x0a, start);
            const end = nl === -1 ? chunk.length : nl;
            this.append(chunk.subarray(start, end));
            if (nl === -1) return;
            this.finishLine();
            start = nl + 1;
        }
    }

    /** Input ended: a last line without a newline is still a message. */
    end(): void {
        if (this.discarding) { this.discarding = false; this.onOversize(); return; }
        this.finishLine();
    }

    private append(segment: Buffer): void {
        if (this.discarding || segment.length === 0) return;
        if (this.size + segment.length > this.maxBytes) {
            this.discarding = true;
            this.parts = [];
            this.size = 0;
            return;
        }
        this.parts.push(Buffer.from(segment));
        this.size += segment.length;
    }

    private finishLine(): void {
        if (this.discarding) {
            this.discarding = false;
            this.onOversize();
            return;
        }
        const text = Buffer.concat(this.parts).toString('utf8').replace(/\r$/, '');
        this.parts = [];
        this.size = 0;
        if (text.trim().length > 0) this.onLine(text);
    }
}
