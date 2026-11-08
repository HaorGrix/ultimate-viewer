/** The open link a person (or an AI agent) can click: vscode://haorgrix.ultimate-viewer/open?file=<path>&<place>. Pure and strict. */
import { type Location, formatLocation, parseLocation, validateLocation } from './location';
import { MAX_LINK_PATH } from './linkPaths';

export const EXTENSION_ID = 'haorgrix.ultimate-viewer';
export const OPEN_PATH = '/open';
const MAX_QUERY = 2400;
const LOCATION_KEYS = new Set(['page', 'search', 'rect', 'sheet', 'cell', 'line', 'column', 'endLine', 'heading', 'slide', 'offset', 'length', 'row', 'entry', 'table', 'paragraph']);

export type OpenRequest = { readonly ok: true; readonly file: string; readonly location: Location | null } | { readonly ok: false; readonly error: string };

const decode = (part: string): string | null => {
    try {
        return decodeURIComponent(part.replace(/\+/g, ' '));
    } catch {
        return null;
    }
};

/**
 * Reads the raw (still percent-encoded) query of an open link. Only "file" and the place keys are accepted, each at most once.
 * The place is optional: a link with only a file just opens it.
 */
export function parseOpenQuery(rawQuery: string): OpenRequest {
    if (rawQuery.length === 0) return { ok: false, error: 'The link has no file.' };
    if (rawQuery.length > MAX_QUERY) return { ok: false, error: 'The link is too long.' };
    let file: string | null = null;
    const rest: string[] = [];
    const seen = new Set<string>();
    for (const piece of rawQuery.split('&')) {
        const cut = piece.indexOf('=');
        if (cut < 1) return { ok: false, error: 'The link could not be read.' };
        const key = decode(piece.slice(0, cut));
        if (key === null || seen.has(key)) return { ok: false, error: 'The link could not be read.' };
        seen.add(key);
        if (key === 'file') {
            file = decode(piece.slice(cut + 1));
            if (file === null || file.length === 0 || file.length > MAX_LINK_PATH) return { ok: false, error: 'The file path in the link is not valid.' };
        } else if (LOCATION_KEYS.has(key)) {
            rest.push(piece);
        } else {
            return { ok: false, error: 'The link has a part that is not recognised.' };
        }
    }
    if (file === null) return { ok: false, error: 'The link has no file.' };
    if (rest.length === 0) return { ok: true, file, location: null };
    const parsed = parseLocation(rest.join('&'));
    return parsed.ok ? { ok: true, file, location: parsed.location } : { ok: false, error: parsed.error };
}

/** The place keys of a location in link form (percent-encoded, canonical). */
export function locationQuery(location: Location): string {
    return formatLocation(location);
}

/** The full link: <scheme>://haorgrix.ultimate-viewer/open?file=<path>&<place>. */
export function buildOpenUri(scheme: string, file: string, location: Location): string {
    const clean = validateLocation(location);
    if (!clean) throw new Error('Not a valid location.');
    return `${scheme}://${EXTENSION_ID}${OPEN_PATH}?file=${encodeURIComponent(file).replace(/%2F/g, '/')}&${locationQuery(clean)}`;
}

/** The short link: <path>#<place>, with friendly forms where they lose nothing. Spaces in the path are written as %20. */
export function buildFileLink(file: string, location: Location): string {
    const clean = validateLocation(location);
    if (!clean) throw new Error('Not a valid location.');
    return `${file.split('/').map((part) => encodeURIComponent(part)).join('/')}#${formatLocation(clean, { friendly: true })}`;
}
