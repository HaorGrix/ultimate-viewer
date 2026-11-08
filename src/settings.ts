import * as vscode from 'vscode';
import { type BengaliFontChoice, parseBengaliFont } from './bengaliFont';
import { type AutoRefreshMode, parseAutoRefreshMode } from './liveRefresh';
import { type HiddenAutoScanMode, parseHiddenAutoScan } from './hiddenContent';

/** The "Review changes" settings. */
export interface ReviewSettings {
    enabled: boolean;
    maxBaselineBytes: number;
    autoShowChip: boolean;
}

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
    /** Font for Bengali text: the bundled Noto Serif Bengali, or whatever the editor's own font stack gives. */
    bengaliFont: BengaliFontChoice;
    /** Whether links to a place in a file (URI fragments, the open link, text and terminal links) are acted on. */
    linksEnabled: boolean;
    /** What "Copy link to this place" puts on the clipboard. */
    copyLinkFormat: 'path' | 'uri' | 'both';
    /** Whether and how the hidden-content inspector scans a file once it is drawn. */
    hiddenContentAutoScan: HiddenAutoScanMode;
    /** "Review changes": whether it is on, the memory it may use for earlier versions, and whether the change chip appears by itself. */
    review: ReviewSettings;
}

/** The clipboard format setting; anything unknown means the short path link. */
export function parseCopyLinkFormat(value: string | undefined): ViewerSettings['copyLinkFormat'] {
    return value === 'uri' || value === 'both' ? value : 'path';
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
        bengaliFont: parseBengaliFont(config.get<string>('bengaliFont')),
        linksEnabled: config.get<boolean>('links.enabled', true),
        copyLinkFormat: parseCopyLinkFormat(config.get<string>('links.copyFormat')),
        hiddenContentAutoScan: parseHiddenAutoScan(config.get<string>('hiddenContent.autoScan')),
        review: {
            enabled: config.get<boolean>('review.enabled', true),
            maxBaselineBytes: Math.max(1, Math.min(2048, config.get<number>('review.maxBaselineMB', 50))) * 1024 * 1024,
            autoShowChip: config.get<boolean>('review.autoShowChip', true),
        },
    };
}
