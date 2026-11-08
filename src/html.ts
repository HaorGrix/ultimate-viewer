import * as vscode from 'vscode';
import { makeNonce } from './encoding';
import { needsEval } from './formats';
import { pageKindOf, pageScripts, parseScriptManifest, ScriptManifest } from './scriptManifest';

/** Reads and checks webview/scripts.json. Read at every page open, so the page always matches the files on disk. */
export async function readScriptManifest(extensionUri: vscode.Uri): Promise<ScriptManifest> {
    const uri = vscode.Uri.joinPath(extensionUri, 'src', 'webview', 'scripts.json');
    return parseScriptManifest(new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)));
}

/** Builds the webview document. The body markup lives in webview/body.html. */
export async function buildWebviewHtml(
    extensionUri: vscode.Uri,
    webview: vscode.Webview,
    fileExtension: string
): Promise<string> {
    const asset = (...parts: string[]): vscode.Uri =>
        webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'webview', ...parts));
    const assetPath = (file: string): string => asset(...file.split('/')).toString();
    const lib = (name: string): string => asset('libs', name).toString();

    const nonce = await makeNonce();
    const csp = [
        `default-src 'none'`,
        `img-src ${webview.cspSource} data: blob:`,
        `media-src ${webview.cspSource} blob:`,
        `style-src ${webview.cspSource} 'unsafe-inline'`,
        // pdf.js decodes JPEG 2000 and JBIG2 images with WebAssembly ('wasm-unsafe-eval' allows only that, not JavaScript eval). ExcelJS compiles code at runtime; every other format runs without eval.
        `script-src ${webview.cspSource} 'nonce-${nonce}' 'wasm-unsafe-eval'${needsEval(fileExtension) ? " 'unsafe-eval'" : ''}`,
        `worker-src ${webview.cspSource} blob:`,
        `font-src ${webview.cspSource}`,
        `connect-src ${webview.cspSource} data: blob:`,
    ].join('; ');

    const bodyUri = vscode.Uri.joinPath(extensionUri, 'src', 'webview', 'body.html');
    const body = new TextDecoder().decode(await vscode.workspace.fs.readFile(bodyUri));
    // The script and style lists come from scripts.json on disk, read now, so this page matches the files next to it even when
    // this host is older than they are. Markdown and notebook pages carry extra libraries (highlighting, maths, diagrams).
    const manifest = await readScriptManifest(extensionUri);
    const kind = pageKindOf(fileExtension);
    const scripts = pageScripts(manifest, kind);
    const styles = [...manifest.styles, ...(kind === 'plain' ? [] : manifest.richStyles)];
    const versioned = (file: string): string => (file.startsWith('libs/') ? assetPath(file) : `${assetPath(file)}?v=${nonce}`);
    const script = (uri: string): string => `<script nonce="${nonce}" src="${uri}"></script>`;

    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta http-equiv="Content-Security-Policy" content="${csp}">
    <title>Ultimate Document Viewer</title>
    ${styles.map((href) => `<link rel="stylesheet" href="${versioned(href)}">`).join('\n    ')}

    <script nonce="${nonce}">
        window.addEventListener('error', function (e) {
            const errDiv = document.getElementById('error-pane');
            const errMsg = document.getElementById('error-message');
            const loaderDiv = document.getElementById('loader');
            if (errDiv && errMsg) {
                if (loaderDiv) loaderDiv.classList.add('hidden');
                errDiv.classList.remove('hidden');
                document.querySelectorAll('.viewer-pane').forEach(function (p) {
                    if (p.id !== 'error-pane') p.classList.add('hidden');
                });
                errMsg.textContent = 'Error: ' + e.message + ' (at ' + (e.filename ? e.filename.split('/').pop() : 'inline') + ':' + e.lineno + ')';
            }
        });
    </script>

    ${scripts.before.map((file) => script(assetPath(file))).join('\n    ')}
    <script nonce="${nonce}">
        window.__uvLibBase = '${asset('libs').toString()}/';
        window.__pdfWorkerSrc = '${lib('pdf.worker.esm.min.js')}';
        window.__pdfPolyfillSrc = '${asset('pdfPolyfills.js').toString()}';
        window.__pdfData = '${asset('libs', 'pdfjs').toString()}/';
        window.__pdfjsReady = import('${lib('pdf.esm.min.js')}').then(function (m) { window.pdfjsLib = m; return m; });
        window.__pdfjsReady.catch(function () { /* reported when a PDF is opened */ });
        window.__archiveLib = { main: '${lib('libarchive.js')}', worker: '${lib('libarchive-worker.js')}', wasm: '${lib('libarchive/libarchive.wasm')}', shim: '${asset('pdfPolyfills.js').toString()}' };
    </script>
    ${scripts.after.map((file) => script(assetPath(file))).join('\n    ')}
</head>
${body}
    <script nonce="${nonce}" src="${versioned(scripts.viewer)}"></script>
</body>
</html>`;
}
