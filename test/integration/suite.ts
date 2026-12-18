import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import Mocha from 'mocha';
import { registerAgentToolsSuite } from './agentTools';
import { registerAskAiSuite, type AiApi, type Tdd } from './askAi';
import { registerCitationTests } from './citations';
import { registerConvertSuite } from './convertDocument';
import { registerLatexSuite } from './latex';
import { registerSheetToolsSuite } from './sheetTools';
import { registerVideoCutSuite } from './videoCut';

const VIEW_TYPE = 'ultimateViewer.preview';
const SAMPLES = path.resolve(__dirname, '..', '..', 'test', 'e2e', 'samples');

interface ReviewState {
    enabled: boolean;
    auto?: boolean;
    baseline?: string;
    undoRevert: boolean;
    notice?: { code: string };
    summary?: { status: string; engine: string; headline: { area: string; count: number }; groups: { items: { location: string; before?: string; after?: string }[] }[] };
}

interface Api {
    onDidRender: vscode.Event<{ uri: vscode.Uri; ok: boolean; message?: string }>;
    testing: {
        dispatch(uri: vscode.Uri, message: unknown): Promise<void>;
        pendingBytes(uri: vscode.Uri): Uint8Array | undefined;
        flushPending(uri: vscode.Uri): Promise<void>;
        lastInitUsedCache(uri: vscode.Uri): boolean | undefined;
        setExtractUi(ui: { pickFile(d: vscode.Uri): Promise<vscode.Uri | undefined>; pickFolder(d: vscode.Uri): Promise<vscode.Uri | undefined>; chooseConflict(name: string, existing: number): Promise<'merge' | 'replace' | undefined> } | undefined): void;
        onDidExtract: vscode.Event<{ uri: vscode.Uri; outcome: { status: string; written: number; skipped: number; skippedDetail: { path: string; reason: string }[]; destination?: string; message?: string } }>;
        setExportPicker(picker: ((suggested: vscode.Uri, format: string) => PromiseLike<vscode.Uri | undefined>) | undefined): void;
        onDidPrint: vscode.Event<{ uri: vscode.Uri; outcome: { type: string; message?: string; name?: string } }>;
        reloads(uri: vscode.Uri): { size: number; count: number } | undefined;
        setOverwriteConfirm(confirm: ((fileName: string) => Promise<boolean>) | undefined): void;
        save(uri: vscode.Uri): Promise<void>;
        contentFontSent(): { count: number; last: string | undefined };
        review: {
            last(uri: vscode.Uri): ReviewState | undefined;
            onDidPublish(listener: (event: { uri: vscode.Uri; state: unknown }) => void): vscode.Disposable;
            setConfirm(confirm: ((text: string, action: string) => Promise<boolean>) | undefined): void;
            kept(uri: vscode.Uri, slot: 'previous' | 'saved' | 'current' | 'undo'): Uint8Array | undefined;
        };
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

/**
 * Runs an action that makes the viewer open a file and waits until the page has rendered it. A test that ends while the viewer
 * is still starting has its tab closed by the next test mid-initialisation, and the next viewer of that file never renders.
 */
async function openedAndRendered(name: string, action: () => Thenable<unknown>): Promise<void> {
    const api = await activateApi();
    const rendered = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`${name} did not render within 20s`)), 20000);
        const sub = api.onDidRender((r) => {
            if (!r.uri.fsPath.endsWith(name)) return;
            clearTimeout(timer);
            sub.dispose();
            resolve();
        });
    });
    await action();
    await rendered;
}

