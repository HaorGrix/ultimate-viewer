import type * as vscode from 'vscode';

/** The identity of a document: its URI without the fragment, so "report.pdf#page=3" and "report.pdf" are the same open file. */
export function documentKey(uri: vscode.Uri): string {
    return uri.with({ fragment: '' }).toString();
}
