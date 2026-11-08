import * as path from 'path';
import * as fs from 'fs';
import * as vscode from 'vscode';

const PREVIEW = 'ultimateViewer.preview';
const ANY = 'ultimateViewer.any';

interface Api { onDidRender: vscode.Event<{ uri: vscode.Uri; ok: boolean; message?: string }> }
interface Row { file: string; viewType: string; ms: number; problem: string }

/** Deliberately damaged files. The viewer reports renderFailed for them and shows the preview page, as designed. */
const DAMAGED = /^(broken|truncated|garbage|corrupt|bad-magic|header-only|damaged|empty|fake|encrypted|many-tables|too-many|deep)|bomb|hostile/i;

/** Extensions the main editor is registered for; everything else is opened through the any-file editor. */
function registeredExtensions(): Set<string> {
    const ext = vscode.extensions.all.find((e) => e.id.endsWith('.ultimate-viewer'));
    const editors = (ext?.packageJSON as { contributes: { customEditors: { viewType: string; selector: { filenamePattern: string }[] }[] } }).contributes.customEditors;
    const main = editors.find((e) => e.viewType === PREVIEW);
    return new Set((main?.selector ?? []).map((s) => s.filenamePattern.replace('*.', '').toLowerCase()));
}

/** Opens every file of the workspace folder in the real editor and reports which ones failed to render. */
export async function run(): Promise<void> {
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!folder) throw new Error('no workspace folder');
    const ext = vscode.extensions.all.find((e) => e.id.endsWith('.ultimate-viewer'));
    const api = (await ext?.activate()) as Api;
    const registered = registeredExtensions();
    const files = fs.readdirSync(folder).filter((f) => !f.startsWith('.')).sort();
    const rows: Row[] = [];

    for (const file of files) {
        const extension = path.extname(file).slice(1).toLowerCase();
        const viewType = registered.has(extension) ? PREVIEW : ANY;
        const uri = vscode.Uri.file(path.join(folder, file));
        const started = Date.now();
        let problem = '';
        const rendered = new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('did not render within 20s')), 20000);
            const sub = api.onDidRender((r) => {
                if (!r.uri.fsPath.endsWith(file)) return;
                clearTimeout(timer);
                sub.dispose();
                if (r.ok) resolve(); else reject(new Error(`renderFailed: ${r.message ?? ''}`));
            });
        });
        try {
            await vscode.commands.executeCommand('vscode.openWith', uri, viewType);
            await rendered;
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (!(DAMAGED.test(file) && message.startsWith('renderFailed'))) problem = message;
        }
        rows.push({ file, viewType, ms: Date.now() - started, problem });
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    }

    const failures = rows.filter((r) => r.problem);
    console.log(rows.map((r) => `${r.problem ? 'FAIL' : 'ok  '} ${r.file.padEnd(28)} ${r.viewType.replace('ultimateViewer.', '').padEnd(8)} ${String(r.ms).padStart(5)} ms ${r.problem}`).join('\n'));
    console.log(`\n${rows.length - failures.length} of ${rows.length} files rendered in the real editor.`);
    if (failures.length) throw new Error(`${failures.length} files failed to render`);
}
