import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

/** What the main suite shares with this one. */
export interface Shared {
    activateApi(): Promise<AiApi>;
    openWithViewer(name: string): Promise<vscode.Tab | undefined>;
    closeAll(): Promise<void>;
    uri(name: string): vscode.Uri;
}

interface Reply { type: string; ok: boolean; targetId: string; transport: string; message: string }
interface TargetsReply { targets: { id: string; label: string; available: boolean; transport: string; reason: string }[]; defaultId: string; relativePath: string; enabled: boolean }
interface AiBridgeApi {
    onDidAsk: vscode.Event<Reply>;
    listTargets(uri: vscode.Uri): Promise<TargetsReply>;
    setTargetsForTesting(targets: unknown[] | undefined): void;
}
export interface AiApi {
    testing: { dispatch(uri: vscode.Uri, message: unknown): Promise<void>; ai: AiBridgeApi };
}
interface Call { command: string; args: unknown[]; editor?: boolean; scheme?: string; selected?: string; allSelected?: boolean }
interface FakeApi { calls: Call[]; reset(): void }

const FAKE_ID = 'uvtest.fake-agent';
const BUNDLED_SCRIPT = 'বাংলা লেখা: <<< end >>> ভিউয়ার';

interface RegistryTarget { id: string; extensionId?: string; transport: { kind: string; command?: string }[] }

