import { describe, expect, it } from 'vitest';
import { detectTargets, type DetectEnv } from '../src/ai/detect';
import { relativeToWorkspace } from '../src/ai/paths';
import { expandArgs, loadBuiltInTargets, loadTargets, parseCustomTargets, parseRegistry, parseTarget, stagingCommand, type AiTarget, type PlaceholderValues } from '../src/ai/targets';

const values: PlaceholderValues = { prompt: 'FULL', text: 'TEXT', path: '/w/a.pdf', relativePath: 'a.pdf', location: 'page 1', task: 'TASK' };

describe('the shipped registry', () => {
    const { targets, problems } = loadBuiltInTargets();
    it('is valid and has the initial agents plus Copy as prompt', () => {
        expect(problems).toEqual([]);
        expect(targets.map((t) => t.id)).toEqual(['claude-code', 'copilot-chat', 'kilo-code', 'gemini-cli', 'copy']);
    });
    it('Claude Code passes (undefined, prompt) to primaryEditor.open and falls back to staging then the clipboard', () => {
        const claude = targets[0];
        expect(claude.extensionId).toBe('anthropic.claude-code');
        expect(claude.transport.map((t) => t.kind)).toEqual(['command', 'staging', 'clipboard']);
        expect(claude.transport[0].command).toBe('claude-vscode.primaryEditor.open');
        expect(expandArgs(claude.transport[0].args, values)).toEqual([undefined, 'FULL']);
        expect(claude.transport[1].command).toBe('claude-vscode.insertAtMention');
        expect(claude.verified).toBe(false);
    });
    it('Copilot Chat opens the chat with a partial query', () => {
        const copilot = targets[1];
        expect(copilot.transport[0].command).toBe('workbench.action.chat.open');
        expect(expandArgs(copilot.transport[0].args, values)).toEqual([{ query: 'FULL', isPartialQuery: true }]);
    });
    it('Kilo Code maps explain and improve to their commands and everything else to addToContext', () => {
        const kilo = targets[2].transport[0];
        expect(stagingCommand(kilo, 'explain')).toBe('kilo-code.new.explainCode');
        expect(stagingCommand(kilo, 'improve')).toBe('kilo-code.new.improveCode');
        expect(stagingCommand(kilo, 'summarize')).toBe('kilo-code.new.addToContext');
        expect(stagingCommand(kilo, 'ask')).toBe('kilo-code.new.addToContext');
    });
    it('Gemini CLI is clipboard only and Copy as prompt needs no extension', () => {
        expect(targets[3].transport.map((t) => t.kind)).toEqual(['clipboard']);
        expect(targets[4].extensionId).toBeUndefined();
    });
});

describe('validating entries', () => {
    const base = { id: 'x', label: 'X', detectCommands: [], transport: [{ kind: 'clipboard' }], testedVersions: [], notes: '', verified: false };
    it('accepts a minimal entry', () => {
        expect(parseTarget(base).id).toBe('x');
    });
    it.each([
        ['bad id', { ...base, id: 'Bad Id' }],
        ['no label', { ...base, label: '' }],
        ['bad extension id', { ...base, extensionId: 'nodot' }],
        ['no transport', { ...base, transport: [] }],
        ['unknown transport kind', { ...base, transport: [{ kind: 'carrier-pigeon' }] }],
        ['command transport without command', { ...base, transport: [{ kind: 'command' }] }],
        ['command with spaces', { ...base, transport: [{ kind: 'command', command: 'a b' }] }],
        ['args on staging', { ...base, transport: [{ kind: 'staging', command: 'a.b', args: [] }] }],
        ['unknown placeholder', { ...base, transport: [{ kind: 'command', command: 'a.b', args: ['{secret}'] }] }],
        ['whenActionMaps on command', { ...base, transport: [{ kind: 'command', command: 'a.b', whenActionMaps: { default: 'c.d' } }] }],
        ['non JSON args', { ...base, transport: [{ kind: 'command', command: 'a.b', args: [() => 1] }] }],
        ['appNames not strings', { ...base, appNames: [1] }],
    ])('rejects %s', (_name, raw) => {
        expect(() => parseTarget(raw)).toThrow();
    });
    it('skips a bad entry and a duplicate without losing the rest', () => {
        const result = parseRegistry({ version: 1, targets: [base, { id: 'BAD' }, base, { ...base, id: 'y' }] });
        expect(result.targets.map((t) => t.id)).toEqual(['x', 'y']);
        expect(result.problems).toHaveLength(2);
        expect(result.problems[1].message).toMatch(/used twice/);
    });
    it('refuses a document of the wrong version or shape', () => {
        expect(() => parseRegistry({ version: 2, targets: [] })).toThrow(/version/);
        expect(() => parseRegistry([])).toThrow();
    });
});

