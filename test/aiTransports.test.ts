import { describe, expect, it } from 'vitest';
import { deliver, type AskRequest, type StagedDocument, type TransportEnv } from '../src/ai/transports';
import { loadBuiltInTargets, type AiTarget } from '../src/ai/targets';

const { targets } = loadBuiltInTargets();
const target = (id: string): AiTarget => targets.find((t) => t.id === id)!;

interface Log {
    opened: string[];
    confirmed: string[];
    executed: { command: string; args: unknown[] }[];
    copied: string[];
    staged: string[];
    closed: number;
    order: string[];
}

function fakeEnv(commands: string[], options: { failOn?: string[]; stageFails?: boolean; copyFails?: boolean; allowAutoRun?: boolean; confirm?: boolean; openFails?: boolean; conversation?: 'current' | 'new' } = {}): { env: TransportEnv; log: Log } {
    const log: Log = { opened: [], confirmed: [], executed: [], copied: [], staged: [], closed: 0, order: [] };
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
        async openUri(uri) { log.opened.push(uri); if (options.openFails) throw new Error('no handler'); return true; },
        uriScheme: 'vscode',
        allowAutoRun: options.allowAutoRun ?? false,
        conversation: options.conversation ?? 'new',
        async confirmAutoRun(label) { log.confirmed.push(label); return options.confirm ?? true; },
        t: (message, ...args) => message.replace(/\{(\d+)\}/g, (_w, i: string) => String(args[Number(i)])),
    };
    return { env, log };
}

const request = (action: AskRequest['action'] = 'explain'): AskRequest => ({
    action,
    prompt: 'FULL PROMPT',
    values: { prompt: 'FULL PROMPT', text: 'EXCERPT', path: '/w/a.pdf', relativePath: 'a.pdf', location: 'page 1', task: 'TASK', startLine: '3', endLine: '9' },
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
        expect(log.executed[0].args).toEqual([{ query: 'FULL PROMPT', isPartialQuery: true, mode: 'ask' }]);
    });
});

const claudeNoUri: AiTarget = { ...target('claude-code'), transport: target('claude-code').transport.filter((t) => t.kind !== 'uri') };

describe('fallback between transports', () => {
    it('skips a command that does not exist and uses staging', async () => {
        const { env, log } = fakeEnv(['claude-vscode.insertAtMention']);
        const result = await deliver(claudeNoUri, request(), env);
        expect(result).toMatchObject({ ok: true, transport: 'staging' });
        expect(result.attempts.map((a) => `${a.transport}:${a.outcome}`)).toEqual(['command:skipped', 'staging:done']);
        expect(log.order).toEqual(['stage', 'execute claude-vscode.insertAtMention', 'close']);
        expect(log.staged).toEqual(['EXCERPT']);
    });
    it('falls through a command that throws', async () => {
        const { env, log } = fakeEnv(['claude-vscode.primaryEditor.open', 'claude-vscode.insertAtMention'], { failOn: ['claude-vscode.primaryEditor.open'] });
        const result = await deliver(claudeNoUri, request(), env);
        expect(result.transport).toBe('staging');
        expect(result.attempts[0]).toMatchObject({ transport: 'command', outcome: 'failed' });
        expect(result.attempts[0].detail).toMatch(/"claude-vscode.primaryEditor.open" failed: boom/);
        expect(log.executed.map((e) => e.command)).toEqual(['claude-vscode.primaryEditor.open', 'claude-vscode.insertAtMention']);
    });
    it('ends on the clipboard with the reasons when nothing else works', async () => {
        const { env, log } = fakeEnv([]);
        const result = await deliver(claudeNoUri, request(), env);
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
        const result = await deliver(claudeNoUri, request(), env);
        expect(result).toMatchObject({ ok: false, transport: null });
        expect(result.message).toMatch(/Could not deliver the prompt to Claude Code/);
    });
});

