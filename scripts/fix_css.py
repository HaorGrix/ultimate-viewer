import re

with open('src/webview/viewer.css', 'r') as f:
    css = f.read()

# 1. Replace :root block
new_root = """:root {
    /* Base IDE theme variables */
    --ide-bg: var(--vscode-editor-background, #1e1e1e);
    --ide-fg: var(--vscode-editor-foreground, #cccccc);
    --ide-header-bg: var(--vscode-editorWidget-background, var(--vscode-sideBar-background, #252526));
    --ide-border-color: var(--vscode-panel-border, var(--vscode-editorGroup-border, #444444));
    --ide-accent: var(--vscode-button-background, #0e639c);

    /* Document Theme Variables (Light) */
    --doc-bg: #ffffff;
    --doc-fg: #333333;
    --doc-header-bg: #f8f9fa;
    --doc-border: #e0e0e0;
    --doc-accent: #1a73e8;
    --doc-accent-fg: #ffffff;
    --doc-hover: #f1f3f4;
    --doc-active: #e8f0fe;
    
    --font-family: Inter, Roboto, -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif;
}"""

css = re.sub(r':root\s*\{[^}]*\}', new_root, css, count=1)

# 2. Replace body vars
css = css.replace('background-color: var(--bg-color);', 'background-color: var(--ide-bg);')
css = css.replace('color: var(--fg-color);', 'color: var(--ide-fg);', 1) # only first occurrence

# 3. Replace header vars
css = css.replace('background-color: var(--header-bg);', 'background-color: var(--ide-header-bg);', 1)
css = css.replace('border-bottom: 1px solid var(--border-color);', 'border-bottom: 1px solid var(--ide-border-color);', 1)

# 4. Replace file-name-title color
css = re.sub(r'(#file-name-title\s*\{[^}]*color:\s*)var\(--fg-color\);', r'\1var(--ide-fg);', css)

# 5. Replace loader/spinner vars
css = css.replace('border: 3px solid var(--border-color);', 'border: 3px solid var(--ide-border-color);', 1)
css = css.replace('border-top-color: var(--accent-color);', 'border-top-color: var(--ide-accent);', 1)

# 6. Update viewer-pane
new_pane = """.viewer-pane {
    position: absolute;
    top: 24px;
    left: 24px;
    width: calc(100% - 48px);
    height: calc(100% - 48px);
    border-radius: 8px;
    box-shadow: 0 12px 28px rgba(0,0,0,0.3);
    border: 1px solid var(--ide-border-color);
    overflow: auto;
    display: flex;
    flex-direction: column;

    /* Scope Document Variables */
    --bg-color: var(--doc-bg);
    --fg-color: var(--doc-fg);
    --header-bg: var(--doc-header-bg);
    --border-color: var(--doc-border);
    --accent-color: var(--doc-accent);
    --accent-fg: var(--doc-accent-fg);
    --hover-bg: var(--doc-hover);
    --active-bg: var(--doc-active);

    background-color: var(--bg-color);
    color: var(--fg-color);
}"""
css = re.sub(r'\.viewer-pane\s*\{[^}]*\}', new_pane, css)

# 7. Replace vs code specific fallbacks
css = re.sub(r'var\(--vscode-dropdown-background[^)]*\)', 'var(--bg-color)', css)
css = re.sub(r'var\(--vscode-dropdown-foreground[^)]*\)', 'var(--fg-color)', css)
css = re.sub(r'var\(--vscode-dropdown-border[^)]*\)', 'var(--border-color)', css)

css = re.sub(r'var\(--vscode-input-background[^)]*\)', 'var(--bg-color)', css)
css = re.sub(r'var\(--vscode-input-foreground[^)]*\)', 'var(--fg-color)', css)
css = re.sub(r'var\(--vscode-input-border[^)]*\)', 'var(--border-color)', css)

css = re.sub(r'var\(--vscode-editor-foreground[^)]*\)', 'var(--fg-color)', css)
css = re.sub(r'var\(--vscode-descriptionForeground[^)]*\)', '#808080', css)

# 8. Tabs
css = re.sub(r'var\(--vscode-tab-inactiveBackground[^)]*\)', 'var(--header-bg)', css)
css = re.sub(r'var\(--vscode-tab-inactiveForeground[^)]*\)', '#808080', css)
css = re.sub(r'var\(--vscode-tab-activeForeground[^)]*\)', 'var(--accent-color)', css)

# 9. Other panels
css = re.sub(r'var\(--vscode-panel-background[^)]*\)', 'var(--bg-color)', css)
css = re.sub(r'var\(--vscode-editor-background[^)]*\)', 'var(--header-bg)', css) # Used in PDF/DOCX wrappers

# 10. zip
css = re.sub(r'var\(--vscode-editor-font-family[^)]*\)', 'monospace', css)

# 11. error card
css = re.sub(r'var\(--vscode-errorForeground,\s*([^)]*)\)', r'\1', css)

# 12. scrollbars
css = re.sub(r'var\(--vscode-scrollbarSlider-hoverBackground[^)]*\)', '#bbbbbb', css)


with open('src/webview/viewer.css', 'w') as f:
    f.write(css)

