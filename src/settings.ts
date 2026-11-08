import * as vscode from 'vscode';
import { type AutoRefreshMode, parseAutoRefreshMode } from './liveRefresh';
import { type HiddenAutoScanMode, parseHiddenAutoScan } from './hiddenContent';

export interface ViewerSettings {
    /** Largest non-streamed file the viewer will load, in bytes. */
    maxFileBytes: number;
    allowEditing: boolean;
    confirmLossySave: boolean;
    /** Word documents are rebuilt from HTML on save, so editing them is opt-in. */
    editWordDocuments: boolean;
    /** Whether PDF and Word pages keep their own colours or follow a dark theme. */
    pageAppearance: 'original' | 'match-theme';
    /** What an open viewer does when its file changes on disk. */
    autoRefresh: AutoRefreshMode;
    /** Whether and how the hidden-content inspector scans a file once it is drawn. */
    hiddenContentAutoScan: HiddenAutoScanMode;
}

export function readSettings(): ViewerSettings {
    const config = vscode.workspace.getConfiguration('ultimateViewer');
    const maxMb = Math.max(1, config.get<number>('maxFileSizeMB', 100));
    return {
        maxFileBytes: maxMb * 1024 * 1024,
        allowEditing: config.get<boolean>('allowEditing', true),
        confirmLossySave: config.get<boolean>('confirmLossySave', true),
        editWordDocuments: config.get<boolean>('editWordDocuments', false),
        pageAppearance: config.get<'original' | 'match-theme'>('pageAppearance', 'original'),
        autoRefresh: parseAutoRefreshMode(config.get<string>('autoRefresh')),
        hiddenContentAutoScan: parseHiddenAutoScan(config.get<string>('hiddenContent.autoScan')),
    };
}
