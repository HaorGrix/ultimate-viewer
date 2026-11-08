# Feature inventory: Spreadsheet Viewer / Excel Viewer (GrapeCity.gc-excelviewer)

Source: Marketplace vsix 4.2.67 unpacked at work/GrapeCity.gc-excelviewer/extension, GitHub API. Tags: [doc] readme.md / changelog.md, [code] dist/extension.js, out/csv.js, out/excel.js, [inf] inferred. Note: the display name is now "Spreadsheet Viewer" (formerly Excel Viewer).

## 1. Identity

| Field | Value | Source |
|---|---|---|
| Id | GrapeCity.gc-excelviewer | package.json |
| Display name | Spreadsheet Viewer | package.json |
| Publisher | GrapeCity (MESCIUS) | package.json, LICENSE.txt |
| Version | 4.2.67 | package.json |
| VSIX size / files | 3,933,532 bytes / 66 files | download |
| Min VS Code | ^1.63.0 | package.json |
| Activation | onCommand csv.preview, excel.preview; onLanguage plaintext, csv, tsv, excel; onWebviewPanel gc-excelviewer-csv, -excel, -csv-preview, -excel-preview; onCustomEditor gc-excelviewer-csv-editor, -excel-editor | package.json |
| Web extension | Yes, browser entry ./dist/extension (same bundle); works on vscode.dev [doc readme] | package.json |
| Capabilities | untrustedWorkspaces supported true; virtualWorkspaces true | package.json |
| Licence | "SEE LICENSE IN LICENSE.txt": MIT text with MESCIUS copyright; the bundled Wijmo library is commercial (see 7) | LICENSE.txt |
| Last update | 2026-11-04 (4.2.67) | Marketplace API, changelog |
| Installs | about 6.85 million, rating 3.35 (159 ratings) | Marketplace API |
| Repo | https://github.com/wijmo/gc-excelviewer (54 stars, 28 open issues) | package.json, GitHub |
| Maintenance status | readme top banner: "This extension is no longer actively maintained", recommends Mescius SpreadJS XLSX Editor | readme.md |

Changelog, last 12 months (changelog.md): 4.2.67 (2026-11-04) updated Wijmo license; 4.2.66 (2026-06-04) updated README and plugin name; 4.2.65 (2025-03-17, listed out of order) updated Wijmo license; 4.2.64 (2025-08-15) updated Wijmo license; 4.2.63 (2025-04-02) updated Wijmo license. No functional change in 12+ months. Older: 4.2.62 redesigned info bubble; 4.2.61 setting to show/hide info bubble; 4.2.58 fixed multiline CSV cell edit/delete; 4.2.55 paste into cell fixes; 4.2.54 regex separator fix; 4.2.53 removed nag screen, editing features stable.

## 2. package.json contributes

Keys: languages, commands, menus, keybindings, customEditors, configuration.

### Identity fields (package.json)
- name: gc-excelviewer
- displayName: Spreadsheet Viewer
- publisher: GrapeCity
- version: 4.2.67
- license: SEE LICENSE IN LICENSE.txt
- preview: False
- homepage: https://github.com/wijmo/gc-excelviewer/blob/master/README.md
- engines: {'vscode': '^1.63.0'}; categories: ['Other']; keywords: ['CSV', 'Excel', 'spreadsheet', 'viewer', 'vscode']
- extensionKind: None; capabilities: {'untrustedWorkspaces': {'supported': True}, 'virtualWorkspaces': True}; extensionDependencies: None; extensionPack: None
- repository: {'type': 'git', 'url': 'https://github.com/wijmo/gc-excelviewer.git'}; bugs: {'url': 'https://github.com/wijmo/gc-excelviewer/issues'}
- main: ./dist/extension; browser: ./dist/extension; activationEvents: ['onCommand:csv.preview', 'onCommand:excel.preview', 'onLanguage:plaintext', 'onLanguage:csv', 'onLanguage:tsv', 'onLanguage:excel', 'onWebviewPanel:gc-excelviewer-csv', 'onWebviewPanel:gc-excelviewer-excel', 'onWebviewPanel:gc-excelviewer-csv-preview', 'onWebviewPanel:gc-excelviewer-excel-preview', 'onCustomEditor:gc-excelviewer-csv-editor', 'onCustomEditor:gc-excelviewer-excel-editor']
- contributes keys: ['languages', 'commands', 'menus', 'keybindings', 'customEditors', 'configuration']

