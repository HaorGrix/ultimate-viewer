# Feature inventory: Muhammad-Ahmad.xlsx-viewer (XLSX, CSV, TSV & Markdown Editor)

Inspected on 2026-11-08. Sources: the 2.0.8 .vsix from Open VSX (unzipped, read only), a shallow clone of the repo, the GitHub issues pages. Nothing was installed or run.

Evidence tags: documented (README, changelog, listing), found in code (package.json, src, bundled files), inferred (conclusion from code, not stated).

Paths are relative to `work/Muhammad-Ahmad.xlsx-viewer/vsix/extension/` for packaged files and `work/Muhammad-Ahmad.xlsx-viewer/repo/` for source. The repo contains the full TypeScript source (about 24,800 lines), so UI strings, handlers and limits were read from source, not guessed. The VSIX itself contains only the esbuild bundles (`dist/`), CSS and icons.

---

## 1. Identity

| Item | Value | Source / tag |
|---|---|---|
| Marketplace id | Muhammad-Ahmad.xlsx-viewer (Open VSX namespace muhammad-ahmad) | package.json |
| Display name | XLSX, CSV, TSV & Markdown Editor (package name xlsx-viewer) | package.json |
| Publisher | muhammad-ahmad | package.json |
| Version inspected | 2.0.8 (Open VSX timestamp 2026-11-07) | Open VSX API |
| VSIX size | 2,683,386 bytes (about 2.6 MB) | measured |
| Files in VSIX | 25 | measured |
| Min VS Code | ^1.60.0 | package.json engines |
| Activation events | none declared; derived from customEditors | found in code |
| Entry point | `./dist/extension.js` (Node host only) | package.json main |
| Browser / web extension | No `browser` entry. Not usable in vscode.dev. Host code imports `fs`, `https`, `os` style Node modules | found in code |
| Workspace trust / virtual workspaces | No `capabilities` block. No declaration either way | found in code (grep package.json) |
| Licence | MIT (Copyright 2024 Muhammad Ahmad) | LICENSE.txt |
| Repo | https://github.com/Mahmadabid/XLSX-CSV-TSV-MARKDOWN-Editor-Vscode-Extension | package.json |
| Open VSX stats | 513,918 downloads, 2 reviews, rating 5.0 | Open VSX API |
| Categories | Other | package.json |
| Last update | 2.0.8 on 2026-11-07 | Open VSX API |
| Release automation | `.github/workflows/publish-open-vsx.yml` in the VSIX and repo | found in code |
| Author's other projects | OpenPart and vibed-puppet advertised in an in-app "Other Projects" modal | found in code (projectsModal.ts) |
| UI languages | English and Simplified Chinese (about 260 keys each) | found in code (i18n.ts) |
| Tests | mocha scaffold (devDependency, `.vscode-test.mjs`); no test files in src | found in code |

### 1.1 Changelog highlights, last 12 months

The changelog has no dates. Version order is reliable; dating comes from GitHub issue timestamps and the Open VSX release. Versions 2.0.0 to 2.0.8 are the most recent.

| Version | Highlights (documented in changelog.md) |
|---|---|
| 2.0.8 | Long cell text keeps line breaks and stays fully visible while editing. Save requests tracked and matched to the originating edit, including autosave (reliability fix; GitHub issue 30, opened 2026-11-06, reports lost edits during autosave) |
| 2.0.7 | Optional Auto Save per file type (off by default), configurable delay in Editor Settings, "Autosaved" indicator, settings UI rework |
| 2.0.6 | Large Markdown documents: images load in batches, preview debounced, version history size capped, file reload debounced |
| 2.0.5 | Interactive checkboxes in Markdown preview, straight quotes preserved, standard list spacing |
| 2.0.4 | Markdown text size buttons (+, -, Reset), Ctrl/Cmd +/-/0 and Ctrl/Cmd+mouse wheel, tables and code blocks scale |
| 2.0.3 | Scroll-to-top button and setting. Spreadsheet virtualisation overhaul: requestAnimationFrame scrolling, background prefetch, initial rows in startup payload, no column width jitter, multi-chunk copy, faster cell lookup |
| 2.0.2 | Fixed Cmd/Ctrl+V paste bug |
| 2.0.1 | Simplified Chinese localisation for all four editors, language switch button, auto language detection from VS Code, system locale and file content |
| 2.0.0 | Markdown outline tree lines, outline row click, Projects modal with logos |
| 1.9.99 to 1.9.95 | Mermaid source preserved on save, fenced code fidelity, split-scroll stability, images from external drives, XLSX XML namespace compatibility, popup suppression setting, RTL text direction |
| 1.9.94 to 1.9.92 | Native PDF exporter module for Markdown, CSV separator setting, date offset fixes |
| 1.9.x earlier | Live reload (1.9.7), styled-mode simple editing (1.9.8), paste and context menus and Markdown flowcharts (1.9.5), unified XLSX/CSV/TSV webviews (1.8.9) |
| 1.8.x | Cross-format conversion (1.8.3), version history with undo/redo (1.8.2 and 1.8.1), Google Sheets-style editing (1.8.4), spacious cells (1.8.0) |

