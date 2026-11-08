# SyncfusionInc.Document-Viewer-VSCode-Extensions (Document Viewer, by Syncfusion) - feature inventory

Sources: the full marketplace vsix v4.0.5 (279 MB, downloaded from the gallery CDN and unzipped, read only, nothing executed), the manifest, README ("Details"), changelog and licence assets of the listing, the FAQ pages at https://www.syncfusion.com/free-tools/document-viewer-extension/ and https://help.syncfusion.com/extension/document-viewer-extension/visual-studio-code/ (faq, overview, configuration-options), and the readable parts of the code: dist/extension.js (377 KB, webpack, strings searched), out/*.js (small, unminified webview scripts), and strings of the bundled .NET helper. Tags: [D] documented, [C] found in code, [I] inferred. Open VSX has no entry for this extension (API returned "Extension not found").

## 1. Identity

| Item | Value | Source |
|---|---|---|
| Id | SyncfusionInc.Document-Viewer-VSCode-Extensions | package.json |
| Display name | Document Viewer (commands prefixed "Syncfusion®:", status bar text "Document Viewer") | package.json, code |
| Publisher | SyncfusionInc | package.json |
| Version | 4.0.5 | package.json |
| Description | "View PDF, Word, Excel, and Markdown files directly in VS Code without external applications." | package.json |
| Vsix size | 279,035,222 bytes (279 MB). Almost all of it is three self-contained .NET 8 runtimes (DocumentViewer/win-x64, osx-x64, linux-x64, about 560 MB unzipped) plus 64 MB of Syncfusion scripts and a 4 MB PDFium WASM | CDN header, du [C] |
| File count | 1,081 files (348 win-x64, 346 osx-x64, 344 linux-x64, plus about 43 others) | unzip [C] |
| Min VS Code | ^1.73.0 | package.json |
| Activation events | onCustomEditor for csv, word and excel viewers; onLanguage csv, excel, word; onCommand DocumentViewer.showModeQuickPick; onStartupFinished; onConfigurationChanged documentViewer | package.json |
| Browser / web extension | Manifest has `browser: ./dist/extension.js` and ExtensionKind "workspace,web", but the Word, Excel and CSV paths execute a bundled native .NET program, which cannot run in a browser, so those would fail on vscode.dev [C][I]. Only PDF and Markdown could work there [I] |
| Workspace trust | `untrustedWorkspaces.supported: true`, `virtualWorkspaces: true` (declared even though it runs a bundled executable) [C] |
| Licence | Proprietary "Syncfusion®" freeware: free for personal or commercial use; no modification, redistribution, reverse engineering or derivative works; separate licence needed for Syncfusion UI controls; no privacy or security warranty; North Carolina law | License.txt |
| Category | Visualization | package.json |
| Repo | Listed as https://github.com/syncfusion/ej2-javascript-ui-controls (the general controls repo, not extension specific). The extension source is not public | manifest |
| Support | https://www.syncfusion.com/support/directtrac/incidents | manifest |
| Last update | 2026-07-13 | marketplace API |
| Marketplace stats | 71,031 installs, rating 4.33 from 18 ratings, 1,748 download counter | marketplace API |
| Changelog (all, last 12 months first) | 4.0.5 (2026-07-13): PDF failed to render because a required PDF script did not load, fixed. 4.0.4 (2026-04-09): new settings to choose which file types open in Document Viewer (Word, Excel, PDF, Markdown, CSV/TSV); Markdown table borders fixed. 4.0.3 (2026-01-02): full localisation in 32 languages (interface, menus, tooltips). 4.0.2 (2025-11-24): horizontal scroll with Shift plus mouse wheel in spreadsheets; Chinese characters in spreadsheets fixed with UTF-8. 4.0.1 (2025-08-19): tags and category. 4.0.0 (2025-08-05): Markdown viewing and editing, .xltx and .xlt. 3.0.0 (2025-07-21): PDF viewing, .xls, large file load performance, Word menu alignment. 2.0.0 (2025-07-08): Word formats docx, dotx, dot, doc, rtf, view and edit, read-only mode. 1.0.0 (2024-12-24): xlsx, csv, tsv view and edit, read-only mode, sort and filter | changelog |