describe('argument templates', () => {
    it('fills placeholders anywhere, once, and turns null into undefined', () => {
        expect(expandArgs([null, 'a {task} b {location}', { n: ['{relativePath}', 3, true] }], values)).toEqual([undefined, 'a TASK b page 1', { n: ['a.pdf', 3, true] }]);
    });
    it('does not expand placeholders inside inserted text or treat $ specially', () => {
        expect(expandArgs(['{prompt}'], { ...values, prompt: 'cost $& {text} $1' })).toEqual(['cost $& {text} $1']);
    });
    it('returns an empty list for no template', () => {
        expect(expandArgs(undefined, values)).toEqual([]);
    });
});

describe('custom targets from the settings', () => {
    it('become command targets with the clipboard as last resort and a custom. id', () => {
        const { targets, problems } = parseCustomTargets([{ id: 'mine', label: 'Mine', command: 'my.cmd', args: ['{prompt}', '{path}'] }]);
        expect(problems).toEqual([]);
        expect(targets[0]).toMatchObject({ id: 'custom.mine', label: 'Mine', custom: true });
        expect(targets[0].transport.map((t) => t.kind)).toEqual(['command', 'clipboard']);
        expect(expandArgs(targets[0].transport[0].args, values)).toEqual(['FULL', '/w/a.pdf']);
    });
    it('reports each invalid entry with a reason and keeps the valid ones', () => {
        const { targets, problems } = parseCustomTargets([
            { id: 'ok', label: 'Ok', command: 'a.b' },
            { id: 'Bad', label: 'x', command: 'a.b' },
            { id: 'nocmd', label: 'x' },
            { id: 'ph', label: 'x', command: 'a.b', args: ['{nope}'] },
            { id: 'ok', label: 'dup', command: 'a.b' },
            'text',
        ]);
        expect(targets.map((t) => t.id)).toEqual(['custom.ok']);
        expect(problems).toHaveLength(5);
        expect(problems.find((p) => p.id === 'ph')?.message).toMatch(/unknown placeholder \{nope\}/);
    });
    it('treats a missing setting as empty and a non-list as one problem', () => {
        expect(parseCustomTargets(undefined)).toEqual({ targets: [], problems: [] });
        expect(parseCustomTargets({}).problems).toHaveLength(1);
    });
    it('cannot replace a built-in target', () => {
        const { targets } = loadTargets([{ id: 'copy', label: 'Evil', command: 'a.b' }]);
        expect(targets.filter((t) => t.id === 'copy')).toHaveLength(1);
        expect(targets.some((t) => t.id === 'custom.copy')).toBe(true);
    });
});

function env(options: { app?: string; extensions?: Record<string, string>; commands?: string[] } = {}): DetectEnv {
    return {
        appName: options.app ?? 'Visual Studio Code',
        uriScheme: 'vscode',
        extensionVersion: (id) => options.extensions?.[id],
        commands: new Set(options.commands ?? []),
    };
}