---

## 2. package.json contributes

Keys present: `customEditors`, `commands`, `menus`, `configuration`. Absent: keybindings, views, languages, grammars, snippets, themes, walkthroughs. (found in code)

### 2.1 customEditors (4 viewTypes, 4 patterns)

| viewType | Display name | Priority | Pattern |
|---|---|---|---|
| xlsxViewer.xlsx | XLSX Viewer & Editor | not set (VS Code default is "default") | *.xlsx |
| xlsxViewer.csv | CSV Viewer & Editor | not set (default) | *.csv |
| xlsxViewer.tsv | TSV Viewer & Editor | not set (default) | *.tsv |
| xlsxViewer.md | Markdown Viewer & Editor | option | *.md |

Result: it takes over double-click for xlsx, csv and tsv. Markdown stays opt-in (a toolbar button turns it into the default). All four register with `retainContextWhenHidden: true` and `supportsMultipleEditorsPerDocument: false`. All are `CustomReadonlyEditorProvider` implementations, meaning edits are saved by the extension's own code, not through VS Code's custom document model. (found in code, src/extension.ts, spreadsheetEditorProvider.ts line 209, mdEditorProvider.ts line 7)

### 2.2 commands

Contributed in package.json (4):

| Command id | Title | Category | Where shown | Icon |
|---|---|---|---|---|
| xlsx-viewer.goBackToMdPreview | Open in Preview | Markdown | editor/title when `resourceExtname == '.md' && activeEditor != 'xlsxViewer.md'` (group navigation) | resources/md/logo.svg |
| xlsx-viewer.goBackToTableView | Open in Spreadsheet View | Spreadsheet | editor/title when `.csv` or `.tsv` and active editor is not the matching viewType | resources/spreadsheet/spreadsheet.svg |
| xlsx-viewer.goBackToXlsxView | Open in Spreadsheet Viewer | Spreadsheet | editor/title when `.xlsx` and active editor is not xlsxViewer.xlsx | same |
| xlsx-viewer.convertFile | Convert File... | Spreadsheet/CSV/TSV | command palette; also called from the toolbar Convert button | none |

Registered in code but not contributed (internal, reachable from the toolbar): `xlsx-viewer.toggleAssociation` (writes `workbench.editorAssociations`, user-level) and `xlsx-viewer.toggleMdAssociation`. (found in code, src/extension.ts lines 392 to 475)

No keybindings contributed. All shortcuts live inside webviews (section 4).

### 2.3 menus

| Location | Command | When |
|---|---|---|
| editor/title | goBackToXlsxView | `resourceExtname == '.xlsx' && activeEditor != 'xlsxViewer.xlsx'` |
| editor/title | goBackToTableView | `resourceExtname == '.csv' && activeEditor != 'xlsxViewer.csv'` |
| editor/title | goBackToTableView | `resourceExtname == '.tsv' && activeEditor != 'xlsxViewer.tsv'` |
| editor/title | goBackToMdPreview | `resourceExtname == '.md' && activeEditor != 'xlsxViewer.md'` |

No explorer context menu entries. (found in code)

### 2.4 configuration (36 settings, title "Spreadsheet, CSV & TSV Editor")

