import * as vscode from 'vscode';
import type { ExtractService } from '../../extract/service';
import { resolveDocumentPath } from '../pathPolicy';
import { runTool, type ToolOutput } from '../toolRunner';
import { parseToolInput, SPECS, type ToolId, type ToolSpec } from '../toolSpecs';
import { detectLm, type LmInvocation, type LmPrepared, type LmSupport } from './lmApi';
import { agentToolsEnabled, allowSensitiveFilesEnabled, readAgentLimits, workspaceRoots } from './settings';

/** The tools the editor lists. findHiddenContent is not contributed yet: see Agent-Tools.md, "Hidden-content extension point". */
export const LM_TOOL_IDS: readonly ToolId[] = ['describeDocument', 'readDocument', 'readDocumentPart'];

export interface RegisteredTools {
    names: string[];
    /** Same code path as the editor's invocation, for the integration test: `confirmed` stands for a chat confirmation having been shown. */
    invokeForTesting(id: ToolId, input: unknown, confirmed: boolean): Promise<string[]>;
    prepareForTesting(id: ToolId, input: unknown): Promise<LmPrepared | undefined>;
}

function shown(text: string): string {
    return text.length > 200 ? `${text.slice(0, 200)}...` : text;
}

function messageFor(spec: ToolSpec, name: string): string {
    if (spec.id === 'describeDocument') return vscode.l10n.t('Describing {0}', name);
    if (spec.id === 'readDocumentPart') return vscode.l10n.t('Reading part of {0}', name);
    return vscode.l10n.t('Reading {0}', name);
}

function parts(out: ToolOutput): string[] {
    return out.info ? [out.text, out.info] : [out.text];
}

export function registerLanguageModelTools(getService: () => ExtractService, log: (m: string) => void, support: LmSupport | undefined = detectLm()): { disposables: vscode.Disposable[]; tools?: RegisteredTools } {
    if (!support) return { disposables: [] };

    async function prepare(spec: ToolSpec, input: unknown): Promise<LmPrepared | undefined> {
        const parsed = parseToolInput(spec.id, input);
        if (!parsed.ok) return undefined;
        const name = parsed.call.path.split(/[\\/]/).pop() ?? parsed.call.path;
        const decision = await resolveDocumentPath(parsed.call.path, { roots: workspaceRoots(), allowOutside: true, allowSensitive: allowSensitiveFilesEnabled(), surface: 'lm' });
        const prepared: LmPrepared = { invocationMessage: messageFor(spec, name) };
        if (decision.ok && !decision.inside) {
            const asked = vscode.l10n.t('Allow reading {0}?', decision.realPath);
            const note = decision.realPath === parsed.call.path ? '' : ` ${vscode.l10n.t('Requested as {0}.', shown(parsed.call.path))}`;
            prepared.confirmationMessages = { title: vscode.l10n.t('Read a document outside the workspace'), message: `${asked}${note}` };
        }
        if (decision.ok && decision.sensitive) {
            const warning = vscode.l10n.t('{0} looks like it holds secrets ({1}). Reading it sends its content, including any passwords, tokens or keys, to the model. Allow reading it?', decision.name, decision.sensitive);
            const existing = prepared.confirmationMessages;
            prepared.confirmationMessages = { title: vscode.l10n.t('Read a file that looks like it holds secrets'), message: existing ? `${warning} ${existing.message}` : warning };
        }
        return prepared;
    }

    async function invoke(spec: ToolSpec, input: unknown, confirmed: boolean, token?: vscode.CancellationToken): Promise<string[]> {
        if (!agentToolsEnabled()) return ['FileGrix agent tools are turned off in the setting ultimateViewer.agentTools.enabled. Ask the person to turn them on.'];
        const controller = new AbortController();
        const sub = token?.onCancellationRequested(() => controller.abort());
        try {
            const out = await runTool(spec.id, input, {
                service: getService(), surface: 'lm', roots: workspaceRoots, limits: readAgentLimits, allowOutside: confirmed, allowSensitive: confirmed && allowSensitiveFilesEnabled(), signal: controller.signal,
            });
            const l = out.log;
            log(`tool ${spec.lmName} ok=${l.ok}${l.code ? ` code=${l.code}` : ''}${l.kind ? ` kind=${l.kind}` : ''}${l.chars !== undefined ? ` chars=${l.chars}` : ''}${l.truncated ? ' truncated=true' : ''}`);
            return parts(out);
        } finally {
            sub?.dispose();
        }
    }

    const specs = SPECS.filter((s) => LM_TOOL_IDS.includes(s.id));
    const disposables = specs.map((spec) => support.registerTool<unknown>(spec.lmName, {
        prepareInvocation: (options) => prepare(spec, options.input),
        // A token is present only for calls from the chat, where the confirmation returned by prepareInvocation was shown. A direct call from another extension has none, so a path outside the workspace is refused.
        invoke: async (options: LmInvocation<unknown>, token) => support.textResult(await invoke(spec, options.input, options.toolInvocationToken !== undefined, token)),
    }));
    const byId = (id: ToolId): ToolSpec => specs.find((s) => s.id === id) as ToolSpec;
    return {
        disposables,
        tools: {
            names: specs.map((s) => s.lmName),
            invokeForTesting: (id, input, confirmed) => invoke(byId(id), input, confirmed),
            prepareForTesting: (id, input) => prepare(byId(id), input),
        },
    };
}
