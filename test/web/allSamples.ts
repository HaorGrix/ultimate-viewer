import * as vscode from 'vscode';

const PREVIEW = 'ultimateViewer.preview';
const ANY = 'ultimateViewer.any';

interface Api { onDidRender: vscode.Event<{ uri: vscode.Uri; ok: boolean; message?: string }> }

/** Deliberately damaged files. The viewer reports renderFailed for them and shows the preview page, as designed. */
const DAMAGED = /^(broken|truncated|garbage|corrupt|bad-magic|header-only|damaged|empty|fake|encrypted|many-tables|too-many|deep)|bomb|hostile/i;

/** Runs in the browser extension host (vscode.dev style). Opens every file of the mounted folder. */
export async function run(): Promise<void> {
    const ext = vscode.extensions.all.find((e) => e.id.endsWith('.ultimate-viewer'));
    if (!ext) throw new Error('extension not loaded in the browser host');
    const api = (await ext.activate()) as Api;
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) throw new Error('no workspace folder');
    const editors = (ext.packageJSON as { contributes: { customEditors: { viewType: string; selector: { filenamePattern: string }[] }[] } }).contributes.customEditors;
    const registered = new Set((editors.find((e) => e.viewType === PREVIEW)?.selector ?? []).map((s) => s.filenamePattern.replace('*.', '')));
    const entries = (await vscode.workspace.fs.readDirectory(folder.uri)).filter(([name, type]) => type === vscode.FileType.File && !name.startsWith('.')).map(([name]) => name).sort();

    const rows: string[] = [];
    let failures = 0;
    for (const file of entries) {
        const extension = file.includes('.') ? file.split('.').pop()!.toLowerCase() : '';
        const viewType = registered.has(extension) ? PREVIEW : ANY;
        const started = Date.now();
        let problem = '';
        const rendered = new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('did not render within 30s')), 30000);
            const sub = api.onDidRender((r) => {
                if (!r.uri.path.endsWith(file)) return;
                clearTimeout(timer);
                sub.dispose();
                if (r.ok) resolve(); else reject(new Error(`renderFailed: ${r.message ?? ''}`));
            });
        });
        try {
            await vscode.commands.executeCommand('vscode.openWith', vscode.Uri.joinPath(folder.uri, file), viewType);
            await rendered;
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (!(DAMAGED.test(file) && message.startsWith('renderFailed'))) problem = message;
        }
        if (problem) failures += 1;
        rows.push(`${problem ? 'FAIL' : 'ok  '} ${file.padEnd(28)} ${viewType.replace('ultimateViewer.', '').padEnd(8)} ${String(Date.now() - started).padStart(5)} ms ${problem}`);
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    }
    console.log(rows.join('\n'));
    console.log(`\n${entries.length - failures} of ${entries.length} files rendered in the browser editor.`);
    if (failures) throw new Error(`${failures} files failed to render`);
}
