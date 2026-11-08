import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import Mocha from 'mocha';
import { registerAgentToolsSuite } from './agentTools';
import { registerAskAiSuite, type AiApi, type Tdd } from './askAi';
import { registerCitationTests } from './citations';

const VIEW_TYPE = 'ultimateViewer.preview';
const SAMPLES = path.resolve(__dirname, '..', '..', 'test', 'e2e', 'samples');

interface Api {
    onDidRender: vscode.Event<{ uri: vscode.Uri; ok: boolean; message?: string }>;
    testing: {
        dispatch(uri: vscode.Uri, message: unknown): Promise<void>;
        pendingBytes(uri: vscode.Uri): Uint8Array | undefined;
        flushPending(uri: vscode.Uri): Promise<void>;
        lastInitUsedCache(uri: vscode.Uri): boolean | undefined;
        onDidPrint: vscode.Event<{ uri: vscode.Uri; outcome: { type: string; message?: string; name?: string }; file?: string }>;
        reloads(uri: vscode.Uri): { size: number; count: number } | undefined;
        bengaliFontSent(): { count: number; last: string | undefined };
    };
}

async function activateApi(): Promise<Api> {
    const ext = vscode.extensions.all.find((e) => e.id.endsWith('.ultimate-viewer'));
    return (await ext?.activate()) as Api;
}

async function openWithViewer(name: string, folder: string = SAMPLES): Promise<vscode.Tab | undefined> {
    const ext = vscode.extensions.all.find((e) => e.id.endsWith('.ultimate-viewer'));
    const api = (await ext?.activate()) as Api;
    const uri = vscode.Uri.file(path.join(folder, name));
    // The webview reports back once the document is on screen. A load error fails the test.
    const rendered = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`${name} did not render within 20s`)), 20000);
        const sub = api.onDidRender((r) => {
            if (!r.uri.fsPath.endsWith(name)) return;
            clearTimeout(timer);
            sub.dispose();
            if (r.ok) resolve(); else reject(new Error(`${name} failed to render: ${r.message}`));
        });
    });
    await vscode.commands.executeCommand('vscode.openWith', uri, VIEW_TYPE);
    await rendered;
    return vscode.window.tabGroups.all.flatMap((g) => g.tabs).find((t) => {
        const input = t.input as { viewType?: string; uri?: vscode.Uri } | undefined;
        return input?.viewType === VIEW_TYPE && input.uri?.fsPath.endsWith(name);
    });
}


type TabKind = 'viewer' | 'text' | 'none';

function tabKind(name: string): TabKind {
    for (const tab of vscode.window.tabGroups.all.flatMap((g) => g.tabs)) {
        const input = tab.input as { viewType?: string; uri?: vscode.Uri } | undefined;
        if (!input?.uri?.fsPath.endsWith(name)) continue;
        if (input instanceof vscode.TabInputText) return 'text';
        if (input.viewType === VIEW_TYPE) return 'viewer';
    }
    return 'none';
}

async function waitForKind(name: string, wanted: TabKind, ms = 8000): Promise<TabKind> {
    const end = Date.now() + ms;
    let kind = tabKind(name);
    while (kind !== wanted && Date.now() < end) {
        await new Promise((resolve) => setTimeout(resolve, 150));
        kind = tabKind(name);
    }
    return kind;
}

async function closeAll(): Promise<void> {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    // A chat or side panel left open by an earlier test can cover the editor area, and a viewer that is not visible never renders.
    for (const command of ['workbench.action.closePanel', 'workbench.action.closeAuxiliaryBar', 'workbench.action.focusFirstEditorGroup']) {
        try { await vscode.commands.executeCommand(command); } catch { /* the command may not exist in this editor version */ }
    }
}

