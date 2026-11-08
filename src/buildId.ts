import { allManifestFiles, parseScriptManifest } from './scriptManifest';

/** Files that are part of a build next to the manifest's list: the manifest itself and the page body. */
const EXTRA_FILES = ['scripts.json', 'body.html'];

async function sha256(data: Uint8Array): Promise<Uint8Array> {
    const subtle = typeof globalThis.crypto?.subtle === 'object'
        ? globalThis.crypto.subtle
        // Editors on Node 16 and 18 have no global crypto. The browser build never reaches this branch.
        : (await import('crypto')).webcrypto.subtle;
    return new Uint8Array(await subtle.digest('SHA-256', data));
}

/**
 * A short fingerprint of the webview files on disk: sha256 over the name and content of every file the page loads
 * (scripts, styles, body.html and the manifest), first 12 hex characters. Two hosts that report different ids are
 * looking at different assets. `read` returns a file's bytes relative to the webview folder.
 */
export async function computeBuildId(read: (relative: string) => Promise<Uint8Array>): Promise<string> {
    const manifestBytes = await read('scripts.json');
    const manifest = parseScriptManifest(new TextDecoder().decode(manifestBytes));
    const files = [...new Set([...EXTRA_FILES, ...allManifestFiles(manifest)])].sort();
    // Hash each file, then hash the list of names and digests, so large libraries are never concatenated in memory.
    const lines: string[] = [];
    for (const file of files) {
        const digest = await sha256(file === 'scripts.json' ? manifestBytes : await read(file));
        lines.push(`${file} ${Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')}`);
    }
    const total = await sha256(new TextEncoder().encode(lines.join('\n')));
    return Array.from(total, (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 12);
}
