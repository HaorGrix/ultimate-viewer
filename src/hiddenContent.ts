/** What the hidden-content inspector does after a file is drawn: nothing, show a count on the toolbar button, or also show a banner when something suspicious is found. */
export type HiddenAutoScanMode = 'off' | 'badge' | 'banner';

/** Reads the setting ultimateViewer.hiddenContent.autoScan. Anything unknown means the default, 'badge'. */
export function parseHiddenAutoScan(value: unknown): HiddenAutoScanMode {
    return value === 'off' || value === 'banner' ? value : 'badge';
}
