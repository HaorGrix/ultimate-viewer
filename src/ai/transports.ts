import type { AiAction } from '../webview/aiContext';
import { type AiTarget, type PlaceholderValues, type TransportKind, type TransportSpec, expandArgs, stagingCommand, startsWork } from './targets';

/** A staged excerpt that is open in the editor. Closing it removes it again. */
export interface StagedDocument {
    close(): Promise<void>;
}

/** What the transports need from the editor. The real one is in bridge.ts, tests pass fakes. */
export interface TransportEnv {
    /** Every registered command id, used to skip a transport whose command does not exist. */
    commands: ReadonlySet<string>;
    execute(command: string, args: unknown[]): Promise<unknown>;
    /** Opens the text as a read-only document with everything selected, so a selection-based command can read it. */
    stage(text: string, name: string): Promise<StagedDocument>;
    copy(text: string): Promise<void>;
    /** Opens an address with the system or the editor (a URI handler of an agent). */
    openUri(uri: string): Promise<boolean>;
    /** The editor's URI scheme (vscode, cursor, vscode-insiders ...). */
    uriScheme: string;
    /** The setting ultimateViewer.ai.conversation: a route that continues the open conversation is skipped when it is 'new'. */
    conversation: 'current' | 'new';
    /** The setting ultimateViewer.ai.allowAutoRun: routes that start the agent working at once are refused unless it is on. */
    allowAutoRun: boolean;
    /** Asks the person before a route that starts work at once. */
    confirmAutoRun(label: string): Promise<boolean>;
    /** Translates a message that uses {0}, {1} placeholders. */
    t(message: string, ...args: (string | number)[]): string;
}

export interface AskRequest {
    action: AiAction;
    /** The whole prompt (context and task). */
    prompt: string;
    /** The pieces of it, for argument templates. */
    values: PlaceholderValues;
    /** A short name for the staging document, without folders. */
    stagingName: string;
}

export interface Attempt {
    transport: TransportKind;
    outcome: 'done' | 'skipped' | 'failed';
    detail?: string;
}

export interface DeliveryResult {
    ok: boolean;
    /** The transport that delivered, or null when nothing did. */
    transport: TransportKind | null;
    message: string;
    attempts: Attempt[];
}

const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** A route that starts work at once is skipped unless the setting allows it and the person confirms. Returns the skip reason, or undefined to go on. */
async function autoRunBlock(spec: TransportSpec, label: string, env: TransportEnv): Promise<string | undefined> {
    if (!startsWork(spec)) return undefined;
    if (!env.allowAutoRun) return env.t('This route starts {0} working at once, so it is off. Turn on "ultimateViewer.ai.allowAutoRun" to use it.', label);
    if (!(await env.confirmAutoRun(label))) return env.t('Cancelled: this route starts {0} working at once.', label);
    return undefined;
}

async function runUri(spec: TransportSpec, request: AskRequest, env: TransportEnv, label: string): Promise<Attempt> {
    const blocked = await autoRunBlock(spec, label, env);
    if (blocked) return { transport: 'uri', outcome: 'skipped', detail: blocked };
    const encoded = encodeURIComponent(request.prompt);
    if (spec.maxEncodedLength !== undefined && encoded.length > spec.maxEncodedLength) {
        return { transport: 'uri', outcome: 'skipped', detail: env.t('The prompt is too long for {0} to take through a link ({1} of {2} characters).', label, encoded.length, spec.maxEncodedLength) };
    }
    const url = (spec.urlTemplate ?? '').replace(/\{(uriScheme|promptEncoded)\}/g, (_w, name: string) => (name === 'uriScheme' ? env.uriScheme : encoded));
    try {
        const opened = await env.openUri(url);
        return opened ? { transport: 'uri', outcome: 'done' } : { transport: 'uri', outcome: 'failed', detail: env.t('The editor did not open the link for {0}.', label) };
    } catch (error) {
        return { transport: 'uri', outcome: 'failed', detail: env.t('The link for {0} failed: {1}', label, reason(error)) };
    }
}

async function runCommand(spec: TransportSpec, request: AskRequest, env: TransportEnv, label: string): Promise<Attempt> {
    const blocked = await autoRunBlock(spec, label, env);
    if (blocked) return { transport: 'command', outcome: 'skipped', detail: blocked };
    const command = spec.command;
    if (!command || !env.commands.has(command)) return { transport: 'command', outcome: 'skipped', detail: env.t('The command "{0}" does not exist. Check that the extension that provides it is installed and enabled.', command ?? '') };
    try {
        await env.execute(command, expandArgs(spec.args, request.values));
        return { transport: 'command', outcome: 'done' };
    } catch (error) {
        return { transport: 'command', outcome: 'failed', detail: env.t('The command "{0}" failed: {1}', command, reason(error)) };
    }
}

