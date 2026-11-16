import type { AiAction } from '../webview/aiContext';
import registry from './targets.json';

export type TransportKind = 'command' | 'staging' | 'focus' | 'uri' | 'clipboard';

/** The values an argument template may use: `{prompt}` is the whole prompt, the others are its parts. */
export const PLACEHOLDERS = ['prompt', 'text', 'path', 'relativePath', 'location', 'task', 'startLine', 'endLine'] as const;
/** Placeholders that fill a whole-string argument as a number (Roo Code takes line numbers). */
const NUMERIC: readonly string[] = ['startLine', 'endLine'];
/** Placeholders a URI template may use, besides the ones above. */
export const URI_PLACEHOLDERS = ['uriScheme', 'promptEncoded'] as const;
export type Placeholder = (typeof PLACEHOLDERS)[number];
export type PlaceholderValues = Record<Placeholder, string>;

/** A JSON value in an argument template. `null` becomes `undefined` when the command runs (some commands take (undefined, prompt)). */
export type ArgTemplate = string | number | boolean | null | ArgTemplate[] | { [key: string]: ArgTemplate };

export interface TransportSpec {
    kind: TransportKind;
    /** The command to run (command and staging transports). */
    command?: string;
    /** Arguments of a command transport, with placeholders in strings. */
    args?: ArgTemplate[];
    /** Staging only: the command to run for each action, with `default` for the others. Falls back to `command`. */
    whenActionMaps?: Record<string, string>;
    /** Staging only: actions in `whenActionMaps` whose command starts work at once. They are used only when `ultimateViewer.ai.allowAutoRun` is on; otherwise `default` is used. */
    autoRun?: string[];
    /** URI only: the address to open, with {uriScheme} and {promptEncoded}. */
    urlTemplate?: string;
    /** URI only: the vendor's limit on the encoded prompt; a longer prompt skips this transport. */
    maxEncodedLength?: number;
    /** False when the route starts the agent working at once instead of filling its input. Such a route needs `ultimateViewer.ai.allowAutoRun` and a confirmation. Default true. */
    fillOnly?: boolean;
}

export interface AiTarget {
    id: string;
    label: string;
    extensionId?: string;
    /** Editors this target belongs to (for agents built into the editor), matched against vscode.env.appName, case-insensitive. */
    appNames?: string[];
    /** Commands that must exist for the target to count as present. */
    detectCommands: string[];
    transport: TransportSpec[];
    testedVersions: string[];
    notes: string;
    verified: boolean;
    /** True for entries from the `ultimateViewer.ai.customTargets` setting. */
    custom?: boolean;
}

export interface TargetProblem {
    id: string;
    message: string;
}

const ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const COMMAND_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;
const KINDS: readonly string[] = ['command', 'staging', 'focus', 'uri', 'clipboard'];
const BLOCKED_SCHEMES = ['http', 'https', 'file', 'command', 'javascript', 'data', 'vscode-remote', 'mailto'];
const PLACEHOLDER_PATTERN = /\{([A-Za-z]+)\}/g;
export const CUSTOM_PREFIX = 'custom.';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isStringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every((v) => typeof v === 'string');

/** Returns the unknown placeholders used anywhere in an argument template. */
function unknownPlaceholders(template: unknown, found: Set<string> = new Set()): Set<string> {
    if (typeof template === 'string') {
        for (const match of template.matchAll(PLACEHOLDER_PATTERN)) {
            if (!(PLACEHOLDERS as readonly string[]).includes(match[1])) found.add(match[1]);
        }
    } else if (Array.isArray(template)) {
        template.forEach((item) => unknownPlaceholders(item, found));
    } else if (isRecord(template)) {
        Object.values(template).forEach((item) => unknownPlaceholders(item, found));
    }
    return found;
}

function isArgTemplate(value: unknown): value is ArgTemplate {
    if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) return true;
    if (Array.isArray(value)) return value.every(isArgTemplate);
    return isRecord(value) && Object.values(value).every(isArgTemplate);
}