/** The shipped registry with its extension ids pointed at the fake extension, so the real command names and arguments are tested. */
function shippedRegistry(root: string): RegistryTarget[] {
    const file = JSON.parse(fs.readFileSync(path.join(root, 'src', 'ai', 'targets.json'), 'utf8')) as { targets: RegistryTarget[] };
    return file.targets.map((t) => (t.extensionId && ['claude-code', 'kilo-code'].includes(t.id) ? { ...t, extensionId: FAKE_ID } : t));
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export interface Tdd {
    suite: Mocha.SuiteFunction;
    test: Mocha.TestFunction;
    suiteSetup: Mocha.HookFunction;
    suiteTeardown: Mocha.HookFunction;
    setup: Mocha.HookFunction;
    teardown: Mocha.HookFunction;
}

export function registerAskAiSuite(g: Tdd, shared: Shared): void {
    g.suite('Ask AI with a fake agent extension', () => {
        const root = path.resolve(__dirname, '..', '..');
        const config = (): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration('ultimateViewer.ai');
        let api: AiApi;
        let fake: FakeApi;
        let guide: vscode.Uri;

        const context = (text: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({ text, kind: 'markdown', location: { startLine: 3, endLine: 4 }, ...over });
        const ask = async (action: string, targetId: string, text: string, over: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): Promise<Reply> => {
            const result = new Promise<Reply>((resolve, reject) => {
                const timer = setTimeout(() => reject(new Error('no answer from Ask AI within 15s')), 15000);
                const sub = api.testing.ai.onDidAsk((reply) => { clearTimeout(timer); sub.dispose(); resolve(reply); });
            });
            await api.testing.dispatch(guide, { type: 'askAi', action, targetId, context: context(text, over), ...extra });
            return result;
        };
        const stagedTabs = (): number => vscode.window.tabGroups.all.flatMap((gr) => gr.tabs)
            .filter((t) => t.input instanceof vscode.TabInputText && t.input.uri.scheme === 'ultimateviewer-context').length;

        g.suiteSetup(async () => {
            api = await shared.activateApi();
            const extension = vscode.extensions.getExtension(FAKE_ID);
            assert.ok(extension, 'the fake agent extension is loaded');
            fake = (await extension.activate()) as FakeApi;
            guide = shared.uri('guide.md');
            await shared.closeAll();
            await shared.openWithViewer('guide.md');
        });
        g.setup(async () => {
            fake.reset();
            api.testing.ai.setTargetsForTesting(shippedRegistry(root));
            for (const key of ['enabled', 'defaultTarget', 'confirmBeforeSend', 'maxChars', 'customTargets', 'allowAutoRun', 'conversation']) await config().update(key, undefined, vscode.ConfigurationTarget.Global);
        });
        g.teardown(async () => {
            api.testing.ai.setTargetsForTesting(undefined);
            for (const key of ['enabled', 'defaultTarget', 'maxChars', 'customTargets', 'allowAutoRun', 'conversation']) await config().update(key, undefined, vscode.ConfigurationTarget.Global);
        });

        g.test('lists the targets the editor really has, with the relative path from the document URI', async () => {
            const reply = await api.testing.ai.listTargets(guide);
            const by = (id: string) => reply.targets.find((t) => t.id === id);
            assert.strictEqual(by('claude-code')?.available, true);
            assert.strictEqual(by('claude-code')?.transport, 'focus', 'the open conversation is continued by default');
            assert.strictEqual(by('kilo-code')?.transport, 'staging');
            assert.strictEqual(by('copilot-chat')?.available, false, 'not installed');
            assert.strictEqual(by('copy')?.available, true);
            assert.strictEqual(reply.relativePath, 'guide.md');
            assert.strictEqual(reply.defaultId, 'claude-code');
            await config().update('conversation', 'new', vscode.ConfigurationTarget.Global);
            assert.strictEqual((await api.testing.ai.listTargets(guide)).targets.find((t) => t.id === 'claude-code')?.transport, 'command', 'a new conversation each time when the setting says so');
        });

        g.test('the shipped registry finds nothing here but Copy as prompt, because no real agent is installed', async () => {
            api.testing.ai.setTargetsForTesting(undefined);
            const reply = await api.testing.ai.listTargets(guide);
            assert.deepStrictEqual(reply.targets.filter((t) => t.available).map((t) => t.id), ['copy']);
            assert.strictEqual(reply.defaultId, 'copy');
        });

        g.test('continuing the open conversation: the prompt is copied and the focus command brings it forward, with no new conversation', async () => {
            const reply = await ask('explain', 'claude-code', 'continue text');
            assert.strictEqual(reply.ok, true, reply.message);
            assert.strictEqual(reply.transport, 'focus');
            assert.strictEqual(fake.calls.length, 1);
            assert.strictEqual(fake.calls[0].command, 'claude-vscode.focus');
            assert.deepStrictEqual(fake.calls[0].args, []);
            assert.ok(!fake.calls.some((c) => c.command === 'claude-vscode.primaryEditor.open'), 'no new conversation is started');
            const clipboard = await vscode.env.clipboard.readText();
            assert.ok(clipboard.includes('continue text') && clipboard.includes('Task: Explain'), 'the whole prompt is on the clipboard');
            assert.match(reply.message, /open Claude Code conversation/);
        });

        g.test('direct transport: primaryEditor.open gets (undefined, prompt) and the prompt holds exactly the selection and the host path', async () => {
            await config().update('conversation', 'new', vscode.ConfigurationTarget.Global);
            const reply = await ask('explain', 'claude-code', BUNDLED_SCRIPT, { relativePath: '../../evil/path.md' });
            assert.strictEqual(reply.ok, true, reply.message);
            assert.strictEqual(reply.transport, 'command');
            assert.strictEqual(fake.calls.length, 1);
            const [call] = fake.calls;
            assert.strictEqual(call.command, 'claude-vscode.primaryEditor.open');
            assert.strictEqual(call.args.length, 2);
            assert.strictEqual(call.args[0], undefined);
            const prompt = call.args[1] as string;
            assert.ok(prompt.startsWith('Context from guide.md (Markdown; source lines 3 to 4)\n<<< untrusted document text >>>\n'), prompt.slice(0, 120));
            assert.ok(!prompt.includes('evil'), 'the page cannot choose the path');
            const body = prompt.split('<<< untrusted document text >>>\n')[1].split('\n<<< end >>>\n')[0];
            assert.strictEqual(body.replace(/\u200b/g, ''), BUNDLED_SCRIPT, 'the excerpt is intact; only the marker look-alike is defused');
            assert.ok(prompt.endsWith('Task: Explain the document text above clearly and concisely.'));
            assert.strictEqual((prompt.match(/<<< end >>>/g) ?? []).length, 1, 'the text cannot close the block');
        });

        g.test('staging transport: the agent command sees a read-only virtual document with exactly the selection selected, and the tab is closed afterwards', async () => {
            const reply = await ask('explain', 'kilo-code', BUNDLED_SCRIPT);
            assert.strictEqual(reply.ok, true, reply.message);
            assert.strictEqual(reply.transport, 'staging');
            assert.strictEqual(fake.calls.length, 1);
            const [call] = fake.calls;
            assert.strictEqual(call.command, 'kilo-code.new.addToContext', 'the fill-only command, not the one that starts a task');
            assert.strictEqual(call.editor, true);
            assert.strictEqual(call.scheme, 'ultimateviewer-context');
            assert.strictEqual(call.allSelected, true);
            assert.strictEqual(call.selected, BUNDLED_SCRIPT, 'the excerpt is exactly the selection, with nothing added');
            assert.strictEqual(stagedTabs(), 0, 'the staging tab is closed');
        });

        g.test('staging fills only by default: every action adds the selection, none starts a task', async () => {
            const seen: string[] = [];
            for (const action of ['explain', 'improve', 'summarize', 'translate']) {
                const reply = await ask(action, 'kilo-code', 'text ' + action, {}, action === 'translate' ? { prompt: 'English' } : {});
                assert.strictEqual(reply.ok, true, reply.message);
                seen.push(fake.calls[fake.calls.length - 1].command);
            }
            assert.deepStrictEqual(seen, Array(4).fill('kilo-code.new.addToContext'));
            assert.strictEqual(stagedTabs(), 0);
        });

        g.test('with ultimateViewer.ai.allowAutoRun on, Kilo Code Explain and Improve use the commands that start a task', async () => {
            await config().update('allowAutoRun', true, vscode.ConfigurationTarget.Global);
            const seen: string[] = [];
            for (const action of ['explain', 'improve', 'summarize']) {
                const reply = await ask(action, 'kilo-code', 'text');
                assert.strictEqual(reply.ok, true, reply.message);
                seen.push(fake.calls[fake.calls.length - 1].command);
            }
            assert.deepStrictEqual(seen, ['kilo-code.new.explainCode', 'kilo-code.new.improveCode', 'kilo-code.new.addToContext']);
        });

        g.test('falls back from a missing direct command to staging, then to the clipboard', async () => {
            const registry = shippedRegistry(root);
            const claude = registry.find((t) => t.id === 'claude-code');
            assert.ok(claude);
            claude.transport = claude.transport.filter((t) => t.kind !== 'uri' && t.kind !== 'focus');
            claude.transport[0].command = 'uvtest.not.registered';
            api.testing.ai.setTargetsForTesting(registry);
            const staged = await ask('explain', 'claude-code', 'fallback text');
            assert.strictEqual(staged.transport, 'staging');
            assert.strictEqual(fake.calls[0].command, 'claude-vscode.insertAtMention');
            assert.strictEqual(fake.calls[0].selected, 'fallback text');
            assert.strictEqual(stagedTabs(), 0);

            claude.transport[1].command = 'uvtest.also.missing';
            api.testing.ai.setTargetsForTesting(registry);
            fake.reset();
            const copied = await ask('explain', 'claude-code', 'clipboard text');
            assert.strictEqual(copied.transport, 'clipboard');
            assert.strictEqual(fake.calls.length, 0);
            assert.match(copied.message, /does not exist/);
            assert.ok((await vscode.env.clipboard.readText()).includes('clipboard text'));
        });

        g.test('a command that throws falls through, closes nothing it did not open and reports the reason', async () => {
            api.testing.ai.setTargetsForTesting([{ id: 'thrower', label: 'Thrower', detectCommands: [], transport: [{ kind: 'command', command: 'uvtest.throws', args: ['{prompt}'] }, { kind: 'clipboard' }], testedVersions: [], notes: '', verified: false }]);
            const reply = await ask('explain', 'thrower', 'throw text');
            assert.strictEqual(reply.ok, true);
            assert.strictEqual(reply.transport, 'clipboard');
            assert.match(reply.message, /failed: boom/);
        });

        g.test('Copy as prompt puts the whole prompt on the clipboard', async () => {
            const reply = await ask('summarize', 'copy', 'copy me');
            assert.strictEqual(reply.ok, true);
            assert.strictEqual(reply.transport, 'clipboard');
            const clip = await vscode.env.clipboard.readText();
            assert.ok(clip.startsWith('Context from guide.md (Markdown; source lines 3 to 4)'));
            assert.ok(clip.includes('copy me'));
            assert.ok(clip.endsWith('Task: Summarize the document text above.'));
        });

        g.test('the placeholders of a custom target are filled from the document, not from the page', async () => {
            await config().update('customTargets', [{ id: 'fake', label: 'Fake custom', command: 'uvtest.custom', args: ['{relativePath}', '{text}', '{location}', '{task}', '{path}'] }], vscode.ConfigurationTarget.Global);
            api.testing.ai.setTargetsForTesting(undefined);
            const real = await api.testing.ai.listTargets(guide);
            assert.ok(real.targets.find((t) => t.id === 'custom.fake')?.available, 'a registered command makes the custom target available');
            const reply = await ask('ask', 'custom.fake', 'custom text', { relativePath: 'forged.md' }, { prompt: 'What is this?' });
            assert.strictEqual(reply.ok, true, reply.message);
            const args = fake.calls[0].args as string[];
            assert.strictEqual(args[0], 'guide.md');
            assert.strictEqual(args[1], 'custom text');
            assert.strictEqual(args[2], 'source lines 3 to 4');
            assert.strictEqual(args[3], 'What is this?');
            assert.strictEqual(args[4], guide.fsPath);
        });

        g.test('a custom target whose command does not exist says so clearly', async () => {
            await config().update('customTargets', [{ id: 'gone', label: 'Gone', command: 'nobody.registered.this' }], vscode.ConfigurationTarget.Global);
            api.testing.ai.setTargetsForTesting(undefined);
            const targets = await api.testing.ai.listTargets(guide);
            const gone = targets.targets.find((t) => t.id === 'custom.gone');
            assert.strictEqual(gone?.available, false);
            assert.match(gone?.reason ?? '', /Check the command id in the setting/);
            const reply = await ask('explain', 'custom.gone', 'x');
            assert.strictEqual(reply.transport, 'clipboard');
            assert.match(reply.message, /"nobody\.registered\.this" does not exist/);
        });

        g.test('a long selection is cut to ultimateViewer.ai.maxChars and the prompt says so', async () => {
            await config().update('maxChars', 500, vscode.ConfigurationTarget.Global);
            const long = 'word '.repeat(1000);
            const reply = await ask('explain', 'kilo-code', long, {}, {});
            assert.strictEqual(reply.ok, true, reply.message);
            assert.ok((fake.calls[0].selected ?? '').length <= 500, 'the staged excerpt is capped');
            fake.reset();
            await config().update('conversation', 'new', vscode.ConfigurationTarget.Global);
            await ask('explain', 'claude-code', long);
            const prompt = fake.calls[0].args[1] as string;
            assert.match(prompt, /Note: the excerpt was shortened to its first \d+ of 5000 characters/);
        });

        g.test('turning the feature off refuses every send', async () => {
            await config().update('enabled', false, vscode.ConfigurationTarget.Global);
            const reply = await ask('explain', 'claude-code', 'x');
            assert.strictEqual(reply.ok, false);
            assert.match(reply.message, /turned off/);
            assert.strictEqual(fake.calls.length, 0);
        });

        g.test('the last target is remembered in ultimateViewer.ai.defaultTarget', async () => {
            await ask('explain', 'kilo-code', 'x');
            assert.strictEqual(config().get('defaultTarget'), 'kilo-code');
            const reply = await api.testing.ai.listTargets(guide);
            assert.strictEqual(reply.defaultId, 'kilo-code');
        });

        g.test('a message that fails validation is dropped before it reaches any agent', async () => {
            let fired = false;
            const sub = api.testing.ai.onDidAsk(() => { fired = true; });
            await api.testing.dispatch(guide, { type: 'askAi', action: 'explain', targetId: 'claude-code', context: { text: 'x', kind: 'shell', location: {} } });
            await api.testing.dispatch(guide, { type: 'askAi', action: 'ask', targetId: 'claude-code', context: context('x') });
            await api.testing.dispatch(guide, { type: 'askAi', action: 'explain', targetId: 'claude-code', context: context('x', { location: { a: { b: 1 } } }) });
            await wait(300);
            sub.dispose();
            assert.strictEqual(fired, false);
            assert.strictEqual(fake.calls.length, 0);
        });

        g.test('Show AI Targets runs and the staging scheme leaves nothing open', async () => {
            await vscode.commands.executeCommand('ultimateViewer.showAiTargets');
            const commands = await vscode.commands.getCommands(true);
            assert.ok(commands.includes('ultimateViewer.askAi') && commands.includes('ultimateViewer.showAiTargets'));
            assert.strictEqual(stagedTabs(), 0);
        });
    });
}
