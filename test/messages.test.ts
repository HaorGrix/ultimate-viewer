import { describe, it, expect } from 'vitest';
import { parseWebviewMessage } from '../src/messages';

describe('parseWebviewMessage', () => {
    it('accepts simple messages', () => {
        expect(parseWebviewMessage({ type: 'ready' }, 10)).toEqual({ type: 'ready' });
        expect(parseWebviewMessage({ type: 'saveRequested' }, 10)).toEqual({ type: 'saveRequested' });
    });
    it('accepts render reports', () => {
        expect(parseWebviewMessage({ type: 'rendered' }, 10)).toEqual({ type: 'rendered' });
        expect(parseWebviewMessage({ type: 'renderFailed', message: 'boom' }, 10)).toEqual({ type: 'renderFailed', message: 'boom' });
        expect(parseWebviewMessage({ type: 'renderFailed' }, 10)).toBeNull();
    });
    it('rejects junk', () => {
        for (const bad of [null, 'x', 5, {}, { type: 'nope' }, { type: 7 }]) {
            expect(parseWebviewMessage(bad, 10)).toBeNull();
        }
    });
    it('accepts ArrayBuffer and typed-array save payloads', () => {
        const fromBuffer = parseWebviewMessage({ type: 'save', data: new Uint8Array([1, 2, 3]).buffer }, 10);
        expect(fromBuffer?.type === 'save' && Array.from(fromBuffer.data)).toEqual([1, 2, 3]);
        const fromView = parseWebviewMessage({ type: 'save', data: new Uint8Array([4]) }, 10);
        expect(fromView?.type === 'save' && Array.from(fromView.data)).toEqual([4]);
    });
    it('rejects plain arrays, strings and oversize payloads', () => {
        expect(parseWebviewMessage({ type: 'save', data: [1, 2] }, 10)).toBeNull();
        expect(parseWebviewMessage({ type: 'save', data: 'abc' }, 10)).toBeNull();
        expect(parseWebviewMessage({ type: 'save', data: new Uint8Array(11) }, 10)).toBeNull();
    });
    it('truncates long error text and requires a string', () => {
        const long = parseWebviewMessage({ type: 'error', message: 'x'.repeat(2000) }, 10);
        expect(long?.type === 'error' && long.message.length).toBe(500);
        expect(parseWebviewMessage({ type: 'error', message: 5 }, 10)).toBeNull();
    });
});
