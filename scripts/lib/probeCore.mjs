// Pure parsing and diffing for scripts/probe-agent-commands.mjs.
// Nothing here touches the network, the file system or child processes, and nothing here runs
// downloaded code: the bundles are treated as plain text and scanned with regular expressions.

/** How many characters after a handler start are searched for what the handler reads. */
const HANDLER_WINDOW = 800;
/** How many characters after a URI handler are searched for the query parameters it reads. */
const URI_WINDOW = 2500;

const IDENT = '[A-Za-z_$][\\w$]*';

/**
 * Reads the parts of an extension manifest the probe cares about.
 * @param {unknown} manifest parsed package.json
 */
export function parseManifest(manifest) {
    if (typeof manifest !== 'object' || manifest === null) {
        throw new Error('package.json is not an object');
    }
    const m = /** @type {Record<string, unknown>} */ (manifest);
    const contributes = typeof m.contributes === 'object' && m.contributes !== null
        ? /** @type {Record<string, unknown>} */ (m.contributes) : {};
    const rawCommands = Array.isArray(contributes.commands) ? contributes.commands : [];
    const declared = [...new Set(rawCommands
        .map((c) => (typeof c === 'object' && c !== null ? /** @type {{command?: unknown}} */ (c).command : undefined))
        .filter((c) => typeof c === 'string'))].sort();
    return {
        name: typeof m.name === 'string' ? m.name : '',
        publisher: typeof m.publisher === 'string' ? m.publisher : '',
        version: typeof m.version === 'string' ? m.version : '',
        main: typeof m.main === 'string' ? m.main : null,
        declared,
        activationEvents: Array.isArray(m.activationEvents)
            ? m.activationEvents.filter((e) => typeof e === 'string').sort() : [],
    };
}

/**
 * Parses the parameter list of a handler that starts at the beginning of `text`.
 * Returns null when the handler is a reference to something defined elsewhere.
 * @param {string} text
 * @returns {{ params: string[], rest: boolean, bodyStart: number } | null}
 */
export function parseHandlerHead(text) {
    const patterns = [
        new RegExp(`^\\s*(?:async\\s*)?\\(([^()]*)\\)\\s*=>`),
        new RegExp(`^\\s*(?:async\\s+)?(${IDENT})\\s*=>`),
        new RegExp(`^\\s*(?:async\\s+)?function\\s*${IDENT}?\\s*\\(([^()]*)\\)`),
    ];
    for (const pattern of patterns) {
        const hit = pattern.exec(text);
        if (!hit) continue;
        const list = hit[1].split(',').map((p) => p.trim()).filter((p) => p.length > 0);
        const rest = list.some((p) => p.startsWith('...'));
        const params = list
            .filter((p) => !p.startsWith('...'))
            .map((p) => p.split('=')[0].trim());
        return { params, rest, bodyStart: hit[0].length };
    }
    return null;
}

/**
 * Describes what a handler body reads, from a window of source text.
 * @param {string} body
 * @param {string[]} params
 */
export function describeBody(body, params) {
    const used = params.filter((p) => new RegExp(`(^|[^\\w$.])${p.replace(/\$/g, '\\$')}([^\\w$]|$)`).test(body)).length;
    return {
        usedParams: used,
        readsActiveEditor: /activeTextEditor|visibleTextEditors/.test(body),
        readsSelection: /\.selection\b|\.selections\b/.test(body),
        readsActiveNotebook: /activeNotebookEditor/.test(body),
    };
}


/**
 * Returns the text of a handler body: from `start` up to the end of the handler, found by bracket matching
 * (string literals skipped), capped at HANDLER_WINDOW characters so a huge or odd handler cannot run away.
 * @param {string} text
 * @param {number} start
 */
