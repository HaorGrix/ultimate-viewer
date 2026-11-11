import * as vscode from 'vscode';

interface TabResource {
    uri?: vscode.Uri;
    viewType?: string;
}

function resourceOf(tab: vscode.Tab): TabResource {
    return (tab.input ?? {}) as TabResource;
}

function isSameEditor(a: vscode.Tab, b: vscode.Tab): boolean {
    const left = resourceOf(a);
    const right = resourceOf(b);
    return a.input?.constructor === b.input?.constructor
        && left.viewType === right.viewType
        && left.uri?.toString() === right.uri?.toString();
}

/**
 * Closes `old` once its replacement is open. Older VS Code versions hand out new Tab objects when a tab is
 * replaced or moved, so the object captured earlier can be stale; the tab is looked up again by what it shows.
 * Returns false when the tab is already gone.
 */
export async function closeTabIfOpen(old: vscode.Tab): Promise<boolean> {
    const live = vscode.window.tabGroups.all.flatMap((group) => group.tabs).find((tab) => tab === old)
        ?? vscode.window.tabGroups.all.flatMap((group) => group.tabs).find((tab) => isSameEditor(tab, old));
    if (!live) return false;
    return vscode.window.tabGroups.close(live);
}
