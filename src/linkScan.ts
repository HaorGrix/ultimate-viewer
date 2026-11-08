/**
 * Finds references to a place in a file inside a line of text: "report.pdf#page=12", "sales.xlsx#Sheet1!B7", "guide.md:40", "src/a.md#L40-52".
 * The scan is linear: the line is cut into tokens by a fixed set of delimiters and each token is checked with string
 * operations and tiny anchored patterns, so no input can make it backtrack. Lines and tokens are length limited.
 */
import { type Location, parseLocation } from './location';

export interface Reference {
    readonly start: number;
    readonly end: number;
    /** The path as written (percent escapes decoded), not yet checked against the disk. */
    readonly path: string;
    readonly location: Location;
}

export const MAX_SCAN_LINE = 4000;
export const MAX_TOKEN = 600;
const DEFAULT_LIMIT = 100;
const DELIMITERS = new Set([' ', '\t', '\r', '\n', '"', '<', '>', '(', ')', '[', ']', '{', '}', '`', ',', ';', '|']);
const TRAILING = new Set(['.', ',', ';', ':', '!', '?']);
const DIGITS = /^[0-9]+$/;

function decodePath(path: string): string | null {
    if (!path.includes('%')) return path;
    try {
        return decodeURIComponent(path);
    } catch {
        return null;
    }
}

/** Splits "path:12" and "path:12:5" into the path and a line (and column). Drive letters ("C:\\a.md:4") keep their colon. */
function splitLineSuffix(token: string): { path: string; line: number; column?: number } | null {
    const head = /^[A-Za-z]:[\\/]/.test(token) ? 2 : 0;
    const parts = token.slice(head).split(':');
    if (parts.length < 2) return null;
    const last = parts[parts.length - 1];
    const before = parts[parts.length - 2];
    const columnForm = parts.length >= 3 && DIGITS.test(last) && last.length <= 6 && DIGITS.test(before) && before.length <= 9;
    const numbers = columnForm ? [before, last] : [last];
    if (!DIGITS.test(numbers[0]) || numbers[0].length > 9 || (numbers[1] !== undefined && numbers[1].length > 6)) return null;
    const rest = parts.slice(0, parts.length - numbers.length).join(':');
    const line = Number(numbers[0]);
    const column = numbers[1] === undefined ? undefined : Number(numbers[1]);
    if (line < 1 || (column !== undefined && column < 1)) return null;
    return { path: token.slice(0, head) + rest, line, ...(column === undefined ? {} : { column }) };
}

function extensionOf(path: string): string {
    const slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
    const dot = path.lastIndexOf('.');
    return dot > slash + 1 && dot < path.length - 1 ? path.slice(dot + 1).toLowerCase() : '';
}

function referenceOf(token: string, extensions: ReadonlySet<string>): { path: string; location: Location } | null {
    if (token.includes('://')) return null;
    const hash = token.indexOf('#');
    let rawPath: string;
    let location: Location | null = null;
    if (hash >= 0) {
        rawPath = token.slice(0, hash);
        const parsed = parseLocation(token.slice(hash + 1));
        if (parsed.ok) location = parsed.location;
    } else {
        const split = splitLineSuffix(token);
        if (split) {
            rawPath = split.path;
            location = { line: split.line, ...(split.column === undefined ? {} : { column: split.column }) };
        } else {
            rawPath = token;
        }
    }
    if (location === null || rawPath.length < 3 || !extensions.has(extensionOf(rawPath))) return null;
    const path = decodePath(rawPath);
    return path === null ? null : { path, location };
}

/** All references in a line, left to right. At most `limit` are returned and only the first MAX_SCAN_LINE characters are read. */
export function findReferences(text: string, extensions: ReadonlySet<string>, limit: number = DEFAULT_LIMIT): Reference[] {
    const found: Reference[] = [];
    const end = Math.min(text.length, MAX_SCAN_LINE);
    let i = 0;
    while (i < end && found.length < limit) {
        while (i < end && DELIMITERS.has(text[i])) i++;
        const start = i;
        while (i < end && !DELIMITERS.has(text[i])) i++;
        let stop = i;
        while (stop > start && TRAILING.has(text[stop - 1])) stop--;
        if (stop - start < 3 || stop - start > MAX_TOKEN) continue;
        const reference = referenceOf(text.slice(start, stop), extensions);
        if (reference) found.push({ start, end: stop, ...reference });
    }
    return found;
}
