import { describe, it, expect } from 'vitest';
import { parseBengaliFont } from '../src/bengaliFont';

describe('parseBengaliFont', () => {
    it('keeps the two valid choices', () => {
        expect(parseBengaliFont('editor')).toBe('editor');
        expect(parseBengaliFont('notoSerif')).toBe('notoSerif');
    });
    it('falls back to the bundled font for anything else', () => {
        expect(parseBengaliFont('serif')).toBe('notoSerif');
        expect(parseBengaliFont(undefined)).toBe('notoSerif');
        expect(parseBengaliFont(3)).toBe('notoSerif');
    });
});
