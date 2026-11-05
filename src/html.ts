import * as vscode from 'vscode';
import * as crypto from 'crypto';
import * as fs from 'fs';
import { needsEval } from './formats';

/** Builds the webview document. The body markup lives in webview/body.html. */
export function buildWebviewHtml(
    extensionUri: vscode.Uri,
    webview: vscode.Webview,
    fileExtension: string
): string {
    const asset = (...parts: string[]): vscode.Uri =>
        webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'webview', ...parts));
    const lib = (name: string): string => asset('libs', name).toString();

    const nonce = crypto.randomBytes(16).toString('base64');
    const csp = [
        `default-src 'none'`,
        `img-src ${webview.cspSource} data: blob:`,
        `media-src ${webview.cspSource} blob:`,
        `style-src ${webview.cspSource} 'unsafe-inline'`,
        // pdf.js and ExcelJS compile code at runtime; every other format runs without eval.
        `script-src ${webview.cspSource} 'nonce-${nonce}'${needsEval(fileExtension) ? " 'unsafe-eval'" : ''}`,
        `worker-src ${webview.cspSource} blob:`,
        `font-src ${webview.cspSource}`,
        `connect-src ${webview.cspSource} data: blob:`,
    ].join('; ');

    const bodyPath = vscode.Uri.joinPath(extensionUri, 'src', 'webview', 'body.html').fsPath;
    const body = fs.readFileSync(bodyPath, 'utf8');
    const script = (uri: string): string => `<script nonce="${nonce}" src="${uri}"></script>`;

    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta http-equiv="Content-Security-Policy" content="${csp}">
    <title>Ultimate Document Viewer</title>
    <link rel="stylesheet" href="${asset('viewer.css')}?v=${nonce}">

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

    ${script(lib('jszip.min.js'))}
    ${script(lib('pdf.min.js'))}
    <script nonce="${nonce}">
        try { pdfjsLib.GlobalWorkerOptions.workerSrc = '${lib('pdf.worker.min.js')}'; } catch (e) { console.error('PDF.js worker setup failed:', e); }
    </script>
    ${script(lib('exceljs.min.js'))}
    ${script(lib('xlsx.full.min.js'))}
    ${script(lib('docx-preview.min.js'))}
    ${script(lib('marked.min.js'))}
    ${script(lib('purify.min.js'))}
    ${script(asset('md.js').toString())}
    ${script(asset('i18n.js').toString())}
    ${script(asset('a11y.js').toString())}
    ${script(asset('pdfView.js').toString())}
    ${script(lib('html2pdf.bundle.min.js'))}
    ${script(lib('html-docx.js'))}
</head>
${body}
    <script nonce="${nonce}" src="${asset('viewer.js')}?v=${nonce}"></script>
</body>
</html>`;
}
