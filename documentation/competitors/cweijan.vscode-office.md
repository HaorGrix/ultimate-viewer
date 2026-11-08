# Competitor feature inventory: Office Viewer (cweijan.vscode-office)

Method: the 4.2.3 .vsix was downloaded from Open VSX and unzipped into its own folder. The GitHub repo was shallow-cloned (it is at 4.2.2, one version behind the .vsix). Nothing from either was executed. Tags used for every item: "documented" (README, changelog, docs, package.json text), "found in code" (source or bundled build output), "inferred" (reasoned from names, bundled libraries or third-party behaviour, not directly confirmed).

Paths are relative to the unzipped package (`vsix/extension/...`) or the repo clone (`repo/r/...`). Paths starting `src/` or `vditor/src/` are the repo; paths starting `out/`, `resource/` or `changelog.md` are the .vsix. Important caveat: the Pro (paid) code is not in the public repo. It exists only in the minified `out/extension.js` and `out/webview/assets/*` of the .vsix, so Pro facts are "found in code" from build output.

---

## 1. Identity

| Field | Value | Source / tag |
|---|---|---|
| Extension id | cweijan.vscode-office | package.json, documented |
| Display name | Office Viewer | package.json `displayName`, documented |
| Marketplace description | "View word, excel, powerpoint files and using WYSIWYG editor for markdown." | package.json, documented |
| Publisher | cweijan (Weijan Chen) | package.json; Pro letter signature in `out/webview/assets/ProView-*.js`, found in code |
| Version analysed | 4.2.3, released 2026-10-26 | package.json, changelog.md, Open VSX timestamp, documented |
| Repo clone version | 4.2.2 | repo package.json, found in code |
| .vsix size | 13,919,945 bytes (about 13.3 MB) | downloaded file, measured |
| File count in .vsix | 1,757 files | find over unzipped folder, measured |
| Largest folders (unzipped) | `out` 21 MB, `resource` 19 MB, `icons` 5.1 MB, `theme` 648 KB, `image` 312 KB, `syntaxes` 200 KB | du, measured |
| Minimum VS Code engine | ^1.64.0 | package.json `engines.vscode`, documented |
| Activation events | `onStartupFinished` only (loads in every window after startup) | package.json, documented |
| Desktop entry | `./out/extension.js` (about 2.5 MB bundled) | package.json `main`, found in code |
| Browser / web extension | YES. `"browser": "./out/extension.web.js"` (about 400 KB). Web build supports Markdown, HTML, YAML, XML and the Excel/Word/PPT/PDF/image/parquet viewers; desktop-only items (HTTP client, Git History, clipboard image paste, Java decompile, archive viewer) are disabled or show an "unsupported" screen | package.json; `src/extension.web.ts`, `src/provider/webUnsupportedViewerProvider.ts`, found in code |
| Licence (extension) | MIT, Copyright (c) 2020 Weijan Chen. package.json has NO `license` field; the licence text is in `LICENSE.txt` | LICENSE.txt, documented |
| Business model | Open-source free core plus a "Pro" lifetime licence ($28 one-off, also shown as 142 yuan via Alipay), bought at office-viewer.app/pricing and activated with a key | `out/webview/assets/ProView-*.js`, found in code |
| Repo URL | https://github.com/cweijan/vscode-office | package.json, documented |
| Bug contact | cweijan@163.com and the GitHub issues URL | package.json `bugs`, documented |
| Last update | 2026-10-26 (4.2.3). Open VSX download count at analysis time: 2,383,363 | Open VSX API JSON, measured |
| Categories | Visualization, Other | package.json, documented |
| Keywords | pdf, word, docx, excel, xlsx, csv, tsv, powerpoint, pptx, markdown, epub, svg, psd, xmind, parquet, zip, archive, font, toml, yaml, xml, git, git-history | package.json, documented |
| Companion product | Sponsor banner advertises the author's Database Client extension (cweijan.vscode-database-client2) | readme.md, `src/react/view/components/Sponsor*.tsx`, documented |
| Capability declarations | NONE. No `capabilities` block, so no `untrustedWorkspaces` or `virtualWorkspaces` declaration | package.json, found in code |
| extensionKind / extensionPack | not set | package.json, found in code |
| Manifest localisation | `package.nls.json` plus de, es, fr, ja, ko, pt-br, ru, zh-cn, zh-tw (10 files) | file listing, found in code |

Repo versus package: the repo (4.2.2) lacks the `office.pro.activate` command and the `vsls:` Live Share selectors that 4.2.3 added (compared programmatically).

### 1.1 Changelog highlights, last 12 months (Nov 2025 to Nov 2026)

`changelog.md` has no entries between 3.5.4 (2025-4-28) and 3.5.5 (2026-6-8). Everything below is June to October 2026; the project was revived and rewritten in mid-2026. All documented.

| Version | Date | Highlights |
|---|---|---|
| 4.2.3 | 2026-10-26 | High-contrast light and dark Markdown themes; PDF export font size up to 96px; text-to-speech no longer Pro; iframes clickable in Markdown; send selection to Codex, Claude Code or GitHub Copilot Chat from the context menu; image editor title follows active image |
| 4.2.2 | 2026-10-15 | WikiLink fixes; text-to-speech fix (msedge-tts upgrade); keep original image paths; absolute path fix; smoother Excel/CSV scrolling; remember image wheel mode |
| 4.2.1 | 2026-10-14 | Text-to-speech (Pro at that time); configurable keyboard shortcuts (Pro); quick delete button for tables; nested formulas in Excel; CSV with comments; PDF link navigation fix; PDF auto light/dark with high-contrast |
| 4.2.0 | 2026-08-16 | Focus restoration setting; PDF.js updated to v3.1; XMind canvas drag fix |
| 4.1.9 | 2026-08-13 | Workspace images; paste images to workspace; interactive Markmap; WikiLink graph; empty XLSX; XMind editing; SVG preview overlay customisation; stash and uncommitted detail in Git History; dirty indicator becomes asterisk |
| 4.1.8 | 2026-07-28 | Excel: insert image, crop tools, pivot table read/write, select-all, advanced replace |
| 4.1.7 | 2026-07-24 | Hard line break; PlantUML open in browser; Excel auto-fit columns and WPS-style sheet tabs; PDF Pro tools |
| 4.1.6 | 2026-07-20 | Excel formula bar; Edit in VS Code on CSV toolbar; diff view skips CSV and DOCX |
| 4.1.5 | 2026-07-08 | Zip Slip path traversal fix in archive extraction (reported by Mykhailo Kholiev); typewriter mode; drag-resize images (Pro); Excel wheel zoom; rich-HTML cell copy |
| 4.1.1 to 4.1.2 | 2026-07-03 | Code search in code blocks; export dependencies loaded dynamically; AI Polish presets and output language |
| 4.1.0 | 2026-07-01 | Parquet support; Pro licence introduced; Sponsor banner removed on Pro; custom font and background colour (Pro) |
| 4.0.8 | 2026-06-29 | Image preview; expandable code blocks; settings sync across editors; Git history pull and batch ops |
| 4.0.7 | 2026-06-26 | Vditor config via config file; Markdown on remote and web workspaces |
| 4.0.6 | 2026-06-26 | Full Excel support; DOCX editing; VS Code Web support; WikiLinks; AI polish; typography config; inline HTML editing |
| 4.0.5 | 2026-06-23 | Markdown editor refactor (toolbar, in-page find, live code block edit); Material icons update; Kusto highlighting; batch Git operations |
| 4.0.4 | 2026-06-19 | Kotlin and Nginx highlighting; anonymous usage telemetry added |
| 4.0.3 | 2026-06-18 | Redesigned One Dark Modern theme; Git history management; SVG editor; ODS; TOML; YAML outline |
| 4.0.2 | 2026-06-15 | HTTP client for .http/.rest; XMind, PSD, ICNS, HEIC, TIFF |
| 4.0.0 | 2026-06-14 | PPTX, EPUB, 7z and tar.gz |

---

## 2. package.json contributes (complete)

Contribution keys present: themes, iconThemes, languages, grammars, snippets, commands, keybindings, menus, customEditors, configuration. NOT present: views, viewsContainers, walkthroughs, taskDefinitions, colors, problemMatchers, debuggers, authentication. All found in code (package.json).

### 2.1 customEditors

