import { describe, it, expect } from 'vitest';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { H, listFiles, samplesDir, fixturesDir, fixture, sample, libs } from './helpers.js';

/** Files that are hostile or hidden-content crafted on purpose: they are allowed, and expected, to be flagged. */
const CRAFTED = /^(?:hidden-content-(?!clean)|hostile)/;

describe('no false positives on clean files', () => {
    it('finds nothing suspicious in the sample files of the browser tests', async () => {
        for (const name of listFiles(samplesDir)) {
            const r = await H.scan({ bytes: sample(name), name, libs });
            expect(r.counts.suspicious, name).toBe(0);
        }
    });
    it('finds nothing suspicious in the clean fixtures, and nothing at all in most', async () => {
        for (const name of listFiles(fixturesDir).filter((f) => f.startsWith('hidden-content-clean'))) {
            const r = await H.scan({ bytes: fixture(name), name, libs });
            expect(r.counts.suspicious + r.counts.warning, name).toBe(0);
        }
    });
    it('flags every crafted fixture as suspicious or warns about it', async () => {
        for (const name of listFiles(fixturesDir).filter((f) => !f.startsWith('hidden-content-clean'))) {
            const r = await H.scan({ bytes: fixture(name), name, libs });
            expect(r.counts.suspicious + r.counts.warning, name).toBeGreaterThan(0);
        }
    });
    // UV_SAMPLES=<folder> runs the same check over a generated sample folder (for example the review pack from scripts/make-samples.mjs).
    const generated = process.env.UV_SAMPLES;
    it.skipIf(!generated || !existsSync(generated))('finds nothing suspicious in the generated samples, except the hostile ones', async () => {
        const { readFileSync } = await import('node:fs');
        const flagged = [];
        for (const name of listFiles(generated)) {
            const path = join(generated, name);
            if (!statSync(path).isFile() || statSync(path).size > 80 * 1024 * 1024) continue;
            const r = await H.scan({ bytes: new Uint8Array(readFileSync(path)), name, libs });
            if (r.counts.suspicious && !CRAFTED.test(name)) flagged.push(name);
        }
        expect(flagged).toEqual([]);
    });
});