## 2. package.json contributes

Contributes keys: commands, customEditors, languages, configuration. No menus, keybindings or views.

### Commands

| Command id | Title | Keybinding | when | Notes |
|---|---|---|---|---|
| DocumentViewer.showModeQuickPick | Syncfusion®: Show Document Viewer | none | none (always in the Command Palette) | Also bound to the status bar item "Document Viewer" (right side, priority 100). Opens a Quick Pick of options for the active viewer [C] |
| excel.view | (registered in code, not contributed, no title) | none | none | Opens an untitled `new-N.xlsx` in the Excel editor; needs an open workspace, otherwise "Creating new Excel files currently requires opening a workspace" [C] |
| word.view | (code only) | none | none | Opens an untitled `new-N.docx`; same workspace message [C] |
| rte.view | (code only) | none | none | Opens an untitled `new-N.rte` in the Markdown editor [C] |

Only 1 command is contributed; 3 more are registered in code but not listed in the Command Palette. The Quick Pick items depend on the active viewer [C]: Enable or Disable Read Only (csv, xlsx, docx, md), Enable or Disable Filtering ("on the first row of the worksheet"; csv and xlsx), and Localization ("Select Document Viewer UI language"); PDF only has localisation. Messages: "No supported Document Viewer is active.", "No configuration options available for this file type." Quick Pick strings are localised.

### Custom editors (5, all priority default)

| viewType | displayName | Selectors (filenamePattern) |
|---|---|---|
| syncfusion-csv-viewer | CSV editor | *.csv, *.tsv |
| syncfusion-excel-viewer | Excel editor | *.xlsx, *.xls, *.xltx, *.xlt |
| syncfusion-word-viewer | Word editor | *.docx, *.doc, *.dot, *.dotx, *.rtf |
| syncfusion-pdf-viewer | Pdf viewer | *.pdf |
| syncfusion-rich-text-editor | Markdown Editor | *.md |

### Languages
`csv` (extension .csv, alias CSV) and `excel` (extension .xlsx, alias Excel) are contributed as language ids, used for activation.

### Configuration (8 settings, title "Document Viewer"; descriptions come from package.nls files, 16 translations shipped)

| Key | Type | Default | Enum | Description |
|---|---|---|---|---|
| documentViewer.readOnly | boolean | true | none | Prevent accidental edits (read-only mode) |
| documentViewer.filtering | boolean | false | none | Enable sorting and filtering on the first row of spreadsheets |
| documentViewer.localization.locale | string | auto | auto, ar, bg, zh-cn, zh-tw, hr, cs, da, nl, en, fa, fi, fr, de, he, hu, is, id, it, ja, ko, ms, ne-np, nb, pl, pt-br, ro, ru, sk, es, sv, th, tr, vi (34 values) | UI language; auto follows VS Code |
| documentViewer.enableMd | boolean | true | none | Open .md files in Document Viewer instead of the default editor |
| documentViewer.enableCsv | boolean | true | none | Same for CSV and TSV |
| documentViewer.enableExcel | boolean | true | none | Same for Excel types |
| documentViewer.enableWord | boolean | true | none | Same for Word types |
| documentViewer.enablePdf | boolean | true | none | Same for PDF |

Undeclared settings read in code: `boldsheet.showRibbon` (a leftover setting, not in the manifest), and the extension writes to `workbench.editorAssociations` and a global state key `documentViewer.reopenUris` to implement the enable* switches [C].

## 3. File types

