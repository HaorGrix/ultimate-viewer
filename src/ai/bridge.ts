import * as vscode from 'vscode';
import { type AiAction, type AiContext, buildPrompt, describeLocation, taskFor, truncate } from '../webview/aiContext';
import type { Logger } from '../logger';
import { type AiSettings, readAiSettings, AI_SECTION } from './aiSettings';
import { type DetectEnv, type TargetStatus, detectTargets } from './detect';
import { relativeToWorkspace } from './paths';
import { StagingProvider } from './staging';
import { type AiTarget, type TargetProblem, type TransportKind, loadTargets } from './targets';
import { type TransportEnv, deliver } from './transports';

/** The validated `askAi` message from the page (see messages.ts). */
export interface AskAiMessage {
    action: AiAction;
    /** The question for 'ask', the target language for 'translate'. */
    prompt?: string;
    targetId: string;
    context: AiContext;
}

export interface AiTargetInfo {
    id: string;
    label: string;
    available: boolean;
    /** How the prompt will travel: the first transport that can run now. */
    transport: TransportKind;
    reason: string;
}

export interface AiTargetsReply {
    type: 'aiTargets';
    targets: AiTargetInfo[];
    defaultId: string;
    lastAction: AiAction | '';
    enabled: boolean;
    confirmBeforeSend: boolean;
    maxChars: number;
    /** The path agents will see, from the document's own URI. */
    relativePath: string;
}

export interface AskAiReply {
    type: 'askAiResult';
    ok: boolean;
    targetId: string;
    transport: TransportKind | 'none';
    message: string;
}

const LAST_ACTION_KEY = 'ultimateViewer.ai.lastAction';
const ACTIONS: readonly string[] = ['explain', 'improve', 'summarize', 'translate', 'ask'];

/** Finds agents, hands selections to them and reports the result. No method throws to its caller. */
export class AiBridge implements vscode.Disposable {
    private readonly staging = new StagingProvider();
    private override: AiTarget[] | undefined;
    private readonly asked = new vscode.EventEmitter<AskAiReply>();
    /** Fires after every ask, for the real-editor tests. */
    readonly onDidAsk = this.asked.event;

    constructor(private readonly state: vscode.Memento, private readonly logger: Logger) {}

    /** Tests replace the shipped registry with their own entries (a fake agent extension). */
    setTargetsForTesting(targets: AiTarget[] | undefined): void {
        this.override = targets;
    }

    private async snapshot(settings: AiSettings): Promise<{ statuses: TargetStatus[]; problems: TargetProblem[]; env: DetectEnv }> {
        const loaded = loadTargets(settings.customTargets);
        const commands = new Set(await vscode.commands.getCommands(true));
        const env: DetectEnv = {
            appName: vscode.env.appName,
            uriScheme: vscode.env.uriScheme,
            extensionVersion: (id) => {
                const extension = vscode.extensions.getExtension(id);
                return extension ? String((extension.packageJSON as { version?: unknown }).version ?? '') : undefined;
            },
            commands,
            allowAutoRun: settings.allowAutoRun,
            conversation: settings.conversation,
        };
        const targets = this.override ?? loaded.targets;
        return { statuses: detectTargets(targets, env), problems: loaded.problems, env };
    }

    /** The list of targets for the page, with the person's settings. */
    async listTargets(documentUri: vscode.Uri): Promise<AiTargetsReply> {
        const settings = readAiSettings();
        const { statuses, problems } = await this.snapshot(settings);
        problems.forEach((p) => this.logger.warn(`AI target ${p.id}: ${p.message}`));
        const folders = (vscode.workspace.workspaceFolders ?? []).map((f) => ({ name: f.name, path: f.uri.path }));
        const available = statuses.filter((s) => s.available);
        const preferred = available.find((s) => s.target.id === settings.defaultTarget) ?? available.find((s) => s.target.id !== 'copy') ?? available.find((s) => s.target.id === 'copy');
        const last = this.state.get<string>(LAST_ACTION_KEY, '');
        return {
            type: 'aiTargets',
            targets: statuses.map((s) => ({
                id: s.target.id,
                label: s.target.label,
                available: s.available,
                transport: s.transports.find((k) => k !== 'clipboard') ?? 'clipboard',
                reason: s.reasons.join(' '),
            })),
            defaultId: preferred?.target.id ?? 'copy',
            lastAction: ACTIONS.includes(last) ? (last as AiAction) : '',
            enabled: settings.enabled,
            confirmBeforeSend: settings.confirmBeforeSend,
            maxChars: settings.maxChars,
            relativePath: relativeToWorkspace(documentUri.path, folders),
        };
    }

