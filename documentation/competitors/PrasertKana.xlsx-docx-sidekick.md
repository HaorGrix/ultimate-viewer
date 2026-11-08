# PrasertKana.xlsx-docx-sidekick (Excel, Word sidekick) - feature inventory

Sources: marketplace vsix v1.1.7 unzipped (read only): package.json, readme.md, and minified dist files (extension.js, webview/xlsx.js, webview/docx.js, webview/gallery.js, parseWorker.js, convertWorker.js) searched for UI strings and constants. No changelog and no sourcemaps are shipped. Tags: [D] documented (README or manifest), [C] found in code, [I] inferred.

## 1. Identity

| Item | Value | Source |
|---|---|---|
| Id | PrasertKana.xlsx-docx-sidekick | package.json |
| Display name | Excel, Word sidekick (title in messages: "Excel & Word Viewer"; settings title "PK Office Viewer"; commands category "PK") | package.json, extension.js |
| Publisher | PrasertKana | package.json |
| Version | 1.1.7 | package.json |
| Description | "View Word (.docx, .doc, .dotx, .dotm), OpenDocument (.odt) and Excel (.xlsx, .xls) files inside VS Code (read-only)" | package.json |
| Vsix size | 826,153 bytes download (827,524 unzipped vsix file on disk) | file listing |
| File count | 18 files | unzip |
| Min VS Code | ^1.85.0 | package.json |
| Activation events | `[]` (activates through custom editors, commands and explorer menus) | package.json |
| Browser / web extension | No. README: vscode.dev and github.dev are not supported because parsing uses the Node.js extension host [D] |
| Virtual workspaces | Declared supported (`virtualWorkspaces: true`) [D] |
| Workspace trust | `untrustedWorkspaces.supported: true` [D] |
| Remote | Works with Remote SSH, WSL, Dev Containers, Codespaces, Remote Repositories [D] |
| Licence | MIT | package.json |
| Repo | https://github.com/prasertcbs/xlsx-docx-viewer-vsix (the public issues page returned "Not Found" when fetched, so the repo may be private or renamed; could not read issues) | package.json |
| Last update | 2026-10-01 | marketplace API |
| Marketplace stats | 794 installs, 690 download counter, no ratings | marketplace API |
| Changelog | None shipped; README points to DEV.md for development only | file listing |

## 2. package.json contributes

### Custom editors (6, all priority default)

| viewType | displayName | Selector filenamePatterns |
|---|---|---|
| officeViewer.docx | PK Docx Viewer | *.docx |
| officeViewer.doc | PK Doc Viewer | *.doc |
| officeViewer.dotx | PK Word Template Viewer | *.dotx, *.dotm |
| officeViewer.odt | PK Odt Viewer | *.odt |
| officeViewer.xlsx | PK Xlsx Viewer | *.xlsx |
| officeViewer.xls | PK Xls Viewer | *.xls |

Note: `.xlsm` is not a custom editor selector, yet the gallery lists .xlsm files and the Explorer menus mention it [C]. Opening an .xlsm in the grid is not guaranteed [I].

### Commands (21; category "PK")