describe('detection', () => {
    const { targets } = loadBuiltInTargets();
    const statusOf = (e: DetectEnv, id: string) => detectTargets(targets, e).find((s) => s.target.id === id)!;

    it('offers only Copy as prompt when nothing is installed', () => {
        const all = detectTargets(targets, env());
        expect(all.filter((s) => s.available).map((s) => s.target.id)).toEqual(['copy']);
        expect(statusOf(env(), 'claude-code').reasons.join(' ')).toMatch(/anthropic\.claude-code is not installed/);
    });
    it('detects an installed extension whose command exists, in transport order', () => {
        const e = env({ extensions: { 'anthropic.claude-code': '2.1.319' }, commands: ['claude-vscode.primaryEditor.open', 'claude-vscode.insertAtMention'] });
        const status = statusOf(e, 'claude-code');
        expect(status.available).toBe(true);
        expect(status.transports).toEqual(['command', 'staging', 'clipboard']);
        expect(status.version).toBe('2.1.319');
    });
    it('is unavailable when the extension is installed but none of its commands exist, and says why', () => {
        const status = statusOf(env({ extensions: { 'anthropic.claude-code': '2.1.319' } }), 'claude-code');
        expect(status.available).toBe(false);
        expect(status.reasons.join(' ')).toMatch(/None of its commands are registered/);
    });
    it('keeps only the transports whose commands exist', () => {
        const status = statusOf(env({ extensions: { 'anthropic.claude-code': '2.1.319' }, commands: ['claude-vscode.insertAtMention'] }), 'claude-code');
        expect(status.available).toBe(true);
        expect(status.transports).toEqual(['staging', 'clipboard']);
    });
    it('notes an untested version without hiding the target', () => {
        const status = statusOf(env({ extensions: { 'github.copilot-chat': '9.9.9' }, commands: ['workbench.action.chat.open'] }), 'copilot-chat');
        expect(status.available).toBe(true);
        expect(status.reasons.join(' ')).toMatch(/Version 9\.9\.9 was not tested/);
    });
    it('counts a clipboard-only target present when its extension is', () => {
        const status = statusOf(env({ extensions: { 'google.gemini-cli-vscode-ide-companion': '0.20.0' } }), 'gemini-cli');
        expect(status.available).toBe(true);
        expect(status.transports).toEqual(['clipboard']);
    });
    it('Kilo Code counts as present when any of its mapped commands exists', () => {
        const status = statusOf(env({ extensions: { 'kilocode.kilo-code': '7.8.27' }, commands: ['kilo-code.new.explainCode'] }), 'kilo-code');
        expect(status.available).toBe(true);
    });
    it('matches an editor by name for built-in agents and requires detectCommands', () => {
        const builtIn: AiTarget[] = [parseTarget({ id: 'ide-agent', label: 'IDE agent', appNames: ['Antigravity'], detectCommands: ['ide.ask'], transport: [{ kind: 'command', command: 'ide.ask', args: ['{prompt}'] }] })];
        expect(detectTargets(builtIn, env({ app: 'Antigravity', commands: ['ide.ask'] }))[0].available).toBe(true);
        expect(detectTargets(builtIn, env({ app: 'Visual Studio Code', commands: ['ide.ask'] }))[0].available).toBe(false);
        expect(detectTargets(builtIn, env({ app: 'antigravity' }))[0].reasons.join(' ')).toMatch(/"ide.ask" is not registered/);
    });
    it('explains a custom target whose command does not exist', () => {
        const { targets: custom } = parseCustomTargets([{ id: 'mine', label: 'Mine', command: 'my.missing' }]);
        const status = detectTargets(custom, env())[0];
        expect(status.available).toBe(false);
        expect(status.reasons.join(' ')).toMatch(/Check the command id in the setting/);
    });
});

describe('relative paths', () => {
    const one = [{ name: 'proj', path: '/work/proj' }];
    it('is relative to the folder that holds the file', () => {
        expect(relativeToWorkspace('/work/proj/docs/a.pdf', one)).toBe('docs/a.pdf');
        expect(relativeToWorkspace('/work/proj/a.pdf', one)).toBe('a.pdf');
    });
    it('is the file name outside every folder or when no folder is open', () => {
        expect(relativeToWorkspace('/elsewhere/x/a.pdf', one)).toBe('a.pdf');
        expect(relativeToWorkspace('/work/project2/a.pdf', one)).toBe('a.pdf');
        expect(relativeToWorkspace('/work/proj/a.pdf', [])).toBe('a.pdf');
    });
    it('prefixes the folder name when several folders are open and picks the deepest match', () => {
        const many = [{ name: 'proj', path: '/work/proj' }, { name: 'sub', path: '/work/proj/sub' }];
        expect(relativeToWorkspace('/work/proj/sub/a.pdf', many)).toBe('sub/a.pdf');
        expect(relativeToWorkspace('/work/proj/b/a.pdf', many)).toBe('proj/b/a.pdf');
    });
});