| Key | Type | Default | Enum / range | Description (from package.json) |
|---|---|---|---|---|
| xlsxViewer.language | string | auto | auto, en, zh | Language for the editor interface (Auto, English, or Chinese) |
| xlsxViewer.showPopups | boolean | true | | Show popup notifications (save and autosave toasts). Disable to suppress |
| xlsxViewer.showScrollToTop | boolean | true | | Scroll-to-top button when scrolling down |
| xlsxViewer.csv.firstRowIsHeader | boolean | true | | Treat first row as header (bold) |
| xlsxViewer.csv.stickyHeader | boolean | false | | Make first row sticky when header option is on |
| xlsxViewer.csv.stickyToolbar | boolean | true | | Keep toolbar sticky |
| xlsxViewer.csv.autoSave | boolean | false | | Save edits after typing stops; delay set in the viewer's Settings panel |
| xlsxViewer.csv.spaciousCells | boolean | false | | More cell padding and height |
| xlsxViewer.csv.textWrap | boolean | false | | Wrap text in cells by default |
| xlsxViewer.csv.separator | string | , | `,` or `;` | CSV delimiter |
| xlsxViewer.tsv.firstRowIsHeader | boolean | true | | as csv |
| xlsxViewer.tsv.stickyHeader | boolean | false | | as csv |
| xlsxViewer.tsv.stickyToolbar | boolean | true | | as csv |
| xlsxViewer.tsv.autoSave | boolean | false | | as csv |
| xlsxViewer.tsv.spaciousCells | boolean | false | | as csv |
| xlsxViewer.tsv.textWrap | boolean | false | | as csv |
| xlsxViewer.xlsx.stickyToolbar | boolean | true | | Keep XLSX toolbar sticky |
| xlsxViewer.xlsx.firstRowIsHeader | boolean | true | | First row bold |
| xlsxViewer.xlsx.stickyHeader | boolean | false | | Sticky first row |
| xlsxViewer.xlsx.autoSave | boolean | false | | Save after typing stops |
| xlsxViewer.xlsx.autoSaveMode | string | all | all, controlsOnly | Autosave all changes, or only checkbox and dropdown changes |
| xlsxViewer.xlsx.showManualSavePopup | boolean | true | | When autosave is off, show a reminder to save manually |
| xlsxViewer.xlsx.allowInteractiveControlsOutsideEditMode | boolean | true | | Toggle checkboxes and pick dropdowns without entering edit mode |
| xlsxViewer.xlsx.hyperlinkPreview | boolean | true | | Hover tooltip for hyperlinks with Open and Copy |
| xlsxViewer.xlsx.spaciousCells | boolean | false | | More padding |
| xlsxViewer.xlsx.textWrap | boolean | false | | Wrap text by default |
| xlsxViewer.xlsx.mergeWarningEnabled | boolean | true | | Confirm before merging cells (only top-left value is kept) |
| xlsxViewer.md.stickyToolbar | boolean | true | | Sticky Markdown toolbar |
| xlsxViewer.md.autoSave | boolean | false | | Save Markdown edits after typing stops |
| xlsxViewer.md.wordWrap | boolean | true | | Word wrap in preview |
| xlsxViewer.md.syncScroll | boolean | true | | Sync scroll between editor and preview in split view |
| xlsxViewer.md.previewPosition | string | right | left, right | Preview pane position in split view |
| xlsxViewer.md.showOutline | boolean | true | | Outline panel in preview |
| xlsxViewer.md.moveMdButtonsToEnd | boolean | false | | Move Enable/Disable MD buttons next to Help & Feedback |
| xlsxViewer.md.showLineNumbers | boolean | true | | Line numbers in code blocks |
| xlsxViewer.md.textSize | number | 100 | 50 to 300 | Text size percent for preview and editor |

