import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import type { Tdd } from './askAi';

export interface SheetToolsApi {
    testing: {
        dispatch(uri: vscode.Uri, message: unknown): Promise<void>;
        setExportPicker(picker: ((suggested: vscode.Uri, format: string) => PromiseLike<vscode.Uri | undefined>) | undefined): void;
    };
}

interface Shared {
    activateApi: () => Promise<SheetToolsApi>;
    openWithViewer: (name: string) => Promise<vscode.Tab | undefined>;
    closeAll: () => Promise<void>;
    uri: (name: string) => vscode.Uri;
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Host side of the spreadsheet tools: the Save dialog behind "Save a copy as", and the Edit in VS Code button. */
export function registerSheetToolsSuite(g: Tdd, shared: Shared): void {
    g.suite('Spreadsheet tools in the real editor', () => {
        const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'uv-sheet-tools-'));

        g.teardown(() => { void shared.activateApi().then((api) => api.testing.setExportPicker(undefined)); });

        for (const [format, bytes] of [['tsv', 'a\tb\n1\t2'], ['xlsx', 'PK-test-bytes'], ['json', '[]\n']] as const) {
            g.test(`a copy as ${format} is written where the Save dialog points, next to the source by default`, async () => {
                await shared.closeAll();
                const api = await shared.activateApi();
                await shared.openWithViewer('people.csv');
                const target = vscode.Uri.file(path.join(folder, `copy.${format}`));
                const asked: { suggested: string; format: string }[] = [];
                api.testing.setExportPicker(async (suggested, fmt) => { asked.push({ suggested: suggested.fsPath, format: fmt }); return target; });
                await api.testing.dispatch(shared.uri('people.csv'), { type: 'exportFile', name: `people.${format}`, format, data: new TextEncoder().encode(bytes) });
                assert.strictEqual(asked.length, 1, 'the dialog was asked once');
                assert.strictEqual(asked[0].format, format);
                assert.strictEqual(asked[0].suggested, path.join(path.dirname(shared.uri('people.csv').fsPath), `people.${format}`), 'suggested next to the source');
                assert.strictEqual(fs.readFileSync(target.fsPath, 'utf8'), bytes, 'the bytes reached the file');
                await shared.closeAll();
            });
        }

        g.test('cancelling the Save dialog writes nothing, and a name that does not match the format is refused before the dialog', async () => {
            await shared.closeAll();
            const api = await shared.activateApi();
            await shared.openWithViewer('people.csv');
            const target = path.join(folder, 'cancelled.tsv');
            let asked = 0;
            api.testing.setExportPicker(async () => { asked++; return undefined; });
            await api.testing.dispatch(shared.uri('people.csv'), { type: 'exportFile', name: 'people.tsv', format: 'tsv', data: new TextEncoder().encode('x') });
            assert.strictEqual(asked, 1);
            assert.strictEqual(fs.existsSync(target), false);
            await api.testing.dispatch(shared.uri('people.csv'), { type: 'exportFile', name: 'people.exe', format: 'xlsx', data: new TextEncoder().encode('x') });
            await api.testing.dispatch(shared.uri('people.csv'), { type: 'exportFile', name: '../people.xlsx', format: 'xlsx', data: new TextEncoder().encode('x') });
            assert.strictEqual(asked, 1, 'invalid messages never reach the dialog');
            await shared.closeAll();
        });

        g.test('Edit in VS Code opens the CSV in the text editor', async () => {
            await shared.closeAll();
            const api = await shared.activateApi();
            const uri = shared.uri('people.csv');
            await shared.openWithViewer('people.csv');
            await api.testing.dispatch(uri, { type: 'openAsText' });
            let isText = false;
            for (let i = 0; i < 40 && !isText; i++) {
                await wait(250);
                const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
                isText = input instanceof vscode.TabInputText && input.uri.fsPath === uri.fsPath;
            }
            assert.ok(isText, 'the active tab is the plain text editor for people.csv');
            await shared.closeAll();
        });
    });
}
