import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

const VIEW_TYPE = 'ultimateViewer.preview';
const SAMPLES = path.resolve(__dirname, '..', '..', 'test', 'e2e', 'samples');
const LINK = 'vscode://haorgrix.ultimate-viewer/open';

interface Place { [key: string]: unknown }

export interface CitationsApi {
    testing: {
        onDidNavigate: vscode.Event<{ uri: vscode.Uri; ok: boolean; place?: Place }>;
        openPanels(): number;
        citations: {
            handleUri(uri: vscode.Uri): Promise<boolean>;
            openAt(args: unknown): Promise<boolean>;
            setConfirm(confirm: (uri: vscode.Uri) => Promise<boolean>): void;
            linksIn(text: string, baseDir?: vscode.Uri): Promise<Array<{ text: string; path: string; location: Place }>>;
        };
    };
}

type Navigated = { uri: vscode.Uri; ok: boolean; place?: Place };

/** Resolves with the next answer a viewer gives to a request to go to a place in the named file. */
function nextNavigation(api: CitationsApi, name: string): Promise<Navigated> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { sub.dispose(); reject(new Error(`${name} did not report a navigation within 25s`)); }, 25000);
        const sub = api.testing.onDidNavigate((event) => {
            if (!event.uri.fsPath.endsWith(name)) return;
            clearTimeout(timer);
            sub.dispose();
            resolve(event);
        });
    });
}

const tabsFor = (name: string): vscode.Tab[] =>
    vscode.window.tabGroups.all.flatMap((group) => group.tabs).filter((tab) => (tab.input as { uri?: vscode.Uri } | undefined)?.uri?.fsPath.endsWith(name));

const viewerTabsFor = (name: string): vscode.Tab[] => tabsFor(name).filter((tab) => (tab.input as { viewType?: string } | undefined)?.viewType === VIEW_TYPE);

async function closeAll(): Promise<void> {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    // A chat or side panel left open by an earlier test can cover the editor area, and a viewer that is not visible never renders.
    for (const command of ['workbench.action.closePanel', 'workbench.action.closeAuxiliaryBar', 'workbench.action.focusFirstEditorGroup']) {
        try { await vscode.commands.executeCommand(command); } catch { /* the command may not exist in this editor version */ }
    }
    // The editor tells the extension a tab is gone a moment after the close command returns: let that settle before the next open.
    await new Promise((resolve) => setTimeout(resolve, 400));
}

