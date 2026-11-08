import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';

const dir = join(import.meta.dirname, '..', 'src', 'webview');
export const read = (...p) => readFileSync(join(dir, ...p), 'utf8');

const manifest = JSON.parse(read('scripts.json'));
/** The PDF annotation scripts need the PDF libraries, which the unit boot does not load. */
const NOT_BOOTED = new Set(['pdfAnnotateCore.js', 'pdfAnnotate.js']);
/** Webview scripts in the order a page loads them, from src/webview/scripts.json (the Markdown group is loaded per test). */
export const SCRIPTS = [manifest.markdownScript, ...manifest.scripts.filter((f) => !NOT_BOOTED.has(f)), manifest.viewer];

/**
 * Boots the real viewer.js in jsdom, with the libraries the tested formats need.
 * @param {{ libs?: string[], api?: object, beforeViewer?: (window: object) => void }} [options]
 */
export function bootViewer(options = {}) {
    const dom = new JSDOM(`<!DOCTYPE html><html>${read('body.html')}</body></html>`, {
        runScripts: 'outside-only',
        pretendToBeVisual: true,
    });
    const { window } = dom;
    const sent = [];
    const api = Object.assign({ postMessage: (m) => sent.push(m) }, options.api);
    window.acquireVsCodeApi = () => api;
    window.TextEncoder = TextEncoder;
    window.TextDecoder = TextDecoder;
    // ExcelJS schedules its stream work with these; jsdom does not provide them.
    window.setImmediate = setImmediate;
    window.clearImmediate = clearImmediate;
    window.HTMLElement.prototype.scrollIntoView = () => undefined;
    for (const lib of ['jszip.min.js', 'marked.min.js', 'purify.min.js', ...(options.libs || [])]) window.eval(read('libs', lib));
    for (const script of SCRIPTS) {
        if (script === 'viewer.js' && options.beforeViewer) options.beforeViewer(window);
        window.eval(read(script));
    }
    const post = (data) => window.dispatchEvent(new window.MessageEvent('message', { data }));
    const init = (fileName, bytes, extra = {}) => post({
        type: 'init', fileName, fileExtension: fileName.split('.').pop(), fileBase64: Buffer.from(bytes).toString('base64'), ...extra,
    });
    return { window, sent, init, post, api };
}

export const settle = (ms = 50) => new Promise((r) => setTimeout(r, ms));
