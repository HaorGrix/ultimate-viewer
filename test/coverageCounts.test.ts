import { describe, it, expect } from 'vitest';
// @ts-expect-error plain ES module without types
import { computeCounts } from '../scripts/coverage-counts.mjs';

interface Counts {
    viewers: { perEditor: Record<string, number>; total: number; extensions: Set<string> };
    converters: { registry: unknown[]; registryDistinctPairs: number; allDistinctPairs: number };
    editors: { rows: { patterns: string[] }[]; familyCount: number; distinctExtensions: number };
}

describe('coverage counts', () => {
    const counts: Counts = computeCounts();
    it('counts viewers: the total is the sum of the three custom editors', () => {
        const { perEditor, total, extensions } = counts.viewers;
        expect(Object.keys(perEditor).sort()).toEqual(['ultimateViewer.any', 'ultimateViewer.html', 'ultimateViewer.preview', 'ultimateViewer.text']);
        expect(total).toBeGreaterThan(0);
        expect(total).toBe(perEditor['ultimateViewer.preview'] + perEditor['ultimateViewer.text'] + perEditor['ultimateViewer.html'] + perEditor['ultimateViewer.any']);
        expect(extensions.size).toBeGreaterThan(0);
    });
    it('counts converter groups and distinct pairs', () => {
        expect(counts.converters.registry.length).toBeGreaterThan(0);
        expect(counts.converters.registryDistinctPairs).toBeGreaterThan(0);
        expect(counts.converters.allDistinctPairs).toBeGreaterThanOrEqual(counts.converters.registryDistinctPairs);
    });
    it('counts editor families, each with patterns', () => {
        expect(counts.editors.familyCount).toBeGreaterThan(0);
        expect(counts.editors.distinctExtensions).toBeGreaterThan(0);
        for (const row of counts.editors.rows) expect(row.patterns.length).toBeGreaterThan(0);
    });
});
