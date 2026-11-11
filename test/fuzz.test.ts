import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM script without type declarations
import { runFuzz, failureCount } from '../scripts/fuzz-parsers.mjs';

/** The CI budget is 5 s; set FUZZ_SECONDS for a longer local run. */
const SECONDS = Number(process.env.FUZZ_SECONDS || 5);
const SEED = Number(process.env.FUZZ_SEED || 1);

describe('parser fuzzing', () => {
    it(`survives mutated samples for ${SECONDS} s: no hang, no non-Error throw, no memory blowup`, async () => {
        const result = await runFuzz({ seconds: SECONDS, seed: SEED });
        expect(result.targets).toBeGreaterThan(100);
        expect(result.calls).toBeGreaterThan(200);
        expect({ hangs: result.hangs, nonError: result.nonError, memory: result.memory, crashes: result.crashes }).toEqual({ hangs: [], nonError: [], memory: [], crashes: [] });
        expect(failureCount(result)).toBe(0);
    }, (SECONDS + 30) * 1000);
});