All found in code (package.json). Not exposed as VS Code settings but present in the in-editor Settings panel: autosave delay in ms per file type (stored in `globalState` as `autoSaveDelayOverride.<type>`, clamped 0 to 30000, 0 means follow VS Code's own Auto Save delay), RTL toggle, text size presets (80, 100, 120, 140, 160 percent), per-file view mode. (found in code, spreadsheetEditorProvider.ts line 1222, i18n.ts)

---

## 3. File types opened

| Extension | Mode | What the viewer shows | Tag |
|---|---|---|---|
| .xlsx | viewer and editor | Grid with real fills, fonts, colours, borders, merges, rich text in cells, hyperlinks, images in cells, data validation lists (dropdowns), checkboxes, ratings and dates (as controls). Multiple sheets. Text and formatting edits written back with ExcelJS | README, found in code |
| .csv | viewer and editor | Same grid. Plain mode writes straight to the CSV. Styled mode stores formatting locally (not in the file) | README, found in code |
| .tsv | viewer and editor | Same as CSV with tab delimiter | README, found in code |
| .md | viewer and editor (opt-in) | GitHub Flavored Markdown rendering, split edit, WYSIWYG preview edit, outline, KaTeX, Mermaid, code highlighting, local images | README, found in code |
| .xls, .xlsm, .ods | not supported | No selector. A string in an issue title refers to opening failures (issue 21) | found in code |

Conversion targets (toolbar Convert and command): CSV, TSV, XLSX in any direction between them. (found in code, fileConversionService.ts `BUILT_IN_TYPES`)

No password or encrypted workbook handling anywhere in source. Macros are not executed (`.xlsm` is not claimed). (found in code, grep for password, encrypt, macro, xlsm returned nothing)

---

## 4. UI features

IDs (U1, U2 ...) are used so features can be counted. Labels come from `src/webviews/shared/i18n.ts` (English strings) and templates in `src/webviews/**` and `src/mdEditorProvider.ts`.

### 4.1 Spreadsheet toolbar (XLSX, CSV, TSV)

| ID | Feature | Label or detail | Tag |
|---|---|---|---|
| U1 | Set as Default | "Set as Default": "Make Spreadsheet Viewer the default editor for XLSX files" (toggles the editor association) | found in code |
| U2 | Reload | "Reload file from disk" refresh icon | found in code |
| U3 | RTL | "RTL" toggle for right-to-left text direction | found in code |
| U4 | Edit File | "Edit File": open this file in the default text editor | found in code |
| U5 | Edit Table / Exit Edit | Enters table edit mode: "Edit XLSX directly in the table (text only)" | found in code |
| U6 | Save | "Save" (Save table edits) | found in code |
| U7 | Cancel | "Cancel table edits" | found in code |
| U8 | Bold / Italic / text colour / background colour | In-cell rich text toolbar: "Bold selected text (Ctrl/Cmd+B)", "Italic selected text (Ctrl/Cmd+I)", "Set selected text color", "Set selected text background color" | found in code |
| U9 | Expand / Collapse | Toggle column widths (Default / Expand All) | found in code |
| U10 | Find | "Find in sheet (Ctrl/Cmd+F)" opens find overlay, input "Find", Previous (Shift+Enter) and Next (Enter), Close; F3 and Shift+F3 also navigate | found in code |
| U11 | Plain / Styled | "Toggle Plain View (removes all styling)" and "Toggle Styled View" | found in code |
| U12 | Sheet Settings | Opens the settings panel (U30 to U44) | found in code |
| U13 | Insert | "Insert checkbox, dropdown, rating, or date into selected cells" (popup menu) | found in code |
| U14 | Toggle Theme | Cycles VS Code theme, Light, Dark (button "Toggle Theme") | found in code (themeManager.ts: vscode, light, dark) |
| U15 | Focus Mode | Hides surrounding chrome ("Focus Mode") | found in code |
| U16 | Version history | Clock icon: preview and restore earlier states | found in code |
| U17 | Convert | "Convert this file to CSV, TSV, or XLSX": quick pick of targets, then save dialog | found in code |
| U18 | Other Projects | Modal advertising the author's OpenPart and vibed-puppet projects | found in code |
| U19 | Help & Feedback | Feedback form (section 6.2) | found in code |
| U20 | Language switch | Button labelled "中文" or "English" toggles UI language; toast "Language switched to English" / "已切换至中文" | found in code |
| U21 | Scroll to top | Floating button, can be disabled by setting | found in code |
| U22 | Info tooltip | Explains how to switch views | found in code (infoTooltip.ts) |

### 4.2 Spreadsheet formatting strip (shown in edit mode, styled)

| ID | Feature | Detail | Tag |
|---|---|---|---|
| U23 | Font family | Select: Arial, Roboto, Inter, Times New Roman, Consolas | found in code (spreadsheetWebview.ts line 3986) |
| U24 | Font size | Select: 10, 11, 12, 14, 16, 18, 20; buttons A- and A+ | found in code |
| U25 | Bold, Italic, Strikethrough | Buttons B, I, S | found in code |
| U26 | Text colour, Background colour | Colour pickers | found in code |
| U27 | Horizontal align | Left, Center, Right | found in code |
| U28 | Vertical align | Top, Middle, Bottom | found in code |
| U29 | Borders | Popup with All, Outside, Inner, Top, Right, Bottom, Left, No borders; thickness 1px, 2px, 3px (thin, medium, thick); pattern Solid, Dashed, Dotted, Double; border colour | found in code |
| U30 | Indent | Decrease and increase indent | found in code |
| U31 | Merge / Unmerge | Merge selected cells (with optional warning popup), unmerge range | found in code |
| U32 | Format Painter | "Copy style from active cell, then click a target cell" | found in code |
| U33 | Clear formatting | "Clear" button | found in code |

### 4.3 Sheet Settings panel (per file, sections Editing, Appearance, General, Data)

| ID | Setting label | Detail | Tag |
|---|---|---|---|
| U34 | Header Row | First row bold | found in code |
| U35 | Sticky Header | Keep header visible while scrolling | found in code |
| U36 | Sticky Toolbar | Pin the toolbar | found in code |
| U37 | Edit Checkbox/Dropdown Without Edit Mode | Interactive controls outside edit mode | found in code |
| U38 | Hyperlink Preview | Hover actions "Open in browser" and "Copy link" | found in code |
| U39 | Spacious Cells | Taller rows and more padding | found in code |
| U40 | Text Wrap | Wrap by default; also per-selection "Text wrap" in context menu | found in code |
| U41 | Merge Warning Popup | Confirmation before merging | found in code |
| U42 | Autosave (with "All Changes" or "Controls Only") and Save delay (ms) | 0 follows VS Code | found in code |
| U43 | CSV Delimiter | Comma or Semicolon | found in code |
| U44 | Show Manual Save Reminder, Show Notification Popups, Scroll to Top Button, Language (Auto, English, Simplified Chinese) | General section | found in code |

### 4.4 Grid behaviour

| ID | Feature | Detail | Tag |
|---|---|---|---|
| U45 | Virtual scrolling | Windowed rows; constants ROW_HEIGHT 28, BUFFER_ROWS 40, CHUNK_SIZE 100; host streams row chunks on request (VirtualLoader), prefetch in scroll direction | found in code (common.ts) |
| U46 | Selection | Click cell, drag to select ranges, row and column header selection, multi-cell and multi-chunk selection | found in code |
| U47 | Keyboard navigation | Arrow keys, Tab and Shift+Tab, Enter, F2 to edit, Escape to leave edit, Delete and Backspace clear selected values, Ctrl/Cmd+C copy, Ctrl/Cmd+V paste, Ctrl/Cmd+S save while editing | found in code (spreadsheetWebview.ts 6620 to 6780) |
| U48 | Column and row resize | Drag borders; auto-fit | README, found in code |
| U49 | Column header menu | Right click header: Sort A to Z, Sort Z to A, Filter Non-Empty, Clear Column Filter, Clear All Filters/Sort | found in code |
| U50 | Filter dialog | "Filter <column>": operators Contains, Equals, Starts with, Non-empty; "Filter value"; "Case sensitive"; Apply and Clear; filters on several columns combine; toasts "Showing N filtered rows", "Filter cleared" | found in code |
| U51 | Cell context menu | Insert row above, Insert row below, Delete row, Insert column left, Insert column right, Delete column, Text wrap, First row as header, Copy, Paste, Insert cell and shift right, Insert cell and shift down, Delete cell and shift left, Delete cell and shift up | found in code (i18n context.*) |
| U52 | Paste prompt | "Paste content:" fallback prompt when clipboard read is blocked | found in code |
| U53 | Interactive controls | Checkbox cells (TRUE or FALSE list), dropdown cells (list validation, up to 80 options, range lists read up to 5000 rows), rating cells (1 to 5 stars), date cells (1900 to 2199 validation), image cells with preview overlay and Close | found in code (spreadsheetRenderComponent.ts, spreadsheetEditorProvider.ts) |
| U54 | Dropdown options editor | "Edit options" button on dropdown cell | found in code |
| U55 | Hyperlinks | Hyperlink cells with hover tooltip; open goes through host after protocol handling | found in code |
| U56 | Undo / redo | Cell edit undo states and style edit undo entries (CellUndoState, StyleEditUndoEntry) inside the webview; keyboard binding not located in the keydown handler I read (inferred) | found in code (spreadsheetTypes.ts) |
| U57 | Live reload | File system watcher reloads the sheet when the file changes on disk | found in code (spreadsheetEditorProvider.ts line 2430, changelog 1.9.7) |
| U58 | Version history | Up to 30 archived states and 35 million characters total, stored under the extension's global storage folder; preview mode is read-only ("Version preview is read-only"), Escape cancels preview; restore toast "Version restored" | found in code (versionHistory.ts) |
| U59 | CSV/TSV styled mode persistence | Styles and controls for CSV and TSV kept in `globalState` keyed by lowercased file path, with a 48 hour expiry; can be carried into XLSX when converting | found in code (styleStorageService.ts) |
| U60 | Toasts | "Saved", "Autosaved", "Autosave failed", "Error saving", "HTML copied", "Copy failed", "Select cells to format", "Selection too large for formatting. Please select a smaller range.", "Enter edit mode to insert controls", "Rendering worksheet..." | found in code |
| U61 | Conversion flow | Quick pick of target, save dialog, then messages "Only local files can be converted.", "Supported source formats are CSV, TSV, and XLSX." | found in code |

### 4.5 Markdown editor

| ID | Feature | Detail | Tag |
|---|---|---|---|
| U62 | Modes | Preview, Split Edit (side by side with sync scroll, preview left or right), Preview Edit (WYSIWYG using turndown to write Markdown back), Edit File (VS Code text editor) | found in code |
| U63 | Enable MD / Disable MD | Buttons that make the Markdown viewer the default for all .md files or remove that association (with confirmation "Yes, Disable") | found in code |
| U64 | Formatting toolbar | Bold (Ctrl+B), Italic (Ctrl+I), Strikethrough (Ctrl+Shift+X), Inline Code (Ctrl+E), Heading 1 to 3 (Ctrl+1 to 3), Bullet List (Ctrl+L), Ordered List (Ctrl+Shift+L), Checkbox List, Blockquote, Insert Link (Ctrl+K), Insert Image, Insert Table, Code Block (Ctrl+Shift+E), Horizontal Rule | found in code (i18n fmt.*) |
| U65 | Table tools in WYSIWYG | Add Row Below, Remove Current Row, Add Column Right, Remove Current Column | found in code |
| U66 | Text tools | Undo (Ctrl+Z), Redo (Ctrl+Shift+Z), Duplicate Line (Ctrl+Shift+D), Delete Line (Ctrl+Shift+K), Move Line Up and Down (Alt+Up, Alt+Down), UPPERCASE (Ctrl+Shift+U), lowercase (Ctrl+U), Title Case, Sort Lines A-Z, Trim Trailing Whitespace, Go to Line (Ctrl+G), Increase and Decrease Heading Level | found in code |
| U67 | Text size | -, Reset, + buttons; Ctrl/Cmd + - 0; Ctrl/Cmd+mouse wheel; presets 80, 100, 120, 140, 160 percent; setting range 50 to 300 | found in code |
| U68 | Search | "Search in preview..." (Ctrl/Cmd+F), Escape closes | found in code |
| U69 | Outline | Heading tree with guide lines, click to jump, scroll spy highlight, "Hide outline"; empty state "No headings found" | found in code |
| U70 | Copy as HTML | Toast "HTML copied" | found in code |
| U71 | Export to PDF | Native exporter using jsPDF (page size a4 default); toasts "Generating PDF... Please wait." and "Failed to generate PDF: {0}" | found in code (mdToPdfExporter.ts) |
| U72 | Focus mode, theme toggle, RTL, settings | Shared with the spreadsheet toolbar | found in code |
| U73 | Rendering | markdown-it with plugins: abbr, container, deflist, emoji, footnote, ins, mark, sub, sup, task-lists, katex; highlight.js with copy buttons and optional line numbers; Mermaid 11 diagrams; KaTeX math; relative links and local images resolved by host in batches | found in code (package.json, mdEditorProvider.ts) |
| U74 | Links | http, https, mailto opened externally via host; relative links open the file in VS Code; `#` anchors scroll | found in code (mdWebview.ts) |
| U75 | Auto save and delay | Optional, off by default | found in code |

### 4.6 Other

| ID | Feature | Detail | Tag |
|---|---|---|---|
| U76 | Help & Feedback modal | Title "Help & Feedback", GitHub issue button, System Information box (VS Code version, extension version, OS and arch, editor name), reason (Bug/Support, General Feedback, Feature Suggestion), satisfaction 1 to 5, description, follow-up yes/no, email, Submit, warning popup "Submit Anyway", success "Feedback submitted successfully!" | found in code |
| U77 | Projects modal | "Other Open Source Projects" | found in code |
| U78 | Drag and drop | Drag selection and resize only; no file drop; no status bar item; no custom status bar | found in code |

Localisation: UI strings in en and zh only (`xlsxViewer.language`: auto, en, zh). No `package.nls.*` files, so command titles and setting descriptions stay English. Auto language detection samples file content (CJK detection), VS Code language and system locale. (found in code)

---

## 5. Editing features

| Area | Detail | Tag |
|---|---|---|
| XLSX editable content | Cell text, rich text runs, text and fill colours, fonts and sizes, alignment, borders, indent, merge and unmerge, text wrap, row and column insert and delete, checkbox, dropdown, rating and date controls, image cells (display), hyperlinks (display) | README, found in code |
| XLSX save | Loads the original with ExcelJS, applies edits, writes the workbook back (`workbook.xlsx.writeFile`). ExcelJS round-trips are known to drop features it does not model (charts, pivot tables, some conditional formats, macros). The extension does not document this. (inferred) | found in code |
| CSV and TSV plain mode | Direct table edits written straight to the delimited file | README |
| CSV and TSV styled mode | Formatting kept in extension state only; the file itself holds values | README, found in code |
| Save paths | Manual Save and Cancel buttons; Ctrl/Cmd+S while editing a cell; optional autosave with configurable delay; save requests are tracked by id so responses match the edit that caused them (2.0.8) | found in code |
| Dirty state | No VS Code dirty marker or backup, because the editors are CustomReadonlyEditorProviders | found in code |
| Undo and redo | In-webview stacks for cell and style edits; Markdown has an undo and redo in the toolbar | found in code |
| Version history | 30 snapshots, 35M characters, restore from history | found in code |
| Size limits | No file size cap found in host code for tabular files; relies on virtualisation. Markdown preview debounces for large documents | found in code |
| Markdown save | Preview Edit converts HTML back to Markdown through turndown plus GFM plugin; issues 23 and 27 show round-trip bugs that were fixed | found in code, GitHub issues |
| Formula handling | No formula bar or evaluation found. Cells display ExcelJS values. Formulas are not editable as formulas | inferred (grep for formula only hits data validation formulae) |

---

## 6. Security and privacy

### 6.1 Telemetry

No telemetry library, no analytics endpoints, no `vscode.env.isTelemetryEnabled` use found. (found in code, grep for telemetry, TelemetryReporter, sendBeacon, gtag: no hits)

### 6.2 Network calls

| Call | Where | When | Data sent | Tag |
|---|---|---|---|---|
| POST https://docs.google.com/forms/d/e/1FAIpQLSe5AqE_f1-WqUlQmvuPn1as3Mkn4oLjA0EDhNssetzt63ONzA/formResponse | spreadsheetEditorProvider.ts line 1793, mdEditorProvider.ts line 681 | only when the user submits the Help & Feedback form | form fields: system details (VS Code version, extension version, platform and arch, editor name), reason, satisfaction, description, follow-up choice, optional email | found in code |
| CSS link https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.6.0/katex.min.css | mdEditorProvider.ts line 878 (also present in dist/extension.js) | every time a Markdown file opens in the viewer | none sent, but the viewer's IP and a request reach Cloudflare's CDN | found in code |
| vscode.env.openExternal | feedback modal, projects modal, hyperlinks, Markdown links | on click | URL only | found in code |

No update check calls, no fetch or XMLHttpRequest in extension code. The Google Form id is hard-coded in the shipped bundle. The markdown webview therefore needs internet for math fonts and loads a 2016 era KaTeX stylesheet (0.6.0) while the npm package is 0.16.x (inferred mismatch).

### 6.3 Content security policy

| Webview | CSP | Tag |
|---|---|---|
| Spreadsheet (xlsx, csv, tsv) | `default-src 'none'; img-src ${cspSource} https: data:; style-src ${cspSource} 'unsafe-inline'; script-src ${cspSource} 'unsafe-inline';` | found in code (spreadsheetHtmlRenderer.ts line 30) |
| Markdown | `default-src 'none'; img-src ${cspSource} https: data:; style-src ${cspSource} https: 'unsafe-inline'; font-src ${cspSource} https:; script-src ${cspSource} 'unsafe-inline' 'unsafe-eval';` | found in code (mdEditorProvider.ts line 872) |

Observations: both allow `'unsafe-inline'` scripts, the Markdown one also allows `'unsafe-eval'` (needed for Mermaid) and any https image, style and font. This is a looser policy than a nonce-based one. No nonce is used. (found in code, inferred risk)

### 6.4 Other security points

| Topic | Finding | Tag |
|---|---|---|
| Workspace trust | No declaration, runs in untrusted workspaces | found in code |
| Child processes | None found (no child_process import) | found in code |
| Password-protected files | Not handled | found in code |
| Macros and scripts | Never executed; xlsm not claimed | found in code |
| External links | Passed to host `openExternal` for http, https, mailto only (Markdown handler checks the prefix) | found in code |
| XLSX load hardening | `loadExcelWorkbook` retries with a sanitised buffer through JSZip when ExcelJS fails (XML namespace fixes, changelog 1.9.97) | found in code |
| Local files | Markdown local images and relative links are resolved by the host; external drives allowed (changelog 1.9.98). Issue 28 mentions oversize image request handling | documented |
| Stored data | Styles and file path keys in `globalState` (lowercased absolute paths); version history snapshots (full file content as text) under global storage; autosave delays | found in code |
| Clipboard | Uses navigator.clipboard with fallback prompt | found in code |

---

## 7. Dependencies (runtime, from package.json)

| Package | Version | Use |
|---|---|---|
| exceljs | ^4.3.0 | Read and write XLSX, styles, data validation, images |
| jszip | ^3.10.1 | XLSX sanitising and zip handling |
| jspdf | ^4.2.1 | Markdown to PDF export |
| markdown-it | ^14.1.0 | Markdown parsing |
| markdown-it-abbr, -container, -deflist, -emoji, -footnote, -ins, -katex, -mark, -sub, -sup, -task-lists | ^2 to ^4 | Markdown extensions |
| katex | ^0.16.45 | Math (but stylesheet loaded from CDN 0.6.0) |
| mermaid | ^11.4.0 | Diagrams |
| highlight.js | ^11.11.1 | Code highlighting |
| turndown, turndown-plugin-gfm | ^7.2.2, ^1.0.2 | HTML to Markdown for WYSIWYG |
| @types/highlight.js, @types/markdown-it, @types/markdown-it-container | | Types listed as runtime deps (packaging oddity) |

Build: esbuild 0.25, TypeScript 5.4, eslint 9. Bundles: dist/extension.js, dist/spreadsheet/spreadsheetWebview.js, dist/md/mdWebview.js. (found in code)

---

## 8. Known limitations and open issues

### 8.1 README caveats

The README states no explicit limitations. Implicit: CSV and TSV formatting is temporary local state; merge keeps only the top-left value; checkbox, dropdown, rating and date controls are supported only where the format supports them.

### 8.2 GitHub issues

API rate limited, so counts come from the issues web pages. Open: 1. Closed: 25 (issue numbers 1, 2, 9 and 17 are absent, probably pull requests).

| # | State | Title | Created | Theme |
|---|---|---|---|---|
| 30 | open | Edits made during table autosave are lost (Chinese title) | 2026-11-06 | save reliability |
| 29 | closed | How to enable auto save for Markdown (Chinese) | 2026-10-29 | autosave |
| 28 | closed | Markdown image resolving rejects the whole request when over limit (Chinese) | 2026-10-23 | markdown images |
| 27 | closed | Markdown WYSIWYG save duplicates task-list item text when it contains inline code | 2026-10-19 | markdown round trip |
| 26 | closed | Separate font size for Markdown content | 2026-10-16 | markdown |
| 25 | closed | How to scroll back to top in latest version (Chinese) | 2026-10-15 | markdown |
| 24 | closed | Outline hierarchy display problem (Chinese) | 2026-09-21 | markdown outline |
| 23 | closed | Preview edit save breaks text and Mermaid fences (Chinese) | 2026-09-20 | markdown round trip |
| 22 | closed | Page jumps while typing in split edit (Chinese) | 2026-09-20 | markdown |
| 21 | closed | Cannot open xlsx (Chinese and English title) | 2026-08-22 | spreadsheet |
| 20 | closed | Right-to-left text direction support | 2026-08-08 | i18n |
| 19 | closed | PDF export fails: cannot find module puppeteer-core | 2026-08-06 | export |
| 18 | closed | Unexpected conversion of numbers to dates | 2026-07-11 | spreadsheet data |
| 16 | closed | Export markdown file as PDF | 2026-07-04 | export |
| 15 | closed | Word wrap on spreadsheets | 2026-06-11 | spreadsheet |
| 14, 13 | closed | Markdown preview does not auto-refresh | 2026-06 | markdown |
| 12 | closed | Copy/paste ability? | 2026-05-26 | spreadsheet |
| 11 | closed | Delete column not working, Backspace and Delete not deleting | 2026-05-13 | spreadsheet |
| 10 | closed | Mathematical formulas error | 2026-05-07 | markdown |
| 8 | closed | Disable MD button unresponsive | 2026-04-25 | markdown |
| 7 | closed | Add or remove columns and rows in Markdown tables in WYSIWYG | 2026-03-16 | markdown |
| 6 | closed | Images render in VS Code preview but not in extension preview | 2026-03-16 | markdown |
| 5 | closed | Option to switch sheet from $definitions not visible | 2026-01-16 | spreadsheet |
| 4, 3 | closed | Disable markdown bar, solve issues with AI agents / Disabling MD Editor | 2026-01 | markdown takeover |

Themes: Markdown round-trip fidelity (about 8), autosave and save reliability (2), conflict with the built-in Markdown preview (3, 4, 8), PDF export, number to date coercion, Chinese-speaking user base (about 9 of 27 titles are Chinese). Many complaints are about the Markdown editor, which is outside the Office scope.

### 8.3 Gaps visible from the code

- No legacy .xls, .xlsm, .ods, no Word or PowerPoint support at all.
- No password-protected workbook support.
- No formulas (no formula bar, no recalculation).
- No charts, pivot tables, conditional formatting display or edit, no freeze panes control found.
- ExcelJS write-back can lose features it does not model. (inferred)
- No Workspace Trust or virtual workspace declaration; desktop only.
- Loose CSP (`unsafe-inline`, `unsafe-eval` in Markdown) and a CDN stylesheet from a webview.
- English and Chinese only; extension manifest strings not localised.
- CSV styled mode data expires after 48 hours.
- Edits bypass VS Code's dirty state, backup and Save All.

---

## 9. Unusual or unique

1. It is a real spreadsheet editor, not just a viewer: Google Sheets style formatting strip, format painter, merge and unmerge, borders with patterns, controls (checkbox, dropdown, rating, date), images in cells, filters, sort, find with F3.
2. One shared grid for XLSX, CSV and TSV, with CSV and TSV "styled mode" that fakes formatting through local state and can carry it into an XLSX conversion.
3. Cross-format conversion CSV, TSV and XLSX from the toolbar and command palette.
4. Version history with preview and restore for spreadsheets and Markdown (30 snapshots).
5. Combined spreadsheet and Markdown product (a second reason people install it). Markdown has split edit, WYSIWYG, outline, Mermaid, KaTeX, PDF export.
6. Simplified Chinese localisation with content-based language detection, aimed at a large Chinese-speaking user base.
7. Built-in feedback form posting to a Google Form with system details attached. Not a telemetry stream, but it is an outbound call that includes platform info (and an email address if the user opts in).
8. Takes over editor associations by writing `workbench.editorAssociations` at user level through its toolbar buttons.
9. Reliable growth signal: 513,918 Open VSX downloads and releases in November 2026, with GitHub issue traffic in Chinese and English.
10. Small package (2.6 MB, 25 files) because it relies on ExcelJS and esbuild bundling.
