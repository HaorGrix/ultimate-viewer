import * as vscode from 'vscode';
import { makeNonce } from './encoding';
import { needsEval } from './formats';

/** Builds the webview document. The body markup lives in webview/body.html. */
export async function buildWebviewHtml(
    extensionUri: vscode.Uri,
    webview: vscode.Webview,
    fileExtension: string
): Promise<string> {
    const asset = (...parts: string[]): vscode.Uri =>
        webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'webview', ...parts));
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
    // Markdown pages carry extra libraries (code highlighting, maths, diagrams). Other files do not pay for them.
    const isMarkdown = fileExtension === 'md' || fileExtension === 'markdown';
    // Notebooks render their Markdown cells, code and formulas with the same libraries, without diagrams or export.
    const isNotebook = fileExtension === 'ipynb';
    const richScripts = isMarkdown
        ? [lib('highlight.min.js'), lib('katex.min.js'), lib('mermaid.min.js'), asset('mdToc.js').toString(), asset('mdRich.js').toString(), asset('mdGraphviz.js').toString(), asset('mdExport.js').toString(), asset('mdPdf.js').toString(), asset('mdSlides.js').toString(), asset('mdExportUi.js').toString()]
        : [];
    const notebookPre = isNotebook ? [lib('highlight.min.js'), lib('katex.min.js')] : [];
    const notebookPost = isNotebook ? [asset('mdToc.js').toString(), asset('mdRich.js').toString(), asset('mdGraphviz.js').toString()] : [];
    const richStyles = isMarkdown || isNotebook ? [asset('libs', 'katex', 'katex.min.css').toString(), asset('mdrich.css').toString()] : [];
    const script = (uri: string): string => `<script nonce="${nonce}" src="${uri}"></script>`;

    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta http-equiv="Content-Security-Policy" content="${csp}">
    <title>Ultimate Document Viewer</title>
    <link rel="stylesheet" href="${asset('viewer.css')}?v=${nonce}">
    <link rel="stylesheet" href="${asset('pptx.css')}?v=${nonce}">
    <link rel="stylesheet" href="${asset('formatsExtra.css')}?v=${nonce}">
    <link rel="stylesheet" href="${asset('libs', 'pdfjs', 'pdf-annotations.css')}">
    <link rel="stylesheet" href="${asset('pdfAnnotate.css')}?v=${nonce}">
    <link rel="stylesheet" href="${asset('sqliteView.css')}?v=${nonce}">
    <link rel="stylesheet" href="${asset('dataView.css')}?v=${nonce}">
    <link rel="stylesheet" href="${asset('hexNotebook.css')}?v=${nonce}">
    ${richStyles.map((href) => `<link rel="stylesheet" href="${href}">`).join('\n    ')}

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
    ${script(lib('fzstd.js'))}
    ${script(asset('pdfPolyfills.js').toString())}
    <script nonce="${nonce}">
        window.__uvLibBase = '${asset('libs').toString()}/';
        window.__pdfWorkerSrc = '${lib('pdf.worker.esm.min.js')}';
        window.__pdfPolyfillSrc = '${asset('pdfPolyfills.js').toString()}';
        window.__pdfData = '${asset('libs', 'pdfjs').toString()}/';
        window.__pdfjsReady = import('${lib('pdf.esm.min.js')}').then(function (m) { window.pdfjsLib = m; return m; });
        window.__pdfjsReady.catch(function () { /* reported when a PDF is opened */ });
        window.__archiveLib = { main: '${lib('libarchive.js')}', worker: '${lib('libarchive-worker.js')}', wasm: '${lib('libarchive/libarchive.wasm')}', shim: '${asset('pdfPolyfills.js').toString()}' };
    </script>
    ${script(lib('exceljs.min.js'))}
    ${script(lib('xlsx.full.min.js'))}
    ${script(lib('docx-preview.min.js'))}
    ${script(lib('marked.min.js'))}
    ${script(lib('purify.min.js'))}
    ${[...richScripts.slice(0, 3), ...notebookPre].map(script).join('\n    ')}
    ${script(asset('md.js').toString())}
    ${[...richScripts.slice(3), ...notebookPost].map(script).join('\n    ')}
    ${script(asset('theme.js').toString())}
    ${script(asset('i18n.js').toString())}
    ${script(asset('a11y.js').toString())}
    ${script(asset('registry.js').toString())}
    ${script(asset('pdfAnnotateCore.js').toString())}
    ${script(asset('pdfAnnotate.js').toString())}
    ${script(asset('passwordPrompt.js').toString())}
    ${script(asset('pdfView.js').toString())}
    ${script(asset('imageView.js').toString())}
    ${script(asset('formats.js').toString())}
    ${script(asset('protection.js').toString())}
    ${script(asset('cryptoCore.js').toString())}
    ${script(asset('cryptoOffice.js').toString())}
    ${script(asset('cryptoOdf.js').toString())}
    ${script(asset('cryptoZip.js').toString())}
    ${script(asset('passwordFlow.js').toString())}
    ${script(asset('docView.js').toString())}
    ${script(asset('fallbackView.js').toString())}
    ${script(asset('pptxView.js').toString())}
    ${script(asset('cellModel.js').toString())}
    ${script(asset('sheetIO.js').toString())}
    ${script(asset('sheetHistory.js').toString())}
    ${script(asset('sheetWindow.js').toString())}
    ${script(asset('sheetText.js').toString())}
    ${script(asset('sheetGrid.js').toString())}
    ${script(asset('spreadsheetView.js').toString())}
    ${script(asset('textHistory.js').toString())}
    ${script(asset('markdownView.js').toString())}
    ${script(asset('docxModel.js').toString())}
    ${script(asset('docxZip.js').toString())}
    ${script(asset('docxEditView.js').toString())}
    ${script(asset('archiveCore.js').toString())}
    ${script(asset('archiveBackend.js').toString())}
    ${script(asset('zipView.js').toString())}
    ${script(asset('sqliteCore.js').toString())}
    ${script(asset('sqliteGrid.js').toString())}
    ${script(asset('sqliteView.js').toString())}
    ${script(asset('mediaView.js').toString())}
    ${script(asset('builtinViewers.js').toString())}
    ${script(asset('imgFormats.js').toString())}
    ${script(asset('rasterView.js').toString())}
    ${script(asset('fontCore.js').toString())}
    ${script(asset('fontView.js').toString())}
    ${script(asset('drawioCore.js').toString())}
    ${script(asset('drawioView.js').toString())}
    ${script(asset('dataFormat.js').toString())}
    ${script(asset('avroReader.js').toString())}
    ${script(asset('dataSources.js').toString())}
    ${script(asset('dataView.js').toString())}
    ${script(asset('hexCore.js').toString())}
    ${script(asset('hexView.js').toString())}
    ${script(asset('notebookCore.js').toString())}
    ${script(asset('notebookView.js').toString())}
    ${script(asset('session.js').toString())}
    ${script(asset('pageRaster.js').toString())}
    ${script(asset('printCore.js').toString())}
    ${script(asset('printUi.js').toString())}
    ${script(asset('printProviders.js').toString())}
    ${script(lib('html2pdf.bundle.min.js'))}
</head>
${body}
    <script nonce="${nonce}" src="${asset('viewer.js')}?v=${nonce}"></script>
</body>
</html>`;
}
