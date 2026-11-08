# Feature inventory: Zip & Archive Viewer (Takeshi-Fuchi.zip-viewer-fuchi)

Source: Marketplace vsix 2.2.0 unpacked at work/Takeshi-Fuchi.zip-viewer-fuchi/extension (readme.md, package.json, dist/extension.js 194 KB minified, media/, node_modules/ 39 MB), GitHub API. Tags: [doc] readme.md, [code] minified dist/extension.js (strings only; the UI HTML is generated inside the bundle), [inf].

## 1. Identity

| Field | Value | Source |
|---|---|---|
| Id | Takeshi-Fuchi.zip-viewer-fuchi | package.json |
| Display name | Zip & Archive Viewer (custom editor displayName "Zip Viewer", readme title "Zip Viewer - VS Code Extension") | package.json, readme |
| Publisher | Takeshi-Fuchi | package.json |
| Version | 2.2.0 (Marketplace lastUpdated 2026-10-28; released 2026-05-29) | package.json, Marketplace API |
| VSIX size / files | 15,576,866 bytes / 2,049 files | download |
| Min VS Code | ^1.80.0 | package.json |
| Activation | onStartupFinished | package.json |
| Web extension | No (no browser entry; ships native binaries) | package.json |
| Capabilities | none declared | package.json |
| Licence | package.json says MIT; readme says "proprietary license, source code is closed, unauthorized copying, distribution or modification prohibited"; GitHub reports NOASSERTION while a public repo https://github.com/t-fuchi/zip-viewer exists (0 stars, 0 open issues, pushed 2026-10-28). The two statements conflict | package.json, readme, GitHub |
| Installs | about 572, rating 5.0 (1 rating) | Marketplace API |
| Changelog (readme Version History) | 2.2.0 PDF preview via pdf.js and Word, Excel, PowerPoint preview; 2.1.3 filter . and .. entries; 2.1.2 demo gif URL; 2.1.1 name and repository; 2.1.0 batch extraction, Markdown preview with inline images, image preview, Zstandard, nested archive listing, 7z passwords, click-to-toggle Markdown with arrow keys, webview state retention, 7z support; 2.0.0 17 formats and theme colours and thousand separators; 1.0.0 initial. No dates in the changelog | readme |

## 2. package.json contributes

Keys: customEditors, configuration only. No commands, no keybindings, no menus (right-click menus are webview-internal), no views.

### Identity fields (package.json)
- name: zip-viewer-fuchi
- displayName: Zip & Archive Viewer
- publisher: Takeshi-Fuchi
- version: 2.2.0
- license: MIT
- engines: {'vscode': '^1.80.0'}; categories: ['Other']; keywords: None
- extensionKind: None; capabilities: None; extensionDependencies: None; extensionPack: None
- repository: {'type': 'git', 'url': 'https://github.com/t-fuchi/zip-viewer'}; bugs: None
- main: ./dist/extension.js; browser: None; activationEvents: ['onStartupFinished']
- contributes keys: ['customEditors', 'configuration']

### customEditors
|viewType|displayName|priority|selectors|
|--|--|--|--|
|zipViewer.viewer|Zip Viewer|None|[{'filenamePattern': '*.zip'}, {'filenamePattern': '*.7z'}, {'filenamePattern': '*.tar'}, {'filenamePattern': '*.tar.gz'}, {'filenamePattern': '*.tgz'}, {'filenamePattern': '*.tar.xz'}, {'filenamePattern': '*.tar.bz2'}, {'filenamePattern': '*.tbz2'}, {'filenamePattern': '*.tz2'}, {'filenamePattern': '*.tar.Z'}, {'filenamePattern': '*.taz'}, {'filenamePattern': '*.taZ'}, {'filenamePattern': '*.tar.lz'}, {'filenamePattern': '*.tlz'}, {'filenamePattern': '*.tar.lzma'}, {'filenamePattern': '*.tar.zst'}, {'filenamePattern': '*.tzst'}]|