| Command id | Title | Icon | Palette visibility (when) | Menu placement |
|---|---|---|---|---|
| officeViewer.previewFolderWorkbooks | Browse Excel Files in Folder | $(files) | always | Explorer context on folders or .xlsx/.xlsm/.xls files (navigation@103) |
| officeViewer.previewFolderDocuments | Browse Word Files in Folder | $(files) | always | Explorer context on folders or .docx/.doc/.dotx/.dotm/.odt files (navigation@104) |
| officeViewer.autoFitAllColumns | Auto-fit All Columns | none | active custom editor is xlsx or xls | none |
| officeViewer.exportSheetCsv | Export Active Sheet as CSV | none | xlsx or xls editor | none |
| officeViewer.openSheetInNewWindow | Open Current Sheet in New Window | none | xlsx or xls editor | none |
| officeViewer.openInExcel | Open in Excel Desktop | media/excel.svg | resource is csv, tsv, tab, psv, txt, xlsx, xlsm, xls on file scheme | Explorer context (not folder, navigation@100) and editor title bar (navigation@100) |
| officeViewer.openInWord | Open in Word Desktop | media/word.svg | doc, docx, dotx, dotm, odt | Explorer context (navigation@101), editor title |
| officeViewer.openInPowerPoint | Open in PowerPoint Desktop | media/powerpoint.svg | ppt, pptx | Explorer context (navigation@102), editor title |
| officeViewer.toggleFreeze | Freeze or Unfreeze Panes | none | xlsx or xls editor | none |
| officeViewer.toggleDataProfile | Toggle Data Profile | none | xlsx or xls editor | none |
| officeViewer.toggleProfileCard | Toggle Profile Card | none | xlsx or xls editor | none |
| officeViewer.toggleRecord | Toggle Record View | none | xlsx or xls editor | none |
| officeViewer.setHeaderRow | Set Header Row at Active Cell | none | xlsx or xls editor | none |
| officeViewer.resetHeaderRow | Detect Header Row Automatically | none | xlsx or xls editor | none |
| officeViewer.toggleFilter | Toggle Filter Bar | none | xlsx or xls editor | none |
| officeViewer.toggleTail10 | Toggle Tail 10 Rows | none | xlsx or xls editor | none |
| officeViewer.toggleColumnColors | Toggle Column Colors | none | xlsx or xls editor | none |
| officeViewer.toggleThousands | Toggle Thousands Separators | none | xlsx or xls editor | none |
| officeViewer.toggleFocusCell | Toggle Focus Cell | none | xlsx or xls editor | none |
| officeViewer.cycleTheme | Switch Viewer Theme (VS Code, Light, Dark) | none | no palette rule (always visible), works with or without a viewer focused [D] | none |
| officeViewer.showShortcuts | Show Viewer Shortcuts | none | xlsx or xls editor | none |

### Keybindings
None contributed. The README tells users to bind their own keys to these commands. In-webview shortcuts are listed in section 4.

### Menus
Explorer context: 5 items above. Editor title: Open in Excel, Word, PowerPoint desktop (the "arrow" button). Command Palette: when-clauses above.

### Views, languages, viewsContainers
None.

### Configuration (5 settings, title "PK Office Viewer")

| Key | Type | Default | Enum or range | Description |
|---|---|---|---|---|
| officeViewer.theme | string | auto | auto, light, dark | Colour theme for Word and Excel viewers. Light and dark are built from the Okabe-Ito colourblind-safe palette and ignore VS Code theme; the toolbar Theme button changes this setting |
| officeViewer.columnColors | boolean | false | | Tint worksheet columns with distinct colours when a sheet is opened |
| officeViewer.thousandsSeparators | boolean | false | | Show thousands separators in numeric cells when a sheet is opened |
| officeViewer.restoreViewState | boolean | true | | Remember column widths, frozen panes, sorting, pinned header row and open panel per workbook, restore on reopen |
| officeViewer.gallery.maxPreviewSizeMB | number | 25 | minimum 1 | Workbooks and documents larger than this are listed in the folder galleries without a thumbnail |

## 3. File types

| Type | Mode | What is shown |
|---|---|---|
| .xlsx | View only | Virtualised grid with sheet tabs, merged cells, Excel number formats, basic cell styling [D] |
| .xls | View only | Converted to modern format in memory (SheetJS) then same grid; values, number formats, merged cells, column widths kept; rich styling may be limited [D] |
| .xlsm | Gallery and Open-in-Excel only; grid support not declared [C][I] |
| .docx | View only | HTML via mammoth.js with images, tables; follows editor theme [D] |
| .dotx .dotm | View only | Same path as docx [D] |
| .doc | View only, text only | Paragraph text extracted with word-extractor and a notice shown; formatting, images, tables lost [D] |
| .odt | View only | Headings, bold, italic, underline, lists, tables including merged cells, hyperlinks, footnotes, embedded images; colours and page layout not reproduced [D] |
| .csv .tsv .tab .psv .txt | Not viewed; only "Open in Excel Desktop" | [D] |
| .ppt .pptx | Not viewed; only "Open in PowerPoint Desktop" | [D] |

No PDF and no PowerPoint viewing. Files are never modified; use Open With, Text Editor for raw view [D].

## 4. UI features

