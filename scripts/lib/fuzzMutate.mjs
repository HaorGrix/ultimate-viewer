// Seeded byte mutations for the parser fuzz harness. Pure and deterministic: the same (seed bytes, mutation seed) always gives the same input.

/** mulberry32: a small seeded generator, so a failing input can be rebuilt from three numbers. */
export function rng(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const INTERESTING = [0x00, 0x01, 0x7f, 0x80, 0xff];
const MAX_BYTES = 1 << 20;

/** One mutated copy of `seed`. Keeps the first bytes (the magic number) intact most of the time so the input reaches the parser body. */
export function mutate(seed, mutationSeed) {
    const rand = rng(mutationSeed);
    const int = (n) => Math.floor(rand() * n);
    let out = Uint8Array.from(seed);
    const rounds = 1 + int(8);
    for (let r = 0; r < rounds; r++) {
        const kind = int(9);
        const guard = rand() < 0.75 ? Math.min(8, out.length >> 1) : 0;
        const at = guard + int(Math.max(1, out.length - guard));
        if (kind === 0 && out.length) out[at % out.length] ^= 1 << int(8);
        else if (kind === 1 && out.length) out[at % out.length] = int(256);
        else if (kind === 2 && out.length) out[at % out.length] = INTERESTING[int(INTERESTING.length)];
        else if (kind === 3) out = out.subarray(0, Math.max(1, at));
        else if (kind === 4) {
            const insert = Uint8Array.from({ length: 1 + int(32) }, () => int(256));
            out = concat(out.subarray(0, at), insert, out.subarray(at));
        } else if (kind === 5 && out.length > 2) {
            const len = 1 + int(Math.min(64, out.length - 1));
            out = concat(out.subarray(0, at), out.subarray(Math.min(out.length, at + len)));
        } else if (kind === 6 && out.length > 2) {
            const len = 1 + int(Math.min(256, out.length - 1));
            const from = int(out.length - len + 1);
            out = concat(out.subarray(0, at), out.subarray(from, from + len), out.subarray(at));
        } else if (kind === 7 && out.length) {
            const len = Math.min(out.length - (at % out.length), 1 + int(64));
            out.fill(INTERESTING[int(INTERESTING.length)], at % out.length, (at % out.length) + len);
        } else if (kind === 8 && out.length > 4) {
            const pos = at % (out.length - 3);
            const big = [0xffffffff, 0x7fffffff, 0x80000000, 0x00ffffff, 0x10000][int(5)];
            new DataView(out.buffer, out.byteOffset, out.byteLength).setUint32(pos, big, rand() < 0.5);
        }
        if (out.length > MAX_BYTES) out = out.subarray(0, MAX_BYTES);
    }
    return out;
}

function concat(...parts) {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
}
