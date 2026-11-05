import * as vscode from 'vscode';

export interface ViewerSettings {
    /** Largest non-streamed file the viewer will load, in bytes. */
    maxFileBytes: number;
    allowEditing: boolean;
    confirmLossySave: boolean;
    /** Word documents are rebuilt from HTML on save, so editing them is opt-in. */
    editWordDocuments: boolean;
}

export function readSettings(): ViewerSettings {
    const config = vscode.workspace.getConfiguration('ultimateViewer');
    const maxMb = Math.max(1, config.get<number>('maxFileSizeMB', 100));
    return {
        maxFileBytes: maxMb * 1024 * 1024,
        allowEditing: config.get<boolean>('allowEditing', true),
        confirmLossySave: config.get<boolean>('confirmLossySave', true),
        editWordDocuments: config.get<boolean>('editWordDocuments', false),
    };
}