describe('staging transport', () => {
    const kilo = ['kilo-code.new.addToContext', 'kilo-code.new.explainCode', 'kilo-code.new.improveCode'];
    it.each([
        ['explain', 'kilo-code.new.addToContext'],
        ['improve', 'kilo-code.new.addToContext'],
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
    it.each([['explain', 'kilo-code.new.explainCode'], ['improve', 'kilo-code.new.improveCode'], ['summarize', 'kilo-code.new.addToContext']] as const)('with auto-run allowed %s runs %s, after the person confirms', async (action, command) => {
        const { env, log } = fakeEnv(kilo, { allowAutoRun: true });
        const result = await deliver(target('kilo-code'), request(action), env);
        expect(result.transport).toBe('staging');
        expect(log.executed).toEqual([{ command, args: [] }]);
    });
    it('closes the staged document even when the command throws', async () => {
        const { env, log } = fakeEnv(kilo, { failOn: ['kilo-code.new.addToContext'] });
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

describe('uri transport', () => {
    const claude = target('claude-code');
    it('opens the vendor link with the editor scheme and the encoded prompt when the command is missing', async () => {
        const { env, log } = fakeEnv(['claude-vscode.insertAtMention']);
        const result = await deliver(claude, request(), env);
        expect(result.transport).toBe('uri');
        expect(log.opened).toEqual(['vscode://anthropic.claude-code/open?prompt=' + encodeURIComponent('FULL PROMPT')]);
        expect(log.staged).toEqual([]);
    });
    it('falls on to staging when the link cannot be opened', async () => {
        const { env } = fakeEnv(['claude-vscode.insertAtMention'], { openFails: true });
        expect((await deliver(claude, request(), env)).transport).toBe('staging');
    });
    it('skips a link that is too long for the vendor and copies instead', async () => {
        const cursor = target('cursor');
        const long = { ...request(), prompt: 'x'.repeat(11000) };
        const { env, log } = fakeEnv([]);
        const result = await deliver(cursor, long, env);
        expect(result.transport).toBe('clipboard');
        expect(log.opened).toEqual([]);
        expect(result.message).toMatch(/too long for Cursor chat/);
    });
    it('Cursor opens its deep link', async () => {
        const { env, log } = fakeEnv([]);
        expect((await deliver(target('cursor'), request(), env)).transport).toBe('uri');
        expect(log.opened[0]).toBe('cursor://anysphere.cursor-deeplink/prompt?text=' + encodeURIComponent('FULL PROMPT'));
    });
});

describe('routes that start work at once', () => {
    const cline = target('cline');
    it('are never used by default: Cline stages into its input and never opens the task link', async () => {
        const { env, log } = fakeEnv(['cline.addToChat']);
        expect((await deliver(cline, request(), env)).transport).toBe('staging');
        expect(log.opened).toEqual([]);
    });
    it('are refused without the setting even when nothing else works', async () => {
        const { env, log } = fakeEnv([]);
        const result = await deliver(cline, request(), env);
        expect(result.transport).toBe('clipboard');
        expect(log.opened).toEqual([]);
        expect(log.confirmed).toEqual([]);
        expect(result.message).toMatch(/starts Cline working at once, so it is off/);
    });
    it('need the setting and a confirmation', async () => {
        const allowed = fakeEnv([], { allowAutoRun: true, confirm: false });
        const refused = await deliver(cline, request(), allowed.env);
        expect(refused.transport).toBe('clipboard');
        expect(allowed.log.confirmed).toEqual(['Cline']);
        expect(allowed.log.opened).toEqual([]);
        const yes = fakeEnv([], { allowAutoRun: true, confirm: true });
        expect((await deliver(cline, request(), yes.env)).transport).toBe('uri');
        expect(yes.log.opened[0]).toMatch(/^vscode:\/\/saoudrizwan\.claude-dev\/task\?prompt=/);
    });
});

describe('Roo Code and Antigravity direct commands', () => {
    it('Roo gets numbers for the line range and no staging document', async () => {
        const { env, log } = fakeEnv(['roo-cline.addToContext']);
        const result = await deliver(target('roo-code'), request(), env);
        expect(result.transport).toBe('command');
        expect(log.executed).toEqual([{ command: 'roo-cline.addToContext', args: ['/w/a.pdf', 'FULL PROMPT', 3, 9] }]);
        expect(log.staged).toEqual([]);
    });
    it('Antigravity gets a text context item', async () => {
        const { env, log } = fakeEnv(['antigravity.addContext']);
        await deliver(target('antigravity'), request(), env);
        expect(log.executed).toEqual([{ command: 'antigravity.addContext', args: [[{ type: 'text', text: 'FULL PROMPT' }]] }]);
    });
});

describe('continuing the conversation that is already open', () => {
    const FOCUS = 'claude-vscode.focus';
    const ALL = [FOCUS, 'claude-vscode.primaryEditor.open', 'claude-vscode.insertAtMention'];

    it('copies the prompt and brings the open conversation forward, without starting a new one', async () => {
        const { env, log } = fakeEnv(ALL, { conversation: 'current' });
        const result = await deliver(target('claude-code'), request(), env);
        expect(result).toMatchObject({ ok: true, transport: 'focus' });
        expect(log.copied).toEqual(['FULL PROMPT']);
        expect(log.executed).toEqual([{ command: FOCUS, args: [] }]);
        expect(log.order).toEqual(['execute claude-vscode.focus']);
        expect(result.message).toMatch(/open Claude Code conversation/);
        expect(result.message).toMatch(/Cmd\+V/);
    });

    it('never pastes by itself, so a prompt cannot land in a text file', async () => {
        const { env, log } = fakeEnv([...ALL, 'editor.action.clipboardPasteAction'], { conversation: 'current' });
        await deliver(target('claude-code'), request(), env);
        expect(log.executed.map((e) => e.command)).not.toContain('editor.action.clipboardPasteAction');
    });

    it('starts a new conversation each time when the setting says new', async () => {
        const { env, log } = fakeEnv(ALL, { conversation: 'new' });
        const result = await deliver(target('claude-code'), request(), env);
        expect(result).toMatchObject({ ok: true, transport: 'command' });
        expect(log.executed).toEqual([{ command: 'claude-vscode.primaryEditor.open', args: [undefined, 'FULL PROMPT'] }]);
        expect(log.copied).toEqual([]);
    });

    it('falls back to a new conversation when the focus command does not exist', async () => {
        const { env } = fakeEnv(['claude-vscode.primaryEditor.open'], { conversation: 'current' });
        const result = await deliver(target('claude-code'), request(), env);
        expect(result).toMatchObject({ ok: true, transport: 'command' });
        expect(result.attempts[0]).toMatchObject({ transport: 'focus', outcome: 'skipped' });
    });

    it('falls back when the focus command fails, and keeps the prompt on the clipboard if nothing else works', async () => {
        const { env, log } = fakeEnv([FOCUS], { conversation: 'current', failOn: [FOCUS] });
        const result = await deliver(target('claude-code'), request(), env);
        expect(result.attempts[0]).toMatchObject({ transport: 'focus', outcome: 'failed' });
        expect(result.attempts[0].detail).toMatch(/"claude-vscode.focus" failed: boom/);
        expect(log.copied.length).toBeGreaterThan(0);
        expect(result.ok).toBe(true);
    });
});