| Type | Mode | What is shown |
|---|---|---|
| .xlsx .xls .xltx .xlt | Editable (read-only on by default) | Syncfusion Spreadsheet component with sheets, cell values, formatting; converted by the bundled .NET helper into Syncfusion's JSON [D][C] |
| .csv | Editable | Same spreadsheet component; sort and filter | [D] |
| .tsv | Editable | Tabs are replaced by commas before loading (`replace(/\t/g, ",")`), so fields that already contain commas could split into extra columns [C] |
| .docx .doc .dot .dotx .rtf | Editable (read-only on by default) | Syncfusion Document Editor (SFDT). Opening, conversion and saving of .doc and .rtf go through the .NET helper [D][C]. The Document Editor reports "does not support this file format" for unknown inputs [C] |
| .pdf | View only | Syncfusion PDF Viewer with PDFium WASM [D][C] |
| .md | Editable (rich text editor on a Markdown formatter) | Rendered Markdown with toolbar; images copied next to the document [D][C] |
| New untitled files via word.view, excel.view, rte.view | Editable | [C] |

## 4. UI features

Common [D][C]:
1. Status bar item "Document Viewer" (right, priority 100) opening the settings Quick Pick; the same options in Settings.
2. Read-only mode on by default; toggle from status bar Quick Pick or setting; Word, Excel, Markdown and CSV obey it (PDF has no editing).
3. UI localisation in English plus 32 other languages (Arabic, Bulgarian, Chinese simplified and traditional, Croatian, Czech, Danish, Dutch, Farsi, Finnish, French, German, Hebrew, Hungarian, Icelandic, Indonesian, Italian, Japanese, Korean, Malay, Nepali, Norwegian Bokmal, Polish, Portuguese Brazil, Romanian, Russian, Slovak, Spanish, Swedish, Thai, Turkish, Vietnamese). The locale JSON also has ar-AE and pt entries. Switching reloads the component.
4. Theme: webview picks fabric light, fabric dark or high-contrast Syncfusion CSS to follow VS Code (three style sheets plus material.css shipped) [C].
5. Native VS Code find widget enabled for Word, Excel, PDF and Markdown editors (`enableFindWidget`); retainContextWhenHidden on.
6. Loading spinner while the helper converts files.
7. Error notifications, for example "An error occurred while opening the selected Excel file in the Syncfusion® Spreadsheet component.", "An error occurred while opening the selected CSV file ...", "... Word file in the Syncfusion Document-Editor component", "Error opening PDF file in Syncfusion PDF Viewer.", "Error initializing Syncfusion PDF Viewer component.", "File is not a PDF.", "Executable not found at: ...", "Executable error: ...", "Failed to set executable permissions: ...", "An error occurred while attempting to save the Excel file." [C]
8. Errors also logged to `~/.syncfusion/excel-viewer.log` in the user's home folder. [C]

Spreadsheet (Excel and CSV/TSV) [D][C]:
9. Spreadsheet component with ribbon hidden (`showRibbon: false`), formula bar hidden (`showFormulaBar: false`), File menu hidden, the add-sheet button and sheet list dropdown hidden by CSS, insert and delete disabled (`allowInsert false`, `allowDelete false`), notes disabled, hyperlinks disabled, clipboard enabled, open dialog cancelled (the file dialog is blocked), save allowed.
10. Sorting and filtering via filter icons in header cells (first row), also from the right-click menu on a cell or header ("Filter by selected cell's value" style options); enabled only when the Filtering setting is on (CSV applies the filter on creation). A "Sorting and Filtering" Quick Pick item toggles it.
11. Multiple worksheets with sheet tabs.
12. Horizontal scroll with Shift plus mouse wheel (4.0.2).
13. Editing: in-cell editing when read-only is off; each cell edit notifies the host (dirty state); Ctrl+S or File Save triggers a save through the helper (Excel JSON to xlsx) [C].
14. Everything else (undo and redo, number formats, find and replace, freeze panes, cell formatting, copy and paste, formulas and charts) is whatever the Syncfusion Spreadsheet component offers; none of it is documented in the listing, and FAQ says advanced editing such as formulas and formatting is out of scope [D][I].
15. Context menu is trimmed (some items removed in `contextMenuBeforeOpen`).

