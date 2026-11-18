import * as vscode from 'vscode';
import { extensionOf } from './formats';
import { Logger } from './logger';
import { closeTabIfOpen } from './tabs';
import { TakeoverContext, decideTakeover } from './takeoverRules';

const EXEMPT_MS = 10_000;

/** The ids of the custom editors that the installed extensions provide. */
function installedCustomEditors(): ReadonlySet<string> {
    const ids = new Set<string>();
    for (const extension of vscode.extensions.all) {
        const editors = (extension.packageJSON as { contributes?: { customEditors?: { viewType?: unknown }[] } } | undefined)?.contributes?.customEditors;
        if (Array.isArray(editors)) for (const editor of editors) if (typeof editor.viewType === 'string') ids.add(editor.viewType);
    }
    return ids;
}

/**
 * Files opened by chat panels and AI agents often arrive as plain text tabs (the editor shows
 * "the file is binary" or raw text). This watches for those tabs and reopens the file in the viewer,
 * in the same place, so it behaves the same however the file was opened.
 */
export class TabTakeover implements vscode.Disposable {
    private readonly subscription: vscode.Disposable;
    private readonly exempt = new Map<string, number>();
    private readonly handling = new Set<string>();

    constructor(private readonly viewTypes: readonly string[], private readonly primary: string, private readonly logger: Logger) {
        this.subscription = vscode.window.tabGroups.onDidChangeTabs((event) => {
            for (const tab of event.opened) void this.consider(tab);
        });
        // Tabs already open when the extension starts (for example restored after a reload).
        for (const group of vscode.window.tabGroups.all) for (const tab of group.tabs) void this.consider(tab);
    }

    /** The user asked for the text editor on purpose; leave that tab alone for a short while. */
    exemptFromTakeover(uri: vscode.Uri): void {
        this.exempt.set(uri.toString(), Date.now() + EXEMPT_MS);
    }

    dispose(): void {
        this.subscription.dispose();
    }

    private isExempt(uri: vscode.Uri): boolean {
        const until = this.exempt.get(uri.toString());
        if (until === undefined) return false;
        if (until < Date.now()) { this.exempt.delete(uri.toString()); return false; }
        return true;
    }

    private async consider(tab: vscode.Tab): Promise<void> {
        const input = tab.input;
        if (!(input instanceof vscode.TabInputText)) return;
        const uri = input.uri;
        const key = `${tab.group.viewColumn}:${uri.toString()}`;
        if (this.handling.has(key)) return;

        const config = vscode.workspace.getConfiguration();
        const fileName = uri.path.split('/').pop() ?? uri.path;
        const context: TakeoverContext = {
            extension: extensionOf(fileName),
            scheme: uri.scheme,
            enabled: vscode.workspace.getConfiguration('ultimateViewer').get<boolean>('openFromChatsAndAgents', true),
            associations: config.get<Record<string, string>>('workbench.editorAssociations') ?? {},
            ownViewTypes: this.viewTypes,
            fileName,
            exempt: this.isExempt(uri),
            installedEditors: installedCustomEditors(),
        };
        const decision = decideTakeover(context);
        if (!decision) return;

        this.handling.add(key);
        const options = { viewColumn: tab.group.viewColumn, preview: tab.isPreview, preserveFocus: !tab.isActive };
        try {
            if (decision.to === 'editor') {
                try {
                    await vscode.commands.executeCommand('vscode.openWith', uri, decision.editor, options);
                    await closeTabIfOpen(tab);
                    this.logger.info(`Opened ${fileName} in ${decision.editor}, the editor chosen for it, instead of the text editor.`);
                    return;
                } catch (error) {
                    // The chosen editor could not open it: the viewer is better than a screen of raw bytes.
                    this.logger.warn(`Could not open ${fileName} in ${decision.editor}: ${String(error)}`);
                }
            }
            await vscode.commands.executeCommand('vscode.openWith', uri, this.primary, options);
            await closeTabIfOpen(tab);
            this.logger.info(`Opened ${fileName} in the viewer instead of the text editor.`);
        } catch (error) {
            this.logger.warn(`Could not hand ${fileName} to the viewer: ${String(error)}`);
        } finally {
            this.handling.delete(key);
        }
    }
}
