import { describe, it, expect } from 'vitest';
import { parseHiddenAutoScan } from '../src/hiddenContent';

describe('parseHiddenAutoScan', () => {
    it('accepts the three modes and falls back to badge for anything else', () => {
        expect(parseHiddenAutoScan('off')).toBe('off');
        expect(parseHiddenAutoScan('banner')).toBe('banner');
        expect(parseHiddenAutoScan('badge')).toBe('badge');
        for (const value of [undefined, null, '', 'ON', 'always', 7, {}]) expect(parseHiddenAutoScan(value)).toBe('badge');
    });
});
