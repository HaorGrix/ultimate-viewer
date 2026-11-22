import * as vscode from 'vscode';
import { ExportPicker, saveExport } from './exportFile';

export type PrintOutcome =
    | { type: 'printSaved'; name: string }
    | { type: 'printCancelled' };

/** The person's Downloads folder on a desktop editor that runs next to them, or undefined when it does not exist (browser or remote window). */
export async function downloadsFolder(): Promise<vscode.Uri | undefined> {
    if (vscode.env.uiKind !== vscode.UIKind.Desktop || vscode.env.remoteName) return undefined;
    const [fs, os, path] = await Promise.all([import('fs/promises'), import('os'), import('path')]);
    const folder = path.join(os.homedir(), 'Downloads');
    try {
        return (await fs.stat(folder)).isDirectory() ? vscode.Uri.file(folder) : undefined;
    } catch {
        return undefined;
    }
}

/**
 * Saves the PDF the webview made. The webview cannot show the system print dialog, and nothing is written to a hidden
 * temporary folder: the Save dialog opens in the Downloads folder (next to the file when there is none) and the person
 * picks the name and place. Cancelling writes nothing.
 */
export async function printDocument(source: vscode.Uri, name: string, data: Uint8Array, pick?: ExportPicker): Promise<PrintOutcome> {
    const saved = await saveExport(source, name, 'pdf', data, pick, await downloadsFolder());
    if (saved.type === 'exportFailed') throw new Error(saved.message);
    return saved.type === 'exportSaved' ? { type: 'printSaved', name: saved.name } : { type: 'printCancelled' };
}
