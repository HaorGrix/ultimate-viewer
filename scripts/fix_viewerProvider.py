import re

with open('src/viewerProvider.ts', 'r') as f:
    ts = f.read()

# Extract from <head> to </head>
head_pattern = r'<head>.*?</head>'
match = re.search(head_pattern, ts, re.DOTALL)
if match:
    old_head = match.group(0)
    
    # Let's cleanly construct the head
    new_head = """<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Ultimate Document Viewer</title>
    <!-- Modern Tailwind-like HSL colors, Inter font, custom layouts -->
    <link rel="stylesheet" href="${styleUri}?v=${nonce}">
    
    <script>
        // Global error handler for debugging
        window.addEventListener('error', function(e) {
            console.error("Webview uncaught error:", e);
            const errDiv = document.getElementById('error-pane');
            const errMsg = document.getElementById('error-message');
            const loaderDiv = document.getElementById('loader');
            if (errDiv && errMsg) {
                if (loaderDiv) loaderDiv.classList.add('hidden');
                errDiv.classList.remove('hidden');
                // Hide other panes
                document.querySelectorAll('.viewer-pane').forEach(p => {
                    if (p.id !== 'error-pane') p.classList.add('hidden');
                });
                errMsg.textContent = 'Error: ' + e.message + ' (at ' + (e.filename ? e.filename.split('/').pop() : 'inline') + ':' + e.lineno + ')';
            }
        });
    </script>
    
    <!-- Render libraries (loaded locally from webview assets) -->
    <!-- JSZip must load first to avoid UMD conflicts -->
    <script src="${jszipUri}"></script>
    <script src="${exceljsUri}"></script>
    <script src="${xlsxUri}"></script>
    <script src="${docxUri}"></script>
    <script src="${markedUri}"></script>
    <script src="${html2pdfUri}"></script>
</head>"""
    ts = ts.replace(old_head, new_head)
    with open('src/viewerProvider.ts', 'w') as f:
        f.write(ts)
