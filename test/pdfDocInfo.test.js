import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const info = require('../src/webview/pdfDocInfo.js');
const t = (key) => key;

describe('cleanText', () => {
    it('removes control and direction characters and caps the length', () => {
        expect(info.cleanText('a\u0000b‮c\nd')).toBe('a b c d');
        expect(info.cleanText(undefined)).toBe('');
        expect(info.cleanText('x'.repeat(600))).toHaveLength(503);
    });
});

describe('parsePdfDate', () => {
    it('reads full dates with a zone offset, UTC and no zone', () => {
        expect(info.parsePdfDate("D:20240102030405+05'30'")).toBe('2024-01-01T21:34:05.000Z');
        expect(info.parsePdfDate('D:20240102030405Z')).toBe('2024-01-02T03:04:05.000Z');
        expect(info.parsePdfDate('D:20240102')).toBe('2024-01-02T00:00:00.000Z');
        expect(info.parsePdfDate('D:2024')).toBe('2024-01-01T00:00:00.000Z');
    });
    it('rejects what is not a date', () => {
        for (const bad of ['', 'yesterday', 'D:2024133', 'D:20241301', 'D:20240132', null]) expect(info.parsePdfDate(bad), String(bad)).toBeNull();
    });
});

describe('describePageSize', () => {
    it('names common paper and the orientation', () => {
        expect(info.describePageSize(595.28, 841.89)).toEqual({ width: 210, height: 297, paper: 'A4', orientation: 'portrait' });
        expect(info.describePageSize(792, 612)).toMatchObject({ paper: 'Letter', orientation: 'landscape' });
        expect(info.describePageSize(300, 300)).toMatchObject({ paper: null, orientation: 'square' });
    });
    it('returns null for an unusable size', () => {
        expect(info.describePageSize(0, 100)).toBeNull();
        expect(info.describePageSize(NaN, 100)).toBeNull();
    });
});

describe('formatBytes', () => {
    it('uses B, KB and MB', () => {
        expect(info.formatBytes(10)).toBe('10 B');
        expect(info.formatBytes(2048)).toBe('2.0 KB');
        expect(info.formatBytes(5 * 1048576)).toBe('5.0 MB');
        expect(info.formatBytes(-1)).toBe('');
    });
});

describe('buildRows', () => {
    it('lists what the file says, the page count, size and features, and skips empty fields', () => {
        const rows = info.buildRows({ info: { Title: 'Report', Author: '', Producer: 'Acme\u0000PDF', PDFFormatVersion: '1.7', IsAcroFormPresent: true, IsSignaturesPresent: true } }, { pageCount: 3, page: { width: 595.28, height: 841.89 }, size: 4096, t });
        const byLabel = Object.fromEntries(rows.map((r) => [r.label, r.value]));
        expect(byLabel.Title).toBe('Report');
        expect(byLabel.Author).toBeUndefined();
        expect(byLabel['PDF producer']).toBe('Acme PDF');
        expect(byLabel.Pages).toBe('3');
        expect(byLabel['Page size']).toBe('210 x 297 mm (A4, portrait)');
        expect(byLabel['File size']).toBe('4.0 KB');
        expect(byLabel.Features).toBe('has form fields, has digital signatures');
    });
    it('shows an unreadable date as the file wrote it, cleaned', () => {
        const rows = info.buildRows({ info: { CreationDate: 'last tuesday' } }, { pageCount: 1, t });
        expect(rows.find((r) => r.label === 'Created').value).toBe('last tuesday');
    });
    it('copes with a file that has no information at all', () => {
        expect(info.buildRows(null, { pageCount: 1, size: null, t })).toEqual([{ label: 'Pages', value: '1' }]);
    });
});