export function extractBody(text, start) {
    const limit = Math.min(text.length, start + HANDLER_WINDOW);
    let depth = 0;
    let quote = '';
    for (let i = start; i < limit; i += 1) {
        const ch = text[i];
        if (quote) {
            if (ch === '\\') i += 1;
            else if (ch === quote) quote = '';
            continue;
        }
        if (ch === '"' || ch === "'" || ch === '`') quote = ch;
        else if (ch === '(' || ch === '{' || ch === '[') depth += 1;
        else if (ch === ')' || ch === '}' || ch === ']') {
            depth -= 1;
            if (depth < 0) return text.slice(start, i);
        } else if (ch === ',' && depth === 0) return text.slice(start, i);
    }
    return text.slice(start, limit);
}

const REGISTER = new RegExp(
    `registerCommand\\(\\s*(?:"([^"\\\\]+)"|'([^'\\\\]+)'|\`([^\`$\\\\]+)\`|(${IDENT}(?:\\.${IDENT})*(?:\\([^()]*\\))?))\\s*,`,
    'g',
);

/**
 * Finds commands registered with a literal id (or an unresolved expression) and what their handlers accept.
 * @param {string} source bundled JavaScript, treated as text
 * @param {string[]} declared command ids from the manifest, used to find object-map registrations
 */
export function findRegistrations(source, declared) {
    /** @type {Map<string, object>} */
    const found = new Map();
    /** @type {Map<string, object>} */
    const unresolved = new Map();
    for (const hit of source.matchAll(REGISTER)) {
        const literal = hit[1] ?? hit[2] ?? hit[3];
        const after = source.slice(hit.index + hit[0].length, hit.index + hit[0].length + HANDLER_WINDOW + 120);
        const head = parseHandlerHead(after);
        const params = head ? head.params : null;
        const body = extractBody(after, head ? head.bodyStart : 0);
        const described = describeBody(body, params ?? []);
        const entry = {
            arity: params ? params.length : null,
            rest: head ? head.rest : null,
            ...described,
        };
        if (literal) {
            if (!found.has(literal)) found.set(literal, { command: literal, ...entry });
        } else if (hit[4] && !unresolved.has(hit[4])) {
            unresolved.set(hit[4], { idExpression: hit[4], ...entry });
        }
    }
    const prefixes = [...new Set(declared.map((d) => d.split('.')[0]).filter((p) => p.length > 0))];
    for (const prefix of prefixes) {
        const map = new RegExp(`"(${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.[\\w.-]+)"\\s*:\\s*(async\\s*)?\\(([^()]*)\\)\\s*=>`, 'g');
        for (const hit of source.matchAll(map)) {
            if (found.has(hit[1])) continue;
            const list = hit[3].split(',').map((p) => p.trim()).filter((p) => p.length > 0);
            const params = list.filter((p) => !p.startsWith('...')).map((p) => p.split('=')[0].trim());
            const bodyStart = hit.index + hit[0].length;
            const described = describeBody(extractBody(source, bodyStart), params);
            found.set(hit[1], {
                command: hit[1], arity: params.length, rest: list.some((p) => p.startsWith('...')), ...described,
            });
        }
    }
    return {
        literal: [...found.values()].sort((a, b) => a.command.localeCompare(b.command)),
        unresolved: [...unresolved.values()].sort((a, b) => a.idExpression.localeCompare(b.idExpression)),
    };
}

/**
 * Finds URI handlers and the paths and query parameters they appear to read.
 * @param {string} source
 */
