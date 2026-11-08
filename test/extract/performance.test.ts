import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { describe as describeDoc, extract } from '../../src/extract';
import { measure, ok } from './helpers';

const require = createRequire(__filename);
const XLSX = require(join(__dirname, '..', '..', 'src', 'webview', 'libs', 'xlsx.full.min.js')) as {
    utils: { book_new(): object; aoa_to_sheet(a: unknown[][]): object; book_append_sheet(wb: object, ws: object, n: string): void };
    write(wb: object, o: { type: string; bookType: string }): Uint8Array;
};

/** A valid PDF with `pages` pages of ~40 lines of Helvetica text each. */
export function makePdf(pages: number): Uint8Array {
    const objects: string[] = [];
    const kids = Array.from({ length: pages }, (_v, i) => `${4 + i * 2} 0 R`).join(' ');
    objects.push('<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Kids[${kids}]/Count ${pages}>>`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>');
    for (let p = 0; p < pages; p++) {
        let stream = 'BT /F1 11 Tf 14 TL 40 760 Td\n';
        for (let l = 0; l < 40; l++) stream += `(Page ${p + 1} line ${l + 1}: the quick brown fox jumps over the lazy dog) Tj T*\n`;
        stream += 'ET';
        objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 3 0 R>>>>/Contents ${5 + p * 2} 0 R>>`, `<</Length ${stream.length}>>\nstream\n${stream}\nendstream`);
    }
    let out = '%PDF-1.4\n';
    const offsets: number[] = [];
    objects.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = out.length;
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
    out += `trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
    return new TextEncoder().encode(out);
}

const results: Record<string, { ms: number; peakGrowthMiB: number }> = {};

describe('performance and memory', () => {
    it('reads a 6 MB CSV within the time and memory budget', async () => {
        const row = '2026-11-08,customer-00000,Some product name,12345.67,north,"a note, with a comma"\n';
        const csv = 'date,customer,product,amount,region,note\n' + row.repeat(Math.ceil((6 * 1024 * 1024) / row.length));
        const bytes = new TextEncoder().encode(csv);
        expect(bytes.length).toBeGreaterThan(6 * 1024 * 1024);
        const { result, ms, growthMiB } = await measure(() => extract(bytes, { name: 'six.csv' }));
        const r = ok(result);
        results['csv 6 MB, first 400,000 characters'] = { ms, peakGrowthMiB: growthMiB };
        expect(r.truncated).toBe(true);
        expect(r.text.length).toBeLessThanOrEqual(400_000);
        expect(ms).toBeLessThan(8000);
        expect(growthMiB).toBeLessThan(600);
        const d = await measure(() => describeDoc(bytes, { name: 'six.csv' }));
        results['csv 6 MB, describe (counts every row)'] = { ms: d.ms, peakGrowthMiB: d.growthMiB };
        expect(d.result.ok && d.result.structure.sheets?.[0].rows).toBeGreaterThan(60_000);
        expect(d.ms).toBeLessThan(8000);
    }, 60_000);

    it('reads a 100-page PDF page by page', async () => {
        const bytes = makePdf(100);
        const { result, ms, growthMiB } = await measure(() => extract(bytes, { name: 'hundred.pdf' }));
        const r = ok(result);
        results['pdf 100 pages (all text)'] = { ms, peakGrowthMiB: growthMiB };
        expect(r.structure.pages).toBe(100);
        expect(r.text).toContain('--- page 100 of 100 ---');
        expect(r.text).toContain('Page 100 line 40: the quick brown fox');
        expect(ms).toBeLessThan(30_000);
        expect(growthMiB).toBeLessThan(600);
        const part = await measure(() => extract(bytes, { name: 'hundred.pdf', selector: { pages: [50, 51] } }));
        results['pdf 100 pages (pages 50-51 only)'] = { ms: part.ms, peakGrowthMiB: part.growthMiB };
        expect(ok(part.result).text).toContain('--- page 51 of 100 ---');
        expect(ok(part.result).text).not.toContain('page 52');
    }, 90_000);

    it('reads a 20,000-row workbook', async () => {
        const rows: unknown[][] = [['id', 'name', 'amount', 'date']];
        for (let i = 1; i <= 20_000; i++) rows.push([i, `customer ${i}`, i * 1.5, '2026-11-08']);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Data');
        const bytes = new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
        const { result, ms, growthMiB } = await measure(() => extract(bytes, { name: 'rows.xlsx' }));
        const r = ok(result);
        results['xlsx 20,000 rows (first 400,000 characters)'] = { ms, peakGrowthMiB: growthMiB };
        expect(r.structure.sheets?.[0]).toMatchObject({ name: 'Data', rows: 20_001, columns: 4 });
        expect(ms).toBeLessThan(20_000);
        expect(growthMiB).toBeLessThan(600);
        const all = await measure(() => extract(bytes, { name: 'rows.xlsx', limits: { maxCharacters: 5_000_000 } }));
        results['xlsx 20,000 rows (all rows)'] = { ms: all.ms, peakGrowthMiB: all.growthMiB };
        expect(ok(all.result).text).toContain('| 20000 | customer 20000 | 30000 |');
        expect(ok(all.result).truncated).toBe(false);
        expect(all.ms).toBeLessThan(20_000);
    }, 90_000);

    it('prints the measurements', () => {
        for (const [name, v] of Object.entries(results)) console.log(`PERF ${name}: ${Math.round(v.ms)} ms, peak RSS growth ${Math.round(v.peakGrowthMiB)} MiB`);
        expect(Object.keys(results).length).toBeGreaterThan(0);
    });
});
