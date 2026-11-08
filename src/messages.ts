/** Messages the webview may send to the extension host. Everything else is dropped. */
export type WebviewMessage =
    | { type: 'ready' }
    | { type: 'contentChanged' }
    | { type: 'saveRequested' }
    | { type: 'rendered' }
    | { type: 'openAsText' }
    | { type: 'openExternal' }
    | { type: 'reveal' }
    | { type: 'openLink'; url: string }
    | { type: 'log'; level: 'warn' | 'error'; message: string }
    | { type: 'renderFailed'; message: string }
    | { type: 'save'; data: Uint8Array }
    | { type: 'state'; state: Record<string, unknown> }
    | { type: 'error'; message: string };

const MAX_ERROR_LENGTH = 500;
/** Largest view state (scroll, zoom, page, selection) the host keeps per document. */
export const MAX_STATE_BYTES = 64 * 1024;

/** Accepts a plain JSON object up to 64 KB and returns a clean copy, else null. */
export function parseViewState(value: unknown): Record<string, unknown> | null {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
    try {
        const json = JSON.stringify(value);
        if (json.length > MAX_STATE_BYTES) return null;
        return JSON.parse(json) as Record<string, unknown>;
    } catch {
        return null;
    }
}

/** Only web and mail links may leave the viewer. Anything else (file:, javascript:, command:) is refused. */
export function isSafeLink(url: string): boolean {
    try {
        const parsed = new URL(url);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
    } catch {
        return false;
    }
}

function toBytes(value: unknown): Uint8Array | null {
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (ArrayBuffer.isView(value)) {
        return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    }
    return null;
}

/**
 * Validates an untrusted message from the webview.
 * Returns null when the shape is wrong or the payload exceeds `maxBytes`.
 */
export function parseWebviewMessage(raw: unknown, maxBytes: number): WebviewMessage | null {
    if (typeof raw !== 'object' || raw === null) return null;
    const message = raw as Record<string, unknown>;

    switch (message.type) {
        case 'ready':
        case 'contentChanged':
        case 'saveRequested':
        case 'rendered':
        case 'openAsText':
        case 'openExternal':
        case 'reveal':
            return { type: message.type };
        case 'openLink': {
            if (typeof message.url !== 'string' || message.url.length > 2048) return null;
            return isSafeLink(message.url) ? { type: 'openLink', url: message.url } : null;
        }
        case 'save': {
            const data = toBytes(message.data);
            if (!data || data.byteLength > maxBytes) return null;
            return { type: 'save', data };
        }
        case 'state': {
            const state = parseViewState(message.state);
            return state ? { type: 'state', state } : null;
        }
        case 'log':
            if (typeof message.message !== 'string') return null;
            return { type: 'log', level: message.level === 'warn' ? 'warn' : 'error', message: message.message.slice(0, MAX_ERROR_LENGTH) };
        case 'error':
        case 'renderFailed':
            if (typeof message.message !== 'string') return null;
            return { type: message.type, message: message.message.slice(0, MAX_ERROR_LENGTH) };
        default:
            return null;
    }
}