export function findUriHandlers(source) {
    const starts = [];
    for (const m of source.matchAll(/registerUriHandler\s*\(/g)) starts.push(m.index);
    for (const m of source.matchAll(/\bhandleUri\s*\(/g)) starts.push(m.index);
    const params = new Set();
    const paths = new Set();
    for (const start of starts) {
        const window = source.slice(start, start + URI_WINDOW);
        for (const m of window.matchAll(/\.get\(\s*["']([\w-]+)["']\s*\)/g)) params.add(m[1]);
        for (const m of window.matchAll(/case\s*["'](\/[\w/.-]*)["']/g)) paths.add(m[1]);
        for (const m of window.matchAll(/\.path\s*={2,3}\s*["'](\/[\w/-]*)["']/g)) paths.add(m[1]);
    }
    return {
        registered: /registerUriHandler\s*\(/.test(source),
        params: [...params].sort(),
        paths: [...paths].sort(),
    };
}

/**
 * Builds the report entry for one extension from its manifest and main bundle text.
 * @param {string} id
 * @param {ReturnType<typeof parseManifest>} manifest
 * @param {string} source
 */
export function analyze(id, manifest, source) {
    const registrations = findRegistrations(source, manifest.declared);
    return {
        id,
        version: manifest.version,
        activationEvents: manifest.activationEvents,
        declared: manifest.declared,
        registered: registrations.literal,
        unresolvedRegistrations: registrations.unresolved,
        uriHandler: findUriHandlers(source),
    };
}

/** @param {{ arity: number|null, usedParams: number, readsActiveEditor: boolean }} r */
export function usageSignature(r) {
    return `${r.arity ?? '?'}/${r.usedParams}/${r.readsActiveEditor ? 'editor' : 'noeditor'}`;
}

/**
 * Compares a baseline entry with a fresh one for the same extension.
 * Regressions: a known command disappeared, a known command changed argument usage,
 * or a known URI path or parameter disappeared.
 * @param {ReturnType<typeof analyze>|undefined} baseline
 * @param {ReturnType<typeof analyze>} current
 */
export function diffEntry(baseline, current) {
    if (!baseline) {
        return { id: current.id, status: 'new', regressions: [], changes: ['not in baseline'] };
    }
    /** @type {string[]} */
    const regressions = [];
    /** @type {string[]} */
    const changes = [];
    if (baseline.version !== current.version) changes.push(`version ${baseline.version} -> ${current.version}`);
    const known = new Set([...current.declared, ...current.registered.map((r) => r.command)]);
    for (const command of new Set([...baseline.declared, ...baseline.registered.map((r) => r.command)])) {
        if (!known.has(command)) regressions.push(`command removed: ${command}`);
    }
    for (const command of known) {
        const before = new Set([...baseline.declared, ...baseline.registered.map((r) => r.command)]);
        if (!before.has(command)) changes.push(`command added: ${command}`);
    }
    const now = new Map(current.registered.map((r) => [r.command, r]));
    for (const old of baseline.registered) {
        const fresh = now.get(old.command);
        if (fresh && usageSignature(old) !== usageSignature(fresh)) {
            regressions.push(`argument usage changed: ${old.command} ${usageSignature(old)} -> ${usageSignature(fresh)}`);
        }
    }
    for (const key of ['paths', 'params']) {
        const now2 = new Set(current.uriHandler[key]);
        for (const item of baseline.uriHandler[key]) {
            if (!now2.has(item)) regressions.push(`uri ${key === 'paths' ? 'path' : 'parameter'} removed: ${item}`);
        }
    }
    if (baseline.uriHandler.registered && !current.uriHandler.registered) regressions.push('uri handler removed');
    const status = regressions.length > 0 ? 'regression' : changes.length > 0 ? 'changed' : 'same';
    return { id: current.id, status, regressions, changes };
}

/**
 * Diffs a whole report against a whole baseline. An extension that could not be probed this time
 * (network error, too large) is reported but never counts as a regression. A network error makes the exit code 2; a package over the size limit is only a warning, because it can never be probed this way.
 * @param {Record<string, ReturnType<typeof analyze>>} baseline
 * @param {Array<{ id: string, status: string, entry?: ReturnType<typeof analyze>, error?: string }>} results
 */
export function diffReport(baseline, results) {
    const diffs = [];
    let regressions = 0;
    let errors = 0;
    for (const result of results) {
        if (result.status !== 'ok' || !result.entry) {
            if (result.status !== 'too-large') errors += 1;
            diffs.push({ id: result.id, status: result.status, regressions: [], changes: [result.error ?? result.status] });
            continue;
        }
        const diff = diffEntry(baseline[result.id], result.entry);
        regressions += diff.regressions.length;
        diffs.push(diff);
    }
    const exitCode = regressions > 0 ? 1 : errors > 0 ? 2 : 0;
    return { diffs, regressions, errors, exitCode };
}

/**
 * Picks the download URL from an Open VSX metadata document.
 * Prefers the universal build, then the requested platform, then linux-x64.
 * @param {Record<string, unknown>} meta
 * @param {string|undefined} preferred
 */
export function pickOpenVsxDownload(meta, preferred) {
    const downloads = typeof meta.downloads === 'object' && meta.downloads !== null
        ? /** @type {Record<string, unknown>} */ (meta.downloads) : {};
    for (const platform of ['universal', preferred, 'linux-x64']) {
        if (platform && typeof downloads[platform] === 'string') {
            return { url: /** @type {string} */ (downloads[platform]), platform };
        }
    }
    const files = typeof meta.files === 'object' && meta.files !== null
        ? /** @type {Record<string, unknown>} */ (meta.files) : {};
    if (typeof files.download === 'string') {
        return { url: files.download, platform: typeof meta.targetPlatform === 'string' ? meta.targetPlatform : 'unknown' };
    }
    return null;
}

/**
 * Validates one entry of probe-list.json.
 * @param {unknown} item
 */
export function parseListEntry(item) {
    if (typeof item !== 'object' || item === null) throw new Error('probe list entry is not an object');
    const e = /** @type {Record<string, unknown>} */ (item);
    if (typeof e.id !== 'string' || !/^[\w-]+\.[\w.-]+$/.test(e.id)) throw new Error(`invalid extension id: ${String(e.id)}`);
    const source = e.source === undefined ? 'openvsx' : e.source;
    if (source !== 'openvsx' && source !== 'marketplace') throw new Error(`invalid source for ${e.id}: ${String(source)}`);
    const platform = typeof e.platform === 'string' ? e.platform : undefined;
    return { id: e.id, source, platform };
}

/**
 * Strips a gzip wrapper the Marketplace sometimes puts around the package.
 * @param {Uint8Array} bytes
 */
export function isGzip(bytes) {
    return bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/**
 * Normalises the manifest `main` field into a path inside the extension folder, or null if unsafe.
 * @param {string|null} main
 */
/** Largest main file still treated as a loader that hands off to the real bundle. */
export const LOADER_MAX_BYTES = 64 * 1024;

/**
 * Some extensions ship a small loader as "main" that compiles and runs the real bundle (Claude Code's start.js
 * runs extension.js through the V8 cache). Returns the package-relative path of the file the loader names, or
 * null when `source` is not such a loader. Only static names next to or below the main file are accepted.
 * @param {string} source text of the main file
 * @param {string} main package-relative path of the main file, as mainEntryPath returns it
 * @returns {string|null}
 */
export function loaderTarget(source, main) {
    if (source.length > LOADER_MAX_BYTES) return null;
    const named = source.match(/path\.join\(\s*__dirname\s*,\s*['"]([\w.\-/]+\.(?:c|m)?js)['"]\s*\)/)
        ?? source.match(/require\(\s*['"](\.\/[\w.\-/]+\.(?:c|m)?js)['"]\s*\)/);
    if (!named) return null;
    const base = main.includes('/') ? main.slice(0, main.lastIndexOf('/') + 1) : '';
    const target = mainEntryPath(base + named[1].replace(/^\.\//, ''));
    return target && target !== main ? target : null;
}

export function mainEntryPath(main) {
    if (!main) return null;
    const trimmed = main.replace(/^\.\//, '');
    const parts = trimmed.split('/');
    if (trimmed.startsWith('/') || parts.includes('..') || parts.some((p) => p.length === 0)) return null;
    return /\.(c|m)?js$/.test(trimmed) ? trimmed : `${trimmed}.js`;
}
