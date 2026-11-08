import * as vscode from 'vscode';
import type { StagedDocument } from './transports';

/** Scheme of the in-memory documents that carry an excerpt to an agent command that reads the active editor. */
export const STAGING_SCHEME = 'ultimateviewer-context';

const safeName = (name: string): string => name.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 80) || 'excerpt';

/**
 * Serves staged excerpts from memory (nothing is written to disk) and opens them as a read-only preview tab with the
 * whole text selected. One excerpt is open at a time.
 */
export class StagingProvider implements vscode.TextDocumentContentProvider, vscode.Disposable {
    private readonly contents = new Map<string, string>();
    private readonly registration: vscode.Disposable;
    private sequence = 0;
    private busy: Promise<unknown> = Promise.resolve();

    constructor() {
        this.registration = vscode.workspace.registerTextDocumentContentProvider(STAGING_SCHEME, this);
    }

    provideTextDocumentContent(uri: vscode.Uri): string {
        return this.contents.get(uri.query) ?? '';
    }

    /** Opens the text. Calls queue, so two stagings never interleave. */
    stage(text: string, name: string): Promise<StagedDocument> {
        const run = this.busy.then(() => this.open(text, name));
        this.busy = run.catch(() => undefined);
        return run;
    }

    private async open(text: string, name: string): Promise<StagedDocument> {
        const key = String(++this.sequence);
        this.contents.set(key, text);
        const uri = vscode.Uri.from({ scheme: STAGING_SCHEME, path: `/${safeName(name)}.txt`, query: key });
        try {
            const document = await vscode.workspace.openTextDocument(uri);
            const editor = await vscode.window.showTextDocument(document, { preview: true, preserveFocus: true });
            const last = document.lineAt(Math.max(0, document.lineCount - 1)).range.end;
            editor.selection = new vscode.Selection(new vscode.Position(0, 0), last);
            return { close: () => this.close(uri, key) };
        } catch (error) {
            this.contents.delete(key);
            throw error;
        }
    }

    private async close(uri: vscode.Uri, key: string): Promise<void> {
        try {
            const tabs = vscode.window.tabGroups.all.flatMap((group) => group.tabs);
            const tab = tabs.find((t) => t.input instanceof vscode.TabInputText && t.input.uri.toString() === uri.toString());
            if (tab) await vscode.window.tabGroups.close(tab);
        } finally {
            this.contents.delete(key);
        }
    }

    dispose(): void {
        this.registration.dispose();
        this.contents.clear();
    }
}