Word [D][C]:
16. Syncfusion Document Editor with toolbar off (`enableToolbar false`), options pane off, properties pane off, context menu off. Opens read-only by default; editing mode available by turning off read-only.
17. Ctrl or Cmd+S saves (intercepted, sent to the host, which writes the file as docx via `saveAsBlob('Docx')`).
18. Basic text edits only (FAQ: "minimal editing"; advanced formatting needs Word).
19. Locale switch re-serialises and re-opens the document.

PDF [D][C]:
20. Syncfusion PDF Viewer toolbar with five items: page navigation, magnification (zoom), pan tool, selection tool and search, with tooltips. Text selection and text search enabled; annotations, form designer, bookmarks and page organiser are turned off; `initialRenderPages` 100; text extraction option "None". PDFium (pdfium.js plus 4 MB pdfium.wasm) is loaded locally. Not editable.

Markdown [D][C]:
21. Rich text editor on a Markdown formatter. Toolbar items: Bold, Italic, Formats (headings), Blockquote, Unordered List, Create Link, Inline Code, Image, Undo, Redo, and a custom button "Open VS Code Text Editor" (opens the raw .md in the normal editor). Read-only mode disables the toolbar. Markdown table borders or alternating row backgrounds (4.0.4). Image insert: the file picked is copied next to the document and the URL rewritten; FAQ limitation: adding an image from a file path is not supported, only a valid image URL. Relative images in the file are resolved and copied for display (a warning "Image not found: path" is shown if missing). File watcher re-reads the file when it changes on disk.

Not present [I]: print, export to other formats, outline or navigation pane, thumbnails, comments, track changes, zoom for Word, slide support (no PowerPoint), no ODT/ODS/ODP.

## 5. Editing and save behaviour
- Excel, CSV, TSV: edit and save in place when read-only is off. Saving goes through the helper executable with a temp JSON file written in the extension folder (`Excel.json` or `config.json`, chmod 666 on Mac and Linux), deleted after use [C]. Saving .tsv or csv writes back via the same route.
- Word: save through the editor's `saveAsBlob('Docx')`; .doc, .dot and .rtf are accepted for opening, and saving as the original type is [I] unknown.
- Markdown: edit and save with Ctrl+S.
- PDF: view only.
- No stated size limit. FAQ: "Very large documents may have performance considerations". The helper output is read with maxBuffer 1 GiB. Changelog 3.0.0 improved large file loading. [D][C]
- New files: the commands excel.view, word.view, rte.view create untitled documents, but they are hidden from the palette.

## 6. Security and privacy

| Topic | Finding |
|---|---|
| Telemetry | None found in the extension code (no telemetry reporter, no analytics endpoint) [C]. Syncfusion's ej2.min.js includes a licence-validation banner that links to syncfusion.com (account claim, documentation) and a registerLicense call; no outbound request was found in the extension host code [C] |
| Network calls | None found in dist/extension.js (no fetch, XHR or WebSocket). Webview scripts only fetch local resources (locale JSON, PDFium files). The commented-out `openUrl: https://services.syncfusion.com/js/production/api/spreadsheet/open` in out/excel.js and csv.js shows the demo code once used Syncfusion's public service and was replaced by the local helper [C]. FAQ states files are processed entirely on the client with no upload [D] |
| Contradiction with FAQ | The FAQ says rendering is "pure JavaScript ... no server-side processing", but Word, Excel and CSV loading actually runs a bundled native .NET 8 program on the user's machine (see below). It is local, not remote, but it is server-side style conversion code [C] |
| Native code execution | For Word, Excel, CSV and TSV the extension executes the bundled `DocumentViewer` (.exe on Windows) program with `child_process.exec` using a quoted command string: `"<exe>" "<file path>"`. On macOS and Linux it first runs chmod 755 on the executable. A quoted shell string with the user's file path is a command-injection risk if the path contains quote characters (path comes from the user's own file system) [C][I]. It also writes temp JSON files next to the extension's compiled script with mode 666 [C]. The helper is a .NET 8 console app using Syncfusion DocIO and XlsIO (Syncfusion.Licensing.dll present) and has no network strings in the app DLL [C] |
| Platforms | win-x64, osx-x64, linux-x64 only; no arm64 builds; other platforms show "Unsupported platform: X" [C][I] |
| CSP | No Content-Security-Policy meta tag in the generated webview HTML; scripts use nonces. The Markdown editor webview sets `enableCommandUris: true`, which lets webview content trigger VS Code commands [C] |
| Local resource roots | The extension's `out` and PDF library folders (PDF); others set scripts enabled with defaults [C] |
| Workspace trust | Declared supported in untrusted workspaces [D] |
| Password-protected files | Not handled by any UI; Word and Excel loading would fail with the generic error messages [I] |
| Macros | Not executed; macro file types are not selected anyway (.docm, .xlsm are not in the selectors) [C] |
| Files written | ~/.syncfusion/excel-viewer.log, temp JSON files in the extension folder, copies of Markdown images next to the edited file [C] |
| Licence stance | Syncfusion makes no privacy or security warranty and says statements about local processing are informational [D] |

