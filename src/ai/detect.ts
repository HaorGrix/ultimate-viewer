import type { AiTarget, TransportKind, TransportSpec } from './targets';

/** What detection needs from the editor. The real one is built from the `vscode` module, tests pass a fake. */
export interface DetectEnv {
    appName: string;
    uriScheme: string;
    /** The installed version of an extension, or undefined when it is not installed. */
    extensionVersion(id: string): string | undefined;
    /** Every registered command id (vscode.commands.getCommands(true)). */
    commands: ReadonlySet<string>;
    /** The setting ultimateViewer.ai.allowAutoRun. */
    allowAutoRun?: boolean;
    /** The setting ultimateViewer.ai.conversation: a route that continues the open conversation does not run when it is 'new'. */
    conversation?: 'current' | 'new';
}

export interface TargetStatus {
    target: AiTarget;
    available: boolean;
    /** Why the target is or is not available, one sentence each. */
    reasons: string[];
    /** The transports that can run now, in the order they are tried. */
    transports: TransportKind[];
    version?: string;
}

function usable(spec: TransportSpec, env: DetectEnv): boolean {
    if (spec.kind === 'clipboard') return true;
    if (spec.fillOnly === false && !env.allowAutoRun) return false;
    if (spec.kind === 'uri') return true;
    if (spec.kind === 'command') return spec.command !== undefined && env.commands.has(spec.command);
    if (spec.kind === 'focus') return env.conversation !== 'new' && spec.command !== undefined && env.commands.has(spec.command);
    const commands = [spec.command, ...Object.entries(spec.whenActionMaps ?? {}).filter(([action]) => env.allowAutoRun || !spec.autoRun?.includes(action)).map(([, c]) => c)].filter((c): c is string => typeof c === 'string');
    return commands.some((c) => env.commands.has(c));
}

/**
 * Works out which targets are present: the extension is installed (or the editor matches), the commands it needs
 * exist, and at least one transport can run. A target whose only transport is the clipboard counts as present
 * when its extension is.
 */
export function detectTargets(targets: readonly AiTarget[], env: DetectEnv): TargetStatus[] {
    return targets.map((target) => {
        const reasons: string[] = [];
        let available = true;
        let version: string | undefined;

        if (target.extensionId) {
            version = env.extensionVersion(target.extensionId);
            if (version === undefined) {
                available = false;
                reasons.push(`The extension ${target.extensionId} is not installed or not enabled.`);
            } else {
                reasons.push(`The extension ${target.extensionId} ${version} is installed.`);
                if (target.testedVersions.length > 0 && !target.testedVersions.includes(version)) {
                    reasons.push(`Version ${version} was not tested. Tested: ${target.testedVersions.join(', ')}.`);
                }
            }
        }
        if (target.appNames && target.appNames.length > 0) {
            const name = env.appName.toLowerCase();
            if (target.appNames.some((n) => name.includes(n.toLowerCase()))) {
                reasons.push(`The editor is ${env.appName}.`);
            } else {
                available = false;
                reasons.push(`The editor is ${env.appName}, not ${target.appNames.join(' or ')}.`);
            }
        }
        for (const command of target.detectCommands) {
            if (!env.commands.has(command)) {
                available = false;
                reasons.push(`The command "${command}" is not registered.`);
            }
        }

        const transports = target.transport.filter((spec) => usable(spec, env)).map((spec) => spec.kind);
        const hasAgentTransport = target.transport.some((spec) => spec.kind !== 'clipboard');
        if (hasAgentTransport && !transports.some((kind) => kind !== 'clipboard')) {
            if (available) {
                const missing = target.transport.filter((s) => s.kind !== 'clipboard').map((s) => s.command ?? s.urlTemplate).join(', ');
                reasons.push(`None of its commands are registered (${missing}); only the clipboard works. ${target.custom ? 'Check the command id in the setting and that the extension providing it is enabled.' : ''}`.trim());
            }
            available = false;
        }
        if (available && transports.length > 0) reasons.push(`Delivery: ${transports.join(', then ')}.`);
        return { target, available, reasons, transports, ...(version !== undefined ? { version } : {}) };
    });
}