### configuration
|key|type|default|enum|description|
|--|--|--|--|--|
|zipViewer.previewLineCount|number|20||Number of lines to display in file preview|

<!-- counts commands=0 settings=1 editors=1 -->

### dependencies
{"dependencies": {"@mongodb-js/zstd": "^7.0.0", "@types/markdown-it": "^14.1.2", "7zip-bin": "^5.2.0", "jszip": "^3.10.2", "lzma-native": "^8.0.6", "mammoth": "^1.13.0", "markdown-it": "^14.2.0", "node-7z": "^3.0.0", "pdfjs-dist": "^3.11.174", "tar": "^6.1.15", "unbzip2-stream": "^1.4.3", "unzipper": "^0.10.14"}, "devDependencies_count": 17}

Full selector list (one customEditor viewType zipViewer.viewer, default priority): *.zip *.7z *.tar *.tar.gz *.tgz *.tar.xz *.tar.bz2 *.tbz2 *.tz2 *.tar.Z *.taz *.taZ *.tar.lz *.tlz *.tar.lzma *.tar.zst *.tzst [package.json]. Not selected: .gz/.bz2/.xz single-file compressors, .rar, .jar/.docx/.xlsx etc. [inf].

## 3. File types and what the viewer shows

- Archives: ZIP (including password-protected), 7z (including password-protected), TAR, TAR.GZ/TGZ, TAR.XZ, TAR.BZ2/TBZ2/TZ2, TAR.Z/TAZ (compress), TAR.LZ/TLZ (lzip), TAR.LZMA, TAR.ZST/TZST: 17 selector patterns [doc readme "Supported Formats", package.json]. LZO (.tar.lzo) not supported [doc].
- Viewer: tree table (names, sizes with thousand separators, timestamps), expandable folders, state kept when switching tabs (webview state retention), VS Code theme colours [doc].
- Entry previews inside the webview [doc]:
  - Text files: first N lines (setting zipViewer.previewLineCount, default 20), shown while the mouse button is held down on the file name and closed on release.
  - Images: JPG, PNG, GIF, WebP, BMP, SVG, ICO, TIFF, AVIF inline.
  - PDF: rendered page by page, up to 100 pages with pdf.js 3.11.174 (media/pdf.min.js, pdf.worker.min.js, cmaps, standard_fonts); "Loading PDF..." state.
  - Word .docx converted to formatted HTML (mammoth); Excel .xlsx as tables per sheet limited to first 500 rows and 60 columns, dates appear as raw numbers; PowerPoint .pptx shows slide text only.
  - Markdown rendered with markdown-it with images inside the archive embedded; click toggles, arrow keys move between Markdown files.
  - Files larger than 50 MB are not previewed.
  - Nested archives: clicking an archive inside an archive shows its file listing (ZIP inside tar.gz, etc.).
- Preview support for Office/PDF/Markdown applies to ZIP, TAR and 7Z containers [doc].

## 4. UI features

- File list columns: name, size, timestamp; tree hierarchy [doc].
- Checkboxes on rows (24 checkbox references in code) for multi-select batch extraction of files and folders [doc, code].
- Right-click context menu (2 contextmenu handlers) to extract a single file or an entire folder [doc, code].
- Extraction destination chosen through a save dialog (showSaveDialog with default URI next to the archive); success toast "File successfully extracted to <path>" [code].
- Password prompt: showInputBox "Enter password for archive file" (masked, ignoreFocusOut); password remembered per file for the session; errors "Password is incorrect. Please try again." and "Extraction failed. Password is invalid or not provided." [code, doc].
- Error toasts: "Error reading ZIP file: ...", "Error reading 7Z file: ...", "Error reading TAR file: ...", "Preview error: ...", "7Z preview error: ...", "Error loading file preview: ...", "File not found", "Failed to extract file: ..." [code].
- First-run notice: "Set execution permission for 7-Zip binary" with a chmodSync(0755) of the bundled 7za, or the error "Failed to set execution permission for 7-Zip binary. Please run manually: chmod +x <path>" [code].
- Advertising: the webview contains an "AD" label and the text "Advertising space available - contact us to reach VS Code users" in a div.ad-space; the readme discloses "This extension may display advertisements" [code, doc].
- Keyboard: arrow keys for Markdown navigation (1 keydown handler); mousedown for hold-to-preview [code, doc].
- Status bar: none; no commands in palette; no localisation (English) [code, package.json].
- Empty/loading states: "Loading...", "Loading PDF..." [code].