## 7. Dependencies

| Library | Version | Use |
|---|---|---|
| Syncfusion EJ2 JavaScript controls (ej2.min.js, 44 MB of scripts including the PDF viewer library) | not stated | Spreadsheet, Document Editor, PDF Viewer, Rich Text Editor (commercial, Syncfusion licence) |
| PDFium (pdfium.js, pdfium.wasm) | not stated | PDF rendering |
| Syncfusion .NET components inside the helper: DocIO, XlsIO, XlsIORenderer, Pdf, Compression, OfficeChart, MetafileRenderer, EJ2.DocumentEditor, EJ2.Spreadsheet, SkiaSharp helpers, Licensing | .NET 8.0.28 self-contained runtime | Convert Word and Excel files to and from the editors' formats |
| marked | ^16.1.1 | Markdown to HTML |
| turndown | ^7.2.0 | HTML to Markdown on save |
| vscode-uri | ^3.0.7 | URI handling |
| path-browserify | ^1.0.1 | Web build path helper |

## 8. Known limitations and open issues

From the FAQ [D]: Markdown editing: adding images needs a valid image URL, file paths not supported; advanced editing limited compared with native Office apps; very large documents may have performance considerations; complex Word or Excel formatting may not render perfectly; no real-time collaboration. Sorting and filtering only for spreadsheet types. Editing supported for all types except PDF. For advanced formulas, formatting and charts Syncfusion recommends its Spreadsheet component.

From code [C][I]: TSV to CSV by character replacement; no Apple Silicon or Linux arm64 native helper; no Open VSX listing; no public repo or issue tracker for the extension (bug reports go through Syncfusion's support portal); huge download (279 MB); activates on startup (`onStartupFinished`); settings `boldsheet.showRibbon` undeclared; password-protected files not handled; no PowerPoint support; a Syncfusion licence banner may appear if the component licence is not registered (banner text exists in the library).

Contradictory documentation: the first FAQ page on syncfusion.com says Markdown is "not yet available / planned" while the changelog and help site say Markdown shipped in 4.0.0 (the listing's FAQ variants differ in age).

## 9. Unusual or unique

- Only extension in this set that bundles a native executable (a .NET 8 helper per OS) and uses Syncfusion's server-side libraries locally, so formats like .doc, .rtf, .xls, .xlt and .dot open without a web service.
- True editors for Word (docx, doc, dot, dotx, rtf), spreadsheets (xlsx, xls, xltx, xlt, csv, tsv) and Markdown, with read-only on by default and a status bar switch.
- Per-type enable switches (enableWord, enableExcel, enablePdf, enableMd, enableCsv) implemented through editor associations.
- English plus 32 UI languages, the broadest localisation here.
- PDF viewer with only five tools, annotations and bookmarks disabled.
- Largest package in the group (279 MB), proprietary licence (cannot be redistributed or modified), no source, no open issue tracker.
- Highest commercial polish and vendor support, but the heaviest footprint and the most security surface (native exec, mode 666 temp files, no CSP).
