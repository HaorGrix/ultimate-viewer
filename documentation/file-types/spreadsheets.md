# Spreadsheets: Excel, OpenDocument and delimited text

Part of the [File Types Reference](../File-Types-Reference.md). Terms are in the [Glossary](../Glossary.md). Sources are named in brackets.

Five extensions share one viewer, "spreadsheet" (see src/webview/spreadsheetView.js, the list `FORMATS`): `.xlsx`, `.xls`, `.ods`, `.csv` and `.tsv`. The grid, the toolbar and the keyboard behave the same; what differs is whether the file can be edited, how it is read and how it is saved. A delimited text file (CSV, TSV) is plain text where a comma or a tab separates the cells.

## The shared grid {#grid}

The grid is drawn on demand: only the cells that are on screen exist as page elements, so a sheet with a million rows opens as fast as a small one. Large scroll heights are mapped onto the scrollbar (the browser cannot make an element taller than about 17 to 33 million pixels; the grid stays under 16 million) (see src/webview/sheetWindow.js). Rows are 24 pixels high and columns 100 pixels wide unless the file says otherwise. The grid has the role "grid" and the label "Spreadsheet grid" and is multi-selectable; each cell is a gridcell with row and column index, merged cells carry their spans, and `aria-activedescendant` follows the active cell. A single cell shows at most 32,768 characters followed by "…".

### Header controls (global header)

| Control | Id | What it does |
|---|---|---|
| Save | global-tb-save | Saves (same as Ctrl+S). Shown for editable sheets. The spreadsheet has no Edit button: it is editable as soon as it opens, when the file type and settings allow it. |
| Refresh, Copy link, Print, Hidden, Changes | see the main reference | Common to all types. |

### Toolbar (shown when editable; in read-only mode only the last group, sort, filter and search, remains)

| Control | Id | What it does |
|---|---|---|
| Undo | tb-undo | Undo (title says Ctrl+Z). Up to 50 steps are kept. |
| Redo | tb-redo | Redo (title says Ctrl+Y). |
| Font Family | tb-font-family | Arial, Inter, Roboto, Segoe UI, Times New Roman, Courier New, Georgia, Verdana. A font used by the cell but missing from the list is added so the box never shows a wrong value. |
| Font Size | tb-font-size | 8, 9, 10, 11, 12, 14, 16, 18, 20, 24. |
| Bold, Italic, Underline, Strikethrough | tb-bold, tb-italic, tb-underline, tb-strike | Toggle for the selected cells, judged by the active cell. The titles mention Ctrl+B, Ctrl+I and Ctrl+U, and the keys work: Ctrl or Cmd with B, I or U presses the matching button unless the sheet is read-only or the button is disabled (src/webview/spreadsheetView.js). |
| Text Color | tb-text-color-btn (opens the colour box tb-text-color) | Font colour. The small bar under the button shows the active cell's colour. |
| Fill Color | tb-fill-color-btn (tb-fill-color) | Solid cell fill. |
| Align Left, Align Center, Align Right | tb-align-left, tb-align-center, tb-align-right | Horizontal alignment. |
| Text Wrap | tb-wrap | Toggles wrapping. |
| Merge Cells (Select a range first) | tb-merge | Merges the selected range, or unmerges it when exactly that range is merged. Refused while a sort or filter is active: "Clear the sort and filter before merging cells." |
| Insert Row Below / Delete Selected Row | tb-add-row, tb-del-row | Row insert and delete. |
| Insert Column Right / Delete Selected Column | tb-add-col, tb-del-col | Column insert and delete. Row and column changes drop any active sort and filter. |
| Sort ascending / Sort descending | tb-sort-asc, tb-sort-desc | Sorts the view by the active cell's column. The file is not changed. |
| Freeze header row | tb-freeze | Keeps row 1 in view while scrolling (aria-pressed). |
| Filter this column | tb-filter-input | Shows only rows whose cell in the active column contains the typed text. A line in the status bar says "N of M rows shown". |
| Clear filters | tb-sort-clear | Clears sort and filter. |
| Search data in sheet... | sheet-search-input | Search box (see Search). |
| Search results | sheet-search-results | Text such as "Match 2 of 14 (14 matches)", "No matches", "200000+ matches", or "Searching… N%". |

