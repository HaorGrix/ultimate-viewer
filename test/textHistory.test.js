import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createTextHistory } = require('../src/webview/textHistory.js');

describe('text history', () => {
    it('undoes and redoes through the recorded states', () => {
        const h = createTextHistory();
        h.seed('a');
        h.push('ab');
        h.push('abc');
        expect(h.undo()).toBe('ab');
        expect(h.undo()).toBe('a');
        expect(h.undo()).toBeNull();
        expect(h.redo()).toBe('ab');
        expect(h.redo()).toBe('abc');
        expect(h.redo()).toBeNull();
    });
    it('ignores a repeat of the top state and clears redo on a new edit', () => {
        const h = createTextHistory();
        h.seed('a');
        h.push('a');
        expect(h.undo()).toBeNull();
        h.push('b');
        h.undo();
        h.push('c');
        expect(h.redo()).toBeNull();
    });
    it('seeds only an empty history and resets', () => {
        const h = createTextHistory();
        expect(h.isEmpty()).toBe(true);
        h.seed('a');
        h.seed('zzz');
        h.push('b');
        expect(h.undo()).toBe('a');
        h.reset();
        expect(h.isEmpty()).toBe(true);
    });
    it('keeps at most the limit', () => {
        const h = createTextHistory(3);
        h.seed('0');
        for (let i = 1; i <= 5; i++) h.push(String(i));
        expect([h.undo(), h.undo(), h.undo()]).toEqual(['4', '3', null]);
    });
});
