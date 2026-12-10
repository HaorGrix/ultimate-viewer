import * as vscode from 'vscode';
import type { Logger } from './logger';

const COMMANDS = ['build', 'preview', 'stop', 'showLog', 'clean', 'openPdf', 'wordCount', 'syncToPdf', 'syncFromPdf'].map((name) => `ultimateViewer.latex.${name}`);

/** The LaTeX tools run a program on the computer, so they are a separate Node-only bundle (dist/latex/register.js). */
export function loadLatexTools(context: vscode.ExtensionContext, logger: Logger): void {
    const unavailable = (message: string) => (): void => { void vscode.window.showInformationMessage(message); };
    const registerStubs = (message: string): void => {
        context.subscriptions.push(...COMMANDS.map((id) => vscode.commands.registerCommand(id, unavailable(message))));
    };
    if (vscode.env.uiKind !== vscode.UIKind.Desktop) {
        registerStubs(vscode.l10n.t('Building LaTeX needs the desktop editor. It is not available in the browser.'));
        return;
    }
    try {
        const file = vscode.Uri.joinPath(context.extensionUri, 'dist', 'latex', 'register.js').fsPath;
        const mod = require(file) as { activateLatex(c: vscode.ExtensionContext, l: Logger): void };
        mod.activateLatex(context, logger);
    } catch (e) {
        logger.error('LaTeX tools could not be loaded.', e);
        registerStubs(vscode.l10n.t('LaTeX tools could not be loaded. Open the FileGrix log for the reason.'));
    }
}