### customEditors
|viewType|displayName|priority|selectors|
|--|--|--|--|
|gc-excelviewer-csv-editor|CSV Editor|option|[{'filenamePattern': '*.csv'}, {'filenamePattern': '*.tsv'}, {'filenamePattern': '*.tab'}]|
|gc-excelviewer-excel-editor|Excel Editor|default|[{'filenamePattern': '*.xlsx'}, {'filenamePattern': '*.xlsm'}]|

### commands
|id|title|category|icon|enablement|keybinding|
|--|--|--|--|--|--|
|csv.preview|Open Preview|CSV|{'light': './img/Preview.svg', 'dark': './img/Preview_inverse.svg'}||shift+ctrl+v (mac shift+cmd+v) when editorLangId == csv; shift+ctrl+v (mac shift+cmd+v) when editorLangId == tsv; shift+ctrl+v (mac shift+cmd+v) when editorLangId == 'csv (semicolon)'; shift+ctrl+v (mac shift+cmd+v) when editorLangId == 'csv (pipe)'|
|excel.preview|Open Preview|Excel|{'light': './img/Preview.svg', 'dark': './img/Preview_inverse.svg'}||shift+ctrl+v (mac shift+cmd+v) when editorLangId == excel|
|csv.clearState|Clear Preview State|CSV||||
|csv.refresh|Refresh|CSV||||

### keybindings
|command|key|mac|when|
|--|--|--|--|
|excel.preview|shift+ctrl+v|shift+cmd+v|editorLangId == excel|
|csv.preview|shift+ctrl+v|shift+cmd+v|editorLangId == csv|
|csv.preview|shift+ctrl+v|shift+cmd+v|editorLangId == tsv|
|csv.preview|shift+ctrl+v|shift+cmd+v|editorLangId == 'csv (semicolon)'|
|csv.preview|shift+ctrl+v|shift+cmd+v|editorLangId == 'csv (pipe)'|

### menus (grouped; variants = number of when clauses, usually one per language id)
|menu|command|group|variants|first when|all language ids in when|
|--|--|--|--|--|--|
|explorer/context|excel.preview|navigation|1|resourceLangId == excel||
|explorer/context|csv.preview|navigation|4|resourceLangId == csv|['csv', 'csv (pipe)', 'csv (semicolon)', 'tsv']|
|editor/title|excel.preview|navigation|1|editorLangId == excel||
|editor/title|csv.preview|navigation|4|editorLangId == csv|['csv', 'csv (pipe)', 'csv (semicolon)', 'tsv']|
|editor/title/context|excel.preview|navigation|1|resourceLangId == excel||
|editor/title/context|csv.preview|navigation|4|resourceLangId == csv|['csv', 'csv (pipe)', 'csv (semicolon)', 'tsv']|
|commandPalette|csv.preview|navigation|4|editorLangId == csv|['csv', 'csv (pipe)', 'csv (semicolon)', 'tsv']|

### languages
|id|aliases|extensions|filenames|filenamePatterns|firstLine|
|--|--|--|--|--|--|
|csv|['CSV']|['.csv']|None|None|None|
|tsv|['TSV']|['.tsv', '.tab']|None|None|None|
|excel|['Excel']|['.xlsx', '.xlsm']|None|None|None|

