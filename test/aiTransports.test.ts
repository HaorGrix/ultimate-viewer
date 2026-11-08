import { describe, expect, it } from 'vitest';
import { deliver, type AskRequest, type StagedDocument, type TransportEnv } from '../src/ai/transports';
import { loadBuiltInTargets, type AiTarget } from '../src/ai/targets';

const { targets } = loadBuiltInTargets();
const target = (id: string): AiTarget => targets.find((t) => t.id === id)!;

interface Log {
    executed: { command: string; args: unknown[] }[];
    copied: string[];
    staged: string[];
    closed: number;
    order: string[];
}

function fakeEnv(commands: string[], options: { failOn?: string[]; stageFails?: boolean; copyFails?: boolean } = {}): { env: TransportEnv; log: Log } {
    const log: Log = { executed: [], copied: [], staged: [], closed: 0, order: [] };
    const env: TransportEnv = {
        commands: new Set(commands),
        async execute(command, args) {
            log.order.push(`execute ${command}`);
            log.executed.push({ command, args });
            if (options.failOn?.includes(command)) throw new Error('boom');
            return undefined;
        },
        async stage(text): Promise<StagedDocument> {
            if (options.stageFails) throw new Error('cannot open');
            log.order.push('stage');
            log.staged.push(text);
            return { close: async () => { log.closed += 1; log.order.push('close'); } };
        },
        async copy(text) {
            if (options.copyFails) throw new Error('no clipboard');
            log.copied.push(text);
        },
        t: (message, ...args) => message.replace(/\{(\d+)\}/g, (_w, i: string) => String(args[Number(i)])),
    };
    return { env, log };
}

const request = (action: AskRequest['action'] = 'explain'): AskRequest => ({
    action,
    prompt: 'FULL PROMPT',
    values: { prompt: 'FULL PROMPT', text: 'EXCERPT', path: '/w/a.pdf', relativePath: 'a.pdf', location: 'page 1', task: 'TASK' },
    stagingName: 'a.pdf',
});

describe('direct command transport', () => {
    it('runs the command with the expanded arguments and stops', async () => {
        const { env, log } = fakeEnv(['claude-vscode.primaryEditor.open', 'claude-vscode.insertAtMention']);
        const result = await deliver(target('claude-code'), request(), env);
        expect(result).toMatchObject({ ok: true, transport: 'command' });
        expect(log.executed).toEqual([{ command: 'claude-vscode.primaryEditor.open', args: [undefined, 'FULL PROMPT'] }]);
        expect(log.copied).toEqual([]);
        expect(log.staged).toEqual([]);
        expect(result.message).toMatch(/^Opened Claude Code with your prompt/);
    });
    it('Copilot gets a partial query object', async () => {
        const { env, log } = fakeEnv(['workbench.action.chat.open']);
        await deliver(target('copilot-chat'), request(), env);
        expect(log.executed[0].args).toEqual([{ query: 'FULL PROMPT', isPartialQuery: true }]);
    });
});