| viewType | Display name | Priority | Selectors (filenamePattern) |
|---|---|---|---|
| cweijan.officeViewer | Office Viewer | default | `*.xls`, `*.xlsx`, `*.xlsm`, `file:/**/*.csv`, `vscode-vfs:/**/*.csv`, `vscode-remote:/**/*.csv`, `vsls:/**/*.csv`, `*.tsv`, `*.ods`, `file:/**/*.docx`, `vscode-vfs:/**/*.docx`, `vscode-remote:/**/*.docx`, `vsls:/**/*.docx`, `*.dotx`, `*.pptx`, `*.pptm`, `*.pdf`, `*.epub`, `*.ttf`, `*.woff`, `*.woff2`, `*.otf`, `*.svg`, `*.icns`, `*.psd`, `*.xmind`, `*.tiff`, `*.tif`, `*.heif`, `*.heic` |
| cweijan.archiveViewer | Archive Viewer | default | `*.jar`, `*.zip`, `*.7z`, `*.rar`, `*.tar.gz`, `*.tgz`, `*.tar`, `*.apk`, `*.vsix`, `*.crx` |
| cweijan.imageViewer | Image Preview (Office Viewer) | option (opt-in; VS Code built-in preview stays default) | `*.jpg`, `*.png`, `*.gif`, `*.apng` (listed twice), `*.bmp`, `*.ico`, `*.cur`, `*.jpeg`, `*.pjpeg`, `*.pjp`, `*.webp` |
| cweijan.markdownViewer | Markdown Editor | default | `file:/**/*.md`, `file:/**/*.markdown`, plus the same two on `vscode-vfs:`, `vscode-remote:`, `vsls:` |
| cweijan.htmlViewer | Html Viewer | option | `*.htm`, `*.html`, `*.xhtml` |
| cweijan.parquetViewer | Parquet Viewer | option | `*.parquet` |
| cweijan.classViewer | Java Decompiler | default | `file:/**/*.class` |

Also registered in code but not in package.json: `cweijan.markdownPreview` (same provider as markdownViewer) (`src/extension.ts`, found in code).

### 2.2 Commands

| Command id | Title | Category | Icon | Enablement | Notes |
|---|---|---|---|---|---|
| office.pro.activate | Office Viewer: Activate License | none | none | none | New in 4.2.3 (not in repo); opens the Pro panel webview (`office.proPanel`) |
| vscode-office.save-response-body | Save Response | none | save | `!office.extensionHost.web` | HTTP response save |
| vscode-office.copy-response-body | Copy Response | none | copy | `!office.extensionHost.web` | HTTP response copy |
| office.markdown.switch | Switch markdown editor | none | edit | none | Toggle between WYSIWYG editor and plain text editor |
| office.csv.switch | Switch CSV editor | none | edit | none | Toggle CSV between grid and text |
| office.markdown.paste | Enhance paste in markdown | none | none | `!office.extensionHost.web` | Clipboard image paste; bound to Ctrl/Cmd+V |
| office.html.preview | Preview HTML | none | none | none | Live preview |
| office.gitHistory.view | View Git History | none | history | `!office.extensionHost.web` | |
| office.gitHistory.viewFileHistory | Git: View File History | none | git-commit | `!office.extensionHost.web` | |
| office.gitHistory.quickSync | Git: Quick Sync | none | sync | `!office.extensionHost.web` | commit, pull, push in one step |

Registered in code but NOT declared in package.json: `vscode-office.request` (send HTTP request), `vscode-office.copy-request-as-curl`, `vscode-office._openDocumentLink` (internal) (`src/provider/http/index.ts`, found in code). Declared: 10. Distinct command ids found: 13.

### 2.3 Keybindings

| Command | Windows/Linux | Mac | When clause |
|---|---|---|---|
| office.markdown.paste | Ctrl+V | Cmd+V | `editorTextFocus && resourceLangId == markdown && !office.extensionHost.web` |
| office.html.preview | Ctrl+Shift+V | same | `editorTextFocus && editorLangId == html` |
| office.markdown.switch | Ctrl+Alt+E | Ctrl+Cmd+E | `editorTextFocus && editorLangId == markdown` |
| vscode-office.request | Ctrl+Enter | Cmd+Enter | `editorTextFocus && editorLangId == 'http' && !office.extensionHost.web` |

The extension binds Ctrl/Cmd+V in every Markdown text editor (it was reported as hijacking paste in 3.5.6, changelog).

### 2.4 Menus (14 entries)

| Menu location | Command | Group | When clause |
|---|---|---|---|
| scm/title | office.gitHistory.view | navigation | `scmProvider == git && !office.extensionHost.web` |
| scm/title | office.gitHistory.quickSync | navigation | `scmProvider == git && config.vscode-office.gitHistory.quickSyncButton && !office.extensionHost.web` |
| scm/repository | office.gitHistory.view | navigation | `scmProvider == git && !office.extensionHost.web` |
| scm/resourceState/context | office.gitHistory.viewFileHistory | none | `config.git.enabled && gitOpenRepositoryCount != 0 && !office.extensionHost.web` |
| editor/title | office.gitHistory.viewFileHistory | navigation@4 | `config.git.enabled && gitOpenRepositoryCount != 0 && resourceScheme == file && !office.extensionHost.web` |
| editor/title | office.markdown.switch | navigation@-2 | `resourceExtname == '.md'` |
| editor/title | office.csv.switch | navigation@-2 | `resourceExtname == '.csv' || resourceExtname == '.tsv'` |
| editor/title | vscode-office.copy-response-body | navigation@0 | `editorTextFocus && resourceScheme == rest-client-response` |
| editor/title | vscode-office.save-response-body | navigation@2 | `editorTextFocus && resourceScheme == rest-client-response` |
| editor/context | office.gitHistory.viewFileHistory | git | same as editor/title entry above |
| editor/context | office.html.preview | navigation@1 | `editorTextFocus && editorLangId == html` |
| editor/context | vscode-office.save-response-body | http@2 | `editorTextFocus && resourceScheme == rest-client-response && !office.extensionHost.web` |
| editor/context | vscode-office.copy-response-body | http@4 | same |
| explorer/context | office.gitHistory.viewFileHistory | git | same as editor/title entry above |

### 2.5 Languages and grammars

| Language id | Aliases | Extensions / patterns | Grammar scope | Configuration file |
|---|---|---|---|---|
| nginx | NGINX Conf, NGINX | `.conf`, `.conf.default`, `.conf.template`, `mime.types`, `fastcgi_params`, `scgi_params`, `uwsgi_params`, `nginx.conf`, `.nginx` | source.nginx (embeds Lua) | syntaxes/nginx.configuration.json |
| kotlin | Kotlin | `.kt`, `.kts` | source.kotlin | syntaxes/kotlin-language-configuration.json |
| reg | REG | `.reg`, `.REG` | source.reg | syntaxes/reg-language-configuration.json |
| http | HTTP | `.http`, `.rest`; first-line regex for `GET|POST|... HTTP/x` | source.http | syntaxes/http-language-configuration.json |
| toml | TOML | `.toml` | source.toml | syntaxes/toml-language-configuration.json |
| kusto | Kusto, KQL | `.csl`, `.kusto`, `.kql` | source.kusto | syntaxes/kusto-language-configuration.json |

Claiming `.conf` and `.kt` as languages may override other extensions' associations (inferred).

### 2.6 Snippets

`snippets/http.json`, language http, 9 snippets, prefixes `get`, `delete`, `post`, `put`, `graphql`, `soap`, `fv` (file variable), `rv` (request variable), `note` (found in code).

### 2.7 Themes and icon theme

| Type | Id / label | UI theme | File |
|---|---|---|---|
| Colour theme | One Dark Modern | vs-dark | theme/onedark-modern.json |
| Colour theme | One Dark Modern Classic | vs-dark | theme/onedark-modern-classic.json |
| File icon theme | office-material-icon-theme, "Material Icon Theme (Office Viewer)" (subset of PKief Material Icon Theme, `_watch: true`) | n/a | theme/material-icons.json; about 5.1 MB of icons |

### 2.8 Configuration (22 setting keys)

All from package.json `contributes.configuration`, found in code.

