import * as vscode from 'vscode';
import { loadAgentTools } from './agentLoader';
import { notifyIfEditorIsOld } from './compat';
import { CitationService } from './citations';
import type { AgentToolsHandle } from './agent/vscode/entry';
import { Logger } from './logger';
import { migrateRenamedSettings } from './settingsMigration';
import { registerSwitchCommands } from './switchCommand';
import { TabTakeover } from './takeover';
import { chooseFileTypes, showFirstRun } from './typeOptOutCommand';
import { extensionOf } from './formats';
import { TEXT_ENGINE_EXTENSIONS } from './takeoverRules';
import { RenderResult, TEXT_VIEW_TYPE, UltimateViewerProvider, VIEW_TYPE, VIEW_TYPES } from './viewerProvider';

export interface ExtensionApi {
    onDidRender: vscode.Event<RenderResult>;
    /** Present only when the test runner sets ULTIMATE_VIEWER_TESTING=1, so other extensions cannot inject messages. */
    testing?: UltimateViewerProvider['testing'] & { converter: UltimateViewerProvider['converter']['testing']; ai: UltimateViewerProvider['ai']; citations: CitationService['testing']; agentTools?: AgentToolsHandle['tools'] };
}

function activeUri(): vscode.Uri | undefined {
    const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input as { uri?: vscode.Uri } | undefined;
    return input?.uri ?? vscode.window.activeTextEditor?.document.uri;
}

let activeProvider: UltimateViewerProvider | undefined;

export function activate(context: vscode.ExtensionContext): ExtensionApi {
    const logger = new Logger();
    const { disposable, provider } = UltimateViewerProvider.register(context, logger);
    activeProvider = provider;
    const takeover = new TabTakeover(VIEW_TYPES, VIEW_TYPE, logger);
    const citations = new CitationService(context, provider, logger);
    citations.register();
    context.subscriptions.push(
        logger,
        disposable,
        takeover,
        citations,
        registerSwitchCommands(provider, takeover),
        vscode.commands.registerCommand('ultimateViewer.openWith', async (resource?: vscode.Uri) => {
            const uri = resource ?? activeUri();
            if (!uri) {
                void vscode.window.showInformationMessage(vscode.l10n.t('Open a file first.'));
                return;
            }
            const textEngine = TEXT_ENGINE_EXTENSIONS.has(extensionOf(uri.path.split('/').pop() ?? ''));
            await vscode.commands.executeCommand('vscode.openWith', uri, textEngine ? TEXT_VIEW_TYPE : VIEW_TYPE);
        }),
        vscode.commands.registerCommand('ultimateViewer.openAsText', async (resource?: vscode.Uri) => {
            const uri = resource ?? activeUri();
            if (!uri) {
                void vscode.window.showInformationMessage(vscode.l10n.t('Open a file first.'));
                return;
            }
            takeover.exemptFromTakeover(uri);
            await vscode.commands.executeCommand('vscode.openWith', uri, 'default');
        }),
        vscode.commands.registerCommand('ultimateViewer.openAsHex', async (resource?: vscode.Uri) => {
            const uri = resource ?? activeUri();
            if (!uri) {
                void vscode.window.showInformationMessage(vscode.l10n.t('Open a file first.'));
                return;
            }
            await provider.openAsHex(uri);
        }),
        vscode.commands.registerCommand('ultimateViewer.print', async () => {
            if (!(await provider.requestPrint())) void vscode.window.showInformationMessage(vscode.l10n.t('Open a file in FileGrix first.'));
        }),
        vscode.commands.registerCommand('ultimateViewer.convertToMarkdown', async () => {
            if (!(await provider.convertActive('md', 'save'))) void vscode.window.showInformationMessage(vscode.l10n.t('Open a document in FileGrix first.'));
        }),
        vscode.commands.registerCommand('ultimateViewer.refresh', async () => {
            if (!(await provider.requestRefresh())) void vscode.window.showInformationMessage(vscode.l10n.t('Open a file in FileGrix first.'));
        }),
        vscode.workspace.onDidChangeConfiguration((event) => {
            if (event.affectsConfiguration('ultimateViewer.contentFont')) void provider.broadcastContentFont();
        }),
        vscode.commands.registerCommand('ultimateViewer.askAi', async () => {
            if (!(await provider.requestAskAi())) void vscode.window.showInformationMessage(vscode.l10n.t('Open a file in FileGrix first.'));
        }),
        vscode.commands.registerCommand('ultimateViewer.showAiTargets', () => provider.ai.showTargets()),
        vscode.commands.registerCommand('ultimateViewer.showLog', () => logger.show()),
        vscode.commands.registerCommand('ultimateViewer.chooseFileTypes', () => chooseFileTypes())
    );
    void showFirstRun(context);
    migrateRenamedSettings(vscode.workspace.getConfiguration('ultimateViewer')).then(
        (copied) => { if (copied > 0) logger.info(`Moved ${copied} saved setting value(s) to their new names.`); },
        (error: unknown) => logger.error('Could not move saved settings to their new names.', error)
    );
    const agentTools = loadAgentTools(context, logger);
    logger.info(`FileGrix activated on editor ${vscode.version}.`);
    void notifyIfEditorIsOld(context);
    return { onDidRender: provider.onDidRender, ...(typeof process !== 'undefined' && process.env.ULTIMATE_VIEWER_TESTING === '1' ? { testing: { ...provider.testing, converter: provider.converter.testing, ai: provider.ai, citations: citations.testing, agentTools: agentTools?.tools } } : {}) };
}

/** Removes the temporary print copies; VS Code waits for the promise. */
export function deactivate(): Promise<void> | undefined {
    return activeProvider?.disposePrintCopies();
}
