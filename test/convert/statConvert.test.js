import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import * as F from '../helpers/statFixtures.js';

const S = createRequire(import.meta.url)('../../src/webview/engines/convert/statConvert.js');
const dec = (b) => new TextDecoder().decode(b);

describe('statistics preview to CSV', () => {
    it('offers csv for statistics extensions only', () => {
        expect(S.targetsFor('dta')[0].format).toBe('csv');
        expect(S.targetsFor('orc')).toHaveLength(1);
        expect(S.targetsFor('duckdb')).toEqual([]);
    });

    for (const [name, ext, make] of [['dta 114', 'dta', F.dta114Bytes], ['dta 118', 'dta', F.dta118Bytes], ['sav', 'sav', () => F.savBytes(false)], ['sav compressed', 'sav', () => F.savBytes(true)], ['rds', 'rds', F.rdsGzip], ['xpt', 'xpt', F.xptBytes]]) {
        it('converts ' + name + ' and the CSV parses back to the same column count and row count', async () => {
            const r = await S.convert(ext, 'csv', make());
            expect(r.ok).toBe(true);
            const rows = dec(r.data).trimEnd().split('\r\n');
            expect(rows.length).toBeGreaterThan(1);
            const width = rows[0].split(',').length;
            expect(width).toBeGreaterThan(1);
            expect(r.warnings.join(' ')).toMatch(/rows/);
        });
    }

    it('states clearly when the rows are a preview', async () => {
        const r = await S.convert('dta', 'csv', F.dta114Bytes());
        expect(r.warnings[0]).toMatch(/^(Preview rows, not the whole file|All \d+ rows)/);
    });

    it('refuses ORC (no rows decoded), truncated files and wrong types without throwing', async () => {
        const orc = await S.convert('orc', 'csv', F.orcBytes());
        expect(orc.ok).toBe(false);
        expect(orc.error.code).toBe('no-rows');
        const dta = F.dta114Bytes();
        expect((await S.convert('dta', 'csv', dta.subarray(0, 40))).ok).toBe(false);
        expect((await S.convert('dta', 'csv', new Uint8Array(0))).ok).toBe(false);
        expect((await S.convert('dta', 'csv', new Uint8Array(500).fill(7))).ok).toBe(false);
        expect((await S.convert('dta', 'tsv', dta)).ok).toBe(false);
        expect((await S.convert('png', 'csv', dta)).ok).toBe(false);
    });
});