| Key | Type | Default | Enum values | Scope | Description |
|---|---|---|---|---|---|
| vscode-office.gitHistory.quickSyncButton | boolean | false | | window | Show Quick Sync button in Source Control title toolbar |
| vscode-office.preventMacOptionKey | boolean | true | | window | Prevent macOS Option key in the markdown editor |
| vscode-office.editorTheme | string | "Auto" | Auto, Light, Solarized, Warm Light, Dim Light, One Dark, Github Dark, Nord, Monokai, Dracula, High Contrast Light, High Contrast Dark | window | Markdown editor theme |
| vscode-office.codeMirrorTheme | string | "Auto" | Auto, Github, Solarized Light, Material Light, Quiet Light, One Light, Dracula, Monokai, One Dark, Solarized Dark, Material Dark | window | Syntax theme of code blocks |
| vscode-office.mermaidTheme | string | "Auto" | Auto, Light, Forest, Ocean, Sunset, Dark, Dracula, Monokai, Nord | window | Mermaid theme; Auto follows editor theme |
| vscode-office.editMode | string | "wysiwyg" | wysiwyg, ir | window | Default edit mode (ir = instant rendering) |
| vscode-office.restoreViewState | boolean | true | | window | Restore caret focus when opening Markdown (scroll always restored) |
| vscode-office.workspacePathAsImageBasePath | boolean | false | | window | Use workspace path as markdown image base path |
| vscode-office.pasteImageToWorkspacePath | boolean | false | | window | Paste images into the workspace path with leading-slash links |
| vscode-office.pasterImgPath | string | `image/${fileName}/${now}.${ext}` | | window | Paste image path; variables workspaceDir, fileName, now, date (YYYYMMDD), uuid, ext |
| vscode-office.chromiumPath | string | none | | window | Chromium location for PDF export |
| vscode-office.puppeteerArgs | array of string | [] | | window | Extra Chromium args, e.g. `--no-sandbox` |
| vscode-office.followredirect | boolean | true | | resource | Follow HTTP 3xx redirects |
| vscode-office.environmentVariables | object | `{"$shared": {}}` | | resource | Named environments and custom variables (HTTP client) |
| vscode-office.previewOption | string | "body" | full, headers, body, exchange | resource | Response preview output |
| vscode-office.previewColumn | string | "beside" | current, beside | resource | Where the response preview opens |
| vscode-office.formParamEncodingStrategy | string | "automatic" | automatic, never, always | resource | x-www-form-urlencoded encoding |
| vscode-office.addRequestBodyLineIndentationAroundBrackets | boolean | true | | resource | Indent request body around brackets |
| vscode-office.decodeEscapedUnicodeCharacters | boolean | false | | resource | Decode escaped unicode in response body |
| vscode-office.logLevel | string | "error" | error, warn, info, verbose | resource | REST output panel verbosity |
| vscode-office.enableCustomVariableReferencesCodeLens | boolean | true | | resource | CodeLens for custom variable references |
| vscode-office.enableTelemetry | boolean | true | | window | Anonymous usage data; tags telemetry, usesOnlineServices; respects VS Code global setting |

Setting read in code but NOT declared in package.json (so absent from the Settings UI): `pdfMarginTop` (`src/service/markdownService.ts`, `Global.getConfig("pdfMarginTop")`) (found in code). Other Markdown preferences live in a separate JSON file (section 6).

### 2.9 Keyboard shortcut reference file

`shortcut.md` (bilingual Chinese and English) documents the Vditor shortcut map; summarised at UI-086.

---

## 3. File types and what each does

RW = editable and saveable, RO = view only. 51 distinct file extensions are routed to custom editors; 10 more are claimed only as languages.

| # | Extension(s) | Viewer | RW / RO | What the viewer shows | Tag |
|---|---|---|---|---|---|
| 1 | .xlsx, .xlsm | Excel (x-spreadsheet fork + @cweijan/exceljs) | RW | Grid with sheets, styles, merges, formulas, images, validation, hyperlinks, pivot tables; saves back to xlsx | found in code |
| 2 | .xls | Excel | RW with warning that styles, merges and formulas are not preserved; offers "Save as xlsx" | same grid | found in code |
| 3 | .ods | Excel | RW with same caveat; export to ods offered | grid | found in code |
| 4 | .csv, .tsv | Excel | RW | grid; delimiter auto-detected; UTF-8 or GBK detected; text mode via "Switch CSV editor" | found in code |
| 5 | .docx, .dotx | Word (@eigenpal/docx-editor-react) | RW (read-only files open read-only; edits then "saved to a new file") | Page-layout WYSIWYG editor with toolbar, comments sidebar and dialogs | found in code |
| 6 | .pptx, .pptm | PowerPoint (pptxviewjs, canvas) | RO | Slide thumbnails, slide canvas, zoom and pan, slide counter | found in code |
| 7 | .pdf | pdf.js 3.1 customised viewer | RO viewer; Pro tools write new files | Full pdf.js viewer plus Pro tools | found in code |
| 8 | .epub | epub.js | RO | Paginated reader, search, themes, fonts | found in code |
| 9 | .ttf, .otf, .woff, .woff2 | Font viewer (opentype.js) | RO | Glyph grid, glyph search, metadata | found in code |
| 10 | .svg | SVG viewer + CodeMirror | RW | Code editor plus preview, export PNG, copy | found in code |
| 11 | .icns | ICNS viewer (own parser) | RO | Icon sizes (iconset) | found in code |
| 12 | .psd | PSD viewer (ag-psd) | RO | Layers panel and composite preview | found in code |
| 13 | .xmind | XMind viewer (mind-elixir) | RW since 4.1.9 | Mind map per sheet, zoom, save | found in code |
| 14 | .tiff, .tif | Image viewer (utif conversion) | RO | Converted bitmap | found in code |
| 15 | .heic, .heif | Image viewer (heic2any to JPEG quality 0.92) | RO | Image | found in code |
| 16 | .jpg, .jpeg, .pjpeg, .pjp, .png, .gif, .apng, .bmp, .ico, .cur, .webp | Image viewer (opt-in) | RO | Folder gallery with wheel zoom and browse | found in code |
| 17 | .md, .markdown | Markdown editor (Vditor fork) | RW | WYSIWYG or IR editor (see 4.3) | found in code |
| 18 | .html, .htm, .xhtml | HTML viewer (opt-in) plus text-editor preview command | RO | Page rendered in a scripts-enabled webview, reloads on file change | found in code |
| 19 | .parquet | Parquet viewer (hyparquet / hyparquet-writer) | RW (Save button, unsaved indicator) | Schema panel, paged rows, created-by | found in code |
| 20 | .zip, .jar, .apk, .vsix, .crx | Archive viewer (zip.js) | RW (add, delete, extract) | Tree sidebar, file list, password prompt, jar info | found in code |
| 21 | .7z | Archive viewer (7z-wasm) | RO (extract) | same UI | found in code |
| 22 | .rar | Archive viewer (unrar.wasm) | RO (extract) | same UI | found in code |
| 23 | .tar, .tar.gz, .tgz | Archive viewer (tar library) | RO (extract) | same UI | found in code |
| 24 | .class | Java decompiler: external `java` runs bundled `resource/java-decompiler.jar` (Fernflower ConsoleDecompiler) | RO | Decompiled `.java` in a virtual document (scheme decompile_java); error "Java decompile failed: ..." | found in code |
| 25 | .http, .rest | Language plus REST Client port (text editor) | RW | Send request, response preview | found in code |
| 26 | .yaml, .yml | Text editor plus document symbols and alias go-to-definition | RW | Outline and anchor navigation | found in code |
| 27 | .xml | Text editor plus formatting provider | RW | Format document and range | found in code |
| 28 | .kt, .kts, .conf (nginx), .reg, .toml, .csl, .kusto, .kql | Syntax highlighting only | RW | Grammar and bracket config | found in code |

