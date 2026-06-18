import re

with open('src/webview/viewer.css', 'r') as f:
    css = f.read()

# Fix the double parentheses syntax errors
css = css.replace('var(--border-color))', 'var(--border-color)')
css = css.replace('var(--fg-color))', 'var(--fg-color)')

# Fix #spreadsheet-grid-container
css = css.replace(
    'background-color: var(--ide-bg);\n}', 
    'background-color: var(--bg-color);\n}'
)
# Wait, let's just be explicit:
css = re.sub(
    r'(#spreadsheet-grid-container\s*\{[^}]*background-color:\s*)var\(--ide-bg\);',
    r'\1var(--bg-color);',
    css
)

# Also check zip-viewer
css = re.sub(
    r'(#zip-viewer\s*\{[^}]*background-color:\s*)var\(--ide-bg\);',
    r'\1var(--bg-color);',
    css
)

# And .tab.active
css = re.sub(
    r'(\.tab\.active\s*\{[^}]*background-color:\s*)var\(--ide-bg\);',
    r'\1var(--bg-color);',
    css
)

with open('src/webview/viewer.css', 'w') as f:
    f.write(css)