function parseTransport(raw: unknown, where: string): TransportSpec {
    if (!isRecord(raw)) throw new Error(`${where}: a transport must be an object`);
    const kind = raw.kind;
    if (typeof kind !== 'string' || !KINDS.includes(kind)) throw new Error(`${where}: transport kind must be one of ${KINDS.join(', ')}`);
    const spec: TransportSpec = { kind: kind as TransportKind };
    if (raw.fillOnly !== undefined) {
        if (typeof raw.fillOnly !== 'boolean') throw new Error(`${where}: "fillOnly" must be true or false`);
        spec.fillOnly = raw.fillOnly;
    }
    if (kind === 'uri') {
        const template = raw.urlTemplate;
        const scheme = typeof template === 'string' ? /^(\{uriScheme\}|[a-z][a-z0-9+.-]*):\/\//.exec(template)?.[1] : undefined;
        if (typeof template !== 'string' || !scheme || template.length > 500) throw new Error(`${where}: a uri transport needs a "urlTemplate" such as {uriScheme}://publisher.name/open?prompt={promptEncoded}`);
        if (BLOCKED_SCHEMES.includes(scheme)) throw new Error(`${where}: the scheme "${scheme}" is not allowed in a uri transport`);
        const unknownUri = Array.from(template.matchAll(PLACEHOLDER_PATTERN)).map((m) => m[1]).filter((n) => !(URI_PLACEHOLDERS as readonly string[]).includes(n));
        if (unknownUri.length) throw new Error(`${where}: unknown placeholder {${unknownUri[0]}} in urlTemplate. Use {uriScheme} and {promptEncoded}.`);
        spec.urlTemplate = template;
        if (raw.maxEncodedLength !== undefined) {
            if (typeof raw.maxEncodedLength !== 'number' || !Number.isInteger(raw.maxEncodedLength) || raw.maxEncodedLength < 100) throw new Error(`${where}: "maxEncodedLength" must be a whole number of at least 100`);
            spec.maxEncodedLength = raw.maxEncodedLength;
        }
    }
    if (kind === 'command' || kind === 'staging' || kind === 'focus') {
        if (typeof raw.command !== 'string' || !COMMAND_PATTERN.test(raw.command)) throw new Error(`${where}: a ${kind} transport needs a valid "command"`);
        spec.command = raw.command;
    }
    if (raw.args !== undefined) {
        if (kind !== 'command') throw new Error(`${where}: only a command transport takes "args"`);
        if (!Array.isArray(raw.args) || !raw.args.every(isArgTemplate)) throw new Error(`${where}: "args" must be a JSON array`);
        const unknown = unknownPlaceholders(raw.args);
        if (unknown.size) throw new Error(`${where}: unknown placeholder ${Array.from(unknown).map((u) => `{${u}}`).join(', ')}. Use ${PLACEHOLDERS.map((p) => `{${p}}`).join(', ')}.`);
        spec.args = raw.args as ArgTemplate[];
    }
    if (raw.autoRun !== undefined) {
        if (kind !== 'staging' || !isStringArray(raw.autoRun)) throw new Error(`${where}: only a staging transport takes "autoRun", a list of action names`);
        spec.autoRun = raw.autoRun;
    }
    if (raw.whenActionMaps !== undefined) {
        if (kind !== 'staging') throw new Error(`${where}: only a staging transport takes "whenActionMaps"`);
        if (!isRecord(raw.whenActionMaps)) throw new Error(`${where}: "whenActionMaps" must be an object of action to command`);
        const map: Record<string, string> = {};
        for (const [action, command] of Object.entries(raw.whenActionMaps)) {
            if (typeof command !== 'string' || !COMMAND_PATTERN.test(command)) throw new Error(`${where}: "whenActionMaps.${action}" needs a valid command`);
            map[action] = command;
        }
        spec.whenActionMaps = map;
    }
    return spec;
}

/** Validates one registry entry. Throws an Error naming the entry and the field. */
export function parseTarget(raw: unknown): AiTarget {
    if (!isRecord(raw)) throw new Error('A target must be an object');
    const id = raw.id;
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) throw new Error(`Target id ${JSON.stringify(id)} must be lower case letters, digits, dot, dash or underscore`);
    const where = `Target "${id}"`;
    if (typeof raw.label !== 'string' || raw.label.trim() === '' || raw.label.length > 80) throw new Error(`${where}: "label" must be a short string`);
    if (raw.extensionId !== undefined && (typeof raw.extensionId !== 'string' || !/^[A-Za-z0-9-]+\.[A-Za-z0-9-]+$/.test(raw.extensionId))) throw new Error(`${where}: "extensionId" must look like publisher.name`);
    if (raw.appNames !== undefined && !isStringArray(raw.appNames)) throw new Error(`${where}: "appNames" must be a list of strings`);
    const detectCommands = raw.detectCommands ?? [];
    if (!isStringArray(detectCommands) || !detectCommands.every((c) => COMMAND_PATTERN.test(c))) throw new Error(`${where}: "detectCommands" must be a list of command ids`);
    if (!Array.isArray(raw.transport) || raw.transport.length === 0) throw new Error(`${where}: "transport" must be a non-empty list`);
    const transport = raw.transport.map((t, i) => parseTransport(t, `${where}, transport ${i + 1}`));
    const testedVersions = raw.testedVersions ?? [];
    if (!isStringArray(testedVersions)) throw new Error(`${where}: "testedVersions" must be a list of strings`);
    const target: AiTarget = {
        id,
        label: raw.label.trim(),
        detectCommands,
        transport,
        testedVersions,
        notes: typeof raw.notes === 'string' ? raw.notes : '',
        verified: raw.verified === true,
    };
    if (raw.extensionId !== undefined) target.extensionId = raw.extensionId as string;
    if (raw.appNames !== undefined) target.appNames = raw.appNames as string[];
    return target;
}