Not supported (from selectors): .doc, .xlsb, .ppt, .odt, .odp, .rtf, .mht, .mhtml (issue #642), .sqlite and .duckdb (icons exist, no viewer).

---

## 4. UI features (numbered UI-001 to UI-154)

Sources: webview code under `src/react/view/**`, `resource/markdown/**`, `resource/pdf/**`, `vditor/src/**`, locale files. Each item is found in code unless marked.

### 4.1 Spreadsheet viewer/editor (xls, xlsx, xlsm, ods, csv, tsv)

Toolbar order from `x-spreadsheet/component/toolbar/index.js` and `locale/en.js`:

- UI-001 Undo
- UI-002 Redo
- UI-003 Paint format
- UI-004 Clear format
- UI-005 Edit in VS Code (opens file in the text editor)
- UI-006 Save
- UI-007 Save As
- UI-008 Number format dropdown: Normal, Plain Text, Number, Number (Plain), Percent, RMB, USD, EUR, Date, Time, Date time, Duration
- UI-009 Font name dropdown
- UI-010 Font size dropdown
- UI-011 Bold
- UI-012 Italic
- UI-013 Underline
- UI-014 Strike
- UI-015 Text colour (palette)
- UI-016 Fill colour (palette)
- UI-017 Borders (border palette, line type)
- UI-018 Merge cells
- UI-019 Horizontal align (left, center, right)
- UI-020 Vertical align (top, middle, bottom)
- UI-021 Text wrapping
- UI-022 Find (opens find panel)
- UI-023 Filter (auto filter)
- UI-024 Functions dropdown: Sum, Average, Max, Min, If, And, Or, Concat
- UI-025 Freeze cell
- UI-026 Print (toolbar item and print settings dialog with paper size and Landscape or Portrait; the print file `component/print.js` exists)
- UI-027 More overflow menu
- UI-028 Formula bar (added 4.1.6, documented)
- UI-029 Light or adaptive theme toggle ("Switch to light mode" / "Switch to adaptive mode (follow VS Code theme)"), default light, choice remembered
- UI-030 Auto fit columns action (toast "Columns auto-fitted")
- UI-031 Sort A to Z and Z to A in the filter dropdown
- UI-032 Filter value list including an "empty" entry
- UI-033 Data validation dialog: Mode (Cell, Column, Row), Cell Range, Criteria; types List, Number, Date, Phone, Email; operators Between, Not between, Less than, Less than or equal to, Greater than, Greater than or equal to, Equal to, Not equal to; messages such as "it must be required", "it is not in list"
- UI-034 Hyperlink dialog (Address, Tooltip) and clickable internal sheet links (`excel_hyperlink.ts`)
- UI-035 Date picker popup in cells (calendar Sun to Sat, months)
- UI-036 Cell context menu: Copy, Cut, Paste, Paste values only, Paste format only, Hide, Insert row, Insert column, Delete row, Delete column, Delete cell, Clear content, Hyperlink, Data validations, Enable or Disable export (printable), Enable or Disable editing (cell lock)
- UI-037 Sheet tab bar: scroll to first, scroll left, scroll right, scroll to last, "All sheets" list menu, "Add sheet", per-sheet menu Delete, Rename, Duplicate
- UI-038 Images in sheets: insert, drag, resize, crop tools, background images (4.1.8; `excel_images.ts`, `sheet_images.js`)
- UI-039 Pivot table read and write (changelog 4.1.8, documented)
- UI-040 Sheet protection: protected cells show "Protected cells do not support this function"; only unlocked cells are editable (`excel_protection.ts`)
- UI-041 Ctrl/Cmd + mouse wheel zoom, 50 percent to 200 percent, throttled
- UI-042 Find and Replace panel: Find, Find & Replace, Previous (Shift+Enter), Next (Enter), Replace, All, "Whole" cell match, "All sheets" scope, location text "Sheet n", "Not found", "Replaced n", Close
- UI-043 Keyboard in grid: Ctrl+Z, Ctrl+Y, Ctrl+X, Ctrl+C, Ctrl+V, Ctrl+Alt+V (paste format only), Ctrl+Shift+V (paste values only), Ctrl+A, Shift+Space (select row), arrows, Tab and Shift+Tab, Enter and Shift+Enter, Backspace and Delete, Esc, F2 (edit cell), Ctrl+S (save) (found in `sheet.js`)
- UI-044 "Choose export format" chooser: Excel Workbook (.xlsx) styles, formulas, merged cells; CSV (.csv) first sheet only; Excel 97-2003 (.xls); OpenDocument (.ods)
- UI-045 "Formatting cannot be preserved" dialog with "Save as xlsx" and "Save as original" for xls, ods, csv
- UI-046 Read-only banner "Read-only - browse and find; use Save As to save changes"
- UI-047 "Save done" toast
- UI-048 Drag resize of columns and rows; minimum viewport 24 columns by 40 rows; default row height 30 px; default font size 11 (documented 4.0.7)
- UI-049 Selection tools: range select, merged cells, clipboard highlight, rich HTML copy and paste (`clipboard_html.js`)
- UI-050 View state restore (last cell and sheet per document, webview localStorage)
- UI-051 CSV encoding detection (UTF-8 or GBK), delimiter detection, comment-row support
- UI-052 Nested formula rendering (4.2.1, documented); formulas shown as `=...` text
- UI-053 Auto filter range and freeze panes preserved on save
- UI-054 Spreadsheet UI languages: en, zh-cn, zh-tw, de, nl (5)
- UI-055 Sponsor bar (hidden for Pro and while loading)

### 4.2 Word (docx, dotx)

The editor is the third-party `@eigenpal/docx-editor-react` component. Evidence is from `src/react/view/word/Word.tsx` and asset names in `out/webview/assets/`.

- UI-056 Page-layout toolbar and formatting bar; table row and column insert and delete; alignment left, center, right, justify; border styles single and double (found in bundle)
- UI-057 Comments sidebar toggle
- UI-058 Viewing mode for read-only files; a Suggesting mode string exists in the bundle
- UI-059 Dialog chunks present: Find and Replace, Footnote properties, Hyperlink, Image position, Image properties, Page setup, Split cell, Table properties, Watermark, template processing
- UI-060 Light or adaptive dark toggle ("Switch to light mode" / "Switch to adaptive dark mode")
- UI-061 Ctrl/Cmd+S saves (bytes sent to the extension and written with workspace.fs)
- UI-062 Read-only banner "Read-only - edits will be saved to a new file"
- UI-063 Loading spinner and error alert ("Failed to load document")
- UI-064 Sponsor footer
- Inferred (library behaviour, not verified): headers and footers, style gallery, bullets and numbering, equations, bookmarks, table of contents, zoom, print. Known bugs: #597 and #529 (table of contents), #311 (TIFF images).

### 4.3 Markdown editor (vendored Vditor fork)

Sources: `resource/markdown/util.js`, `index.js`, `vditor/src/ts/toolbar/*`, `vditor/src/js/i18n/en_US.js`.

- UI-065 Outline sidebar (left)
- UI-066 Formatting toolbar: Headings menu H1 to H6, bold, italic, strike, link, unordered list, ordered list, task list, indent, outdent, quote, line (rule), code block, inline code, table, insert line before and after, undo, redo, upload image or file, emoji
- UI-067 Find bar: "Find in document...", Match Case, Whole Word, Regular expression, Toggle Replace, Replace, Replace All, Previous (Shift+Enter), Next (Enter), "No results", "Invalid regular expression"
- UI-068 Edit mode toggle: WYSIWYG ("Edit formatted content directly") or Instant Rendering IR ("Markdown with live preview")
- UI-069 Editor theme picker (12 themes) and toggle "Switch to Auto (follow VS Code)" / "Switch to Light theme"
- UI-070 CodeMirror code theme picker (11 themes) and Mermaid theme picker (9 themes)
- UI-071 Toolbar buttons Save, Edit In VSCode (Ctrl+Alt+E; side or full), Export, Markmap, Help, Pro upgrade (hidden when Pro), DevTools
- UI-072 Settings panel: typography (page width, font, typewriter mode, bold colour presets Default, Plain, Accent, Red, Orange, Purple, Teal), image max width and max height (Pro), custom font and background colour (Pro), Reset, "Edit Config" (opens the JSON config file)
- UI-073 AI Settings: AI Prompts (add, name, content, delete), AI Engine (GitHub Copilot via vscode.lm, or Custom), Custom Models list (name, API URL, API Key, Model, API Format: Auto detect, OpenAI compatible, Anthropic Claude, Google Gemini, Ollama)
- UI-074 AI Polish: review dialog ("Review Changes", Generating, Stop, Reject, Accept), quick presets Polish, Shorten, Expand, Fix grammar, Improve clarity, Translate, "Update Goal" box, output language (Follow UI, English, Simplified Chinese, Traditional Chinese, Japanese, Korean, Russian), streamed diff
- UI-075 Context menu: AI submenu (AI Polish, Add to Codex, Add to Claude Code, Add to GitHub Copilot Chat), Copy, Copy as (HTML, Plain Text), Paste, Paste as Plain Text, Export PDF, Export Docx, Export HTML, Insert Image, Show in Folder
- UI-076 Export dialog: format PDF, HTML or DOCX; page format (A4 default); top margin (25 px default); outline on or off; use theme; font family and size (Default, Arial, Calibri, Cambria, Charter, Consolas, Courier New, Garamond, Georgia, Humanist, Microsoft YaHei, Narrow, Old Style, Serif, SimHei, SimSun, Slab Serif, Times New Roman, Verdana); DOCX font family and size; output directory chooser; "beautify" options Pro-locked
- UI-077 Markmap view: Fit, Zoom in, Zoom out, Expand all, Collapse to level 1, Refresh from editor, Export SVG, Close Markmap
- UI-078 Read Aloud text-to-speech panel: play, previous, forward, progress, voice list by locale, gender, speed, volume, mute, settings, seek; highlights spoken text (Microsoft Edge online voices)
- UI-079 Keyboard shortcut dialog; configuring shortcuts is Pro
- UI-080 Block handles: drag to move a block, insert after, table handles (insert 1 left, right, above, below, delete row, delete column, alignment, quick delete table)
- UI-081 Code blocks: language label, in-place CodeMirror editing, expand and collapse with maximum height, search inside code, copy
- UI-082 Rendering support: GitHub-flavoured Markdown, tables, task lists, footnotes (click to jump), YAML front matter (shown as properties), KaTeX math (inline and block, highlighting and autocompletion), Mermaid, PlantUML, Markmap, Obsidian-style callouts, WikiLinks and embeds, WikiLink graph, tags, emoji, hint popups, TOC, inline HTML preview and edit, clickable iframes, image preview popup
- UI-083 Image handling: paste from clipboard (PowerShell `lib/pc.ps1`, AppleScript `lib/mac.applescript`, `lib/linux.sh` with xclip), drag and drop upload, saved to the `pasterImgPath` pattern, relative or workspace-rooted links, "Select Image" dialog; rename not supported (issue #308)
- UI-084 Link behaviour: Ctrl/Cmd+click or double-click opens link or file; errors "File not found: $1", "Wikilink target not found: $1", "Could not open file $1: $2"
- UI-085 Status bar item (right, priority 100): "Line $1 Count $2"
- UI-086 Shortcuts: Ctrl+B bold, I italic, S strike, K link, L bullets, O ordered, J task, ; quote, Shift+H rule, U code block, G inline code, Shift+B and Shift+E insert empty block before and after, M table, Z undo, Y redo, P hide editor (sv mode), ' fullscreen, Shift+U and Shift+D move block, Shift+X remove, Ctrl+Alt+1..6 headings, Ctrl+Enter new line, Shift+Enter hard break, Alt+Enter edit link or set code language, Ctrl+Shift+V paste as plain text (documented, README and shortcut.md)
- UI-087 Typewriter mode; caret focus restore; preventMacOptionKey
- UI-088 Settings sync across open editors, plus optional config file `~/.vscode-office-viewer.json` (keys globalSettings, aiPreferences, aiPrompts, aiModels)
- UI-089 Dirty marker shown as asterisk; Ctrl+S flushes pending sync then runs `workbench.action.files.save`
- UI-090 Markdown UI languages: en_US, zh_CN, zh_TW, ja_JP, ko_KR, ru_RU (6); other languages fall back to English
- UI-091 Works on vscode-vfs, vscode-remote, Live Share (vsls) and VS Code for the Web

### 4.4 PDF viewer (customised pdf.js, `resource/pdf/viewer.html`)

- UI-092 Toolbar: Toggle Sidebar, Find, Previous and Next Page, page number box, zoom out, zoom in, zoom select (Automatic Zoom, Actual Size, Page Fit, Page Width, Custom), Presentation Mode, Open File, Print, Download, Bookmark (current view link), Tools menu
- UI-093 Sidebar: Thumbnails, Document Outline, Attachments, Layers; resizable, width and open state remembered
- UI-094 Find bar: Highlight all, Match case, Whole words, results count
- UI-095 Secondary menu: Presentation Mode, Open File, Print, Download, Current View, Go to First and Last Page, Rotate Clockwise and Counterclockwise, Text Selection Tool, Hand Tool, Vertical, Horizontal and Wrapped Scrolling, No, Odd and Even Spreads, Document Properties
- UI-096 Document Properties: file name, size, title, author, subject, keywords, creation and modification dates, creator, producer, version, page count, page size, Fast Web View
- UI-097 Password prompt "Enter the password to open this PDF file:" with Cancel and Submit
- UI-098 Dark mode toggle (Ctrl/Cmd+L) and "theme adapt" toggle following VS Code colours; auto switch with high-contrast
- UI-099 Pro PDF Export dialog: choose pages, export as PNG or JPG images, or extract pages as a new PDF
- UI-100 Pro PDF Tools dialog: Merge PDFs, Split (range or each page), Reorder pages, Delete pages, Rotate pages, Watermark (presets CONFIDENTIAL, DRAFT, USER, Today's date, custom text, opacity, angle), Page numbers (Bottom center, Bottom right), watermark only, page numbers only or both (pdf-lib)
- UI-101 Context menu: first page, last page, rotate
- UI-102 Locale files from pdf.js (`resource/pdf/locale/locale.properties`); about 170 CJK cmap files and Foxit and Liberation standard fonts bundled

### 4.5 PowerPoint (pptx, pptm)

- UI-103 Thumbnail sidebar with slide numbers and lazy placeholders
- UI-104 Canvas stage with zoom and pan; status line "Slide n / total" plus zoom percentage when not 100
- UI-105 Keyboard: ArrowRight, ArrowDown, PageDown next slide; ArrowLeft, ArrowUp, PageUp previous
- UI-106 Light or dark toggle ("Switch to light mode" / "Switch to dark mode"); default view light (documented 4.0.3)
- UI-107 Error "Failed to load presentation"

### 4.6 EPUB

- UI-108 Reader with "Previous page" and "Next page", "Current location"
- UI-109 "Search book..." with "Search failed" error
- UI-110 Themes, Font (System, Arial, Lato, Georgia, Times New Roman, Arbutus Slab), Font Size, Line Spacing, Reset, Reset All
- UI-111 Errors "Failed to load EPUB", "Failed to render EPUB page"

### 4.7 Images (HEIC, TIFF, bitmap)

- UI-112 Gallery of all images in the same folder; editor tab title follows active image (4.2.3)
- UI-113 Zoom; wheel mode "Scroll wheel to zoom" or "Scroll wheel to switch images" (remembered); Browse
- UI-114 "Loading image..." and "Converting image..." states; HEIC converted to JPEG, TIFF through utif
- UI-115 Opt-in editor (priority option), so VS Code's built-in image preview is not replaced

### 4.8 SVG

- UI-116 CodeMirror editor (HTML syntax, inline CSS highlighting) beside rendered preview
- UI-117 Preview background: Transparent, White, Black; Background colour and Fill colour controls
- UI-118 Export PNG ("Failed to export PNG"), Copy ("Copied"), Format, Open, Save, Line wrap toggle, preview overlay customisation

### 4.9 Fonts

- UI-119 Glyph grid, "Search by glyph name", "Select a glyph to preview", fields Character, Unicode, Class, metadata Family, Font, Format, Name, Status, Style, Version, "Waiting for font file..."

### 4.10 Parquet

- UI-120 Schema panel, "Columns", "Rows" ("{count} rows"), "Created by", paged table with previous and next page, light or dark toggle, Save, "Parquet file saved", "Unsaved changes", read-only banner

### 4.11 PSD, ICNS, XMind

- UI-121 PSD: Layers list, Composite preview, "No preview available for this layer"
- UI-122 ICNS: Iconset list of sizes, "No icon sizes available"
- UI-123 XMind: "Sheets" tabs, zoom in and out, Save (with Chinese success message), "No content available", errors "Failed to load XMind file" and "Failed to save XMind file"

### 4.12 Archive viewer

- UI-124 "Archive folders" tree; file list columns Name, Modified, Size, Origin; "This folder is empty"
- UI-125 Toolbar: Add, Extract, Reload, Show In Explorer; size shown
- UI-126 Delete file with "Delete?" yes or no confirm (zip)
- UI-127 Password modal "Password Required" with show or hide, "Wrong password"; notification "This archive is password protected."
- UI-128 JAR Info panel: Target Java Version, Main-Class
- UI-129 Filename encoding switch (UTF-8 default for zip since 4.2.1)
- UI-130 Extract toast: "Start extracting...", "Extract success!" with Open and Show in Folder
- UI-131 Open an entry (extracted to a temp folder first)

### 4.13 HTML

- UI-132 Viewer renders local HTML with relative resource paths rewritten; live reload on file change
- UI-133 Preview command (Ctrl+Shift+V) and editor context menu "Preview HTML"; error "No HTML file to preview."

### 4.14 HTTP client (.http, .rest)

Ported from REST Client (README), found in `src/provider/http/**`.

- UI-134 CodeLens per request, hover for variables, completion (methods, headers, request variables), document symbols, go to definition and references for file and request variables, document links in bodies, diagnostics for undefined custom variables
- UI-135 Response view (beside or current column), preview options full, headers, body, exchange; copy and save response buttons (editor title and context menu)
- UI-136 Variables: environments (`$shared` plus named), file variables, request variables, system variables; cURL request parser; "Copy Request As cURL" command; code snippet generation
- UI-137 Snippets get, delete, post, put, graphql, soap, fv, rv, note

### 4.15 Git History workspace

Opened from SCM title and repository menus, editor title, editor context and explorer context.

- UI-138 Commit table columns Graph, Message, Date, Author, Hash; SVG commit graph with lanes; branch, tag, stash and remote labels
- UI-139 Toolbar: Repo selector, Branch selector, Author filter, "Enter to search commit", Find (Ctrl+F) with Match Case and regex, Refresh, Fetch from remote(s), Pull current branch, Push current branch, Repository settings, "Expand to single editor layout"
- UI-140 Commit detail popup: Details, Commit, Author, Date, Message, Files tree, "Show only changes to the current file", Escape to close
- UI-141 Context menu items: Checkout, Cherry Pick, Revert, Create Branch, Delete Branch, Rename Branch, Merge into current branch, Reset Branch, Add Tag, Checkout Branch, Push Branch, Copy Branch Name, Delete Remote Branch, Pull into current branch, Copy Tag Name, Push Tag, Delete Tag, Apply Stash, Pop Stash, Drop Stash, Create Branch from Stash, Stash uncommitted changes, Reset uncommitted changes (Mixed or Hard), Clean untracked files, Open Source Control View, Copy Commit Hash, Copy Commit Message, View Diff, Compare with Working Tree, Compare with Previous, View File at This Revision, Open File, Copy Relative and Absolute File Path
- UI-142 Dialogs: Merge options (create new commit, Squash, No Commit), Cherry pick options (Parent Hash, Record Origin, No Commit), Reset (Soft, Mixed, Hard with hard-reset confirmation), Push with Force Push, Remote add, edit, delete (name, URL)
- UI-143 Batch actions bar for multi-selected commits (Cherry Pick, Revert, copy hashes, Clear)
- UI-144 Quick Sync (commit uncommitted changes with a message, pull, push), double-click to quick push, optional SCM title button
- UI-145 Repository settings: Remote Configuration, Default Pull Behaviour (No Fast Forward or Squash), File History Split (Horizontal or Vertical), Show Quick Sync button
- UI-146 File history view per file
- UI-147 Messages: "No Git repositories found", "Open a workspace folder containing a Git repository.", "Unable to find Git. Install Git or set git.path...", "The file is not within a Git repository...", "Cannot quick sync in detached HEAD state.", "No remotes configured."
- UI-148 Multi-repo workspaces, repo discovery, file watcher; git binary run through spawn (`src/gitHistory/service/gitExecutor.ts`)

### 4.16 Misc UI

- UI-149 Pro panel: "Standard License" ($0) and "Lifetime License" ($28) cards, "Get Pro" link, "Activate License" modal with key field ("XXXXX-XXXXX-XXXXX-XXXXX" placeholder), "Pro Active" badge
- UI-150 Sponsor element (logo plus link to database-client.com) in free mode on several viewers
- UI-151 Web fallback screen "Preview not available on Web"
- UI-152 YAML outline with anchor go to definition; XML formatting
- UI-153 One Dark Modern colour themes and Material icon theme (see 2.7)
- UI-154 React viewer localisation: en, de, es, fr, ja, ko, pt-br, ru, zh-cn, zh-tw (10) in `src/react/i18n/messages`; extension-host strings in 10 `package.nls` files

### 4.17 Extension-host notifications and error messages (package.nls.json, documented)

"YES", "NO", "Open", "Show in Folder"; "Start extracting..."; "Extract success!"; "Wrong password"; "This archive is password protected."; the Git messages above; "No HTML file to preview."; "Starting export markdown to $1."; "Export markdown to $1 success!"; "Markmap exported successfully!"; "Not chromium found, export fail."; "There is not an image in the clipboard."; "Not support paste directory."; "You need to install xclip command first."; wikilink and link errors; "AI features require VS Code 1.90+ with a language model extension installed."; "No AI language model available. Please install a language model extension (e.g. GitHub Copilot)."; "AI Polish failed: $1"; "Custom AI: API URL is required."; "Custom AI Polish failed: $1"; "Select Image"; "Line $1 Count $2".

Total UI features recorded: 154 (UI-001 to UI-154).

---

## 5. Editing features

| Topic | Behaviour | Source / tag |
|---|---|---|
| Editable formats | xlsx, xlsm, xls, ods, csv, tsv (grid); docx (editor); md and markdown (WYSIWYG); svg (code); xmind; parquet; zip family (add, delete); http, yaml, xml and language files in the normal text editor. Read-only: pptx, pdf (Pro tools write new files), epub, fonts, images, psd, icns, class, 7z, rar, tar | provider code, found in code |
| Editor model | Binary viewers are `CustomReadonlyEditorProvider` (no VS Code dirty state, no VS Code undo). Markdown uses a custom text editor, so the document is a real TextDocument | `officeViewerProvider.ts`, `markdownEditorProvider.ts`, found in code |
| Save (Office files) | Webview sends bytes; extension writes with `workspace.fs.writeFile`; "Save done" toast; toolbar Save or Ctrl+S; Save As opens a save dialog | `src/provider/compress/commonHandler.ts`, found in code |
| Save (Markdown) | Edits debounced into TextDocument edits; Save runs `workbench.action.files.save`; so VS Code Auto Save and hot exit apply to Markdown only | `markdownEditorProvider.ts`, found in code |
| Undo and redo | Each editor has its own history stack; not integrated with VS Code undo for binary formats | found in code |
| Auto-save | None built in for binary formats | inferred |
| Backups | No backup files written by the extension | found in code (none located) |
| Conflicts | File watcher sends `fileChange`; viewer reloads. A time window suppresses reload loops after its own save. No merge or conflict dialog | `src/common/handler.ts`, `commonHandler.ts`, found in code |
| Read-only detection | `isUriReadOnly`: git: scheme or read-only file permission marks read-only; banner shown and Save As forced | `src/common/fileReadOnly.ts`, found in code |
| Lossy saves | xls, ods, csv warn "Formatting cannot be preserved" and offer xlsx; CSV export keeps the first sheet only | found in code |
| Large files | No explicit size limit in the source. Mitigations: Markdown large-file performance work, lazy code block loading, pixel-based grid scrolling. Complaints: #239 large CSV/XLS hangs window, #589 slow Markdown render | grep plus issues, found in code |
| Data transfer | Some formats pass bytes to the webview as a JSON number array (memory heavy); 4.0.9 changelog says local file loading now streams through the webview URI | found in code |
| Password-protected files | PDF: pdf.js prompt. Archives: password modal for zip, rar, 7z. Encrypted docx or xlsx: no handling found | found in code |
| Cached state | Webview localStorage: light or dark mode, sidebar width, grid view state, Markdown settings; also a one-time wipe of the whole VS Code `WebStorage` folder (section 9) | found in code |

---

## 6. Security and privacy

### 6.1 Telemetry

| Aspect | Finding | Source / tag |
|---|---|---|
| Library | `@vscode/extension-telemetry` ^1.5.2 to Azure Application Insights | package.json, `src/service/telemetryService.ts`, found in code |
| Endpoint | `https://eastus-8.in.applicationinsights.azure.com/` (ingestion) and `https://eastus.livediagnostics.monitor.azure.com/`; instrumentation key is hard-coded in source | `telemetryService.ts`, found in code |
| Respects VS Code setting | YES: needs `env.isTelemetryEnabled` and extension setting `vscode-office.enableTelemetry` (default true) | `telemetryService.ts` `enabled()`, found in code |
| Declared events (`telemetry.json`) | one event `view.open` with viewType, fileType, app_name, language; classified SystemMetaData, FeatureInsight, endpoint Azure | `telemetry.json`, documented |
| Events actually sent | `view.open` (viewType, fileType, theme, app_name, language, plus editorTheme and codeTheme for markdown); `markdown.ai.addModel` {source}; `markdown.ai.addPrompt` {source}; `markdown.ai.polish` (property object); `markdown.block.move` {block, from, to}; `markdown.block.insertAfter`; `markdown.html.save` {type, isEmpty}; `markdown.wikilink.open`. viewType values include markdown, excel, word, ppt, pdf, html, class, zip, previewHtml, gitHistory, image and the other route names | `src/**`, `vditor/src/**`, `resource/markdown/index.js`, found in code |
| Common properties on every event | theme (the `workbench.colorTheme` value), app_name (for example Visual Studio Code or Cursor), language (VS Code UI language) | `getCommonProperties()`, found in code |
| Discrepancy | README and `telemetry.json` list only `view.open` and four properties. The code also sends `theme`, editorTheme, codeTheme and the extra `markdown.*` events. No file names or paths were found in any payload, matching the README claim | README versus code |
| Rate limit | One `view.open` per file type per 180 minutes | `VIEW_OPEN_INTERVAL_MS`, found in code |
| Opt-out | `vscode-office.enableTelemetry` or VS Code telemetry off | documented |
| Introduced | 4.0.4 (2026-06-19) | changelog, documented |

### 6.2 Network calls

| Destination | When | Data sent | Tag |
|---|---|---|---|
| eastus-8.in.applicationinsights.azure.com | telemetry | see 6.1 | found in code |
| https://api.office-viewer.app/office/license/activate (POST) | Activate License | licence key (JSON body) | found in code (`out/extension.js`) |
| https://api.office-viewer.app/office/license/latest?licenseKey=... (GET) | refresh when a key is stored | licence key in the query string; failure silently ignored | found in code |
| http://www.plantuml.com/plantuml/svg/~1<encoded> | rendering a PlantUML block in the Markdown editor | the diagram source, encoded | found in code (`vditor/src/ts/markdown/plantumlRender.ts`, `resource/markdown/dist/index.min.js`). Plain HTTP, not HTTPS; diagram text leaves the machine |
| https://cdn.jsdelivr.net/npm/mermaid/dist/mermaid.min.js and katex CSS and fonts at cdn.jsdelivr.net/npm/katex@0.16.2 | exported HTML or PDF (`src/service/markdown/markdown-pdf.js`) | none sent; exported output pulls an unpinned mermaid from a CDN | found in code |
| https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/... | Read Aloud (msedge-tts) | text chunks being read, voice name | found in code; unofficial Microsoft Edge TTS endpoint |
| User-configured AI endpoints (OpenAI-compatible, Anthropic, Gemini, Ollama; example text `https://api.openai.com/v1/chat/completions`) | AI Polish with Custom engine | selected Markdown and prompts; API key in headers (`Authorization`, `x-api-key`, `x-goog-api-key`) or `?key=` for Gemini URLs | `src/service/ai/customAIClient.ts`, found in code |
| GitHub Copilot through `vscode.lm` | AI Polish with the Copilot engine | selected text, through VS Code | found in code |
| unpkg.com/vditor logo, database-client.com, office-viewer.app/pricing, marketplace URL | links or images only | none | found in code |
| `fetch()` of local webview URIs in image, font, docx loaders | local only | none off the machine | found in code |
| axios GET `{devServerUrl}/index.html` | development mode only (127.0.0.1:5739) | none | found in code |
| HTTP client (.http) | user-triggered | whatever the user's request holds | feature |
| Update checks | none beyond the marketplace | | not found |

API keys for custom AI models are held in webview localStorage and, when the user creates it, a plain JSON file `~/.vscode-office-viewer.json` (inferred from `ViewerSettingsService` and `globalLocalStorageSettings.ts`; not encrypted).

### 6.3 Webviews, permissions, trust

| Topic | Finding | Tag |
|---|---|---|
| Content Security Policy | NONE. No `Content-Security-Policy` in `out/webview/index.html`, `resource/pdf/viewer.html`, `resource/markdown/index.html`, `out/template/template.html` or `out/extension.js` | found in code |
| enableScripts | true for every viewer | found in code |
| localResourceRoots | Markdown editor adds `vscode.Uri.file("/")` (the whole filesystem root), workspace folders, parent folder and extra folders; other viewers use extension folders plus the file's folder | `markdownEditorProvider.ts` lines 130 to 140, found in code |
| HTML viewer | Renders arbitrary workspace HTML, including scripts, in a scripts-enabled webview with relative paths rewritten; no extra sandbox | `officeViewerProvider.ts`, `Util.buildPath`, found in code |
| Workspace Trust | Not declared, so VS Code treats it as not supporting untrusted workspaces (disabled in Restricted Mode) | package.json, found in code |
| Virtual workspaces | Not declared; yet code paths for vscode-vfs, vscode-remote, vsls, and a web build exist | found in code |
| External links | Opened with `vscode.env.openExternal` | found in code |
| Process execution | `git` (Git History, git: scheme reads), `java` (class decompile via execFile), system Chromium through puppeteer-core (PDF export), xclip, PowerShell, osascript (clipboard images) | found in code |
| Archive safety | Zip Slip fix in 4.1.5 (documented); passwords held in memory per viewer | changelog, code review |
| Macros and scripts in Office files | No macro execution (xlsm read as data, pptm as slides) | inferred |
| Encrypted Office files | Not supported | found in code |
| Licence key storage | VS Code `globalState` keys `office.pro.licenseKey` and `office.pro.licenseStatus` (not SecretStorage) | found in code |
| File size limits | None enforced in source | found in code |

---

## 7. Dependencies

From package.json (caret ranges). The package ships no `node_modules` or licence manifest, so licences cannot be read from it; licence notes below are "inferred" from general knowledge and must be verified before any reuse.

| Package | Version | Used for |
|---|---|---|
| @cweijan/exceljs | ^5.0.3 | Read and write xlsx, xlsm, xls, ods (author's fork of ExcelJS; MIT inferred) |
| xlsx (SheetJS) | ^0.18.5 | Spreadsheet parsing (Apache-2.0 inferred) |
| x-spreadsheet (vendored fork in `src/react/view/excel/x-spreadsheet`) | n/a | Canvas grid UI engine (MIT inferred) |
| uDSV (vendored in `csvParser.ts`) | n/a | CSV parsing |
| @eigenpal/docx-editor-react | ^1.9.0 | Word editor (licence unverified) |
| pptxviewjs | ^1.1.9 | PPTX rendering |
| pdf.js (vendored, v3.1 per changelog) | 3.1 | PDF viewer (Apache-2.0 inferred) |
| pdf-lib | ^1.11.2 | PDF merge, split, watermark (Pro tools) |
| epubjs | ^0.3.93 | EPUB |
| opentype.js | 1.3.4 | Fonts |
| ag-psd | ^30.1.1 | PSD |
| mind-elixir, @mind-elixir/import-xmind | ^5.12.2, ^1.0.8 | XMind view and edit |
| hyparquet, hyparquet-writer | ^1.26.1, ^0.15.7 | Parquet read and write |
| heic2any | ^0.0.4 | HEIC to JPEG |
| utif | ^3.1.0 | TIFF |
| react, react-dom | ^19.2.7 | Webview UI |
| antd, @ant-design/icons | ^5.15.4, ^5.3.5 | UI components |
| react-image-gallery | ^1.3.0 | Image gallery |
| chart.js | ^4.5.1 | Declared; use not located |
| codemirror 6 family (@codemirror/*, @lezer/highlight, codemirror-lang-latex, codemirror-lang-mermaid) | various | SVG editor and Markdown code blocks |
| Vditor (vendored fork under `vditor/`; Lute engine `lute.min.js`; KaTeX; plantuml-encoder) | n/a | Markdown editor |
| prosemirror-* (commands, dropcursor, history, keymap, model, state, tables, transform, view) | ^1.x | Editing infrastructure (declared; exact use not traced) |
| markdown-it and plugins (anchor, checkbox, front-matter, mark, obsidian-callouts, plantuml, toc-done-right) | ^14.1.0 etc. | Markdown to HTML for export |
| mermaid | ^11.15.0 | Diagrams (loaded dynamically) |
| katex | ^0.16.2 | Math |
| highlight.js | ^11.10.0 | Code highlighting in export |
| puppeteer-core, chrome-finder | ^25.1.0, ^1.0.7 | PDF export through system Chromium (Chromium not bundled) |
| vscode-html-to-docx | ^1.1.3 | DOCX export |
| node-html-parser | ^7.0.1 | HTML processing (replaced cheerio) |
| yaml | ^2.9.0 | YAML outline |
| msedge-tts | ^2.1.1 | Read Aloud |
| 7z-wasm, @zip.js/zip.js, jszip, tar | ^1.2.0, ^2.8.26, ^3.10.1, ^7.5.16 | Archives; `out/unrar.wasm` (about 207 KB) and `out/7zz.wasm` (about 1.65 MB) shipped |
| axios | ^1.18.1 | Dev-server fetch and helpers |
| file-type, iconv-lite, buffer, mustache, date-format, diff-match-patch, save-svg-as-png | various | Utilities |
| @vscode/extension-telemetry | ^1.5.2 | Telemetry |
| @vscode/codicons | ^0.0.45 | Icons |
| Vendored assets | n/a | `resource/java-decompiler.jar` (Fernflower), Material icon subset, Foxit and Liberation fonts, pdf.js cmaps, REST Client port |

README credits: pdf.js, docxjs (older docx path), pptxviewjs, SheetJS, x-spreadsheet, epub.js, REST Client, Material Icon Theme.

---

## 8. Known limitations and missing features

### 8.1 README caveats and observed limits

- PDF export requires an installed Chromium (`vscode-office.chromiumPath`); otherwise "Not chromium found, export fail." (documented)
- Desktop-only features (HTTP client, Git History, clipboard image paste, Java decompile, archive viewer) are unavailable on VS Code for the Web (found in code)
- Excel: xls, ods, csv lose styles, merges and formulas when saved in original format (found in code)
- PPTX, EPUB, PDF, fonts, PSD, ICNS, images, class are read-only; 7z, rar, tar are extract-only (found in code)
- Pro gated (Pro panel list): remove Sponsor element, beautiful PDF and HTML export, PDF tools (merge, split, watermark, export images), adjust image width and height, custom font colour and background colour; also keyboard shortcut configuration (found in code)
- No Workspace Trust or virtual workspace declaration (found in code)
- `pdfMarginTop` setting is hidden from the Settings UI (found in code)

### 8.2 Open issues grouped by theme

The GitHub REST API returned a rate-limit error for this IP, so titles were scraped from the public issues pages (3 pages; page 4 onward was empty). 63 open issues were parsed. Dates and comment counts were not captured.

| Theme | Issues |
|---|---|
| PDF and DOCX export | #648 cannot export PDF; #603 only blank PDFs and DOCs; #503 WSL2 export error; #497 table across pages incomplete; #341 change paper size; #260 page break per heading; #594 custom global export directory; #234 HTML export outline sidebar |
| Markdown editing correctness | #646 nested lists (enter becomes heading, backspace leftovers, three-level limit); #601 trailing blank lines removed after tab switch; #596 files silently rewritten (dirty on open, separators, bold and underscores changed); #226 `<kbd>` turned into code; #157 table in list loses blank line; #295 images disappear after Enter; #204 wrong redo shortcut; #221 copy and paste not working; #123 shortcut for plain paragraph |
| Markdown formatting options | #606 underscore for italic; #578 list indentation; #384 format alignment options; #282 treat single line break as soft break; #346 Prettier on save; #364 centre text; #163 scroll for math preview |
| Links and images | #627 internal link "cannot find file"; #405 placeholder instead of image; #394 image upload broken if top-level git folder; #309 paste images on WSL; #262 paste fails in VS Code Insiders; #256 download remote images; #246 customise image path; #308 rename image; #196, #47, #39 image hosting support |
| Markdown UI and performance | #647 SVG inside Markdown; #643 line numbers; #636 custom background and colour-blind themes; #589 slow render; #580 option to disable Ctrl/Cmd+wheel zoom; #575 tables not fitting page width; #571 code block lines squashed; #544 auto refresh; #486 RTL; #500 WaveDrom; #383 include another file; #276 custom render theme; #451 AI integration; #298 Copilot or problems inline; #237 date variable |
| Word | #597 table of contents text lost; #529 TOC not shown; #311 TIFF image not previewed |
| Excel and CSV | #576 "Cannot read properties of undefined (reading 'sheets')"; #239 large CSV/XLS hangs window; #227 file-jump hyperlink; #57 select all rows and columns |
| Format requests | #642 .mht and .mhtml; #591 custom archive suffix |
| Shortcuts | #644 Ctrl+Tab inserts a tab; #323 editor switch shortcut fails; #218 Cmd+H conflicts with macOS Hide |
| Other | #415 error saving to S3 with AWS Toolkit |

### 8.3 The 25 most recent or most impactful complaints

1. #648 PDF export fails (2026-11-06)
2. #647 SVG inside the Markdown editor
3. #646 nested list editing breaks
4. #644 Ctrl+Tab inserts a tab
5. #643 line numbers
6. #642 .mht and .mhtml
7. #636 custom background and colour-blind themes
8. #627 internal link not found
9. #606 italic with underscore
10. #603 blank PDF and DOCX output
11. #601 trailing blank lines deleted
12. #597 Word TOC text missing
13. #596 Markdown silently rewritten and dirty on open
14. #594 global export directory
15. #591 custom archive suffix
16. #589 slow Markdown render
17. #580 disable wheel zoom
18. #578 list indentation option
19. #576 Excel "reading sheets" crash
20. #575 tables not responsive
21. #571 code block lines squashed
22. #544 auto refresh
23. #529 Word TOC missing
24. #500 WaveDrom
25. #239 large CSV/XLS freeze

### 8.4 Not supported (from selectors and code)

No password handling for Office files; no legacy .doc, .ppt, .xlsb; no Excel chart rendering found (chart.js is declared, no chart viewer located); formula recalculation limited (inferred); no collaborative editing; no cloud sync.

---

## 9. Anything unusual or unique

- One extension covers what normally takes eight to ten: office viewers, Markdown WYSIWYG, archive explorer, font viewer, PSD, ICNS, XMind and Parquet viewers, REST client, YAML and XML helpers, Git history graph, Java class decompiler, icon theme.
- The free core is MIT in a public repo, but Pro code (licence check, Pro gates, PDF tools) ships only as minified bundles; the public repo trails the published build (4.2.2 versus 4.2.3).
- Licence verification phones home to `api.office-viewer.app` with the key in a GET query string; errors are swallowed.
- Telemetry sends more than README and `telemetry.json` declare (theme name, editor and code theme, `markdown.*` events), though both opt-outs are honoured.
- PlantUML diagrams are rendered by sending source over plain HTTP to www.plantuml.com.
- Read Aloud uses Microsoft Edge online voices through an unofficial endpoint.
- No CSP anywhere, and Markdown webviews can read the whole filesystem root through `localResourceRoots`.
- On first activation after the migration, `src/service/autoClearCacheStorage.ts` recursively and forcibly deletes the whole `WebStorage` folder of the VS Code user data directory (also Cursor, Insiders, VSCodium). This clears webview localStorage and similar state, including that of other extensions (impact inferred).
- AI Polish accepts a user API key for OpenAI, Anthropic, Gemini or Ollama, or uses Copilot through `vscode.lm`; "Add to Codex / Claude Code / GitHub Copilot Chat" sends selected Markdown to those agents.
- `~/.vscode-office-viewer.json` in the home directory can hold prompts, models and API keys unencrypted.
- The Markdown front end is a heavily modified Vditor fork with block drag handles, IR mode, WikiLink graph and Markmap.
- PDF viewer is pdf.js 3.1 (old), with Pro tools built on pdf-lib.
- Excel is a fork of x-spreadsheet (upstream unmaintained) with images, validation, pivot, protection and print.
- Release history: nothing between April 2025 and June 2026, then 40 plus releases in four months, with 4.0 reimplementing the viewers in React and Vite.
- Ships SQLite and DuckDB file icons without any viewer.
- `onStartupFinished` activation loads the extension in every window even when no supported file is open.

### 9.1 Items that could not be determined

- Real Marketplace install count and rating (only the Open VSX count 2,383,363 was obtained).
- Licences of bundled npm packages (no licence files in the .vsix; listed as inferred).
- The complete Pro gating matrix (minified code; the Pro panel list and visible locks were recorded).
- Full toolbar and menu contents of the third-party DOCX editor (not in the repo).
- Issue dates, comment counts and reactions (API rate-limited; titles only).
- Actual unsaved-edit prompts on custom readonly editors (needs a live test).
- Exact names of HTTP client system variables (provider file exists; names not extracted).
- Whether chart.js and prosemirror-* are used by any shipped feature.
