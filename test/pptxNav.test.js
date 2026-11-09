import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Nav = require('../src/webview/pptxNav.js');

describe('slide navigation maths', () => {
    it('keeps a slide number inside the deck and rejects non-numbers', () => {
        expect(Nav.clampSlide('3', 10)).toBe(3);
        expect(Nav.clampSlide('0', 10)).toBe(1);
        expect(Nav.clampSlide(99, 10)).toBe(10);
        expect(Nav.clampSlide('', 10)).toBeNull();
        expect(Nav.clampSlide('2.5', 10)).toBeNull();
        expect(Nav.clampSlide('x', 10)).toBeNull();
        expect(Nav.clampSlide(1, 0)).toBeNull();
    });

    it('steps zoom through the fixed levels and stops at the ends', () => {
        expect(Nav.stepZoom(1, 1)).toBe(1.25);
        expect(Nav.stepZoom(1, -1)).toBe(0.75);
        expect(Nav.stepZoom(2, 1)).toBe(2);
        expect(Nav.stepZoom(0.5, -1)).toBe(0.5);
        expect(Nav.stepZoom(1.1, 1)).toBe(1.25);
        expect(Nav.stepZoom(1.1, -1)).toBe(1);
    });

    it('maps keys to slides', () => {
        expect(Nav.targetForKey('PageDown', 2, 5)).toBe(3);
        expect(Nav.targetForKey('PageDown', 5, 5)).toBe(5);
        expect(Nav.targetForKey('PageUp', 1, 5)).toBe(1);
        expect(Nav.targetForKey('Home', 4, 5)).toBe(1);
        expect(Nav.targetForKey('End', 1, 5)).toBe(5);
        expect(Nav.targetForKey('a', 1, 5)).toBeNull();
    });
});
