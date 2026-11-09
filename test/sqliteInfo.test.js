import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Info = require('../src/webview/sqliteInfo.js');
const Core = require('../src/webview/sqliteCore.js');

describe('SQLite info', () => {
    it('reads only pragmas the SQL tab allows', () => {
        for (const name of Info.INFO_PRAGMAS) expect(Core.classifyStatement('PRAGMA ' + name).ok, name).toBe(true);
        expect(Core.classifyStatement('PRAGMA integrity_check').ok).toBe(true);
    });

    it('builds the table rows, including total size and the unused page size', () => {
        const rows = Info.infoRows({ page_size: 4096, page_count: 10, freelist_count: 2, encoding: 'UTF-8', user_version: 3, application_id: 0, schema_version: 5, journal_mode: 'delete' }, (n) => `${n} B`);
        const by = Object.fromEntries(rows.map((r) => [r.key, r.value]));
        expect(by.page_size).toBe('4096 bytes');
        expect(by.size).toBe('40960 B');
        expect(by.freelist_count).toBe('2 (8192 B)');
        expect(by.application_id).toBe('0');
    });

    it('leaves values empty instead of guessing when a pragma gave no answer', () => {
        const by = Object.fromEntries(Info.infoRows({}, (n) => `${n} B`).map((r) => [r.key, r.value]));
        expect(by.page_size).toBe('');
        expect(by.size).toBe('');
        expect(by.application_id).toBe('');
    });

    it('names the GeoPackage application id and shows others in hex', () => {
        expect(Info.describeApplicationId(0x47504b47)).toContain('GeoPackage (GPKG)');
        expect(Info.describeApplicationId(255)).toBe('255 (0xFF)');
    });

    it('summarises an integrity check', () => {
        expect(Info.integritySummary({ rows: [['ok']] })).toEqual({ ok: true, problems: [], more: false });
        const bad = Info.integritySummary({ rows: Array.from({ length: 25 }, (_, i) => ['problem ' + i]) });
        expect(bad.ok).toBe(false);
        expect(bad.problems).toHaveLength(Info.MAX_PROBLEMS);
        expect(bad.more).toBe(true);
    });

    it('formats only JSON objects and arrays', () => {
        expect(Info.prettyJson('{"a":1}')).toBe('{\n  "a": 1\n}');
        expect(Info.prettyJson(' [1,2] ')).toBe('[\n  1,\n  2\n]');
        expect(Info.prettyJson('123')).toBeNull();
        expect(Info.prettyJson('"text"')).toBeNull();
        expect(Info.prettyJson('{broken')).toBeNull();
        expect(Info.prettyJson('x'.repeat(Info.MAX_JSON_CHARS + 1))).toBeNull();
    });
});
