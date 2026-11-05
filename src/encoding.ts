/** Encoding helpers that work in the desktop extension host and in the browser build. */

export function toBase64(bytes: Uint8Array): string {
    let binary = '';
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
        binary += String.fromCharCode(...bytes.subarray(i, i + step));
    }
    return btoa(binary);
}

/** 128 random bits, base64 encoded, for the Content Security Policy nonce. */
export async function makeNonce(): Promise<string> {
    const bytes = new Uint8Array(16);
    if (typeof globalThis.crypto?.getRandomValues === 'function') {
        globalThis.crypto.getRandomValues(bytes);
    } else {
        // Editors on Node 16 and 18 have no global crypto. The browser build never reaches this branch.
        const { webcrypto } = await import('crypto');
        webcrypto.getRandomValues(bytes);
    }
    return toBase64(bytes);
}
