import { describe, expect, it } from 'vitest';
import { parseWebviewMessage } from '../src/messages';

const context = { text: 'hello', kind: 'pdf', location: { page: 2, from: 1, to: 6 } };
const ask = (over: Record<string, unknown> = {}): unknown => ({ type: 'askAi', action: 'explain', targetId: 'claude-code', context, ...over });
const parse = (raw: unknown) => parseWebviewMessage(raw, 1024);

describe('aiTargets request', () => {
    it('is accepted with no payload', () => {
        expect(parse({ type: 'aiTargets' })).toEqual({ type: 'aiTargets' });
        expect(parse({ type: 'aiTargets', junk: 1 })).toEqual({ type: 'aiTargets' });
    });
});

describe('askAi', () => {
    it('accepts every action with a clean context', () => {
        for (const action of ['explain', 'improve', 'summarize', 'translate']) {
            expect(parse(ask({ action }))).toMatchObject({ type: 'askAi', action, targetId: 'claude-code', context });
        }
        expect(parse(ask({ action: 'translate', prompt: 'Bengali' }))).toMatchObject({ prompt: 'Bengali' });
        expect(parse(ask({ action: 'ask', prompt: 'What is this?' }))).toMatchObject({ action: 'ask', prompt: 'What is this?' });
    });
    it('copies only the known fields', () => {
        const parsed = parse(ask({ evil: 'x', context: { ...context, extra: 1 } })) as unknown as { evil?: string; context: Record<string, unknown> };
        expect(parsed.evil).toBeUndefined();
        expect(parsed.context.extra).toBeUndefined();
    });
    it.each([
        ['unknown action', { action: 'delete' }],
        ['action not a string', { action: 5 }],
        ['ask without a question', { action: 'ask' }],
        ['ask with a blank question', { action: 'ask', prompt: '   ' }],
        ['prompt too long', { action: 'ask', prompt: 'x'.repeat(2001) }],
        ['prompt not a string', { prompt: 7 }],
        ['target id with spaces', { targetId: 'claude code' }],
        ['target id with upper case', { targetId: 'Claude' }],
        ['target id too long', { targetId: 'a'.repeat(65) }],
        ['no target', { targetId: undefined }],
        ['no context', { context: undefined }],
        ['context text too long', { context: { ...context, text: 'x'.repeat(200001) } }],
        ['context kind unknown', { context: { ...context, kind: 'shell' } }],
        ['location with nested object', { context: { ...context, location: { a: { b: 1 } } } }],
        ['location with array', { context: { ...context, location: { a: [1] } } }],
        ['location not an object', { context: { ...context, location: 'page 2' } }],
    ])('rejects %s', (_name, over) => {
        expect(parse(ask(over))).toBeNull();
    });
});
