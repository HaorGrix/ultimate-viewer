import type { BaselineInfo, BaselineKind, ChangeSummary } from './types';

/** What the host tells the page about the review state of the open document. */
export interface ReviewStateMessage {
    readonly type: 'reviewState';
    readonly enabled: boolean;
    /** The change chip appears by itself after a live reload (setting `ultimateViewer.review.autoShowChip`). */
    readonly autoShowChip: boolean;
    readonly baselines: readonly BaselineInfo[];
    /** The baseline `summary` was made against. */
    readonly baseline?: BaselineKind;
    readonly summary?: ChangeSummary;
    /** True when this state follows a live reload and was not asked for. */
    readonly auto?: boolean;
    /** True when a revert in this session can be undone. */
    readonly undoRevert: boolean;
    /** True when the page may offer "Copy as unified diff" for this file type. */
    readonly textual: boolean;
    readonly notice?: ReviewNotice;
}

export type ReviewNoticeCode = 'accepted' | 'reverted' | 'undone' | 'unsaved-edits' | 'baseline-missing' | 'changed-again' | 'cancelled' | 'failed' | 'no-backup';

export interface ReviewNotice {
    readonly code: ReviewNoticeCode;
    readonly baseline?: BaselineKind;
    readonly detail?: string;
}

/** The bytes of a baseline picture, for the pixel comparison in the page. */
export interface ReviewImageMessage {
    readonly type: 'reviewImageData';
    readonly baseline: BaselineKind;
    /** Base64 of the baseline file, or null when it cannot be sent. */
    readonly base64: string | null;
    readonly reason?: string;
}

/** Pictures larger than this are not sent to the page for a pixel comparison. */
export const MAX_IMAGE_COMPARE_BYTES = 24 * 1024 * 1024;