    /** Builds the prompt for the document and hands it to the chosen target. */
    async ask(message: AskAiMessage, documentUri: vscode.Uri): Promise<AskAiReply> {
        const failed = (text: string): AskAiReply => ({ type: 'askAiResult', ok: false, targetId: message.targetId, transport: 'none', message: text });
        let reply: AskAiReply;
        try {
            reply = await this.run(message, documentUri);
        } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            this.logger.error('Ask AI failed unexpectedly:', error);
            reply = failed(vscode.l10n.t('Ask AI failed: {0}', detail));
        }
        this.asked.fire(reply);
        return reply;
    }

    private async run(message: AskAiMessage, documentUri: vscode.Uri): Promise<AskAiReply> {
        const settings = readAiSettings();
        const refuse = (text: string): AskAiReply => ({ type: 'askAiResult', ok: false, targetId: message.targetId, transport: 'none', message: text });
        if (!settings.enabled) return refuse(vscode.l10n.t('Ask AI is turned off in the settings (ultimateViewer.ai.enabled).'));

        const { statuses } = await this.snapshot(settings);
        const status = statuses.find((s) => s.target.id === message.targetId);
        if (!status) return refuse(vscode.l10n.t('Unknown target "{0}".', message.targetId));

        // The page already capped the text; the setting is applied again here because the page is not trusted.
        const cut = truncate(message.context.text, settings.maxChars);
        const context: AiContext = { text: cut.text, kind: message.context.kind, location: message.context.location };
        const original = Math.max(message.context.originalChars ?? 0, cut.truncated ? cut.originalChars : 0);
        if (original > cut.text.length) context.originalChars = original;

        const folders = (vscode.workspace.workspaceFolders ?? []).map((f) => ({ name: f.name, path: f.uri.path }));
        const relativePath = relativeToWorkspace(documentUri.path, folders);
        const task = taskFor(message.action, message.prompt);
        const prompt = buildPrompt(context, task, relativePath);
        const fileName = documentUri.path.split('/').pop() ?? 'document';

        const env: TransportEnv = {
            commands: new Set(await vscode.commands.getCommands(true)),
            execute: (command, args) => Promise.resolve(vscode.commands.executeCommand(command, ...args)),
            stage: (text, name) => this.staging.stage(text, name),
            copy: (text) => Promise.resolve(vscode.env.clipboard.writeText(text)),
            openUri: (uri) => Promise.resolve(vscode.env.openExternal(vscode.Uri.parse(uri))),
            uriScheme: vscode.env.uriScheme,
            allowAutoRun: settings.allowAutoRun,
            conversation: settings.conversation,
            confirmAutoRun: async (label) => (await vscode.window.showWarningMessage(
                vscode.l10n.t('This starts {0} working at once, and it may run tools. Continue?', label),
                { modal: true },
                vscode.l10n.t('Continue')
            )) === vscode.l10n.t('Continue'),
            t: (text, ...args) => vscode.l10n.t(text, ...args),
        };
        const result = await deliver(status.target, {
            action: message.action,
            prompt,
            values: {
                prompt,
                text: context.text,
                path: documentUri.scheme === 'file' ? documentUri.fsPath : documentUri.toString(),
                relativePath,
                location: describeLocation(context.kind, context.location),
                task,
                startLine: String(Number(context.location.startLine) || 1),
                endLine: String(Number(context.location.endLine) || (context.text.split('\n').length)),
            },
            stagingName: fileName,
        }, env);

        // Only metadata is logged: never the text.
        this.logger.info(`Ask AI: target=${status.target.id} action=${message.action} transport=${result.transport ?? 'none'} chars=${context.text.length} ok=${result.ok}`);
        if (result.ok) {
            await this.remember(status.target.id, message.action);
            if (result.transport === 'clipboard') void vscode.window.showInformationMessage(result.message);
        } else {
            void vscode.window.showErrorMessage(result.message);
        }
        return { type: 'askAiResult', ok: result.ok, targetId: status.target.id, transport: result.transport ?? 'none', message: result.message };
    }

    private async remember(targetId: string, action: AiAction): Promise<void> {
        try {
            await this.state.update(LAST_ACTION_KEY, action);
            const config = vscode.workspace.getConfiguration(AI_SECTION);
            if (config.get<string>('defaultTarget', '') !== targetId) await config.update('defaultTarget', targetId, vscode.ConfigurationTarget.Global);
        } catch (error) {
            this.logger.warn(`Could not remember the last Ask AI choice: ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    /** Writes every target, whether it is available and why, to the FileGrix log and shows it. */
    async showTargets(): Promise<void> {
        try {
            const settings = readAiSettings();
            const { statuses, problems } = await this.snapshot(settings);
            this.logger.info(`AI targets in ${vscode.env.appName}${settings.enabled ? '' : ' (Ask AI is turned off in the settings)'}:`);
            for (const status of statuses) {
                this.logger.info(`  ${status.available ? 'available    ' : 'not available'}  ${status.target.label} (${status.target.id}${status.target.verified ? ', verified' : ', not verified'})`);
                status.reasons.forEach((reason) => this.logger.info(`      ${reason}`));
            }
            problems.forEach((p) => this.logger.warn(`  invalid target ${p.id}: ${p.message}`));
            this.logger.show();
        } catch (error) {
            this.logger.error('Could not list the AI targets:', error);
            void vscode.window.showErrorMessage(vscode.l10n.t('Could not list the AI targets: {0}', error instanceof Error ? error.message : String(error)));
        }
    }

    dispose(): void {
        this.staging.dispose();
        this.asked.dispose();
    }
}