### configuration
|key|type|default|enum|description|
|--|--|--|--|--|
|excel-viewer.showInfo|boolean|true||Specifies whether an information bubble will be shown under the preview window. The information describes which DataGrid is used in this extensions and links to more information.|
|csv-preview.separator|string|","||Specifies the separator used in a CSV file (normally , but also ; is common).|
|csv-preview.quoteMark|string|"\""||Specifies the optional character used to surround individual values in a CSV file.|
|csv-preview.hasHeaders|boolean|true||Specifies whether the first row in a CSV file represents column headers.|
|csv-preview.capitalizeHeaders|boolean|true||Specifies whether column headers in CSV files are capitalized.|
|csv-preview.resizeColumns|string|"none"|['all', 'first', 'none']|Specifies whether columns are automatically resized to fit the data for CSV files.|
|csv-preview.lineNumbers|string|"none"|['none', 'ordinal', 'source']|Specifies whether to display line numbers for CSV files.|
|csv-preview.commentCharacter|string|"#"||Specifies the character used to mark comment lines in CSV files.|
|csv-preview.skipComments|boolean|false||Specifies whether lines that begin with the comment character should be omitted from the CSV preview.|
|csv-preview.formatValues|string|"always"|['always', 'never', 'unquoted']|Specifies whether to format numeric values in CSV files, or to treat them as strings.|
|csv-preview.numberFormat|string|"g2"||Specifies a [.NET-style format string](https://docs.microsoft.com/en-us/dotnet/standard/base-types/standard-numeric-format-strings) used to format numeric columns in CSV files.|
|csv-preview.openStdin|boolean|false||Specifies whether text piped to stdin is automatically opened as a CSV preview.|

<!-- counts commands=4 settings=12 editors=2 -->

### dependencies
{"dependencies": {"path-browserify": "^1.0.1", "vscode-uri": "^3.0.2"}, "devDependencies_count": 12}

Commands registered in code but only reachable by palette: csv.clearState "CSV: Clear Preview State" and csv.refresh "CSV: Refresh" [package.json].

## 3. File types

| Type | How it opens | What it shows |
|---|---|---|
| .xlsx, .xlsm | Custom editor "Excel Editor" (priority default; clicking a file opens it) and command "Excel: Open Preview" | Wijmo FlexSheet with sheet tabs at the bottom |
| .csv, .tsv, .tab | Custom editor "CSV Editor" (priority option, via "Open With") and command "CSV: Open Preview" (editor title icon, Explorer menu, palette, shift+ctrl+v / shift+cmd+v) | Wijmo FlexGrid |
| Any text file open in the built-in editor (plaintext) | Right click then Open Preview or palette "CSV: Open Preview" | treated as CSV using csv-preview.separator |
| csv (semicolon), csv (pipe) language ids | Preview commands appear | CSV grid |
| stdin | setting csv-preview.openStdin opens text piped to code as CSV preview [doc, code "openStdin"] | CSV grid |

Not supported: .xls (binary), .ods, .xlsb [inf: only xlsx/xlsm selectors]. Issue #31 reports failed OOXML render.

## 4. UI features

CSV grid (FlexGrid) [doc readme, code out/csv.js]
- Click header sorts ascending then descending; Shift+click adds secondary sort column; Ctrl+click removes sort for that column; "Clear Preview State" removes all sort/filter criteria.
- Column filter (FlexGridFilter control with value list and condition editor) on each column [code out/csv.js line 19; doc "supports sorting and filtering"].
- Column resizing and dragging (allowDragging) [code]; setting resizeColumns all/first/none auto-sizes.
- Row numbers: lineNumbers none / ordinal / source (source file line number) [setting].
- Header options: hasHeaders, capitalizeHeaders (note issue #27 asks to keep original case).
- Numeric type inference from first data row; numberFormat .NET style (default g2); formatValues always / never / unquoted [doc "Numeric Formatting"].
- Comment lines: commentCharacter regex (default #), skipComments [doc].
- Separator, quote mark and comment character are regular expressions (e.g. [,;], \\|, \t, /{2}) [doc "Regular Expression Settings"].
- Cell selection, copy (standard FlexGrid clipboard); paste into cell is supported in the editor (changelog 4.2.55) though issue #11 reports gaps.
- Info bubble under the preview naming Wijmo FlexGrid with a link; hidden by excel-viewer.showInfo=false [doc/code].
- Persistent per-file, per-workspace state: column widths, sort/filter criteria, data types, format strings, scroll bar positions (CSV); selected sheet index, sort/filter criteria, scroll positions (XLSX) [doc "Persistent Data"].
- Theme adaptation to VS Code light/dark/high contrast [doc "Theme Support"].
- CSV editor mode (custom editor): edit cells, add rows through the "new row" (AddNew) row marked with *, delete rows, save, undo, redo, hot exit via backupCustomDocument [doc, changelog 4.2.55, code "saveCustomDocument", "backupCustomDocument"].

Excel grid (FlexSheet) [doc, code out/excel.js]
- Sheet tabs navigation if multiple sheets; selected sheet persisted.
- Sorting (ColumnSortDescription) and filtering (filterDefinition) per sheet [code].
- Reads values, basic formatting and formulas results through Wijmo FlexSheet xlsx import (wijmo.xlsx, JSZip) [inf].
- Editing and save for xlsx: stated in changelog "Editing features for CSV/Excel files are now part of the stable version" (4.2.53); no add/remove/rename sheets (issue #9).
- No charts, images or pivot support documented [inf].

Toolbar and menus: editor title "Open Preview" icon (Preview.svg light/dark); Explorer and tab context menus; palette. No custom toolbar inside the webview beyond the grid [code].
Status bar: none [code grep].
Messages: "Open a CSV file first to show a preview.", "Use the explorer context menu or editor title menu to preview Excel files." [code dist/extension.js].
Localisation: none found [vsix listing: no nls files].

## 5. Editing, save, limits

- CSV editing via custom editor with save, undo/redo, hot exit; the Open Preview command is read-only [doc].
- Multiline cell edit fixes in 4.2.58. Pasted text and rightmost-cell issues fixed 4.2.55.
- No documented row/size limit; whole file loaded into the webview [inf]. Issue #10 "Cannot save update to cells" is the most discussed bug.
- Settings changes update open previews automatically, except persisted types and formats which need Clear Preview State [doc].

## 6. Security and privacy

- Telemetry: none found in dist/extension.js, out/csv.js, out/excel.js [code grep].
- Network: no fetch/XHR in extension code; only comment URLs. The Wijmo license key is embedded; historically a "nag screen" was removed in 4.2.53 and license strings refreshed yearly [changelog]. Issues #19, #5, #12, #13 concern license validity messages [GitHub].
- CSP: default-src 'none'; style-src cspSource 'unsafe-inline'; script-src cspSource 'unsafe-inline' [code dist/extension.js]. retainContextWhenHidden used (3 occurrences) [code].
- Workspace trust: declares untrustedWorkspaces supported true and virtualWorkspaces true [package.json].
- Hostile files: parsed with regex splitting (out/csv.js lines 275-278 cite StackOverflow regex) in webview; user-supplied separator regex is used directly, so a pathological regex setting could cause slow parsing [inf].
- SQL: not applicable.

## 7. Dependencies (bundled in out/)

| Library | Version | Licence | Use |
|---|---|---|---|
| Wijmo (many modules: core, grid, grid.filter, grid.sheet, grid.xlsx, xlsx, input, nav, chart.*, olap, viewer, pdf, barcode, gauge, odata, rest, cloud and more) | 5.20213.824 | Commercial MESCIUS/GrapeCity product; embedded license key | FlexGrid and FlexSheet; most modules shipped but unused [code listing] |
| JSZip | 2009-2014 era, in out/jszip.min.js | MIT or GPLv3 dual | xlsx unzip |
| path-browserify ^1.0.1, vscode-uri ^3.0.2 | package.json | MIT | path handling for web build |

## 8. Known limitations and open issues

GitHub open issues by comment count (last line is repo stats):

#10 [6c] Cannot save update to cells
#22 [3c] Request to Publish the latest version of Excel Viewer extension on open-vsx.org
#19 [2c] The Wijmo license in this application is invalid
#30 [1c] Column ordering can't be cleared
#21 [1c] [Mac] conflict issue with CSV Editor and Rainbow CSV
#20 [1c] Bug Report:  Persistent Sorting in Preview
#16 [1c] Removing Filters
#11 [1c] Cannot Paste Value of Cell In CSV File
#7 [1c] Option csv-preview.numberFormat does not work.
#6 [1c] Is it possible to publish vsix files for installing offline？
#5 [1c] Extension requires a license, no way to provide license to settings.
#3 [1c] Automatically detect CSV separator
#31 [0c] Failure to render OOXML.
#28 [0c] can't find text not in view
#27 [0c] column names should be displayed in original case
#26 [0c] branding bar color
#25 [0c] error if the separator is set as pipe : | => each character is then placed in a different column
#24 [0c] 预览字体太小，跟窗口不匹配，希望可以支持调节或者缩放
#18 [0c] Unexpected value change for formatted large numbers
#17 [0c] Toggle preview for CSV files
#15 [0c] `&nbsp;` after first column name
#13 [0c] Need to verify License is really MIT
#12 [0c] Plugin serial number issue
#9 [0c] Excel Editor - Add the ability to add, remove and rename sheets
#8 [0c] CSV Preview / CSV Editor - Add a function to export / convert a .csv file to an .xlsx file
#4 [0c] Modify cell, but the result is unexpected
stars=54 open_issues=28 pushed=2026-06-05T15:15:29Z license=NOASSERTION archived=false

Themes: licensing (#19, #5, #12, #13, #22, #6), saving and edits (#10, #4, #11, #18), sorting/filter state (#30, #20, #16), missing features (#8 export csv to xlsx, #9 sheet management, #3 auto-detect separator, #17 toggle preview, #28 search, #24 font zoom), separator regex bug (#25).

## 9. Unusual or unique

- Only extension in the set that opens real .xlsx with sheet tabs.
- Separator, quote and comment settings accept regular expressions.
- Per-file persisted grid state (widths, sort, filter, formats, scroll).
- Ships roughly 50 unused Wijmo modules, which explains the 3.9MB size.
- Declared unmaintained by its owner (banner) while still receiving yearly license-refresh releases.
