import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';

const dir = join(import.meta.dirname, '..', 'src', 'webview');
export const read = (...p) => readFileSync(join(dir, ...p), 'utf8');

/** Webview scripts in the same order as src/html.ts and test/e2e/harness.html. */
export const SCRIPTS = [
    'md.js', 'theme.js', 'i18n.js', 'a11y.js', 'registry.js', 'passwordPrompt.js', 'pdfView.js', 'imageView.js', 'formats.js', 'protection.js',
    'cryptoCore.js', 'cryptoOffice.js', 'cryptoOdf.js', 'cryptoZip.js', 'passwordFlow.js', 'docView.js',
    'fallbackView.js', 'pptxView.js', 'cellModel.js', 'sheetIO.js', 'sheetHistory.js', 'sheetWindow.js', 'sheetText.js',
    'sheetGrid.js', 'spreadsheetView.js', 'textHistory.js', 'markdownView.js', 'docxModel.js', 'docxZip.js', 'docxEditView.js',
    'archiveCore.js', 'archiveBackend.js', 'zipView.js', 'sqliteCore.js', 'sqliteGrid.js', 'sqliteView.js', 'mediaView.js',
    'builtinViewers.js', 'imgFormats.js', 'rasterView.js', 'fontCore.js', 'fontView.js', 'drawioCore.js', 'drawioView.js',
    'dataFormat.js', 'avroReader.js', 'dataSources.js', 'dataView.js', 'hexCore.js', 'hexView.js', 'notebookCore.js',
    'notebookView.js', 'session.js', 'pageRaster.js', 'printCore.js', 'printUi.js', 'printProviders.js', 'viewer.js',
];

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
