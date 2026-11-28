import * as vscode from 'vscode';
import { extensionOf } from './formats';
import { type EditorChoice, type Associations, TEXT_EDITOR_ID, TYPE_FAMILIES, planExtensionChoice } from './typeOptOut';
import { confirmAndWriteAssociations } from './typeOptOutCommand';
import { closeTabIfOpen } from './tabs';
import type { TabTakeover } from './takeover';
import type { UltimateViewerProvider } from './viewerProvider';
import { ANY_VIEW_TYPE, HTML_VIEW_TYPE, TEXT_VIEW_TYPE, VIEW_TYPE } from './viewerProvider';
import { TEXT_ENGINE_EXTENSIONS } from './takeoverRules';

/** Every extension the main editor registers; the rest open in FileGrix only through the "any file" editor. */
const REGISTERED: readonly string[] = [...TYPE_FAMILIES.flatMap((f) => f.extensions), ...TEXT_ENGINE_EXTENSIONS];

/** The editor id to open a file with in FileGrix: the main editor for a registered type, the "any file" editor otherwise. */
export function fileGrixViewTypeFor(extension: string): string {
    if (extension === 'html' || extension === 'htm') return HTML_VIEW_TYPE;
    if (TEXT_ENGINE_EXTENSIONS.has(extension)) return TEXT_VIEW_TYPE;
    return REGISTERED.includes(extension) ? VIEW_TYPE : ANY_VIEW_TYPE;
}

function targetUri(resource?: vscode.Uri): vscode.Uri | undefined {
    if (resource) return resource;
    const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input as { uri?: vscode.Uri } | undefined;
    return input?.uri ?? vscode.window.activeTextEditor?.document.uri;
}

function tabFor(uri: vscode.Uri): vscode.Tab | undefined {
    const wanted = uri.with({ fragment: '' }).toString();
    const active = vscode.window.tabGroups.activeTabGroup.activeTab;
    const matches = (tab: vscode.Tab): boolean => {
        const input = tab.input as { uri?: vscode.Uri } | undefined;
        return input?.uri?.with({ fragment: '' }).toString() === wanted;
    };
    if (active && matches(active)) return active;
    for (const group of vscode.window.tabGroups.all) {
        const found = group.tabs.find(matches);
        if (found) return found;
    }
    return undefined;
}

/** Opens `uri` with `viewType` in the group of the tab it is shown in, then closes the old tab so it reads as the same tab. */
async function reopenInPlace(uri: vscode.Uri, viewType: string): Promise<void> {
    const old = tabFor(uri);
    const column = old?.group.viewColumn;
    await vscode.commands.executeCommand('vscode.openWith', uri, viewType, column);
    if (old && !old.isDirty) {
        try {
            await closeTabIfOpen(old);
        } catch {
            // The tab is already gone (for example the editor replaced it itself). Nothing is lost.
        }
    }
}

/** The text editor must not hold unsaved edits when its tab is replaced. Saves them after a confirmation, or stops. */
async function settleTextEdits(uri: vscode.Uri): Promise<boolean> {
    const document = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
    if (!document?.isDirty) return true;
    const save = vscode.l10n.t('Save');
    const fileName = uri.path.split('/').pop() ?? uri.path;
    const answer = await vscode.window.showWarningMessage(
        vscode.l10n.t('{0} has unsaved changes. Save them before opening the file in FileGrix?', fileName), { modal: true }, save);
    if (answer !== save) return false;
    return document.save();
}

async function remember(uri: vscode.Uri | undefined, choice: EditorChoice): Promise<void> {
    if (!uri) {
        void vscode.window.showInformationMessage(vscode.l10n.t('Open a file first.'));
        return;
    }
    const fileName = uri.path.split('/').pop() ?? uri.path;
    const extension = extensionOf(fileName);
    if (!extension) {
        void vscode.window.showInformationMessage(vscode.l10n.t('{0} has no file extension to remember.', fileName));
        return;
    }
    const config = vscode.workspace.getConfiguration();
    const current = config.get<Associations>('workbench.editorAssociations') ?? {};
    const plan = planExtensionChoice(current, extension, choice, REGISTERED, ANY_VIEW_TYPE);
    if (plan.before === plan.after) {
        void vscode.window.showInformationMessage(vscode.l10n.t('No change is needed.'));
        return;
    }
    const was = plan.before === undefined ? vscode.l10n.t('no entry') : plan.before;
    const now = plan.after === undefined ? vscode.l10n.t('entry removed, FileGrix opens it by default') : plan.after === TEXT_EDITOR_ID ? `${plan.after} (${vscode.l10n.t('the text editor')})` : plan.after;
    await confirmAndWriteAssociations(config, plan.next, `${plan.pattern}\n${vscode.l10n.t('Before: {0}', was)}\n${vscode.l10n.t('After: {0}', now)}`);
}

/** Registers the commands that switch a file between FileGrix and the normal text editor. */
export function registerSwitchCommands(provider: UltimateViewerProvider, takeover: TabTakeover): vscode.Disposable {
    return vscode.Disposable.from(
        vscode.commands.registerCommand('ultimateViewer.openInTextEditor', async (resource?: vscode.Uri) => {
            const uri = targetUri(resource);
            if (!uri) {
                void vscode.window.showInformationMessage(vscode.l10n.t('Open a file first.'));
                return;
            }
            if (!(await provider.settleUnsavedEdits(uri))) return;
            takeover.exemptFromTakeover(uri);
            await reopenInPlace(uri, TEXT_EDITOR_ID);
        }),
        vscode.commands.registerCommand('ultimateViewer.openInFileGrix', async (resource?: vscode.Uri) => {
            const uri = targetUri(resource);
            if (!uri) {
                void vscode.window.showInformationMessage(vscode.l10n.t('Open a file first.'));
                return;
            }
            if (!(await settleTextEdits(uri))) return;
            await reopenInPlace(uri, fileGrixViewTypeFor(extensionOf(uri.path.split('/').pop() ?? uri.path)));
        }),
        vscode.commands.registerCommand('ultimateViewer.alwaysUseTextEditor', (resource?: vscode.Uri) => remember(targetUri(resource), 'text')),
        vscode.commands.registerCommand('ultimateViewer.alwaysUseFileGrix', (resource?: vscode.Uri) => remember(targetUri(resource), 'filegrix'))
    );
}