### Excel grid (webview/xlsx.js, README)
Toolbar (icon-only buttons, tooltips; a highlighted button means on):
1. File summary (file name) and sheet dimensions label. [C]
2. Freeze panes: select a cell then click; freezes rows above and columns left (select B3 freezes rows 1-2 and column A); saved freeze panes from the file are honoured; per-sheet until the viewer closes. Tooltip "Select a cell first, then freeze rows above and columns to its left". [D][C]
3. Header row: pin active cell's row as header names; click again to return to automatic table detection ("Select the cell holding the column names, then pin it as the header row"). [C]
4. Filter: opens filter bar (Ctrl/Cmd+Shift+F). [C]
5. Column colours: tint adjacent columns with theme-friendly colours. [D]
6. Focus cell: highlight active cell's row and column; turns column colours off while on and restores them afterwards. [D]
7. Thousands separators (comma icon): display only; copy, tooltips and CSV keep original text; handles integers beyond JS precision; exponents untouched. [D]
8. Auto-fit all columns. [C]
9. Tail 10: show only the last ten rows ("Showing last N rows" / "Showing all rows" / "Show all rows"). [D][C]
10. Export dropdown: CSV, TSV, PSV, JSON array (rows keyed by headers), and Markdown Table (.md) (found in code and in the in-app shortcuts panel; README lists only the first four). Exports include all rows, respect sort, require unique headers. [D][C]
11. Data profile: full-sheet type, completeness, uniqueness, range and distribution under each column, computed in the worker. [D]
12. Profile Card: pane beside the grid with three tabs: Record (read selected row field by field with previous/next, Alt+Up and Alt+Down), Column (profile of the active cell's column) and All columns (equal-size cards: histogram, top values, stats). Resizable by dragging its left edge; "Save as PNG" / "Download PNG" saves the current tab including cards outside the scroll area (transparent or normal render; a message appears if too much for one PNG). Clicking a card selects that column; clicking a record field jumps the grid to that column. [D][C]
13. Workbooks in this folder: opens the gallery. [D]
14. Theme button: cycles VS Code, Light, Dark; glyph shows state; messages "Theme: VS Code/Light/Dark". [D][C]
15. Help button "Shortcuts and what the buttons do (?)": opens an in-app panel titled "Viewer shortcuts". [C]
16. Sheet tabs along the bottom; Ctrl/Cmd+PageUp/PageDown switches sheets. Drag a tab off the strip, or right-click a tab and choose "Open in New Window", to open that sheet in a new window (`workbench.action.copyEditorToNewWindow`). [D][C]

Grid behaviour:
17. Virtualised rendering, responsive on 100k+ rows; parsing happens in a worker thread so VS Code never freezes. [D]
18. Sorting: for "database-style" sheets (first row has a unique non-empty text header in every used column) click a column header: ascending, descending, back to original order (arrows shown). Row 1 stays fixed, stable sort, each sheet remembers its own sort. On other sheets the click just selects the column. Message: "Sorting requires unique text headers in every column of row N". [D][C]
19. Selection: click header selects column; Shift+click range; Ctrl/Cmd+click toggles; Ctrl/Cmd+Shift+click adds range; right-click header selects without sorting; drag selects a range; corner click or Ctrl/Cmd+A selects all; Esc clears. Multi-select of columns turns off column colours and focus cell. [D]
20. Keyboard: arrows, Home, End, PageUp, PageDown, Tab, Shift+Tab, Enter, Shift+Enter; Ctrl/Cmd+Arrow jumps to edge; Ctrl/Cmd+Home and End to corners; Shift extends the range; Ctrl/Cmd+Shift+Arrow extends to edge; Ctrl/Cmd+Space selects column; Shift+Space selects row; Ctrl/Cmd+Shift+Space selects all. [D]
21. Column resize: drag header right edge (minimum 40 px); double-click edge to fit (maximum 400 px); works in frozen headers. [D]
22. Filter bar ("Filter rows"): each condition has column, operator and value; operators include contains, equals, starts with, ends with, is greater than, is less than, is empty, is not empty, is one of, is between; AND semantics via "+ Condition" ("Add another condition, which rows must also satisfy"); Apply, Clear ("Remove every condition"), Close filter bar; "Filtered to rows where ..." status messages; "Filter cleared". [C]
23. Per-column filter popup (funnel in column header): checklist "Values to show" with counts and a "Show only values containing" search; From/To range for numbers and dates (dates year first, 2024-01-31; empty side leaves it open; empty cells never shown; "From is after To." validation); footer Clear, Cancel, Apply; states "Reading values...", "No value contains that.", "This column has no values.". [C]
24. Context menu: Copy Cell / Copy Cells / Copy Row(s) / Copy Column(s) / Copy all cells, Copy with header (Ctrl/Cmd+Shift+C), Filter by this value ("Filter by "x"" and "Filter by empty values"), column filter open and clear items, Set as header row / Detect header row automatically, Export column(s), Auto-fit column X, Remove frozen panes / "Freeze rows above and columns to the left of X". No Cut or Paste (read-only). [D][C]
25. Copy: Ctrl/Cmd+C copies active cell, range, rows, columns (including headers and every value, not just visible), or all, as TSV in current sort order; no thousands separators in copies; toast "Copied N [with header] to clipboard". [D][C]
26. Table detection for tables not starting at A1: from an Excel table, filter range, frozen panes, or a scan; rows and columns outside the table are dimmed ("Outside table", "Table detected at X (source)"). [C]
27. Status and messages: "Loading sheet...", "Profile Card ready", "Data profile ready", "Profiling all data rows...", "Profiling the filtered rows...", "Could not open workbook: ...", "Could not complete operation: ...", "Workbook contains no sheets.", "This sheet has no data rows under its header.". [C]
28. Restore view state per workbook (column widths, frozen panes, sorting, header row, open panel) when `restoreViewState` is true. [D]
29. Auto-reload when the file is saved externally, keeping the user's place. [D]
30. Accessibility: aria-labels on filter controls, role tablist for Profile Card tabs, polite status regions, 4.5:1 text contrast and 3:1 borders in the forced themes, colour-blind safe Okabe-Ito palettes, tested by a unit test. [D]

### Word and OpenDocument viewer (webview/docx.js)
31. Toolbar: Document outline toggle ("Show the document's headings"; empty state "This document has no headings"), Find in document (Previous match Shift+Enter, Next match Enter), text size Smaller (Ctrl+-), Reset, Larger (Ctrl++), Theme button, "Documents in this folder" gallery button. [C]
32. Content: converted HTML with images and tables themed to the editor; the mammoth converter handles footnotes and endnotes, hyperlinks, bookmarks, lists, tables with merged cells, text boxes, check boxes; comments and tracked changes are not displayed; headers and footers and page layout are not reproduced [I from mammoth behaviour]. Error: "Could not open document: ...". [C]
33. Legacy .doc shows a notice "text only" ([D]).

### Galleries
34. "Browse Excel Files in Folder" and "Browse Word Files in Folder": tab with a card per file: thumbnail of the top-left of the first sheet (fills, font colours, merged cells) or the top of the first page; sheet count, file size and date modified; "First sheet: N rows x M columns"; "Legacy .doc: the preview shows text only"; "Too large to preview" or "Larger than X MB (officeViewer.gallery.maxPreviewSizeMB)"; "Could not preview". Lazy load when scrolled into view; large workbooks read only to the first screen. [D][C]
35. Gallery controls: filter by name (Ctrl/Cmd+F), sort by name, date ("Last modified") or size, thumbnail size slider, "Read the folder again" refresh, Click or Space to view, Ctrl/Cmd+click to view beside, Double-click or Enter to open in desktop app. Auto refresh when files are added, saved or deleted (300 ms debounce). Empty states "No Excel workbooks (.xlsx, .xlsm, .xls) in this folder." and "No Word documents (.docx, .doc, .dotx, .dotm, .odt) in this folder." Theme button too. [D][C]

### Desktop hand-off
36. Open in Excel, Word, PowerPoint Desktop from Explorer (multi-select supported) and editor title bar. Windows via `cmd /c start excel.exe|winword.exe|powerpnt.exe`; macOS via `open -a "Microsoft Excel|Word|PowerPoint"`; Linux not supported; remote or virtual files refused with a message. [D][C]
37. UTF-8 handling: for .csv .psv .tsv .tab .txt that are UTF-8 without a BOM (and up to 64 MB), writes a BOM-prefixed copy into global storage, opens that copy, tells the user ("opened a UTF-8 copy of ..."), deletes copies after 24 hours; edits in Excel land in the copy, not the original. [D][C]

### Other
38. Localisation: English only. No status bar item. No print. No zoom for the grid (document viewer has text size). No charts, images in sheets, formulas (cached values only, inferred), comments, hidden rows or tracked changes are documented. [I]

## 5. Editing and save behaviour
None; read-only by design. Only exports write files: Export Active Sheet as CSV and toolbar export use a save dialog (`showSaveDialog`), default beside the workbook, falling back to asking for a writable location if the folder is read-only ("The selected location is read-only. Choose a writable location for the export."). Profile Card PNG is saved the same way. Size limits: gallery preview limit 25 MB default; UTF-8 BOM copy limit 64 MB; no stated open limit for workbooks (parsing in a worker); .xls row and column limits follow format limits (A1:IV16384 / A1:XFD1048576). [D][C]

## 6. Security and privacy

| Topic | Finding |
|---|---|
| Telemetry | None found (no telemetry API, no endpoints) [C] |
| Network calls | None. Only `http://www.w3.org/2000/svg` namespace strings found; no fetch or XHR to remote hosts [C] |
| CSP | `default-src 'none'; img-src <webview origin> data:; style-src <origin> 'unsafe-inline'; script-src 'nonce-<random>'; font-src <origin>` [C]. No unsafe-eval |
| Workspace trust | Untrusted workspaces supported [D] |
| Password-protected files | Not handled by a prompt; the SheetJS/exceljs code contains password hashing code but no UI. Encrypted files would show "Could not open workbook" [I] |
| Macros | .dotm and .xlsm macros are never run; only parsed as data [I] |
| External links | Links in Word and ODT output are rendered as hyperlinks; handling inside the webview not verified [I] |
| Spawned processes | Only `cmd /c start` or `open -a` for the desktop buttons, on a file the user chose [C] |
| Files written | Export files via save dialog; BOM copies in global storage deleted after one day [D] |
| Sandbox | Parsing in Node worker threads (parseWorker.js, convertWorker.js), output HTML to webview with scripts under a nonce [C] |

## 7. Dependencies (bundled)

| Library | Version range | Use |
|---|---|---|
| exceljs | ^4.4.0 | Parse .xlsx (styles, merges, widths) |
| xlsx (SheetJS) | 0.20.3 from cdn.sheetjs.com | Convert .xls to modern format in memory |
| ssf | ^0.11.2 | Excel number format rendering |
| jszip | ^3.10.1 | Zip handling (.odt, .docx) |
| @xmldom/xmldom | ^0.8.13 | XML parsing (ODT conversion) |
| mammoth | ^1.8.0 | .docx and .dotx to HTML |
| word-extractor | ^1.0.4 | Text from legacy .doc |
| lucide | ^1.31.0 | Toolbar icons |
Licences not read from files; generally MIT or Apache-2.0 for these libraries [I].

## 8. Known limitations and open issues
- GitHub issues could not be read (repo page not found when fetched). No changelog.
- Documented limits: .doc text only; .xls rich styling limited; .odt colours and layout not reproduced; web editors (vscode.dev, github.dev) unsupported; sorting only on sheets with unique text headers; Open in desktop is Windows and macOS only and local files only; Excel opens .psv, .tab, .txt as single column unless text import is used; edits in Excel to BOM-copied text files go to the copy.
- Not viewable: PowerPoint, PDF, CSV in grid (only hand-off to Excel).
- Not shown (inferred): Word headers, footers, comments, tracked changes; Excel charts and images.

## 9. Unusual or unique
- Treats spreadsheets as data: filter bar with AND conditions, per-column value checklist, data profile, Profile Card with PNG export, Record view, Tail 10, header-row pinning and table auto-detection, columns colours, focus cell.
- Folder galleries with thumbnails for Excel and Word files.
- Colour-blind-safe forced themes (Okabe-Ito) with contrast tests.
- Per-workbook view state restore.
- Drag a sheet tab out to open it in a new VS Code window.
- Export to Markdown table and JSON array in addition to CSV, TSV, PSV.
- Open in Excel, Word, PowerPoint Desktop buttons with UTF-8 BOM safety copy.
- Small package (0.8 MB) for the feature set.
