import { describe, expect, it } from 'vitest';
// @ts-expect-error plain module shared with the browser runner
import { judge } from './e2e/conformanceJudge.mjs';

const base = { finished: true, consoleErrors: [], external: [], navigations: [], crashed: false, dialog: false, axe: [] };
const job = (fixture: string, viewer = 'preview') => ({ ext: 'x', fixture, viewer });
const ok = { onFallback: false, textLength: 40, media: false, spinner: false, panes: ['md'], reason: '', pwned: false };

describe('conformance judge', () => {
    it('passes a clean valid file', () => {
        expect(judge(job('valid'), { ...base, state: ok })).toEqual([]);
    });
    it('fails a valid file that falls back to the preview page', () => {
        expect(judge(job('valid'), { ...base, state: { ...ok, onFallback: true, reason: 'This file could not be opened.' } })[0]).toMatch(/preview page/);
    });
    it('fails a blank page and a spinner', () => {
        expect(judge(job('corrupt'), { ...base, state: { ...ok, textLength: 0 } })).toContain('blank page');
        expect(judge(job('corrupt'), { ...base, state: { ...ok, spinner: true } })).toContain('a spinner is still showing');
    });
    it('accepts a plain reason and rejects a stack trace, undefined and raw codes', () => {
        const fb = (reason: string) => judge(job('corrupt'), { ...base, state: { ...ok, onFallback: true, textLength: 0, reason } });
        expect(fb('The contents are not in the PDF document format. The file may be damaged or have the wrong extension.')).toEqual([]);
        expect(fb('This file could not be opened as Unknown file: x.')).toHaveLength(1);
        expect(fb('TypeError: x is undefined at foo (viewer.js:12)')).toHaveLength(1);
        expect(fb('Failed with ERR_INVALID_ARG and code 0x80070005.')).toHaveLength(1);
    });
    it('fails a hostile file that ran a script, made a request or navigated', () => {
        const bad = judge(job('hostile'), { ...base, dialog: true, external: ['http://evil.example/x'], navigations: ['http://evil.example/'], state: { ...ok, pwned: true } });
        expect(bad).toHaveLength(3);
    });
    it('fails a file that never finishes', () => {
        expect(judge(job('truncated'), { ...base, finished: false, state: ok })[0]).toMatch(/never finished/);
    });
});