A change of formatting applies to every cell of the selection; the toolbar reflects the active cell (font, size, bold, italic, underline, strike, colours, alignment, wrap). The formula bar (id formula-bar) shows the active cell name (id formula-cell-indicator, for example A1) and its content (formula-input, placeholder "Enter text or formula..."). Pressing Enter in it writes the value to the active cell; the bar is inert in read-only mode.

### Status bar

| Status text | What it shows |
|---|---|
| Selected: {range} (id status-selection-info) | The selected cell or range, such as B2:D9. "No selection" at the start. |
| Count, Sum, Avg, Min, Max (ids status-stat-count, status-stat-sum, status-stat-avg, status-stat-min, status-stat-max) | Shown as "Count: N", "Sum: N", "Avg: N", "Min: N", "Max: N" (rounded to 3 decimals) when more than one cell is selected; Sum, Avg, Min and Max only when at least one selected cell is a number. Large selections (over 20,000 cells) show "Calculating…" and are counted in short slices so the page stays responsive; a new selection cancels the old count. |
| status-view-info | Messages: "N of M rows shown" while a filter is active, "Filtering… N%", "Sorting… N%", "Large file: formatting and row or column changes are off.", "Only the first 1048576 rows are shown. The file is read-only.", "Too many cells selected. Select fewer than 250000." |
| Sheet tabs (id sheet-tabs) | Hidden when there is one sheet. Otherwise tabs with role "tab", arrow keys, Home, End, Enter and Space to move, one tab stop. Selecting a tab clears sort, filter and search of the new sheet. |

### Keyboard

| Key | What it does |
|---|---|
| Arrow keys | Move the active cell. With Shift the selection extends. |
| Ctrl+Arrow (Cmd on Mac) | Jump to the edge of a block of data. |
| Home / End | First / last column of the row. |
| Ctrl+Home / Ctrl+End | First cell / last cell of the data. |
| Page Up / Page Down | One screen up or down. |
| Ctrl+A | Select every cell. |
| Tab / Shift+Tab | Next / previous cell. |
| Enter | Start editing the active cell (editable sheets). While editing, Enter saves the edit and moves down; Escape cancels it. |
| F2 or typing | Not bound; use Enter or double-click to edit. Typing does not start an edit. |
| Delete or Backspace | Clears the selected cells. |
| Double-click | Starts editing the cell. |
| Ctrl+C, Ctrl+X | Copy or cut the selection as tab-separated text. Cells with tabs, quotes or line breaks are wrapped in quotes. At most 250,000 cells at once. |
| Ctrl+V | Pastes tab-separated text into the grid from the active cell. Pasting is refused in read-only mode. |
| Ctrl+Z / Ctrl+Y | Undo and redo through the editor's own Edit commands. |
| Enter in the search box | Next match. Shift+Enter: previous match. |
| Drag on cells; Shift+click | Select a range; the grid scrolls on its own when you drag past the edge. |
| Click a column letter or row number | Selects the whole column or row. |
| Drag the edge of a column header or row number | Resizes (columns not below 40 pixels, rows not below 18 pixels). |

The cell editor is a text box named "Edit cell {cell}" (for example "Edit cell B7").

### Search