## 5. Editing, save, limits

- Read-only viewer; extraction is the only write.
- Limits: preview cap 50 MB per file, PDF 100 pages, XLSX 500 rows by 60 columns, previewLineCount lines for text; "Very large archive files may take time to load"; no list timeout or virtualisation documented [doc].
- Nested archives are loaded into memory for listing [inf].

## 6. Security and privacy

- Telemetry: none found (no telemetry or fetch strings in dist/extension.js); the readme privacy statement says nothing is collected, stored or transmitted and processing is local [code, doc].
- Network: none in extension code. PDF.js, mammoth and others are bundled locally [code].
- CSP: webview pages use default-src 'none'; img-src data: only (second variant adds style-src 'unsafe-inline'). Notably no script-src in the first variant while pdf.js is bundled: PDF rendering likely uses a separate webview HTML with its own policy [code, inf].
- Native code and binaries shipped: 7za executables for win (ia32, x64, arm64), mac (x64, arm64), linux (ia32, x64, arm, arm64) from 7zip-bin; lzma-native prebuilds (win32-ia32, win32-x64, darwin-x64, linux-arm64 and others); @mongodb-js/zstd native module. The extension chmods the 7za binary to 0755 and spawns it via node-7z for 7z archives and 7z passwords [code, listing]. This is a notable execution surface in an extension that opens untrusted archives.
- Path traversal on extraction: not verified; strings for "unsafe path" were not found in the minified bundle, only the 2.1.3 fix filtering "." and ".." entries from listings [code, doc, inf].
- Workspace trust: no capabilities declaration [package.json].
- Passwords handled in memory per session, passed to 7z as an argument (command line exposure possible on shared systems) [inf from node-7z usage].
- SQL: not applicable.

## 7. Dependencies (package.json dependencies)

| Library | Version | Use |
|---|---|---|
| unzipper | ^0.10.14 | ZIP |
| jszip | ^3.10.2 | XLSX/PPTX parsing |
| node-7z, 7zip-bin | ^3.0.0, ^5.2.0 | 7z via bundled 7za binaries |
| tar | ^6.1.15 | TAR |
| lzma-native | ^8.0.6 | XZ/LZMA (native) |
| unbzip2-stream | ^1.4.3 | BZIP2 |
| @mongodb-js/zstd | ^7.0.0 | Zstandard (native) |
| markdown-it, @types/markdown-it | ^14.2.0, ^14.1.2 | Markdown rendering |
| pdfjs-dist | ^3.11.174 | PDF rendering |
| mammoth | ^1.13.0 | DOCX to HTML |
17 devDependencies | | build |
Licences of these libraries: dist/extension.js.LICENSE.txt is present; node_modules folders include their own licence files [listing].

## 8. Known limitations and open issues

GitHub: 0 open issues (repo stats line):

stars=0 open_issues=0 pushed=2026-10-28T15:00:08Z license=NOASSERTION archived=false

Documented limitations: very large archives slow; binary previews may not display correctly; legacy .doc, .xls, .ppt not previewed; PPTX text only; LZO not supported; Excel dates shown as raw numbers [doc readme Limitations].

## 9. Unusual or unique

- Only archive viewer in the set with in-archive PDF, Word, Excel, PowerPoint and image previews, and with password prompts for ZIP and 7z.
- Hold-the-mouse-button peek preview.
- Contains an advertising slot in the webview.
- Ships bundled 7-Zip executables, so a 15.6 MB package of 2,049 files.
- Licence statements conflict (package.json MIT vs readme proprietary).
