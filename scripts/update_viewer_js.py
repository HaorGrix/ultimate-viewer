import re

with open('src/webview/viewer.js', 'r') as f:
    js = f.read()

# 1. Add global buttons references
js = js.replace("const toolbarActions = document.getElementById('toolbar-actions');", """const toolbarActions = document.getElementById('toolbar-actions');
    const btnGlobalEdit = document.getElementById('global-tb-edit');
    const btnGlobalSave = document.getElementById('global-tb-save');
    const btnGlobalPdf = document.getElementById('global-tb-pdf');""")

# 2. Add markdown editor reference
js = js.replace("const errorMessage = document.getElementById('error-message');", """const errorMessage = document.getElementById('error-message');
    const mdContainer = document.getElementById('markdown-container');
    const mdEditor = document.getElementById('markdown-editor');""")

# 3. Modify showPane to hide/show buttons based on extension
new_show_pane = """    function showPane(pane) {
        loader.classList.add('hidden');
        spreadsheetPane.classList.add('hidden');
        pdfPane.classList.add('hidden');
        docxPane.classList.add('hidden');
        zipPane.classList.add('hidden');
        mediaPane.classList.add('hidden');
        markdownPane.classList.add('hidden');
        errorPane.classList.add('hidden');

        // Reset global buttons
        btnGlobalEdit.classList.add('hidden');
        btnGlobalSave.classList.add('hidden');
        btnGlobalPdf.classList.add('hidden');

        if (pane === markdownPane) {
            btnGlobalEdit.classList.remove('hidden');
            btnGlobalSave.classList.remove('hidden');
            btnGlobalPdf.classList.remove('hidden');
        } else if (pane === spreadsheetPane) {
            btnGlobalSave.classList.remove('hidden');
        }

        pane.classList.remove('hidden');
    }"""
js = re.sub(r'function showPane\(pane\)\s*\{[\s\S]*?pane\.classList\.remove\(\'hidden\'\);\s*\}', new_show_pane, js)

# 4. Add Global Button Listeners at the end of the IIFE
global_listeners = """
    // ==========================================
    // GLOBAL TOOLBAR ACTIONS
    // ==========================================
    let isMdEditing = false;
    let mdRawText = '';

    btnGlobalEdit.addEventListener('click', () => {
        if (fileData.ext === 'md') {
            isMdEditing = !isMdEditing;
            if (isMdEditing) {
                // Switch to edit mode
                mdContainer.classList.add('hidden');
                mdEditor.classList.remove('hidden');
                btnGlobalEdit.textContent = 'Preview';
                btnGlobalEdit.style.backgroundColor = 'var(--ide-accent)';
                btnGlobalEdit.style.color = '#fff';
            } else {
                // Switch to preview mode
                mdRawText = mdEditor.value;
                mdContainer.innerHTML = marked.parse(mdRawText);
                mdEditor.classList.add('hidden');
                mdContainer.classList.remove('hidden');
                btnGlobalEdit.textContent = 'Edit';
                btnGlobalEdit.style.backgroundColor = 'var(--ide-bg)';
                btnGlobalEdit.style.color = 'var(--ide-fg)';
            }
        }
    });

    btnGlobalSave.addEventListener('click', async () => {
        btnGlobalSave.textContent = 'Saving...';
        try {
            if (fileData.ext === 'md') {
                const textToSave = isMdEditing ? mdEditor.value : mdRawText;
                const encoder = new TextEncoder();
                const data = encoder.encode(textToSave);
                vscode.postMessage({ type: 'save', data: Array.from(data) });
            } else if (['xlsx', 'xls', 'csv', 'tsv'].includes(fileData.ext)) {
                if (currentWorkbook) {
                    const buffer = await currentWorkbook.xlsx.writeBuffer();
                    vscode.postMessage({ type: 'save', data: Array.from(new Uint8Array(buffer)) });
                }
            }
        } catch (err) {
            console.error('Save error:', err);
            vscode.postMessage({ type: 'error', message: err.message });
        }
        setTimeout(() => btnGlobalSave.textContent = 'Save', 1000);
    });

    btnGlobalPdf.addEventListener('click', () => {
        if (fileData.ext === 'md') {
            // Must be in preview mode to print
            if (isMdEditing) {
                btnGlobalEdit.click();
            }
            btnGlobalPdf.textContent = 'Exporting...';
            const opt = {
                margin:       10,
                filename:     fileData.name.replace('.md', '.pdf'),
                image:        { type: 'jpeg', quality: 0.98 },
                html2canvas:  { scale: 2 },
                jsPDF:        { unit: 'mm', format: 'a4', orientation: 'portrait' }
            };
            html2pdf().set(opt).from(mdContainer).save().then(() => {
                btnGlobalPdf.textContent = 'Download PDF';
            });
        }
    });
"""

# We need to insert this before the IIFE ends. 
# Also modify renderMarkdown to set mdEditor.value
js = js.replace("container.innerHTML = marked.parse(text);", """mdRawText = text;
            mdEditor.value = text;
            container.innerHTML = marked.parse(text);""")

# Inject listeners just before })(); 
js = js.replace("})();", global_listeners + "\n})();")

with open('src/webview/viewer.js', 'w') as f:
    f.write(js)

