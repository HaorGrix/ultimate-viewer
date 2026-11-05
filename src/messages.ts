/** Messages the webview may send to the extension host. Everything else is dropped. */
export type WebviewMessage =
    | { type: 'ready' }
    | { type: 'contentChanged' }
    | { type: 'saveRequested' }
    | { type: 'rendered' }
    | { type: 'log'; level: 'warn' | 'error'; message: string }
    | { type: 'renderFailed'; message: string }
    | { type: 'save'; data: Uint8Array }
    | { type: 'error'; message: string };

const MAX_ERROR_LENGTH = 500;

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
            return { type: message.type };
        case 'save': {
            const data = toBytes(message.data);
            if (!data || data.byteLength > maxBytes) return null;
            return { type: 'save', data };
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
