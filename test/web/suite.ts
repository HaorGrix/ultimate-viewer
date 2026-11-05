import * as vscode from 'vscode';

const VIEW_TYPE = 'ultimateViewer.preview';
interface Api { onDidRender: vscode.Event<{ uri: vscode.Uri; ok: boolean; message?: string }> }

/** Runs inside the browser extension host (vscode.dev style). Throws on the first failure. */
export async function run(): Promise<void> {
    const ext = vscode.extensions.all.find((e) => e.id.endsWith('.ultimate-viewer'));
    if (!ext) throw new Error('extension not loaded in the browser host');
    const api = (await ext.activate()) as Api;
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) throw new Error('no workspace folder');

    for (const name of ['sales.xlsx', 'guide.md', 'project.zip', 'report.pdf', 'deck.pptx', 'photo.jpg']) {
        const uri = vscode.Uri.joinPath(folder.uri, name);
        const rendered = new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error(`${name} did not render within 30s`)), 30000);
            const sub = api.onDidRender((r) => {
                if (!r.uri.path.endsWith(name)) return;
                clearTimeout(timer);
                sub.dispose();
                if (r.ok) resolve(); else reject(new Error(`${name} failed to render: ${r.message}`));
            });
        });
        await vscode.commands.executeCommand('vscode.openWith', uri, VIEW_TYPE);
        await rendered;
        await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    }
}