The box looks for the typed text (trimmed, case-insensitive, as part of a cell's text) in every cell of the current sheet as you type. Matching cells are highlighted. The search keeps up to 200,000 matches ("200000+ matches" appears). Enter moves to the next match and wraps. Sheets larger than 20,000 rows search in slices and show "Searching… N%" (see src/webview/sheetGrid.js).

### Cell values and editing rules

- Typing a plain decimal number stores a number; "007", "0x10" and "1e3" stay text. Text starting with `=` is stored as a formula. A date cell stays a date when the new text is still an ISO date. A link cell keeps its link.
- The viewer does not calculate formulas. A formula cell shows the result stored in the file; a formula with no stored result (for example one you typed) shows its text as `=FORMULA`. Dates are shown as ISO text (`2026-11-08`, or with a time and `Z`).
- Editing a cell and leaving it unchanged does not mark the file as changed.
- Each cell edit is stored as a small before and after record, so undo is cheap; inserting or deleting rows and columns and merging keep a snapshot of the whole workbook, limited to 64 MB of snapshots.

### Limits and safety (all spreadsheet types)

| Limit | Value | At the cap |
|---|---|---|
| Load limit | `maxFileSizeMB` (100 MB default) | "{name} is {size} MB, above the {limit} MB limit. Raise \"ultimateViewer.maxFileSizeMB\" to open it." |
| Inflated size of an xlsx package | 512 MB | Refused: "This archive expands to more than 512 MB and is too big to open here". |
| Cells per command (copy, cut, paste, delete, format) | 250,000 | "Too many cells selected. Select fewer than 250000." |
| Ask AI excerpt read | 200,000 characters | Cut. |
| Print | 20,000 rows and 60 columns | "The rest of this sheet is not printed." |
| Page rights | Spreadsheet pages are the only ones that allow `unsafe-eval` (needed by the Excel library) along with WebAssembly; PDF never gets it (see src/html.ts). | |

## Excel workbook (.xlsx) {#xlsx}

**Detection.** The content decides: a zip with `xl/workbook.xml` (see src/webview/formats.js). A password-protected workbook (old container with `EncryptionInfo` and `EncryptedPackage`) asks for the password first (see [documents.md](documents.md#office-password)).

**What you see.** All sheets as tabs, cell formatting (fonts, sizes, bold and so on, colours, borders, alignment, wrap, merged cells, column widths and row heights), the formula bar and the grid above. The file is read with ExcelJS; if ExcelJS cannot read the workbook, SheetJS tries and only the values are shown (a console warning is logged).

**View or edit.** Editable when `allowEditing` is on (Save button, Ctrl+S, Save As).

**Saving is lossy.** The workbook is written again from what the viewer holds, so charts, pivot tables, macros and some conditional formats can be lost. Every time you save over the original file, when `ultimateViewer.confirmLossySave` is on (default), a modal asks: "Save over the original XLSX file? Workbooks are rewritten by the viewer. Charts, pivot tables, macros and some conditional formats can be lost." with the buttons Save and Save As Copy. Save As Copy opens the editor's Save As dialog. If the file changed on disk after it was loaded, a modal asks "{name} changed on disk after you opened it. Overwrite it with your version?" with Overwrite (see src/viewerProvider.ts). A second save without edits reuses the same bytes.

**Safety.** An xlsx whose parts would inflate past 512 MB is refused before ExcelJS sees it.

**Headless extraction.** Cell values as formatted, formulas, merged cells, hidden sheets marked; not covered: comments and notes, charts and images, pivot tables (see src/extract/extractors/sheet.ts). **Hidden-content scan.** Hidden and very hidden sheets, hidden rows and columns that hold values, comments, white-on-white cells, number formats that hide values, defined names, external links and data connections, data validation messages and more; not covered: conditional-format colours, formula results, charts (see src/webview/hidden/excelScan.js). **Review diff.** Cell by cell per sheet ("Changed cells", "Changed sheets"), capped at 200,000 rows (see src/review/compare.ts).

## Legacy Excel (.xls) {#xls}

**Detection.** A legacy container (OLE) whose name ends in `.xls` or `.xlsx` is treated as Excel (see src/webview/viewer.js). The sheets are read by SheetJS: the **values only** become cells; formatting is not kept.

**Read only.** The host never lets `.xls` be edited. The editing toolbar groups are hidden; sort, filter, freeze and search remain. A password-protected `.xls` ends on the preview page with "This file is password-protected. Ultimate Viewer cannot open it. Open it with the app that made it, or save an unprotected copy to view it here."

**Hidden-content scan.** Hidden sheets, hidden rows and columns, comments, hiding number formats, macro presence, document properties; some checks (styles, hidden rows in some old files) are not done (see src/webview/hidden/excelScan.js). **Headless extraction.** Values with sheet, range and row selectors.

## OpenDocument spreadsheet (.ods) {#ods}

**Detection.** The zip's `mimetype` says spreadsheet. A password-protected ODS asks for the password like other OpenDocument files (see [documents.md](documents.md#odt)).

**What you see.** Each table as a sheet, with the cell values only (text, numbers, repeated rows and columns, limited to 256 sheets). If our reader finds no tables it tries SheetJS. Formatting is not shown.

**Read only.** Like `.xls`. **Hidden-content scan.** Hidden sheets and collapsed or filtered rows that hold text, cell annotations, tables linked to other files, document properties, macros by name; not hidden columns or styles.

## Comma-separated text (.csv) and tab-separated text (.tsv) {#csv}

**Detection.** The extension decides (text files can only be told apart by name): for a text file named `.csv` or `.tsv` the viewer uses the spreadsheet viewer (see src/webview/viewer.js). A CSV or TSV is read as text: UTF-8, or UTF-16 when a byte order mark says so, and Windows-1252 when the bytes are not valid UTF-8. The first sheet is called "Sheet1", and the file's line ending (LF or CRLF) and byte order mark are remembered and used when saving. A name that says `.csv` but whose content is really a spreadsheet package is shown as a spreadsheet; saving it writes text if it has one sheet, and **refuses** if it has more sheets: "This file is named .csv but is really a spreadsheet with N sheets. Saving it as text would lose the other sheets. Rename it to .xlsx to save it." (see src/webview/sheetIO.js).

**Small files (1 MiB or less).** Loaded by SheetJS as a one-sheet workbook with the full toolbar. Saving writes quoted text and keeps the line ending and BOM.

**Large files (over 1 MiB).** Opened as a "text table" (see src/webview/sheetText.js): the file is decoded and scanned in short slices (never more than about 30 ms between two pauses) while a progress bar reads "Reading rows… N%" (role status, a progress element labelled "Loading rows"). Only a row index is built (one 32-bit offset per row), so a million-row file costs the decoded text plus about 4 MB. A cell is cut out of its row when the grid draws it; edits live in a small overlay. Formatting and row or column changes are switched off ("Large file: formatting and row or column changes are off."). Saving writes every untouched row byte for byte and quotes only the rows you edited. Sorting and filtering use a cooperative merge sort that yields to the page.

**Row and column limits.** At most 1,048,576 rows and 16,384 columns (the Excel limits). A file with more rows shows only the first 1,048,576 and is **read only** with the message "Only the first 1048576 rows are shown. The file is read-only."

**Saving.** Always as text: `.csv` with commas, `.tsv` with tabs. No lossy warning (the confirmation only applies to xlsx).

**Headless extraction.** Cell values; formulas are not applicable (see src/extract/extractors/csv.ts). **Review diff.** Cell comparison for both, capped; a file too large says "Too large to compare." with "Limit: {cap} {unit}." **Hidden-content scan.** CSV and TSV are plain text: invisible and zero-width characters, Unicode tag characters, text direction controls, look-alike letters, long runs of blank space and instruction-like wording.

## Features common to all five {#common}

- **Print.** The sheet as it is on screen (in its current sort and filter) as a table with column letters and row numbers; landscape when it has more than 8 columns; up to 20,000 rows and 60 columns (see src/webview/printProviders.js).
- **Go to a place and Copy link.** `#Sheet1!B7`, `#'My Sheet'!B7:D9`, `#sheet=Sales&cell=B7` for workbooks; `#row=3&column=2` for CSV and TSV. Messages: "Could not find the sheet {name}. The workbook has {count} sheets." and "Could not find {cell}. The sheet has {rows} rows and {cols} columns." Copy link copies the active cell or range (CSV: row and column, in source row numbers) (see src/webview/spreadsheetView.js).
- **Ask AI.** The selected cells as tab-separated text with the sheet name and the A1 range. A lone cell is sent only when asked for with the Alt+Shift+A shortcut.
- **Remembered place.** Sheet, active cell and selection end are restored when a hidden tab comes back.
- **Live refresh.** The file is read again when it changes on disk, and the place is kept.
- **Languages.** English and Bengali for every label above.
- **Accessibility.** Grid, rowgroup, columnheader, rowheader and gridcell roles, aria-rowcount and aria-colcount for the full size, aria-selected on selected cells, a progress bar with a name while rows are read, filter, sort and search progress in text, and sheet tabs that are a real tab list with a single tab stop.

## Format choices and the data profile for CSV and TSV {#gap-a}

The tools strip under the toolbar (src/webview/sheetToolsUi.js) has Profile and, for CSV and TSV, Format. Format sets encoding, separator, quote and header row (src/webview/csvDialect.js). Automatic detection of the separator looks at the first 30 lines (outside quotes) among comma, semicolon, tab and pipe. Any non-default choice converts the text to plain comma text in memory and shows it read-only with a note; the save path does nothing in that state, so the file on disk keeps its bytes. Reset to automatic returns to the normal editable view. The choice is part of the remembered view state. Rows are cut at 1,048,576 and cells at 20 million. Bytes that are invalid in the chosen encoding show as the replacement character and a note says so.

Profile reads the first 100,000 rows of the open sheet as text (numbers, booleans and ISO dates are recognised from the text) and uses the first row as names when the header is on or the first row looks like titles.