describe('fallback between transports', () => {
    it('skips a command that does not exist and uses staging', async () => {
        const { env, log } = fakeEnv(['claude-vscode.insertAtMention']);
        const result = await deliver(target('claude-code'), request(), env);
        expect(result).toMatchObject({ ok: true, transport: 'staging' });
        expect(result.attempts.map((a) => `${a.transport}:${a.outcome}`)).toEqual(['command:skipped', 'staging:done']);
        expect(log.order).toEqual(['stage', 'execute claude-vscode.insertAtMention', 'close']);
        expect(log.staged).toEqual(['EXCERPT']);
    });
    it('falls through a command that throws', async () => {
        const { env, log } = fakeEnv(['claude-vscode.primaryEditor.open', 'claude-vscode.insertAtMention'], { failOn: ['claude-vscode.primaryEditor.open'] });
        const result = await deliver(target('claude-code'), request(), env);
        expect(result.transport).toBe('staging');
        expect(result.attempts[0]).toMatchObject({ transport: 'command', outcome: 'failed' });
        expect(result.attempts[0].detail).toMatch(/"claude-vscode.primaryEditor.open" failed: boom/);
        expect(log.executed.map((e) => e.command)).toEqual(['claude-vscode.primaryEditor.open', 'claude-vscode.insertAtMention']);
    });
    it('ends on the clipboard with the reasons when nothing else works', async () => {
        const { env, log } = fakeEnv([]);
        const result = await deliver(target('claude-code'), request(), env);
        expect(result).toMatchObject({ ok: true, transport: 'clipboard' });
        expect(log.copied).toEqual(['FULL PROMPT']);
        expect(result.message).toMatch(/Could not reach Claude Code\..*does not exist.*copied to the clipboard instead/);
    });
    it('adds the clipboard to a target that lists none', async () => {
        const custom: AiTarget = { ...target('copy'), id: 'x', label: 'X', transport: [{ kind: 'command', command: 'x.cmd' }] };
        const { env, log } = fakeEnv([]);
        const result = await deliver(custom, request(), env);
        expect(result.transport).toBe('clipboard');
        expect(log.copied).toEqual(['FULL PROMPT']);
    });
    it('reports a failure only when the clipboard fails too, and never throws', async () => {
        const { env } = fakeEnv([], { copyFails: true });
        const result = await deliver(target('claude-code'), request(), env);
        expect(result).toMatchObject({ ok: false, transport: null });
        expect(result.message).toMatch(/Could not deliver the prompt to Claude Code/);
    });
});

describe('staging transport', () => {
    const kilo = ['kilo-code.new.addToContext', 'kilo-code.new.explainCode', 'kilo-code.new.improveCode'];
    it.each([
        ['explain', 'kilo-code.new.explainCode'],
        ['improve', 'kilo-code.new.improveCode'],
        ['summarize', 'kilo-code.new.addToContext'],
        ['translate', 'kilo-code.new.addToContext'],
        ['ask', 'kilo-code.new.addToContext'],
    ] as const)('%s runs %s on the staged excerpt', async (action, command) => {
        const { env, log } = fakeEnv(kilo);
        const result = await deliver(target('kilo-code'), request(action), env);
        expect(result.transport).toBe('staging');
        expect(log.executed).toEqual([{ command, args: [] }]);
        expect(log.staged).toEqual(['EXCERPT']);
        expect(result.message).toContain('Type your task there, for example: TASK');
    });
    it('closes the staged document even when the command throws', async () => {
        const { env, log } = fakeEnv(kilo, { failOn: ['kilo-code.new.explainCode'] });
        const result = await deliver(target('kilo-code'), request('explain'), env);
        expect(log.closed).toBe(1);
        expect(result.transport).toBe('clipboard');
        expect(result.attempts[0]).toMatchObject({ transport: 'staging', outcome: 'failed' });
    });
    it('falls through when the document cannot be opened', async () => {
        const { env, log } = fakeEnv(kilo, { stageFails: true });
        const result = await deliver(target('kilo-code'), request(), env);
        expect(result.transport).toBe('clipboard');
        expect(log.executed).toEqual([]);
    });
});

describe('clipboard targets', () => {
    it('Gemini CLI copies and says where to paste', async () => {
        const { env, log } = fakeEnv([]);
        const result = await deliver(target('gemini-cli'), request(), env);
        expect(result).toMatchObject({ ok: true, transport: 'clipboard', message: 'The prompt was copied to the clipboard. Paste it into Gemini CLI companion.' });
        expect(log.copied).toEqual(['FULL PROMPT']);
    });
    it('Copy as prompt does not name a target', async () => {
        const { env } = fakeEnv([]);
        expect((await deliver(target('copy'), request(), env)).message).toBe('The prompt was copied to the clipboard.');
    });
    it('puts only metadata, never the text, in the attempt details', async () => {
        const { env } = fakeEnv([], { failOn: [] });
        const result = await deliver(target('claude-code'), request(), env);
        expect(JSON.stringify(result.attempts)).not.toContain('EXCERPT');
    });
});
