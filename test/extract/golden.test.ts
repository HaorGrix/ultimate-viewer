import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extract } from '../../src/extract';
import { FIXTURES } from './helpers';

const GOLDEN = join(__dirname, 'golden');
const UPDATE = process.env.UV_UPDATE_GOLDEN === '1';
const files = readdirSync(FIXTURES).filter((f) => f !== 'README.md').sort();

function snapshot(value: unknown): string {
    return `${JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 2)}\n`;
}

describe('golden extraction of the committed sample set', () => {
    it('covers every fixture', () => {
        expect(files.length).toBeGreaterThan(50);
    });

    it.each(files)('%s matches its snapshot', async (name) => {
        const r = await extract(join(FIXTURES, name));
        const view = r.ok
            ? { ok: true, kind: r.kind, bytes: r.bytes, metadata: r.metadata, structure: r.structure, truncated: r.truncated, warnings: r.warnings, coverage: r.coverage, text: r.text }
            : { ok: false, error: r.error };
        const file = join(GOLDEN, `${name}.json`);
        if (UPDATE) {
            mkdirSync(GOLDEN, { recursive: true });
            writeFileSync(file, snapshot(view));
            return;
        }
        expect(existsSync(file), `missing golden file ${name}.json (run with UV_UPDATE_GOLDEN=1 and review it)`).toBe(true);
        expect(JSON.parse(snapshot(view))).toEqual(JSON.parse(readFileSync(file, 'utf8')));
    });

    it('has no golden file without a fixture', () => {
        const names = new Set(files.map((f) => `${f}.json`));
        for (const g of readdirSync(GOLDEN)) expect(names.has(g), `orphan golden file ${g}`).toBe(true);
    });
});
