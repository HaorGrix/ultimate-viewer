import * as vscode from 'vscode';
import { Logger } from './logger';
import { UltimateViewerProvider, VIEW_TYPE } from './viewerProvider';

function activeUri(): vscode.Uri | undefined {
    const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input as { uri?: vscode.Uri } | undefined;
    return input?.uri ?? vscode.window.activeTextEditor?.document.uri;
}

export function activate(context: vscode.ExtensionContext): void {
    const logger = new Logger();
    context.subscriptions.push(
        logger,
        UltimateViewerProvider.register(context, logger),
        vscode.commands.registerCommand('ultimateViewer.openWith', async (resource?: vscode.Uri) => {
            const uri = resource ?? activeUri();
            if (!uri) {
                void vscode.window.showInformationMessage(vscode.l10n.t('Open a file first.'));
                return;
            }
            await vscode.commands.executeCommand('vscode.openWith', uri, VIEW_TYPE);
        }),
        vscode.commands.registerCommand('ultimateViewer.openAsText', async (resource?: vscode.Uri) => {
            const uri = resource ?? activeUri();
            if (!uri) {
                void vscode.window.showInformationMessage(vscode.l10n.t('Open a file first.'));
                return;
            }
            await vscode.commands.executeCommand('vscode.openWith', uri, 'default');
        }),
        vscode.commands.registerCommand('ultimateViewer.showLog', () => logger.show())
    );
    logger.info('Ultimate Viewer activated.');
}

export function deactivate(): void {}
