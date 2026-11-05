import * as assert from 'assert';
import * as path from 'path';
import * as vscode from 'vscode';
import Mocha from 'mocha';

const VIEW_TYPE = 'ultimateViewer.preview';
const SAMPLES = path.resolve(__dirname, '..', '..', 'test', 'e2e', 'samples');

async function openWithViewer(name: string): Promise<vscode.Tab | undefined> {
    const uri = vscode.Uri.file(path.join(SAMPLES, name));
    await vscode.commands.executeCommand('vscode.openWith', uri, VIEW_TYPE);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return vscode.window.tabGroups.all.flatMap((g) => g.tabs).find((t) => {
        const input = t.input as { viewType?: string; uri?: vscode.Uri } | undefined;
        return input?.viewType === VIEW_TYPE && input.uri?.fsPath.endsWith(name);
    });
}

export async function run(): Promise<void> {
    const mocha = new Mocha({ ui: 'tdd', timeout: 60000, color: true });
    mocha.suite.emit('pre-require', global, 'suite', mocha);
    const g = global as unknown as { suite: Mocha.SuiteFunction; test: Mocha.TestFunction; suiteSetup: Mocha.HookFunction };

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

        for (const file of ['sales.xlsx', 'guide.md', 'project.zip', 'report.pdf']) {
            g.test(`opens ${file} in the custom editor`, async () => {
                const tab = await openWithViewer(file);
                assert.ok(tab, `${file} opened as a custom editor tab`);
                await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
            });
        }

        g.test('exposes its settings with the documented defaults', () => {
            const config = vscode.workspace.getConfiguration('ultimateViewer');
            assert.strictEqual(config.get('maxFileSizeMB'), 100);
            assert.strictEqual(config.get('allowEditing'), true);
            assert.strictEqual(config.get('confirmLossySave'), true);
            assert.strictEqual(config.get('editWordDocuments'), false);
        });
    });

    await new Promise<void>((resolve, reject) => {
        mocha.run((failures) => (failures ? reject(new Error(`${failures} tests failed`)) : resolve()));
    });
}
