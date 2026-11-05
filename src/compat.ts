import * as vscode from 'vscode';
import { isOlderThan } from './version';

/** Oldest editor the extension is built to run on (matches engines.vscode). */
export const MINIMUM_VERSION = '1.75.0';
/** Editors older than this still work but miss newer editor features, so the user is told once. */
export const RECOMMENDED_VERSION = '1.85.0';

const DISMISSED_KEY = 'ultimateViewer.oldEditorNoticeDismissed';

/** Shows a one-time, dismissible notice when the editor is older than the recommended version. */
export async function notifyIfEditorIsOld(context: vscode.ExtensionContext): Promise<void> {
    if (!isOlderThan(vscode.version, RECOMMENDED_VERSION)) return;
    if (context.globalState.get<boolean>(DISMISSED_KEY)) return;
    const update = vscode.l10n.t('Update editor');
    const dismiss = vscode.l10n.t("Don't show again");
    const choice = await vscode.window.showInformationMessage(
        vscode.l10n.t(
            'Ultimate Viewer works best on editor version {0} or newer. You are on {1}. Updating your editor gives you the latest fixes.',
            RECOMMENDED_VERSION,
            vscode.version,
        ),
        update,
        dismiss,
    );
    if (choice === update) {
        await vscode.commands.executeCommand('update.checkForUpdate');
    } else if (choice === dismiss) {
        await context.globalState.update(DISMISSED_KEY, true);
    }
}