export interface LoadedTargets {
    targets: AiTarget[];
    problems: TargetProblem[];
}

/** Validates a registry document { version, targets }. A bad entry is reported and skipped, never fatal, so one entry cannot disable the rest. */
export function parseRegistry(raw: unknown): LoadedTargets {
    if (!isRecord(raw) || raw.version !== 1 || !Array.isArray(raw.targets)) throw new Error('The AI target registry must be { "version": 1, "targets": [...] }');
    const targets: AiTarget[] = [];
    const problems: TargetProblem[] = [];
    const seen = new Set<string>();
    for (const entry of raw.targets) {
        try {
            const target = parseTarget(entry);
            if (seen.has(target.id)) throw new Error(`Target id "${target.id}" is used twice`);
            seen.add(target.id);
            targets.push(target);
        } catch (error) {
            problems.push({ id: isRecord(entry) && typeof entry.id === 'string' ? entry.id : '(unnamed)', message: error instanceof Error ? error.message : String(error) });
        }
    }
    return { targets, problems };
}

/** The targets shipped with the extension (src/ai/targets.json). */
export function loadBuiltInTargets(): LoadedTargets {
    return parseRegistry(registry);
}

/**
 * Turns the `ultimateViewer.ai.customTargets` setting into targets. Each entry is { id, label, command, args }; the
 * id is prefixed with "custom." so it cannot replace a built-in target. Clipboard is the automatic last resort.
 */
export function parseCustomTargets(raw: unknown): LoadedTargets {
    const targets: AiTarget[] = [];
    const problems: TargetProblem[] = [];
    if (raw === undefined || raw === null) return { targets, problems };
    if (!Array.isArray(raw)) return { targets, problems: [{ id: 'ultimateViewer.ai.customTargets', message: 'The setting must be a list of { id, label, command, args }.' }] };
    const seen = new Set<string>();
    for (const entry of raw) {
        const name = isRecord(entry) && typeof entry.id === 'string' ? entry.id : '(unnamed)';
        try {
            if (!isRecord(entry)) throw new Error('Each custom target must be an object with id, label, command and args');
            if (typeof entry.id !== 'string' || !ID_PATTERN.test(entry.id)) throw new Error('"id" must be lower case letters, digits, dot, dash or underscore');
            const id = CUSTOM_PREFIX + entry.id;
            if (seen.has(id)) throw new Error(`id "${entry.id}" is used twice`);
            seen.add(id);
            const parsed = parseTarget({
                id,
                label: entry.label,
                detectCommands: [],
                transport: [{ kind: 'command', command: entry.command, ...(entry.args !== undefined ? { args: entry.args } : {}) }, { kind: 'clipboard' }],
                testedVersions: [],
                notes: 'Custom target from the settings.',
                verified: false,
            });
            targets.push({ ...parsed, custom: true });
        } catch (error) {
            problems.push({ id: name, message: error instanceof Error ? error.message : String(error) });
        }
    }
    return { targets, problems };
}

/** Everything the page may be offered: the shipped registry first, then the person's own targets. */
export function loadTargets(customRaw: unknown): LoadedTargets {
    const builtIn = loadBuiltInTargets();
    const custom = parseCustomTargets(customRaw);
    return { targets: [...builtIn.targets, ...custom.targets], problems: [...builtIn.problems, ...custom.problems] };
}

/** The command a staging transport runs for an action. */
export function stagingCommand(spec: TransportSpec, action: AiAction, allowAutoRun = false): string | undefined {
    const mapped = spec.autoRun?.includes(action) && !allowAutoRun ? undefined : spec.whenActionMaps?.[action];
    return mapped ?? spec.whenActionMaps?.default ?? spec.command;
}

/** True when the route starts the agent working at once instead of only filling its input. */
export const startsWork = (spec: TransportSpec): boolean => spec.fillOnly === false;

/** Fills the placeholders of an argument template. `null` becomes `undefined`. Values are inserted as plain text, never evaluated. */
export function expandArgs(template: ArgTemplate[] | undefined, values: PlaceholderValues): unknown[] {
    const fill = (node: ArgTemplate): unknown => {
        if (node === null) return undefined;
        if (typeof node === 'string') {
            const whole = /^\{([A-Za-z]+)\}$/.exec(node);
            if (whole && NUMERIC.includes(whole[1])) return Number(values[whole[1] as Placeholder]);
            return node.replace(PLACEHOLDER_PATTERN, (whole, name: string) => ((PLACEHOLDERS as readonly string[]).includes(name) ? values[name as Placeholder] : whole));
        }
        if (Array.isArray(node)) return node.map(fill);
        if (typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, fill(value)]));
        return node;
    };
    return (template ?? []).map(fill);
}