const settle = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export function registerCitationTests(g: { suite: Mocha.SuiteFunction; test: Mocha.TestFunction; teardown: Mocha.HookFunction }, getApi: () => Promise<CitationsApi>): void {
    g.suite('Links to a place in a file', () => {
        let api: CitationsApi;
        const file = (name: string): vscode.Uri => vscode.Uri.file(path.join(SAMPLES, name));

        g.teardown(async () => {
            await closeAll();
            await vscode.workspace.getConfiguration('ultimateViewer').update('links.enabled', undefined, vscode.ConfigurationTarget.Global);
            api?.testing.citations.setConfirm(async () => false);
        });

        g.test('the open link opens a PDF at a page', async () => {
            api = await getApi();
            await closeAll();
            const done = nextNavigation(api, 'report.pdf');
            const ok = await api.testing.citations.handleUri(vscode.Uri.parse(`${LINK}?file=report.pdf&page=2`));
            const result = await done;
            assert.strictEqual(ok, true);
            assert.strictEqual(result.ok, true);
            assert.deepStrictEqual(result.place, { page: 2 });
            assert.strictEqual(viewerTabsFor('report.pdf').length, 1);
        });

        g.test('the open link opens a CSV at a row and column, and a second link moves the same tab', async () => {
            api = await getApi();
            await closeAll();
            let done = nextNavigation(api, 'people.csv');
            assert.strictEqual(await api.testing.citations.handleUri(vscode.Uri.parse(`${LINK}?file=people.csv&row=5&column=2`)), true);
            assert.deepStrictEqual((await done).place, { row: 5, column: 2 });
            done = nextNavigation(api, 'people.csv');
            assert.strictEqual(await api.testing.citations.handleUri(vscode.Uri.parse(`${LINK}?file=${encodeURIComponent(path.join(SAMPLES, 'people.csv'))}&row=30&column=3`)), true);
            assert.deepStrictEqual((await done).place, { row: 30, column: 3 });
            assert.strictEqual(tabsFor('people.csv').length, 1, 'no duplicate tab');
        });

        g.test('vscode.open with a fragment opens the PDF at that page', async () => {
            api = await getApi();
            await closeAll();
            const done = nextNavigation(api, 'report.pdf');
            await vscode.commands.executeCommand('vscode.open', file('report.pdf').with({ fragment: 'page=3' }));
            const result = await done;
            assert.strictEqual(result.ok, true);
            assert.deepStrictEqual(result.place, { page: 3 });
            await settle(500);
            assert.strictEqual(tabsFor('report.pdf').length, 1);
        });

        g.test('vscode.open with a fragment opens a CSV at that cell', async () => {
            api = await getApi();
            await closeAll();
            const done = nextNavigation(api, 'people.csv');
            await vscode.commands.executeCommand('vscode.open', file('people.csv').with({ fragment: 'row=12&column=1' }));
            const result = await done;
            assert.strictEqual(result.ok, true);
            assert.deepStrictEqual(result.place, { row: 12, column: 1 });
        });

        g.test('a second fragment link for an open file moves the viewer in place and leaves no duplicate tab', async () => {
            api = await getApi();
            await closeAll();
            let done = nextNavigation(api, 'report.pdf');
            await vscode.commands.executeCommand('vscode.open', file('report.pdf').with({ fragment: 'page=1' }), { preview: false });
            await done;
            const panels = api.testing.openPanels();
            done = nextNavigation(api, 'report.pdf');
            await vscode.commands.executeCommand('vscode.open', file('report.pdf').with({ fragment: 'page=3' }), { preview: false, viewColumn: vscode.ViewColumn.Beside });
            assert.deepStrictEqual((await done).place, { page: 3 });
            await settle(1000);
            assert.strictEqual(api.testing.openPanels(), panels);
            assert.strictEqual(tabsFor('report.pdf').length, 1, 'one tab for the file');
        });

        g.test('the command opens a workbook on a sheet and a cell, from text and from an object', async () => {
            api = await getApi();
            await closeAll();
            let done = nextNavigation(api, 'sales.xlsx');
            assert.strictEqual(await vscode.commands.executeCommand('ultimateViewer.openAt', { path: 'sales.xlsx', location: 'Forecast!B3' }), true);
            assert.deepStrictEqual((await done).place, { sheet: 'Forecast', cell: 'B3' });
            done = nextNavigation(api, 'sales.xlsx');
            assert.strictEqual(await vscode.commands.executeCommand('ultimateViewer.openAt', { uri: file('sales.xlsx').toString(), location: { sheet: 'Sales', cell: 'A1:B2' } }), true);
            assert.deepStrictEqual((await done).place, { sheet: 'Sales', cell: 'A1:B2' });
        });

        g.test('a place the file does not have is a calm failure, not an error', async () => {
            api = await getApi();
            await closeAll();
            const done = nextNavigation(api, 'report.pdf');
            const ok = await vscode.commands.executeCommand('ultimateViewer.openAt', { path: 'report.pdf', location: 'page=99' });
            const result = await done;
            assert.strictEqual(ok, false);
            assert.strictEqual(result.ok, false);
            assert.strictEqual(viewerTabsFor('report.pdf').length, 1, 'the file still opens');
        });

        g.test('a file open in the text editor opens in the viewer beside it', async () => {
            api = await getApi();
            await closeAll();
            await vscode.commands.executeCommand('ultimateViewer.openAsText', file('guide.md'));
            await settle(500);
            const done = nextNavigation(api, 'guide.md');
            await vscode.commands.executeCommand('ultimateViewer.openAt', { path: 'guide.md', location: 'heading=Roadmap' });
            const result = await done;
            assert.strictEqual(result.ok, true);
            const kinds = tabsFor('guide.md').map((tab) => (tab.input instanceof vscode.TabInputText ? 'text' : 'viewer'));
            assert.deepStrictEqual(kinds.sort(), ['text', 'viewer']);
            assert.notStrictEqual(viewerTabsFor('guide.md')[0].group.viewColumn, tabsFor('guide.md').find((t) => t.input instanceof vscode.TabInputText)?.group.viewColumn);
        });

        g.test('a path outside the workspace asks first, and traversal and bad schemes are refused', async () => {
            api = await getApi();
            await closeAll();
            const outside = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'uv-out-')), 'outside.csv');
            fs.writeFileSync(outside, 'a,b\n1,2\n3,4\n');
            const asked: string[] = [];
            api.testing.citations.setConfirm(async (uri) => { asked.push(uri.fsPath); return false; });
            assert.strictEqual(await api.testing.citations.openAt({ path: outside, location: 'row=2&column=1' }), false);
            assert.strictEqual(asked.length, 1);
            assert.strictEqual(tabsFor('outside.csv').length, 0, 'declined: nothing opened');
            api.testing.citations.setConfirm(async () => true);
            const done = nextNavigation(api, 'outside.csv');
            assert.strictEqual(await api.testing.citations.openAt({ path: outside, location: 'row=2&column=1' }), true);
            assert.deepStrictEqual((await done).place, { row: 2, column: 1 });
            await closeAll();
            api.testing.citations.setConfirm(async () => { throw new Error('must not ask'); });
            for (const bad of ['../../package.json', '../../../../../../etc/passwd', 'http://example.com/a.pdf', 'file:///etc/passwd', 'command:workbench.action.reloadWindow', '//host/share/a.pdf', 'nothing-here.pdf']) {
                assert.strictEqual(await api.testing.citations.openAt({ path: bad, location: 'page=1' }), false, bad);
            }
            assert.strictEqual(await api.testing.citations.handleUri(vscode.Uri.parse(`${LINK}?file=../../package.json&page=1`)), false);
            assert.strictEqual(await api.testing.citations.handleUri(vscode.Uri.parse(`${LINK}?file=report.pdf&page=1&evil=1`)), false);
            assert.strictEqual(await api.testing.citations.handleUri(vscode.Uri.parse('vscode://haorgrix.ultimate-viewer/other?file=report.pdf')), false);
            assert.strictEqual(tabsFor('package.json').length + tabsFor('passwd').length, 0);
        });

        g.test('with links turned off, the open link and fragments do nothing', async () => {
            api = await getApi();
            await closeAll();
            await vscode.workspace.getConfiguration('ultimateViewer').update('links.enabled', false, vscode.ConfigurationTarget.Global);
            assert.strictEqual(await api.testing.citations.handleUri(vscode.Uri.parse(`${LINK}?file=report.pdf&page=2`)), false);
            assert.strictEqual(tabsFor('report.pdf').length, 0);
            let navigated = false;
            const sub = api.testing.onDidNavigate(() => { navigated = true; });
            await vscode.commands.executeCommand('vscode.open', file('report.pdf').with({ fragment: 'page=3' }));
            await settle(3000);
            sub.dispose();
            assert.strictEqual(navigated, false);
            assert.strictEqual(tabsFor('report.pdf').length, 1, 'the file still opens');
        });

        g.test('references in a Markdown document become links, only for files that exist', async () => {
            api = await getApi();
            const doc = await vscode.workspace.openTextDocument({ language: 'markdown', content: 'See report.pdf#page=2, sales.xlsx#Sheet1!B7 and missing.pdf#page=1 and people.csv:5 or main.ts:9.\n' });
            const links = await vscode.commands.executeCommand<vscode.DocumentLink[]>('vscode.executeLinkProvider', doc.uri);
            const mine = links.filter((link) => link.target?.scheme === 'command' && link.target.path === 'ultimateViewer.openAt');
            const texts = mine.map((link) => doc.getText(link.range)).sort();
            assert.deepStrictEqual(texts, ['people.csv:5', 'report.pdf#page=2', 'sales.xlsx#Sheet1!B7']);
        });

        g.test('references found in terminal text resolve to files that exist', async () => {
            api = await getApi();
            const found = await api.testing.citations.linksIn('wrote ./report.pdf#page=4 and nope.pdf#page=1');
            assert.deepStrictEqual(found.map((item) => [item.text, path.basename(item.path), item.location]), [['./report.pdf#page=4', 'report.pdf', { page: 4 }]]);
        });

        g.test('Copy Link to This Place copies the path and the fragment of the page on screen', async () => {
            api = await getApi();
            await closeAll();
            let done = nextNavigation(api, 'report.pdf');
            await api.testing.citations.openAt({ path: 'report.pdf', location: 'page=2' });
            await done;
            await vscode.env.clipboard.writeText('');
            done = nextNavigation(api, 'report.pdf');
            void done.catch(() => undefined);
            await vscode.commands.executeCommand('ultimateViewer.copyLink');
            // The clipboard belongs to the person running the test and may change under it: wait for the link itself, not for any text.
            const end = Date.now() + 10000;
            let text = '';
            while (Date.now() < end && !/^report\.pdf#page=2$/.test(text)) {
                await settle(200);
                text = await vscode.env.clipboard.readText();
            }
            assert.strictEqual(text, 'report.pdf#page=2');
        });
    });
}
