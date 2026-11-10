import * as vscode from 'vscode';

/** The largest file the archive editor accepts from the file picker. The webview checks the same number again. */
export const MAX_ADD_FILE_BYTES = 64 * 1024 * 1024;

/** Chooses the file to add. The editor's Open dialog by default; the real-editor tests replace it because they cannot click a dialog. */
export type AddFilePicker = () => PromiseLike<vscode.Uri | undefined>;

const showOpenDialogForAdd: AddFilePicker = async () => {
    const picked = await vscode.window.showOpenDialog({ canSelectMany: false, canSelectFiles: true, canSelectFolders: false, openLabel: 'Add to archive' });
    return picked?.[0];
};

export type AddFileOutcome =
    | { type: 'fileToAdd'; name: string; data: Uint8Array }
    | { type: 'fileToAddCancelled' }
    | { type: 'fileToAddRefused'; reason: string };

/**
 * Asks the person for one file and reads it for the archive editor. The webview cannot open a file picker that reaches
 * the disk itself, so the choice and the read happen here, with a size cap checked before any bytes are read.
 */
export async function pickFileToAdd(pick: AddFilePicker = showOpenDialogForAdd): Promise<AddFileOutcome> {
    const uri = await pick();
    if (!uri) return { type: 'fileToAddCancelled' };
    const name = uri.path.split('/').pop() ?? '';
    if (name === '') return { type: 'fileToAddRefused', reason: 'The chosen item has no file name.' };
    const stat = await vscode.workspace.fs.stat(uri);
    if (stat.type & vscode.FileType.Directory) return { type: 'fileToAddRefused', reason: 'Folders cannot be added. Choose a single file.' };
    if (stat.size > MAX_ADD_FILE_BYTES) return { type: 'fileToAddRefused', reason: 'That file is larger than the 64 MB limit for adding to an archive.' };
    const data = await vscode.workspace.fs.readFile(uri);
    if (data.byteLength > MAX_ADD_FILE_BYTES) return { type: 'fileToAddRefused', reason: 'That file is larger than the 64 MB limit for adding to an archive.' };
    return { type: 'fileToAdd', name, data };
}
