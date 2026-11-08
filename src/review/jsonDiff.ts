import { CAPS, type ChangeItem, type ChangeSummary, clip, emptySummary } from './types';

/** Limits for the structural JSON comparison. */
export interface JsonLimits {
    readonly maxNodes: number;
    readonly maxDepth: number;
}

export const DEFAULT_JSON_LIMITS: JsonLimits = { maxNodes: 200_000, maxDepth: 64 };

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

function isObject(value: Json): value is { [key: string]: Json } {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function show(value: Json): string {
    if (typeof value === 'string') return clip(JSON.stringify(value));
    if (typeof value === 'object' && value !== null) return clip(JSON.stringify(value));
    return String(value);
}

function pathKey(parent: string, key: string | number): string {
    if (typeof key === 'number') return `${parent}[${key}]`;
    return /^[A-Za-z_$][\w$]*$/.test(key) ? (parent === '' ? key : `${parent}.${key}`) : `${parent}[${JSON.stringify(key)}]`;
}

export type JsonParse = { readonly ok: true; readonly value: Json } | { readonly ok: false };

export function parseJson(text: string): JsonParse {
    try {
        return { ok: true, value: JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text) as Json };
    } catch {
        return { ok: false };
    }
}

/**
 * Key paths that were added, removed or changed between two JSON values. Arrays are compared by index.
 * Iterative, with a node limit and a depth limit; returns null when a limit is hit.
 */
export function compareJson(before: Json, after: Json, sizeBefore: number, sizeAfter: number, limits: JsonLimits = DEFAULT_JSON_LIMITS): ChangeSummary | null {
    const items: ChangeItem[] = [];
    const counts = { added: 0, removed: 0, changed: 0 };
    let nodes = 0;
    const push = (change: 'added' | 'removed' | 'changed', location: string, a?: Json, b?: Json): void => {
        counts[change]++;
        if (items.length >= CAPS.itemsPerGroup) return;
        items.push({ change, location, ...(a !== undefined ? { before: show(a) } : {}), ...(b !== undefined ? { after: show(b) } : {}) });
    };
    const stack: { path: string; a: Json; b: Json; depth: number }[] = [{ path: '', a: before, b: after, depth: 0 }];
    while (stack.length > 0) {
        const { path, a, b, depth } = stack.pop() as { path: string; a: Json; b: Json; depth: number };
        if (++nodes > limits.maxNodes || depth > limits.maxDepth) return null;
        const label = path === '' ? '(root)' : path;
        if (isObject(a) && isObject(b)) {
            const children: { path: string; a: Json; b: Json; depth: number }[] = [];
            for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
                const inA = Object.prototype.hasOwnProperty.call(a, key);
                const inB = Object.prototype.hasOwnProperty.call(b, key);
                const child = pathKey(path, key);
                if (inA && !inB) push('removed', child, a[key]);
                else if (!inA && inB) push('added', child, undefined, b[key]);
                else children.push({ path: child, a: a[key], b: b[key], depth: depth + 1 });
            }
            for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
        } else if (Array.isArray(a) && Array.isArray(b)) {
            const children: { path: string; a: Json; b: Json; depth: number }[] = [];
            const length = Math.max(a.length, b.length);
            for (let i = 0; i < length; i++) {
                const child = pathKey(path, i);
                if (i >= b.length) push('removed', child, a[i]);
                else if (i >= a.length) push('added', child, undefined, b[i]);
                else children.push({ path: child, a: a[i], b: b[i], depth: depth + 1 });
            }
            for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
        } else if (a !== b) {
            push('changed', label, a, b);
        }
    }
    const total = counts.added + counts.removed + counts.changed;
    if (total === 0) return emptySummary('json', sizeBefore, sizeAfter);
    return {
        status: 'changed',
        engine: 'json',
        headline: { area: 'keys', count: total },
        groups: [{ area: 'keys', total, items }],
        sizeBefore,
        sizeAfter,
    };
}
