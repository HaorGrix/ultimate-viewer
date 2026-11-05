import { describe, it, expect } from 'vitest';
import { isOlderThan } from '../src/version';

describe('isOlderThan', () => {
    it('compares numerically, not as strings', () => {
        expect(isOlderThan('1.9.0', '1.85.0')).toBe(true);
        expect(isOlderThan('1.100.0', '1.85.0')).toBe(false);
        expect(isOlderThan('1.85.0', '1.85.0')).toBe(false);
        expect(isOlderThan('1.84.2', '1.85.0')).toBe(true);
        expect(isOlderThan('1.145.0-insider', '1.85.0')).toBe(false);
        expect(isOlderThan('2.0.0', '1.85.0')).toBe(false);
    });
});
