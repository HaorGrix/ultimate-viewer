import * as vscode from 'vscode';
import { TYPE_FAMILIES, optedOutFamilies, planOptOut, type Associations } from './typeOptOut';

const FIRST_RUN_KEY = 'ultimateViewer.firstRunShown';
const AGENT_TOOLS_NOTICE_KEY = 'ultimateViewer.agentToolsNoticeShown';

/**
 * Asks which families should use the normal text editor, shows the exact setting change and writes
 * `workbench.editorAssociations` (user settings) only after the person confirms.
 */
export async function chooseFileTypes(): Promise<void> {
    const config = vscode.workspace.getConfiguration();
    const current = config.get<Associations>('workbench.editorAssociations') ?? {};
    const already = new Set(optedOutFamilies(current));
    const items = TYPE_FAMILIES.map((f) => ({
        label: vscode.l10n.t(f.label),
        description: f.extensions.map((e) => `.${e}`).join(' '),
        picked: already.has(f.id),
        id: f.id,
    }));
    const picked = await vscode.window.showQuickPick(items, {
        canPickMany: true,
        title: vscode.l10n.t('Choose File Types'),
        placeHolder: vscode.l10n.t('Tick the kinds of file that should open in the normal editor instead of FileGrix'),
    });
    if (!picked) return;
    const plan = planOptOut(current, picked.map((p) => p.id));
    if (plan.added.length === 0 && plan.removed.length === 0) {
        void vscode.window.showInformationMessage(vscode.l10n.t('No change is needed.'));
        return;
    }
    const detail = [
        plan.added.length ? vscode.l10n.t('Open in the normal editor: {0}', plan.added.join(' ')) : '',
        plan.removed.length ? vscode.l10n.t('Open in FileGrix again: {0}', plan.removed.join(' ')) : '',
    ].filter(Boolean).join('\n');
    await confirmAndWriteAssociations(config, plan.next, detail);
}

/** Shows the exact change to `workbench.editorAssociations` and writes it (user settings) only after the person confirms. */
export async function confirmAndWriteAssociations(config: vscode.WorkspaceConfiguration, next: Record<string, string>, detail: string): Promise<boolean> {
    const confirm = vscode.l10n.t('Change Settings');
    const answer = await vscode.window.showInformationMessage(vscode.l10n.t('This changes workbench.editorAssociations in your user settings.'), { modal: true, detail }, confirm);
    if (answer !== confirm) return false;
    try {
        await config.update('workbench.editorAssociations', next, vscode.ConfigurationTarget.Global);
    } catch (error) {
        void vscode.window.showErrorMessage(vscode.l10n.t('Could not change the settings: {0}', error instanceof Error ? error.message : String(error)));
        return false;
    }
    void vscode.window.showInformationMessage(vscode.l10n.t('Settings changed. Files already open keep their current editor until you reopen them.'));
    return true;
}

/** Once per installation: says what the extension opens and how to change it. Never writes a setting. */
export async function showFirstRun(context: vscode.ExtensionContext): Promise<void> {
    if (context.globalState.get<boolean>(FIRST_RUN_KEY)) return;
    await context.globalState.update(FIRST_RUN_KEY, true);
    const choose = vscode.l10n.t('Choose File Types');
    const guide = vscode.l10n.t('Open the Guide');
    const answer = await vscode.window.showInformationMessage(
        vscode.l10n.t('FileGrix opens PDF, Office, Markdown, CSV, image, audio, archive, database and many other files. Your code and text files stay in the normal editor. You can keep the normal editor for any kind of file.'),
        choose, guide);
    if (answer === choose) await chooseFileTypes();
    else if (answer === guide) await vscode.commands.executeCommand('workbench.action.openWalkthrough', 'haorgrix.ultimate-viewer#ultimateViewer.welcome', false);
}

/**
 * Once per installation: says that AI agents get read-only tools to read the documents the person has open, and offers to switch
 * them off. The tools are on by default, so the person is told before an agent uses them.
 */
export async function showAgentToolsNotice(context: vscode.ExtensionContext): Promise<void> {
    if (context.globalState.get<boolean>(AGENT_TOOLS_NOTICE_KEY)) return;
    const config = vscode.workspace.getConfiguration('ultimateViewer');
    if (config.get<boolean>('agentTools.enabled', true) !== true) return;
    await context.globalState.update(AGENT_TOOLS_NOTICE_KEY, true);
    const keep = vscode.l10n.t('Keep On');
    const off = vscode.l10n.t('Turn Off');
    const answer = await vscode.window.showInformationMessage(
        vscode.l10n.t('FileGrix gives AI agents in your editor read-only tools to read PDF, Office and other documents. It never sends anything anywhere itself, and secret-looking files are refused. You can turn the tools off.'),
        keep, off);
    if (answer !== off) return;
    try {
        await config.update('agentTools.enabled', false, vscode.ConfigurationTarget.Global);
        void vscode.window.showInformationMessage(vscode.l10n.t('The agent tools are off.'));
    } catch (error) {
        void vscode.window.showErrorMessage(vscode.l10n.t('Could not change the settings: {0}', error instanceof Error ? error.message : String(error)));
    }
}