export async function run(): Promise<void> {
    // ULTIMATE_VIEWER_TEST_GREP=<text> runs only the tests whose full title matches the regular expression (to isolate one suite).
    const grep = process.env.ULTIMATE_VIEWER_TEST_GREP;
    const mocha = new Mocha({ ui: 'tdd', timeout: 60000, color: true, ...(grep ? { grep: new RegExp(grep) } : {}) });
    mocha.suite.emit('pre-require', global, 'suite', mocha);
    const g = global as unknown as { suite: Mocha.SuiteFunction; test: Mocha.TestFunction; suiteSetup: Mocha.HookFunction; teardown: Mocha.HookFunction };

    g.suite('Ultimate Viewer in VS Code', () => {
        g.test('activates and registers its commands', async () => {
            const ext = vscode.extensions.all.find((e) => e.id.endsWith('.ultimate-viewer'));
            assert.ok(ext, 'extension is loaded');
            await ext.activate();
            const commands = await vscode.commands.getCommands(true);
            for (const id of ['ultimateViewer.openWith', 'ultimateViewer.openAsText', 'ultimateViewer.showLog']) {
                assert.ok(commands.includes(id), `${id} registered`);
            }
        });

        for (const file of ['sales.xlsx', 'guide.md', 'project.zip', 'report.pdf', 'deck.pptx', 'photo.jpg', 'picture.png']) {
            g.test(`opens ${file} in the custom editor`, async () => {
                const tab = await openWithViewer(file);
                assert.ok(tab, `${file} opened as a custom editor tab`);
                await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
            });
        }


        g.suite('Print in the real editor', () => {
            // Print makes a PDF in the page and hands it to the host. The test seam (ULTIMATE_VIEWER_TESTING=1) reports the
            // temporary copy instead of opening a PDF app. A print that fails inside the page (for example a missing script)
            // is reported as printFailed too, so this catches the version-skew failure that unit tests cannot.
            for (const file of ['guide.md', 'report.pdf']) {
                g.test(`prints ${file} without a failure`, async () => {
                    await closeAll();
                    const api = await activateApi();
                    await openWithViewer(file);
                    const outcome = new Promise<{ type: string; message?: string; file?: string }>((resolve, reject) => {
                        const timer = setTimeout(() => reject(new Error(`${file} produced no print outcome within 40s`)), 40000);
                        const sub = api.testing.onDidPrint((e) => {
                            if (!e.uri.fsPath.endsWith(file)) return;
                            clearTimeout(timer);
                            sub.dispose();
                            resolve({ ...e.outcome, file: e.file });
                        });
                    });
                    await vscode.commands.executeCommand('ultimateViewer.print');
                    const result = await outcome;
                    assert.notStrictEqual(result.type, 'printFailed', `print failed: ${result.message}`);
                    assert.ok(['printOpened', 'printSaved'].includes(result.type), `unexpected outcome ${result.type}`);
                    assert.ok(result.file && fs.statSync(result.file).size > 100, 'a print copy was written');
                    assert.strictEqual(fs.readFileSync(result.file).subarray(0, 5).toString('latin1'), '%PDF-', 'the copy is a PDF');
                    await closeAll();
                });
            }
        });

        g.suite('Hidden tabs are destroyed and rebuilt with their edits', () => {
            const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

            /** Marks the viewer edited. The real page answers the host's request for bytes, so the cache holds its answer. */
            async function editDocument(api: Api, uri: vscode.Uri): Promise<void> {
                await api.testing.dispatch(uri, { type: 'contentChanged' });
                await api.testing.flushPending(uri);
            }

            g.test('an edit survives hiding and showing the tab', async () => {
                await closeAll();
                const api = await activateApi();
                const uri = vscode.Uri.file(path.join(SAMPLES, 'guide.md'));
                await openWithViewer('guide.md');
                await editDocument(api, uri);
                const cached = api.testing.pendingBytes(uri);
                assert.ok(cached && cached.byteLength > 0, 'host cached the bytes the page returned');
                const cachedCopy = Array.from(cached);

                await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(path.join(SAMPLES, 'picture.png')), { viewColumn: vscode.ViewColumn.One });
                await wait(1500);
                const rebuilt = new Promise<void>((resolve) => {
                    const sub = api.onDidRender((r) => { if (r.uri.fsPath.endsWith('guide.md')) { sub.dispose(); resolve(); } });
                });
                await vscode.commands.executeCommand('vscode.openWith', uri, VIEW_TYPE);
                await rebuilt;
                assert.strictEqual(api.testing.lastInitUsedCache(uri), true, 'the rebuilt viewer was initialised from the cache');
                assert.deepStrictEqual(Array.from(api.testing.pendingBytes(uri) ?? []), cachedCopy, 'the same bytes are still cached');
            });

            g.test('revert clears the cached edit', async () => {
                await closeAll();
                const api = await activateApi();
                const uri = vscode.Uri.file(path.join(SAMPLES, 'guide.md'));
                await openWithViewer('guide.md');
                await editDocument(api, uri);
                assert.ok(api.testing.pendingBytes(uri), 'edit cached before revert');
                await vscode.commands.executeCommand('workbench.action.files.revert');
                await wait(500);
                assert.strictEqual(api.testing.pendingBytes(uri), undefined, 'cache cleared by revert');
                assert.strictEqual(api.testing.lastInitUsedCache(uri), false, 'revert re-read the file from disk');
            });
        });

        g.suite('Live refresh', () => {
            const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'uv-live-'));
            const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

            /** Resolves on the next render of the file; rejects after 20 s. */
            function nextRender(api: Api, name: string): Promise<void> {
                return new Promise<void>((resolve, reject) => {
                    const timer = setTimeout(() => reject(new Error(`${name} was not re-rendered within 20s`)), 20000);
                    const sub = api.onDidRender((r) => {
                        if (!r.uri.fsPath.endsWith(name)) return;
                        clearTimeout(timer);
                        sub.dispose();
                        resolve();
                    });
                });
            }

            const cases: Array<[string, string, string]> = [
                ['live.md', '# One\n\nfirst text\n', '# Two\n\nsecond text, a little longer than before\n'],
                ['live.csv', 'a,b\n1,2\n', 'a,b\n1,2\n3,4\n5,6\n7,8\n'],
            ];
            for (const [name, first, second] of cases) {
                g.test(`${name} re-renders when the file is rewritten on disk`, async () => {
                    await closeAll();
                    const api = await activateApi();
                    const file = path.join(folder, name);
                    fs.writeFileSync(file, first);
                    await openWithViewer(name, folder);
                    const uri = vscode.Uri.file(file);
                    const before = api.testing.reloads(uri)?.count ?? 0;
                    const rendered = nextRender(api, name);
                    fs.writeFileSync(file, second);
                    await rendered;
                    const reload = api.testing.reloads(uri);
                    assert.ok(reload, 'the host reloaded the viewer');
                    assert.strictEqual(reload.count, before + 1);
                    assert.strictEqual(reload.size, Buffer.byteLength(second), 'the reload carried the new bytes');
                });
            }

            g.test('a change to the Bengali font setting reaches the open viewer without a reload', async () => {
                await closeAll();
                const api = await activateApi();
                const file = path.join(folder, 'bengali-setting.md');
                fs.writeFileSync(file, '# বাংলা\n\nআমি বাংলায় লিখি।\n');
                await openWithViewer('bengali-setting.md', folder);
                const config = vscode.workspace.getConfiguration('ultimateViewer');
                const before = api.testing.bengaliFontSent().count;
                try {
                    await config.update('bengaliFont', 'editor', vscode.ConfigurationTarget.Global);
                    await wait(1500);
                    const sent = api.testing.bengaliFontSent();
                    assert.ok(sent.count > before, 'the open viewer was told');
                    assert.strictEqual(sent.last, 'editor');
                } finally {
                    await config.update('bengaliFont', undefined, vscode.ConfigurationTarget.Global);
                }
                await wait(1000);
                assert.strictEqual(api.testing.bengaliFontSent().last, 'notoSerif', 'resetting the setting restores the bundled font');
            });

            g.test('a viewer with unsaved edits is not overwritten in the default mode', async () => {
                await closeAll();
                const api = await activateApi();
                const file = path.join(folder, 'edited.md');
                fs.writeFileSync(file, '# Mine\n');
                await openWithViewer('edited.md', folder);
                const uri = vscode.Uri.file(file);
                await api.testing.dispatch(uri, { type: 'contentChanged' });
                const before = api.testing.reloads(uri)?.count ?? 0;
                fs.writeFileSync(file, '# Theirs, written by an agent\n');
                await wait(3000);
                assert.strictEqual(api.testing.reloads(uri)?.count ?? 0, before, 'no automatic reload over unsaved edits');
            });

            g.test('deleting the open file does not break the viewer', async () => {
                await closeAll();
                const api = await activateApi();
                const file = path.join(folder, 'gone.md');
                fs.writeFileSync(file, '# Soon gone\n');
                await openWithViewer('gone.md', folder);
                fs.unlinkSync(file);
                await wait(2500);
                const rendered = nextRender(api, 'gone.md');
                fs.writeFileSync(file, '# Back again, longer\n');
                await rendered;
                assert.strictEqual(api.testing.reloads(vscode.Uri.file(file))?.size, Buffer.byteLength('# Back again, longer\n'));
            });
        });

        g.suite('Files opened by chat panels and agents', () => {
            const uri = (name: string): vscode.Uri => vscode.Uri.file(path.join(SAMPLES, name));

            g.test('vscode.open lands in the viewer', async () => {
                await closeAll();
                await vscode.commands.executeCommand('vscode.open', uri('sales.xlsx'));
                assert.strictEqual(await waitForKind('sales.xlsx', 'viewer'), 'viewer');
            });

            g.test('a binary file forced into a text tab is handed to the viewer', async () => {
                await closeAll();
                await vscode.commands.executeCommand('vscode.openWith', uri('report.pdf'), 'default');
                assert.strictEqual(await waitForKind('report.pdf', 'viewer'), 'viewer');
                assert.notStrictEqual(tabKind('report.pdf'), 'text');
            });

            g.test('Markdown opened through the text API is handed to the viewer', async () => {
                await closeAll();
                const doc = await vscode.workspace.openTextDocument(uri('guide.md'));
                await vscode.window.showTextDocument(doc);
                assert.strictEqual(await waitForKind('guide.md', 'viewer'), 'viewer');
            });

            g.test('Open as Text keeps the text editor', async () => {
                await closeAll();
                await vscode.commands.executeCommand('ultimateViewer.openAsText', uri('guide.md'));
                await new Promise((resolve) => setTimeout(resolve, 2500));
                assert.strictEqual(tabKind('guide.md'), 'text');
            });

            g.test('Reopen With offers the viewer for any file, for example a .json', async () => {
                await closeAll();
                await vscode.commands.executeCommand('vscode.openWith', uri('../../../package.json'), 'ultimateViewer.any');
                const kinds = vscode.window.tabGroups.all.flatMap((gr) => gr.tabs).map((t) => (t.input as { viewType?: string })?.viewType);
                assert.ok(kinds.includes('ultimateViewer.any'));
            });
        });

        registerCitationTests(g as unknown as Parameters<typeof registerCitationTests>[0], activateApi as unknown as Parameters<typeof registerCitationTests>[1]);
        // The Ask AI suite runs last: after its task-starting test the next viewer opened in the same test window never reports ready
        // (reproduced with that one test followed by any viewer; every other Ask AI test is fine and each suite passes alone). The
        // cause is not found yet and is tracked in documentation/Learnings.md, so nothing may be opened after it.
        registerAskAiSuite(g as unknown as Tdd, {
            activateApi: async () => (await activateApi()) as unknown as AiApi,
            openWithViewer: (name) => openWithViewer(name),
            closeAll,
            uri: (name) => vscode.Uri.file(path.join(SAMPLES, name)),
        });

        registerAgentToolsSuite(g as unknown as Tdd);

        g.test('exposes its settings with the documented defaults', () => {
            const config = vscode.workspace.getConfiguration('ultimateViewer');
            assert.strictEqual(config.get('maxFileSizeMB'), 100);
            assert.strictEqual(config.get('allowEditing'), true);
            assert.strictEqual(config.get('confirmLossySave'), true);
            assert.strictEqual(config.get('editWordDocuments'), false);
            assert.strictEqual(config.get('openFromChatsAndAgents'), true);
            assert.strictEqual(config.get('pageAppearance'), 'original');
            assert.strictEqual(config.get('bengaliFont'), 'notoSerif');
            assert.strictEqual(config.get('hiddenContent.autoScan'), 'badge');
        });
    });

    await new Promise<void>((resolve, reject) => {
        mocha.run((failures) => (failures ? reject(new Error(`${failures} tests failed`)) : resolve()));
    });
}