export async function run(): Promise<void> {
    // ULTIMATE_VIEWER_TEST_GREP=<text> runs only the tests whose full title matches the regular expression (to isolate one suite).
    const grep = process.env.ULTIMATE_VIEWER_TEST_GREP;
    const mocha = new Mocha({ ui: 'tdd', timeout: 60000, color: true, ...(grep ? { grep: new RegExp(grep) } : {}) });
    mocha.suite.emit('pre-require', global, 'suite', mocha);
    const g = global as unknown as { suite: Mocha.SuiteFunction; test: Mocha.TestFunction; suiteSetup: Mocha.HookFunction; teardown: Mocha.HookFunction };

    g.suite('FileGrix in VS Code', () => {
        g.test('activates and registers its commands', async () => {
            const ext = vscode.extensions.all.find((e) => e.id.endsWith('.ultimate-viewer'));
            assert.ok(ext, 'extension is loaded');
            await ext.activate();
            const commands = await vscode.commands.getCommands(true);
            for (const id of ['ultimateViewer.openWith', 'ultimateViewer.openAsText', 'ultimateViewer.showLog', 'ultimateViewer.chooseFileTypes', 'ultimateViewer.openInTextEditor', 'ultimateViewer.openInFileGrix', 'ultimateViewer.alwaysUseTextEditor', 'ultimateViewer.alwaysUseFileGrix']) {
                assert.ok(commands.includes(id), `${id} registered`);
            }
        });

        g.test('contributes the welcome walkthrough and the file patterns', () => {
            const ext = vscode.extensions.all.find((e) => e.id.endsWith('.ultimate-viewer'));
            assert.ok(ext, 'extension is loaded');
            const contributes = (ext.packageJSON as { contributes: { walkthroughs: { id: string }[]; customEditors: { viewType: string; selector: unknown[] }[] } }).contributes;
            assert.ok(contributes.walkthroughs.some((w) => w.id === 'ultimateViewer.welcome'));
            const patterns = (contributes.customEditors.find((e) => e.viewType === 'ultimateViewer.preview')?.selector ?? []) as { filenamePattern: string }[];
            assert.ok(patterns.length >= 300, `${patterns.length} patterns`);
            assert.strictEqual(new Set(patterns.map((p) => p.filenamePattern)).size, patterns.length, 'no pattern is listed twice');
        });

        for (const file of ['sales.xlsx', 'guide.md', 'project.zip', 'report.pdf', 'deck.pptx', 'photo.jpg', 'picture.png', 'flow.mmd']) {
            g.test(`opens ${file} in the custom editor`, async () => {
                const tab = await openWithViewer(file);
                assert.ok(tab, `${file} opened as a custom editor tab`);
                await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
            });
        }


        g.suite('Archive extraction in the real editor', () => {
            const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);
            const outcomeOf = async (api: Api, uri: vscode.Uri, message: unknown): Promise<{ status: string; written: number; skipped: number; skippedDetail: { path: string; reason: string }[]; destination?: string }> => {
                const done = new Promise<{ status: string; written: number; skipped: number; skippedDetail: { path: string; reason: string }[]; destination?: string }>((resolve, reject) => {
                    const timer = setTimeout(() => reject(new Error('no extraction outcome within 20s')), 20000);
                    const sub = api.testing.onDidExtract((e) => { clearTimeout(timer); sub.dispose(); resolve(e.outcome); });
                });
                await api.testing.dispatch(uri, message);
                return done;
            };

            g.test('writes safe entries, refuses unsafe names and symbolic links, and honours merge and replace', async () => {
                await closeAll();
                const api = await activateApi();
                await openWithViewer('project.zip');
                const uri = vscode.Uri.file(path.join(SAMPLES, 'project.zip'));
                const work = fs.mkdtempSync(path.join(os.tmpdir(), 'uv-extract-'));
                const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'uv-outside-'));
                const answers = { folder: vscode.Uri.file(work), conflict: 'merge' as 'merge' | 'replace' | undefined, asked: 0 };
                api.testing.setExtractUi({
                    pickFile: async () => vscode.Uri.file(path.join(work, 'single.txt')),
                    pickFolder: async () => answers.folder,
                    chooseConflict: async () => { answers.asked += 1; return answers.conflict; },
                });
                try {
                    const entries = [
                        { path: 'a/b.txt', data: utf8('B') },
                        { path: '../escape.txt', data: utf8('X') },
                        { path: '/abs.txt', data: utf8('X') },
                        { path: 'C:\\drive.txt', data: utf8('X') },
                        { path: 'ok.txt', data: utf8('OK') },
                    ];
                    const first = await outcomeOf(api, uri, { type: 'extractArchive', archiveName: 'project.zip', entries });
                    assert.strictEqual(first.status, 'done');
                    assert.strictEqual(first.written, 2);
                    assert.strictEqual(first.skipped, 3);
                    assert.strictEqual(fs.readFileSync(path.join(work, 'project', 'a', 'b.txt'), 'utf8'), 'B');
                    assert.ok(!fs.existsSync(path.join(work, 'escape.txt')) && !fs.existsSync(path.join(work, 'project', 'escape.txt')), 'nothing escaped');
                    assert.strictEqual(answers.asked, 0, 'a new folder asks nothing');

                    // Merge keeps a file that is not in the archive and overwrites one that is.
                    fs.writeFileSync(path.join(work, 'project', 'keep.txt'), 'KEEP');
                    fs.writeFileSync(path.join(work, 'project', 'ok.txt'), 'OLD');
                    const merged = await outcomeOf(api, uri, { type: 'extractArchive', archiveName: 'project.zip', entries });
                    assert.strictEqual(merged.status, 'done');
                    assert.strictEqual(answers.asked, 1);
                    assert.strictEqual(fs.readFileSync(path.join(work, 'project', 'keep.txt'), 'utf8'), 'KEEP');
                    assert.strictEqual(fs.readFileSync(path.join(work, 'project', 'ok.txt'), 'utf8'), 'OK');

                    // Cancelling the question writes nothing.
                    answers.conflict = undefined;
                    fs.writeFileSync(path.join(work, 'project', 'ok.txt'), 'OLD');
                    const cancelled = await outcomeOf(api, uri, { type: 'extractArchive', archiveName: 'project.zip', entries });
                    assert.strictEqual(cancelled.status, 'cancelled');
                    assert.strictEqual(fs.readFileSync(path.join(work, 'project', 'ok.txt'), 'utf8'), 'OLD');

                    // A symbolic link on the way is never followed.
                    const linkedWork = fs.mkdtempSync(path.join(os.tmpdir(), 'uv-extract-link-'));
                    answers.folder = vscode.Uri.file(linkedWork);
                    answers.conflict = 'merge';
                    fs.mkdirSync(path.join(linkedWork, 'project'));
                    fs.symlinkSync(outside, path.join(linkedWork, 'project', 'a'));
                    const linked = await outcomeOf(api, uri, { type: 'extractArchive', archiveName: 'project.zip', entries });
                    assert.ok(linked.skippedDetail.some((s) => s.path === 'a/b.txt'), 'the entry under the link is skipped');
                    assert.deepStrictEqual(fs.readdirSync(outside), [], 'nothing was written through the link');
                    assert.strictEqual(fs.readFileSync(path.join(linkedWork, 'project', 'ok.txt'), 'utf8'), 'OK');

                    // A single entry uses the Save dialog.
                    const single = await outcomeOf(api, uri, { type: 'extractArchive', archiveName: 'project.zip', entries: [{ path: 'dir/one.txt', data: utf8('ONE') }] });
                    assert.strictEqual(single.status, 'done');
                    assert.strictEqual(fs.readFileSync(path.join(work, 'single.txt'), 'utf8'), 'ONE');

                    // Nothing safe to write is a failure with the reasons, and a refused request is answered.
                    const nothing = await outcomeOf(api, uri, { type: 'extractArchive', archiveName: 'project.zip', entries: [{ path: '../x', data: utf8('X') }] });
                    assert.strictEqual(nothing.status, 'failed');
                    assert.strictEqual(nothing.skippedDetail[0].path, '../x');
                } finally {
                    api.testing.setExtractUi(undefined);
                    await closeAll();
                }
            });
        });

        g.suite('Print in the real editor', () => {
            // Save PDF makes a PDF in the page and hands it to the host, which asks where to save it. The test picker answers
            // with a folder of the test's own and records where the dialog would have opened. A print that fails inside the page (for example a missing script)
            // is reported as printFailed too, so this catches the version-skew failure that unit tests cannot.
            for (const file of ['guide.md', 'report.pdf']) {
                g.test(`prints ${file} without a failure`, async () => {
                    await closeAll();
                    const api = await activateApi();
                    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'uv-savepdf-'));
                    const asked: string[] = [];
                    api.testing.setExportPicker(async (suggested) => { asked.push(suggested.fsPath); return vscode.Uri.file(path.join(folder, path.basename(suggested.fsPath))); });
                    await openWithViewer(file);
                    const outcome = new Promise<{ type: string; message?: string; name?: string }>((resolve, reject) => {
                        const timer = setTimeout(() => reject(new Error(`${file} produced no print outcome within 40s`)), 40000);
                        const sub = api.testing.onDidPrint((e) => {
                            if (!e.uri.fsPath.endsWith(file)) return;
                            clearTimeout(timer);
                            sub.dispose();
                            resolve({ ...e.outcome });
                        });
                    });
                    await vscode.commands.executeCommand('ultimateViewer.print');
                    const result = await outcome;
                    assert.notStrictEqual(result.type, 'printFailed', `print failed: ${result.message}`);
                    assert.strictEqual(result.type, 'printSaved', `unexpected outcome ${result.type}`);
                    const written = path.join(folder, result.name ?? '');
                    assert.ok(fs.statSync(written).size > 100, 'the PDF was written where the picker said');
                    assert.strictEqual(fs.readFileSync(written).subarray(0, 5).toString('latin1'), '%PDF-', 'the file is a PDF');
                    assert.strictEqual(asked.length, 1, 'the person was asked once where to save');
                    assert.ok(!asked[0].includes('uv-print-'), 'no private temporary folder is involved');
                    api.testing.setExportPicker(undefined);
                    await closeAll();
                });
            }
        });

        g.suite('Which editor opens a file by default', () => {
            const openPlain = async (name: string, content: string): Promise<vscode.Tab | undefined> => {
                const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'uv-default-'));
                const file = path.join(folder, name);
                fs.writeFileSync(file, content);
                await closeAll();
                await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(file));
                await new Promise((resolve) => setTimeout(resolve, 2500));
                return vscode.window.tabGroups.activeTabGroup.activeTab;
            };
            g.test('an HTML file opens in FileGrix, where its preview is', async () => {
                const tab = await openPlain('page.html', '<h1>Hello</h1>');
                assert.ok(tab?.input instanceof vscode.TabInputCustom, 'the tab is a custom editor');
                assert.strictEqual((tab.input as vscode.TabInputCustom).viewType, 'ultimateViewer.html');
                await closeAll();
            });
            g.test('code and text files stay in the normal editor', async () => {
                for (const [name, content] of [['script.py', 'print(1)\n'], ['data.json', '{"a": 1}'], ['notes.txt', 'hello']] as const) {
                    const tab = await openPlain(name, content);
                    assert.ok(tab?.input instanceof vscode.TabInputText, `${name} is a plain text tab`);
                }
                await closeAll();
            });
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
                    fs.writeFileSync(file, second);
                    // A late watcher event for the first write (macOS FSEvents) can add its own reload, so wait for
                    // the reload that carries the new bytes instead of counting reloads.
                    const size = Buffer.byteLength(second);
                    const deadline = Date.now() + 20000;
                    while (api.testing.reloads(uri)?.size !== size && Date.now() < deadline) {
                        await wait(200);
                    }
                    const reload = api.testing.reloads(uri);
                    assert.ok(reload, 'the host reloaded the viewer');
                    assert.ok(reload.count > before, 'the reload count went up');
                    assert.strictEqual(reload.size, size, 'the reload carried the new bytes');
                });
            }

            /** Resolves with the next review state posted for the file that matches `wanted`; rejects after 20 s. */
            function nextReview(api: Api, uri: vscode.Uri, wanted: (state: ReviewState) => boolean): Promise<ReviewState> {
                return new Promise<ReviewState>((resolve, reject) => {
                    const timer = setTimeout(() => { sub.dispose(); reject(new Error('no matching review state within 20s')); }, 20000);
                    const sub = api.testing.review.onDidPublish((event) => {
                        const state = event.state as ReviewState;
                        if (event.uri.toString() !== uri.toString() || !wanted(state)) return;
                        clearTimeout(timer);
                        sub.dispose();
                        resolve(state);
                    });
                });
            }

            const reviewCases: Array<[string, string, string, string, string]> = [
                ['review.md', '# T\n\none\ntwo\n', '# T\n\none\nTWO\nthree\n', 'lines', 'lines'],
                ['review.csv', 'id,name\n1,a\n2,b\n', 'id,name\n1,a\n2,B\n', 'cells', 'cells'],
            ];
            for (const [name, first, second, engine, area] of reviewCases) {
                g.test(`${name}: a rewrite on disk reaches the viewer as a change summary against the previous version`, async () => {
                    await closeAll();
                    const api = await activateApi();
                    const file = path.join(folder, name);
                    fs.writeFileSync(file, first);
                    await openWithViewer(name, folder);
                    const uri = vscode.Uri.file(file);
                    const summary = nextReview(api, uri, (s) => s.auto === true && s.summary?.status === 'changed');
                    fs.writeFileSync(file, second);
                    const state = await summary;
                    assert.strictEqual(state.baseline, 'previous');
                    assert.strictEqual(state.summary?.engine, engine);
                    assert.strictEqual(state.summary?.headline.area, area);
                    assert.ok((state.summary?.headline.count ?? 0) >= 1);
                    assert.deepStrictEqual(Buffer.from(api.testing.review.kept(uri, 'previous') ?? []).toString(), first, 'the previous version is the exact old content');
                });
            }

            g.test('Revert restores the exact baseline bytes after a confirmation that names the file, and Undo revert brings the change back', async () => {
                await closeAll();
                const api = await activateApi();
                const file = path.join(folder, 'revert.md');
                const first = Buffer.from('# Original\n\nkeep me \u00e9\n');
                const second = Buffer.from('# Rewritten by an agent\n\nsomething else\n');
                fs.writeFileSync(file, first);
                await openWithViewer('revert.md', folder);
                const uri = vscode.Uri.file(file);
                const changed = nextReview(api, uri, (s) => s.auto === true && s.summary?.status === 'changed');
                fs.writeFileSync(file, second);
                await changed;

                const asked: string[] = [];
                api.testing.review.setConfirm(async (text) => { asked.push(text); return false; });
                try {
                    await api.testing.dispatch(uri, { type: 'reviewRevert', baseline: 'previous' });
                    assert.ok(asked[0]?.includes('revert.md'), 'the confirmation names the file');
                    assert.deepStrictEqual(fs.readFileSync(file), second, 'declining leaves the file untouched');

                    api.testing.review.setConfirm(async (text) => { asked.push(text); return true; });
                    const reverted = nextReview(api, uri, (s) => s.notice?.code === 'reverted');
                    await api.testing.dispatch(uri, { type: 'reviewRevert', baseline: 'previous' });
                    const state = await reverted;
                    assert.deepStrictEqual(fs.readFileSync(file), first, 'the file holds exactly the baseline bytes');
                    assert.strictEqual(state.undoRevert, true);

                    const undone = nextReview(api, uri, (s) => s.notice?.code === 'undone');
                    await api.testing.dispatch(uri, { type: 'reviewUndoRevert' });
                    await undone;
                    assert.deepStrictEqual(fs.readFileSync(file), second, 'Undo revert writes back what the revert replaced');
                } finally {
                    api.testing.review.setConfirm(undefined);
                }
            });

            g.test('Revert refuses while the page has unsaved edits and never writes', async () => {
                await closeAll();
                const api = await activateApi();
                const file = path.join(folder, 'revert-dirty.md');
                fs.writeFileSync(file, '# One\n');
                await openWithViewer('revert-dirty.md', folder);
                const uri = vscode.Uri.file(file);
                const changed = nextReview(api, uri, (s) => s.auto === true && s.summary?.status === 'changed');
                fs.writeFileSync(file, '# Two\n');
                await changed;
                await api.testing.dispatch(uri, { type: 'contentChanged' });
                api.testing.review.setConfirm(async () => true);
                try {
                    const refused = nextReview(api, uri, (s) => s.notice?.code === 'unsaved-edits');
                    await api.testing.dispatch(uri, { type: 'reviewRevert', baseline: 'previous' });
                    await refused;
                    assert.strictEqual(fs.readFileSync(file, 'utf8'), '# Two\n');
                } finally {
                    api.testing.review.setConfirm(undefined);
                }
            });

            g.test('a change to the content font setting reaches the open viewer without a reload', async () => {
                await closeAll();
                const api = await activateApi();
                const file = path.join(folder, 'bengali-setting.md');
                fs.writeFileSync(file, '# বাংলা\n\nআমি বাংলায় লিখি।\n');
                await openWithViewer('bengali-setting.md', folder);
                const config = vscode.workspace.getConfiguration('ultimateViewer');
                const before = api.testing.contentFontSent().count;
                try {
                    await config.update('contentFont', 'editor', vscode.ConfigurationTarget.Global);
                    await wait(1500);
                    const sent = api.testing.contentFontSent();
                    assert.ok(sent.count > before, 'the open viewer was told');
                    assert.strictEqual(sent.last, 'editor');
                } finally {
                    await config.update('contentFont', undefined, vscode.ConfigurationTarget.Global);
                }
                await wait(1000);
                assert.strictEqual(api.testing.contentFontSent().last, 'notoSerif', 'resetting the setting restores the bundled font');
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

            g.test('saving over a file that changed on disk asks first and never overwrites silently', async () => {
                await closeAll();
                const api = await activateApi();
                const file = path.join(folder, 'conflict.md');
                fs.writeFileSync(file, '# Mine\n');
                await openWithViewer('conflict.md', folder);
                const uri = vscode.Uri.file(file);
                await api.testing.dispatch(uri, { type: 'contentChanged' });
                await api.testing.flushPending(uri);
                fs.writeFileSync(file, '# Theirs, written by someone else while I was editing\n');
                const asked: string[] = [];
                try {
                    api.testing.setOverwriteConfirm(async (name) => { asked.push(name); return false; });
                    await assert.rejects(api.testing.save(uri), (error: Error) => error instanceof vscode.CancellationError);
                    assert.deepStrictEqual(asked, ['conflict.md'], 'the person was asked once, naming the file');
                    assert.strictEqual(fs.readFileSync(file, 'utf8'), '# Theirs, written by someone else while I was editing\n', 'declining writes nothing');
                    api.testing.setOverwriteConfirm(async () => true);
                    await api.testing.save(uri);
                    assert.strictEqual(fs.readFileSync(file, 'utf8'), '# Mine\n', 'accepting writes the editor version');
                    assert.deepStrictEqual(fs.readdirSync(folder).filter((n) => n.endsWith('.tmp')), [], 'no temporary file is left behind');
                } finally {
                    api.testing.setOverwriteConfirm(undefined);
                }
            });

            g.test('a read-only file gives a plain message and nothing is written', async () => {
                await closeAll();
                const api = await activateApi();
                const file = path.join(folder, 'locked.md');
                fs.writeFileSync(file, '# Locked\n');
                await openWithViewer('locked.md', folder);
                const uri = vscode.Uri.file(file);
                await api.testing.dispatch(uri, { type: 'contentChanged' });
                await api.testing.flushPending(uri);
                fs.chmodSync(file, 0o444);
                try {
                    await assert.rejects(api.testing.save(uri), /read-only or you do not have permission[\s\S]*still open here/);
                    assert.strictEqual(fs.readFileSync(file, 'utf8'), '# Locked\n');
                    assert.deepStrictEqual(fs.readdirSync(folder).filter((n) => n.endsWith('.tmp')), []);
                    assert.ok(api.testing.pendingBytes(uri), 'the unsaved edit is still held');
                } finally {
                    fs.chmodSync(file, 0o644);
                }
            });

            g.test('a normal save replaces the file whole, keeps its mode and leaves no temporary file', async () => {
                await closeAll();
                const api = await activateApi();
                const file = path.join(folder, 'plain-save.md');
                fs.writeFileSync(file, '# Plain\n');
                fs.chmodSync(file, 0o640);
                await openWithViewer('plain-save.md', folder);
                const uri = vscode.Uri.file(file);
                await api.testing.dispatch(uri, { type: 'contentChanged' });
                await api.testing.flushPending(uri);
                await api.testing.save(uri);
                assert.strictEqual(fs.readFileSync(file, 'utf8'), '# Plain\n');
                if (process.platform !== 'win32') {
                    assert.strictEqual(fs.statSync(file).mode & 0o777, 0o640);
                }
                assert.deepStrictEqual(fs.readdirSync(folder).filter((n) => n.endsWith('.tmp')), []);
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
                await openedAndRendered('sales.xlsx', () => vscode.commands.executeCommand('vscode.open', uri('sales.xlsx')));
                assert.strictEqual(await waitForKind('sales.xlsx', 'viewer'), 'viewer');
            });

            g.test('a binary file forced into a text tab is handed to the viewer', async () => {
                await closeAll();
                await openedAndRendered('report.pdf', () => vscode.commands.executeCommand('vscode.openWith', uri('report.pdf'), 'default'));
                assert.strictEqual(await waitForKind('report.pdf', 'viewer'), 'viewer');
                assert.notStrictEqual(tabKind('report.pdf'), 'text');
            });

            g.test('a binary file forced into a text tab is handed to the viewer even when its type is associated with an editor that is not installed', async () => {
                await closeAll();
                const config = vscode.workspace.getConfiguration();
                const previous = config.inspect<Record<string, string>>('workbench.editorAssociations')?.globalValue;
                await config.update('workbench.editorAssociations', { ...(previous ?? {}), '*.pdf': 'uvtest.not.installed' }, vscode.ConfigurationTarget.Global);
                try {
                    await openedAndRendered('report.pdf', () => vscode.commands.executeCommand('vscode.openWith', uri('report.pdf'), 'default'));
                    assert.strictEqual(await waitForKind('report.pdf', 'viewer'), 'viewer');
                    assert.notStrictEqual(tabKind('report.pdf'), 'text');
                } finally {
                    await config.update('workbench.editorAssociations', previous, vscode.ConfigurationTarget.Global);
                }
            });

            g.test('Markdown opened through the text API is handed to the viewer', async () => {
                await closeAll();
                const doc = await vscode.workspace.openTextDocument(uri('guide.md'));
                await openedAndRendered('guide.md', () => vscode.window.showTextDocument(doc));
                assert.strictEqual(await waitForKind('guide.md', 'viewer'), 'viewer');
            });

            g.test('Open as Text keeps the text editor', async () => {
                await closeAll();
                await vscode.commands.executeCommand('ultimateViewer.openAsText', uri('guide.md'));
                await new Promise((resolve) => setTimeout(resolve, 2500));
                assert.strictEqual(tabKind('guide.md'), 'text');
            });

            g.test('Open in the Text Editor swaps the viewer tab for a text tab, once', async () => {
                await closeAll();
                await vscode.commands.executeCommand('vscode.openWith', uri('guide.md'), VIEW_TYPE);
                assert.strictEqual(await waitForKind('guide.md', 'viewer'), 'viewer');
                await vscode.commands.executeCommand('ultimateViewer.openInTextEditor', uri('guide.md'));
                assert.strictEqual(await waitForKind('guide.md', 'text'), 'text');
                await new Promise((resolve) => setTimeout(resolve, 1500));
                const tabs = vscode.window.tabGroups.all.flatMap((gr) => gr.tabs).filter((t) => (t.input as { uri?: vscode.Uri } | undefined)?.uri?.fsPath.endsWith('guide.md'));
                assert.strictEqual(tabs.length, 1, 'one tab for the file');
                assert.ok(tabs[0].input instanceof vscode.TabInputText, 'and it is the text editor');
            });

            g.test('reopening a file right after closing it mid-startup still renders', async () => {
                const names = ['sales.xlsx', 'report.pdf', 'people.csv'];
                for (let round = 0; round < 3; round++) {
                    for (const name of names) {
                        await vscode.commands.executeCommand('vscode.openWith', uri(name), VIEW_TYPE);
                        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
                    }
                    for (const name of names) {
                        await closeAll();
                        await openedAndRendered(name, () => vscode.commands.executeCommand('vscode.openWith', uri(name), VIEW_TYPE));
                    }
                }
            });

            g.test('Open in FileGrix swaps a text tab for the FileGrix text view of the same type', async () => {
                await closeAll();
                const target = uri('../../../package.json');
                await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(target));
                await vscode.commands.executeCommand('ultimateViewer.openInFileGrix', target);
                await new Promise((resolve) => setTimeout(resolve, 2000));
                const tabs = vscode.window.tabGroups.all.flatMap((gr) => gr.tabs).filter((t) => (t.input as { uri?: vscode.Uri } | undefined)?.uri?.fsPath.endsWith('package.json'));
                assert.strictEqual(tabs.length, 1, 'one tab for the file');
                assert.strictEqual((tabs[0].input as { viewType?: string }).viewType, 'ultimateViewer.text');
            });

            g.test('Reopen With offers the viewer for any file, for example a .json', async () => {
                await closeAll();
                await vscode.commands.executeCommand('vscode.openWith', uri('../../../package.json'), 'ultimateViewer.any');
                const kinds = vscode.window.tabGroups.all.flatMap((gr) => gr.tabs).map((t) => (t.input as { viewType?: string })?.viewType);
                assert.ok(kinds.includes('ultimateViewer.any'));
            });
        });

        registerCitationTests(g as unknown as Parameters<typeof registerCitationTests>[0], activateApi as unknown as Parameters<typeof registerCitationTests>[1]);
        registerConvertSuite(g as unknown as Tdd, {
            activateApi: async () => (await activateApi()) as unknown as Parameters<typeof registerConvertSuite>[1] extends { activateApi: () => Promise<infer A> } ? A : never,
            openWithViewer: (name) => openWithViewer(name),
            closeAll,
            uri: (name) => vscode.Uri.file(path.join(SAMPLES, name)),
        });

        registerSheetToolsSuite(g as unknown as Tdd, {
            activateApi: async () => (await activateApi()) as unknown as Parameters<typeof registerSheetToolsSuite>[1] extends { activateApi: () => Promise<infer A> } ? A : never,
            openWithViewer: (name) => openWithViewer(name),
            closeAll,
            uri: (name) => vscode.Uri.file(path.join(SAMPLES, name)),
        });

        registerVideoCutSuite(g as unknown as Tdd, {
            activateApi: async () => (await activateApi()) as unknown as Parameters<typeof registerVideoCutSuite>[1] extends { activateApi: () => Promise<infer A> } ? A : never,
            openWithViewer: (name) => openWithViewer(name),
            closeAll,
            uri: (name) => vscode.Uri.file(path.join(SAMPLES, name)),
        });

        registerLatexSuite(g as unknown as Tdd, closeAll);

        registerAgentToolsSuite(g as unknown as Tdd);

        // The Ask AI suite runs last: after its task-starting test the next viewer opened in the same test window never reports ready
        // (reproduced with that one test followed by any viewer; every other Ask AI test is fine and each suite passes alone). The
        // cause is not found yet, so nothing may be opened after it.
        registerAskAiSuite(g as unknown as Tdd, {
            activateApi: async () => (await activateApi()) as unknown as AiApi,
            openWithViewer: (name) => openWithViewer(name),
            closeAll,
            uri: (name) => vscode.Uri.file(path.join(SAMPLES, name)),
        });

        g.test('exposes its settings with the documented defaults', () => {
            const config = vscode.workspace.getConfiguration('ultimateViewer');
            assert.strictEqual(config.get('maxFileSizeMB'), 100);
            assert.strictEqual(config.get('allowEditing'), true);
            assert.strictEqual(config.get('confirmLossySave'), true);
            assert.strictEqual(config.get('editWordDocuments'), false);
            assert.strictEqual(config.get('openFromChatsAndAgents'), true);
            assert.strictEqual(config.get('pageAppearance'), 'original');
            assert.strictEqual(config.get('contentFont'), 'notoSerif');
            assert.strictEqual(config.get('hiddenContent.autoScan'), 'badge');
            assert.strictEqual(config.get('pdf.defaultZoom'), 'actual');
            assert.strictEqual(config.get('pdf.defaultSidebar'), 'none');
            assert.strictEqual(config.get('pdf.scrollMode'), 'vertical');
            assert.strictEqual(config.get('pdf.spreadMode'), 'none');
        });

        g.test('PDF view settings are read per file, so a folder can override them', async () => {
            const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'uv-pdf-view-'));
            const file = vscode.Uri.file(path.join(folder, 'a.pdf'));
            const config = vscode.workspace.getConfiguration('ultimateViewer', file);
            const inspected = config.inspect('pdf.scrollMode');
            assert.ok(inspected, 'the setting is registered');
            assert.strictEqual(inspected?.defaultValue, 'vertical');
            assert.strictEqual(config.get('pdf.scrollMode'), 'vertical');
        });
    });

    await new Promise<void>((resolve, reject) => {
        mocha.run((failures) => (failures ? reject(new Error(`${failures} tests failed`)) : resolve()));
    });
}
