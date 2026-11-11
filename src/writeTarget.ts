import * as vscode from 'vscode';
import { writeFileAtomic } from './atomicWrite';

/** Local files are replaced atomically with plain error messages; other file systems use the editor's own writer. */
export async function writeLocalOrRemote(target: vscode.Uri, bytes: Uint8Array): Promise<void> {
    if (target.scheme === 'file') {
        await writeFileAtomic(target.fsPath, bytes);
        return;
    }
    await vscode.workspace.fs.writeFile(target, bytes);
}
