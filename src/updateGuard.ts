import * as vscode from 'vscode';
import { computeBuildId } from './buildId';
import { Logger } from './logger';

/**
 * Notices when the extension's webview files changed on disk after this host started.
 *
 * An editor window keeps running the host code it loaded at startup. Installing the extension over itself (same version,
 * `--force`), or an auto-update that waits for a restart, replaces the files on disk under the running window. Pages are
 * built from the files on disk, so a page can then be newer than its host. The build id is a fingerprint of those files:
 * taken once at activation (startup) and again whenever a page is opened (current). A difference means "updated on disk".
 */
export class UpdateGuard {
    private readonly startup: Promise<string | undefined>;
    private notified = false;
    private stale = false;

    constructor(private readonly extensionUri: vscode.Uri, private readonly logger: Logger) {
        this.startup = this.measure();
    }

    private async measure(): Promise<string | undefined> {
        const folder = vscode.Uri.joinPath(this.extensionUri, 'src', 'webview');
        try {
            return await computeBuildId((relative) => Promise.resolve(vscode.workspace.fs.readFile(vscode.Uri.joinPath(folder, ...relative.split('/')))));
        } catch (error) {
            this.logger.warn(`Could not compute the build id: ${error instanceof Error ? error.message : String(error)}`);
            return undefined;
        }
    }

    /** Compares the files on disk now with the files at startup. Shows the notification once per window. Returns true when they differ. */
    async check(): Promise<boolean> {
        const [startupBuild, currentBuild] = [await this.startup, await this.measure()];
        if (startupBuild === undefined || currentBuild === undefined || startupBuild === currentBuild) return this.stale;
        this.stale = true;
        if (!this.notified) {
            this.notified = true;
            this.logger.warn(`The extension files changed on disk after this window started (build ${startupBuild}, now ${currentBuild}).`);
            void this.notify();
        }
        return true;
    }

    /** True once a check found a difference. The page is told when it asks for its document. */
    get isStale(): boolean {
        return this.stale;
    }

    private async notify(): Promise<void> {
        const reload = vscode.l10n.t('Reload Window');
        const choice = await vscode.window.showInformationMessage(vscode.l10n.t('Ultimate Viewer was updated on disk. Reload the window to finish updating.'), reload);
        if (choice === reload) await vscode.commands.executeCommand('workbench.action.reloadWindow');
    }
}