/**
 * Continues the conversation that is already open: the prompt goes to the clipboard and the agent's own focus command
 * brings that conversation forward with its input ready. The paste is left to the person, because a paste made by the
 * editor goes to whatever has the focus, and if that were a text file it would write the prompt into the file.
 */
async function runFocus(spec: TransportSpec, request: AskRequest, env: TransportEnv, label: string): Promise<Attempt> {
    const command = spec.command;
    if (!command || !env.commands.has(command)) return { transport: 'focus', outcome: 'skipped', detail: env.t('The command "{0}" does not exist. Check that the extension of {1} is installed and up to date.', command ?? '', label) };
    try {
        await env.copy(request.prompt);
        await env.execute(command, []);
        return { transport: 'focus', outcome: 'done' };
    } catch (error) {
        return { transport: 'focus', outcome: 'failed', detail: env.t('The command "{0}" failed: {1}', command, reason(error)) };
    }
}

async function runStaging(spec: TransportSpec, request: AskRequest, env: TransportEnv, label: string): Promise<Attempt> {
    const blocked = await autoRunBlock(spec, label, env);
    if (blocked) return { transport: 'staging', outcome: 'skipped', detail: blocked };
    const command = stagingCommand(spec, request.action, env.allowAutoRun);
    if (!command || !env.commands.has(command)) return { transport: 'staging', outcome: 'skipped', detail: env.t('The command "{0}" does not exist. Check that the extension that provides it is installed and enabled.', command ?? '') };
    let staged: StagedDocument | undefined;
    try {
        staged = await env.stage(request.values.text, request.stagingName);
        await env.execute(command, []);
        return { transport: 'staging', outcome: 'done' };
    } catch (error) {
        return { transport: 'staging', outcome: 'failed', detail: env.t('The command "{0}" failed: {1}', command, reason(error)) };
    } finally {
        // The excerpt must never stay open, whatever the command did.
        if (staged) await staged.close().catch(() => undefined);
    }
}

/**
 * Hands the prompt to a target. The target's transports are tried in order; a skipped or failed one falls through to
 * the next. The clipboard is the last resort for every target. Never throws.
 */
export async function deliver(target: AiTarget, request: AskRequest, env: TransportEnv): Promise<DeliveryResult> {
    const attempts: Attempt[] = [];
    const routes = env.conversation === 'new' ? target.transport.filter((s) => s.kind !== 'focus') : target.transport;
    const specs: TransportSpec[] = routes.some((s) => s.kind === 'clipboard') ? routes : [...routes, { kind: 'clipboard' }];

    for (const spec of specs) {
        if (spec.kind === 'command' || spec.kind === 'staging' || spec.kind === 'focus' || spec.kind === 'uri') {
            const attempt = spec.kind === 'command' ? await runCommand(spec, request, env, target.label)
                : spec.kind === 'staging' ? await runStaging(spec, request, env, target.label)
                : spec.kind === 'focus' ? await runFocus(spec, request, env, target.label)
                : await runUri(spec, request, env, target.label);
            attempts.push(attempt);
            if (attempt.outcome === 'done') {
                const message = spec.kind === 'command' || spec.kind === 'uri'
                    ? env.t('Opened {0} with your prompt. Press Enter there if it was not sent already.', target.label)
                    : spec.kind === 'focus'
                        ? env.t('Your prompt is copied and your open {0} conversation is in front. Paste it there with Cmd+V (Ctrl+V on Windows and Linux), then press Enter.', target.label)
                        : env.t('Added the selection to {0}. Type your task there, for example: {1}', target.label, request.values.task);
                return { ok: true, transport: spec.kind, message, attempts };
            }
            continue;
        }
        try {
            await env.copy(request.prompt);
        } catch (error) {
            attempts.push({ transport: 'clipboard', outcome: 'failed', detail: reason(error) });
            const failures = attempts.filter((a) => a.outcome !== 'done' && a.detail).map((a) => a.detail).join(' ');
            return { ok: false, transport: null, message: env.t('Could not deliver the prompt to {0}. {1}', target.label, failures), attempts };
        }
        attempts.push({ transport: 'clipboard', outcome: 'done' });
        const problems = attempts.filter((a) => a.outcome !== 'done' && a.detail).map((a) => a.detail).join(' ');
        const message = problems
            ? env.t('Could not reach {0}. {1} The prompt was copied to the clipboard instead.', target.label, problems)
            : target.id === 'copy'
                ? env.t('The prompt was copied to the clipboard.')
                : env.t('The prompt was copied to the clipboard. Paste it into {0}.', target.label);
        return { ok: true, transport: 'clipboard', message, attempts };
    }
    return { ok: false, transport: null, message: env.t('Could not deliver the prompt to {0}.', target.label), attempts };
}
