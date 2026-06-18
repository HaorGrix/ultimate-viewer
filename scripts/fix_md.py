import re

with open('src/webview/viewer.js', 'r') as f:
    js = f.read()

# Add markdownPane
js = js.replace("const mediaPane = document.getElementById('media-viewer');", "const mediaPane = document.getElementById('media-viewer');\n    const markdownPane = document.getElementById('markdown-viewer');")

# Add to showPane
js = js.replace("mediaPane.classList.add('hidden');", "mediaPane.classList.add('hidden');\n        markdownPane.classList.add('hidden');")

# Add to loadDocument
js = js.replace("} else if (fileData.ext === 'zip') {", "} else if (fileData.ext === 'md') {\n                await renderMarkdown();\n            } else if (fileData.ext === 'zip') {")

# Add renderMarkdown function
markdown_func = """
    // ==========================================
    // 6. Markdown Viewer Logic
    // ==========================================
    async function renderMarkdown() {
        try {
            const response = await fetch(fileData.uri);
            if (!response.ok) throw new Error('HTTP error! status: ' + response.status);
            const text = await response.text();
            
            const container = document.getElementById('markdown-container');
            container.innerHTML = marked.parse(text);
            showPane(markdownPane);
        } catch (err) {
            console.error('Markdown load error:', err);
            throw new Error('Failed to render Markdown: ' + err.message);
        }
    }
"""
js = js + "\n" + markdown_func

with open('src/webview/viewer.js', 'w') as f:
    f.write(js)

with open('src/webview/viewer.css', 'a') as f:
    f.write('''
/* Markdown Viewer Styles */
#markdown-viewer {
    background-color: var(--bg-color);
    overflow-y: auto;
}
#markdown-container {
    padding: 32px;
    max-width: 800px;
    margin: 0 auto;
    width: 100%;
    color: var(--fg-color);
    font-family: var(--font-family);
    line-height: 1.6;
}
.markdown-body h1, .markdown-body h2, .markdown-body h3, .markdown-body h4 {
    margin-top: 24px;
    margin-bottom: 16px;
    font-weight: 600;
    line-height: 1.25;
}
.markdown-body h1 { font-size: 2em; border-bottom: 1px solid var(--border-color); padding-bottom: .3em; }
.markdown-body h2 { font-size: 1.5em; border-bottom: 1px solid var(--border-color); padding-bottom: .3em; }
.markdown-body p, .markdown-body blockquote, .markdown-body ul, .markdown-body ol, .markdown-body dl, .markdown-body table, .markdown-body pre, .markdown-body details {
    margin-top: 0;
    margin-bottom: 16px;
}
.markdown-body table {
    border-collapse: collapse;
    width: 100%;
    margin-bottom: 16px;
}
.markdown-body table th, .markdown-body table td {
    padding: 6px 13px;
    border: 1px solid var(--border-color);
}
.markdown-body table tr:nth-child(2n) {
    background-color: var(--hover-bg);
}
.markdown-body pre {
    background-color: var(--hover-bg);
    padding: 16px;
    overflow: auto;
    border-radius: 6px;
}
.markdown-body code {
    background-color: var(--hover-bg);
    padding: 0.2em 0.4em;
    border-radius: 6px;
    font-family: monospace;
}
.markdown-body pre code {
    background-color: transparent;
    padding: 0;
}
.markdown-body blockquote {
    padding: 0 1em;
    color: #6a737d;
    border-left: 0.25em solid #dfe2e5;
}
''')

