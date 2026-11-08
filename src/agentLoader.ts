import * as vscode from 'vscode';
import type { AgentToolsHandle } from './agent/vscode/entry';
import type { Logger } from './logger';

/** What the host shares with the agent tools. The tools themselves are a separate Node-only bundle (dist/agent/register.js). */
export function loadAgentTools(context: vscode.ExtensionContext, logger: Logger): AgentToolsHandle | undefined {
    const unavailable = (message: string) => (): void => { void vscode.window.showInformationMessage(message); };
    const webOnly = unavailable(vscode.l10n.t('Agent tools need the desktop editor. They are not available in the browser.'));
    const failed = unavailable(vscode.l10n.t('Agent tools could not be loaded. Open the Ultimate Viewer log for the reason.'));
    if (vscode.env.uiKind !== vscode.UIKind.Desktop) {
        context.subscriptions.push(
            vscode.commands.registerCommand('ultimateViewer.copyMcpConfig', webOnly),
            vscode.commands.registerCommand('ultimateViewer.showAgentToolsStatus', webOnly)
        );
        return undefined;
    }
    try {
        const file = vscode.Uri.joinPath(context.extensionUri, 'dist', 'agent', 'register.js').fsPath;
        const mod = require(file) as { activateAgentTools(c: vscode.ExtensionContext, l: Logger): AgentToolsHandle };
        return mod.activateAgentTools(context, logger);
    } catch (e) {
        logger.error('Agent tools could not be loaded.', e);
        context.subscriptions.push(
            vscode.commands.registerCommand('ultimateViewer.copyMcpConfig', failed),
            vscode.commands.registerCommand('ultimateViewer.showAgentToolsStatus', failed)
        );
        return undefined;
    }
}
