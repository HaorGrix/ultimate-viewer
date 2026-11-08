# Feature inventory: Edit CSV (janisdd.vscode-edit-csv)

Source: Marketplace vsix 0.11.9 unpacked at work/janisdd.vscode-edit-csv/extension, GitHub API. Tags: [doc] documented in readme.md, [code] found in code (out/*.js, csvEditorHtml/out/*.js, out/getHtml.js), [inf] inferred.

## 1. Identity

| Field | Value | Source |
|---|---|---|
| Id | janisdd.vscode-edit-csv | package.json |
| Display name | Edit CSV | package.json |
| Publisher | janisdd | package.json |
| Version | 0.11.9 | package.json |
| VSIX size / files | 437,280 bytes / 52 files | download |
| Min VS Code | ^1.70.0 | package.json |
| Activation | onCommand edit-csv.edit, edit-csv.apply, edit-csv.applyAndSave, edit-csv.editWithConfig | package.json |
| Web extension | No browser entry (main ./out/extension.js only). A separate hosted web version exists at https://edit-csv.net [doc readme "Web version"]. Issue #67 requests codespaces/vscode.web support | package.json, readme |
| Licence | MIT | package.json |
| Last update (Marketplace) | 2026-04-03; repo pushed 2026-10-19 | Marketplace API, GitHub |
| Installs | about 2.55 million, rating 4.73 (114 ratings) | Marketplace API |
| Repo | https://github.com/janisdd/vscode-edit-csv (286 stars, MIT, 26 open issues) | package.json, GitHub |
| Changelog | No CHANGELOG file in the vsix; readme lists version notes (0.0.11 corruption bug above 1MB, 0.1.0 context menu, 0.10.0 dragToAutoFill default excelLike). No per-release changelog for the last 12 months in the package | readme.md |

## 2. package.json contributes

Keys: languages, commands, menus, configuration. No customEditors (it opens its own webview panel), no keybindings, no views. Commands are also available through the command palette. Hidden command edit-csv.editWithConfig (takes an overwrite config object; activation event only, not in contributes.commands) [code out/extension.js line 79].

### Identity fields (package.json)
- name: vscode-edit-csv
- displayName: Edit CSV
- publisher: janisdd
- version: 0.11.9
- license: MIT
- preview: False
- engines: {'vscode': '^1.70.0'}; categories: ['Other']; keywords: ['CSV']
- extensionKind: None; capabilities: None; extensionDependencies: None; extensionPack: None
- repository: {'type': 'git', 'url': 'https://github.com/janisdd/vscode-edit-csv.git'}; bugs: {'url': 'https://github.com/janisdd/vscode-edit-csv/issues'}
- main: ./out/extension.js; browser: None; activationEvents: ['onCommand:edit-csv.edit', 'onCommand:edit-csv.apply', 'onCommand:edit-csv.applyAndSave', 'onCommand:edit-csv.editWithConfig']
- contributes keys: ['languages', 'commands', 'menus', 'configuration']


### commands
|id|title|category|icon|enablement|keybinding|
|--|--|--|--|--|--|
|edit-csv.edit|Edit CSV|CSV||||
|edit-csv.goto-source|Go to csv source file|CSV||||
|edit-csv.apply|Apply changes to source file|CSV||||
|edit-csv.applyAndSave|Apply changes to source file and save|CSV||||

### menus (grouped; variants = number of when clauses, usually one per language id)
|menu|command|group|variants|first when|all language ids in when|
|--|--|--|--|--|--|
|explorer/context|edit-csv.edit|navigation|16|resourceLangId == csv && !config.csv-edit.hideOpenCsvEditorUiActions|['CSV', 'CSV (semicolon)', 'TSV', 'csv', 'csv (caret)', 'csv (colon)', 'csv (dot)', 'csv (double quote)', 'csv (equals)', 'csv (hyphen)', 'csv (pipe)', 'csv (semicolon)', 'csv (tilde)', 'csv (whitespace)', 'dynamic', 'tsv']|
|editor/title/context|edit-csv.edit|navigation|16|resourceLangId == csv && resourceScheme != csv-edit && !config.csv-edit.hideOpenCsvEditorUiActions|['CSV', 'CSV (semicolon)', 'TSV', 'csv', 'csv (caret)', 'csv (colon)', 'csv (dot)', 'csv (double quote)', 'csv (equals)', 'csv (hyphen)', 'csv (pipe)', 'csv (semicolon)', 'csv (tilde)', 'csv (whitespace)', 'dynamic', 'tsv']|
|editor/title|edit-csv.edit|navigation|16|editorLangId == csv && resourceScheme != csv-edit && !config.csv-edit.hideOpenCsvEditorUiActions|['CSV', 'CSV (semicolon)', 'TSV', 'csv', 'csv (caret)', 'csv (colon)', 'csv (dot)', 'csv (double quote)', 'csv (equals)', 'csv (hyphen)', 'csv (pipe)', 'csv (semicolon)', 'csv (tilde)', 'csv (whitespace)', 'dynamic', 'tsv']|

### languages
|id|aliases|extensions|filenames|filenamePatterns|firstLine|
|--|--|--|--|--|--|
|csv|['CSV']|['.csv']|None|None|None|
|tsv|['TSV']|['.tsv', '.tab']|None|None|None|

### configuration
|key|type|default|enum|description|
|--|--|--|--|--|
|csv-edit.highlightCsvComments|boolean|true||true: the cell/row color is changed if the first cell is a comment, (might have negative impact on performance e.g. for large data sets), false: no additional highlighting (comments are still treated as comments). NOTE that only the first cell value is saved to the csv file.|
|csv-edit.lastRowEnterBehavior|string|"default"|['default', 'createRow'] ['default of handsontable (or lastRowOrFirstRowNavigationBehavior)', 'create a new row']|if one edits a cell in the last row and presses enter what the editor should do (default is to jump to the first row in the next column)|
|csv-edit.lastColumnTabBehavior|string|"default"|['default', 'createColumn'] ['default of handsontable (or lastColumnOrFirstColumnNavigationBehavior)', 'create a new column']|if one edits a cell in the last column and presses tab what the editor should do (default is to jump to the first row in the first column)|
|csv-edit.lastRowOrFirstRowNavigationBehavior|string|"stop"|['wrap', 'stop'] ['the next cell in the first row (or last) should be selected (wrap)', 'the selection should stay the same (stop)']|if a cell in the last row (or first) is selected and one presses arrow down or (enter in cell editor), what should happen?|
|csv-edit.lastColumnOrFirstColumnNavigationBehavior|string|"stop"|['wrap', 'stop'] ['the first cell in the next row should be selected (wrap)', 'the selection should stay the same (stop)']|if a cell in the last column (or first) is selected and one presses arrow right or tab, what should happen?|
|csv-edit.optionsBarAppearance|string|"collapsed"|['expanded', 'collapsed'] ['options bar will always start expanded', 'options bar will always start collapsed']|the appearance of the options bar|
|csv-edit.tryToGuessHasHeader|boolean|false||true: tries to guess if the csv file has a header line, false: not. Note: This only sets the has header option to true, but never to false|
|csv-edit.readOption_hasHeader|string|"false"|['true', 'false'] ['first row is the header row', 'first row is a normal data row']|whether the first data line is a header line|
|csv-edit.readOption_delimiter|string|""||the delimiter to use, empty string to auto detect|
|csv-edit.readOption_delimitersToGuess|array|[",", "\t", "\|", ";", "\u001e", "\u001f"]||the delimiters to guess automatically (in the given order)|
|csv-edit.readOption_comment|string|"#"||the string used as comment, empty string to treat every line as data line (no comments)|
|csv-edit.readOption_quoteChar|string|"\""||the string used to quote fields|
|csv-edit.readOption_escapeChar|string|"\""||the string used to escape the quote character within a field|
|csv-edit.writeOption_hasHeader|string|"false"|['true', 'false'] ['first row is the header row', 'first row is a normal data row']|whether the first data line is a header line|
|csv-edit.writeOption_delimiter|string|""||the delimiter to use, empty string to auto detect|
|csv-edit.writeOption_comment|string|"#"||the string used as comment, empty string to exclude comments|
|csv-edit.writeOption_quoteChar|string|"\""||the string used to quote fields|
|csv-edit.writeOption_escapeChar|string|"\""||the string used to escape the quote character within a field|
|csv-edit.doubleClickColumnHandleForcedWith|number|200||normally the columns are auto sized. If we click on the handle when it has auto size, its width is set to this value (in px). Useful if we have a very wide column (wider than the screen and quickly want to shrink it). Also controls which size is displayed in the context menu for resizing columns.|
|csv-edit.doubleClickRowHandleForcedHeight|number|106||normally the rows are auto sized. If we click on the handle when it has auto size, its height is set to this value (in px). Useful if we have a very tall rows (wider than the screen and quickly want to shrink it). Also controls which size is displayed in the context menu for resizing rows (Default value gives you 5 rows with the default font size).|
|csv-edit.openSourceFileAfterApply|boolean|false||true: opens the source file after apply, false: keep the editor displayed|
|csv-edit.selectTextAfterBeginEditCell|boolean|false||true: select the text inside the cell (note you can also select the cell and start typings to overwrite the cell value), false: cursor starts at the end of the text|
|csv-edit.quoteAllFields|boolean|false||true: to always quote fields, false: not (only if necessary, and respect retainQuoteInformation)|
|csv-edit.quoteEmptyOrNullFields|string|"false"|['true', 'false'] ['quote null, undefined and empty values', 'do not quote null, undefined and empty values']|whether null, undefined and empty values should be quoted (takes precedence over quoteAllFields)|
|csv-edit.initiallyHideComments|boolean|false||true: Initially hides rows with comments found in the table, false: not hide rows with comments|
|csv-edit.enableWrapping|boolean|true||true: cell content is wrapped and the row height is changed, false: no wrapping (content is hidden)|
|csv-edit.initialColumnWidth|integer|0||the initial width for columns, 0 or a negative number will disable this and auto column size is used on initial render|
|csv-edit.autoColumnWidthsIgnoreComments|boolean|true||true: auto sizing columns will ignore comments, false: auto sizing columns will take comments into account|
|csv-edit.retainQuoteInformation|string|"full"|['none', 'determinedByColumns', 'full'] ['do not retain any quote information', 'is determined by the first cell in the same column (as the cell in question)', 'track the quote information for every cell individually']|determines how the quote information is tracked across cells. NOTE: This only sets quotes for cells, but never prevents quotes from being added (so as not to interfere with other quote-related settings)|
|csv-edit.forceQuoteLeadingWhitespace|boolean|false||true: if a csv field begins with whitespace, it should always be enclosed in quotes, false: not|
|csv-edit.forceQuoteTrailingWhitespace|boolean|false||true: if a csv field ends with whitespace, it should always be enclosed in quotes, false: not|
|csv-edit.newColumnQuoteInformationIsQuoted|boolean|false||true: new columns will get true as quote information (also for added columns via expanding), false: new columns will get false as quote information|
|csv-edit.disableBorders|boolean|false||true: borders are set to 0 (in css). This helps if you encounter some border color issues, false: normal borders|
|csv-edit.initiallyFixedRowsTop|number|0||the first X rows are pinned so they will stay in view even if you scroll|
|csv-edit.initiallyFixedColumnsLeft|number|0||the first X columns are pinned so they will stay in view even if you scroll|
|csv-edit.fontSizeInPx|number|16||the font size in px, 0 or -x to sync the font size with the editor, +x to overwrite the font size (changing will rerender the table)|
|csv-edit.showColumnHeaderNamesWithLettersLikeExcel|boolean|false||true: show column names with letters e.g. A, B, ..., Z (like Excel), false: use numbers for column names e.g. 1, 2, ...|
|csv-edit.columnNamesStartIndex|integer|1||When numbers are used for column names (column 1, column 2, ...), the first column number starts with this number|
|csv-edit.shouldWatchCsvSourceFile|string|"yesAndNotify"|['no', 'yesAndNotify', 'yesAndAutoReload'] ['do not watch the source csv file for changes', 'the source csv file is watched for changes and you will be notified if the source file is changed', 'the source csv file is watched for changes and new data is automatically loaded, overwriting existing changes (no undo!)']|if the source csv file should be watched for changes|
|csv-edit.sidePanelAppearance|string|"collapsed"|['expanded', 'collapsed'] ['side panel will always start expanded', 'side panel will always start collapsed']|the appearance of the side panel|
|csv-edit.initialNumbersStyle|string|"en"|['en', 'non-en'] ["decimal separator is '.' e.g. 3.14 Optional thousand separator: ',' e.g. 1,003.14", "decimal separator is ',' e.g. 3,14 Optional thousand separator: '.' e.g. 1.003,14"]|the initial numbers style for the side panel stats and auto fill function|
|csv-edit.insertRowBehavior|string|"keepRowKeepColumn"|['focusFirstCellNewRow', 'keepRowKeepColumn'] ['focus the first cell in the new row', 'keep the currently selected cell']|which cell should be focused or selected when a new row is inserted (above or below)|
|csv-edit.insertColBehavior|string|"keepRowKeepColumn"|['keepRowFocusNewColumn', 'keepRowKeepColumn'] ['we stay in the same row but the cell in the new column is selected', 'keep the currently selected cell']|which cell should be focused or selected when a new column is inserted (left or right)|
|csv-edit.initiallyIsInReadonlyMode|boolean|false||true: table starts in readonly mode, false: normal edit mode|
|csv-edit.hideOpenCsvEditorUiActions|boolean|false||false: hide the edit csv button and the file context menu action to open the editor (useful if you want to call this extension from another extension and show a custom button), true: show them|
|csv-edit.openTableAndSelectCellAtCursorPos|string|"initialOnly_correctRowAlwaysFirstColumn"|['initialOnly_correctRowAlwaysFirstColumn', 'initialOnly_correctRowAndColumn', 'never'] ['(initial only) select the correct row at the cursor position but always select the first column', 'only opens the table at the cursor position (cell) the first time the table is opened', 'never open the table at the cursor position, open the table at the top left corner']|if the table should be opened at the cursor position and select the corresponding csv cell|
|csv-edit.pasteMode|string|"normal"|['normal', 'onlyKeepRowSeparators', 'onlyKeepColumnSeparators', 'ignoreAllSeparators'] ['normal paste (rows and columns are respected)', 'only keep row separators (ignore column separators) (every row will have 1 column)', 'only keep column separators (ignore row separators) (only 1 row will be pasted)', 'always paste into a single cell (ignoring row and column separators)']|the paste mode to use (note that this is done after the cell processing e.g. remove quote escapes)|
|csv-edit.pasteBehavior|string|"overwrite"|['overwrite', 'overwriteExceptEmpty', 'shift_down', 'shift_right'] ['pasting content overwrites the existing content', 'pasting content overwrites the existing content except for empty cells (in the pasting content)', 'pasting content shifts the existing content (cells) down', 'pasting content shifts the existing content (cells) to the right']|the paste behaviour to be used (what should happen to the old content)|
|csv-edit.pasteScrollBehavior|string|"scrollToLastPastedCell"|['scrollToLastPastedCell', 'scrollToFirstPastedCell', 'dontScroll'] ['scrolls to the laste pasted cell', 'scrolls to the first pasted cell', "don't scroll to the pasted cells"]|the scroll behaviour after pasting data|
|csv-edit.fontFamilyInTable|string|"default"|['default', 'sameAsCodeEditor'] ['use the default font', 'use the same font family as the code editor']|sets the font family used in the table|
|csv-edit.showDeleteColumnHeaderButton|boolean|true||true: shows a delete column button in the column header (on hover), false: not|
|csv-edit.showDeleteRowHeaderButton|boolean|true||true: shows a delete row button in the row header (on hover), false: not|
|csv-edit.finalNewLine|string|"sameAsSourceFile"|['sameAsSourceFile', 'add', 'remove'] ['If the source csv file had a new line at the end, the resulting csv will also have one. Otherwise, no final new line will be inserted after the data.', 'Will add a final new line after the csv data', 'Will not write a final new line after the csv data']|Decides how to handle final new lines when writing the csv data back to the source file|
|csv-edit.darkThemeTextColor|string|"#d0d0d0"||the color used for text in the dark theme (some valid css string)|
|csv-edit.lightThemeTextColor|string|"#657b83"||the color used for text in the light theme (some valid css string)|
|csv-edit.convertUrlsToLinkTags|boolean|true||true: if a cell contains url-like text, the urls are displayed as urls and can be clicked on. false: all urls are rendered as normal text|
|csv-edit.dragToAutoFill|string|"excelLike"|['none', 'copyOnly', 'excelLike'] ['Disables drag to auto fill', 'Adds a drag handle for copying data', 'Adds a drag handle for filling data like excel (numbers, months, dates). Defaults to copying if nothing can be interpolated. You can hold down the Alt key to use copying instead of interpolation.']|Determines whether a handle is displayed on the cell to automatically fill the content|
|csv-edit.initiallyHiddenColumnNames|array|[]||Specifies the column names that are to be hidden initially (the first row is used, ignoring comment rows)|
|csv-edit.initiallyHiddenColumnNumbers|array|[]||Specifies the columns (by number) that are to be hidden initially|
|csv-edit.useSaveButtonsAsAdditionalUnsavedChangesIndicator|boolean|true||Determines whether the save buttons should also indicate unsaved changes (true) or not (false)|
|csv-edit.copyColumnHeaderNamesSeparator|string|", "||The string used to join multiple column header names when copying column header names|

<!-- counts commands=4 settings=61 editors=0 -->

### dependencies
{"dependencies": {"@vscode/webview-ui-toolkit": "1.0.0", "dayjs": "1.11.13"}, "devDependencies_count": 25}

## 3. File types

- .csv (language csv) and .tsv, .tab (language tsv) contributed by the extension itself [package.json].
- Menus also show for language ids csv (semicolon), csv (pipe), csv (whitespace), csv (tilde), csv (caret), csv (colon), csv (double quote), csv (equals), csv (dot), csv (hyphen), dynamic csv (these ids come from Rainbow CSV and similar) [package.json menus].
- Other extensions: user adds files.associations to csv [doc]. Unnamed new files: set language mode manually [doc].
- Hard limit: files above 50MB are refused with the message "Open a csv file first to show the csv editor or file too large (> 50MB)" [code extension.js 221].
- The viewer is an Excel-like editable table (Handsontable) of the whole file, opened in a webview beside the source file.

## 4. UI features

Entry points
- Editor title button "Edit CSV" (also editor title context menu and Explorer context menu), hidden when csv-edit.hideOpenCsvEditorUiActions is true [package.json menus].
- Command "CSV: Edit CSV"; running it again toggles back to the source file; "CSV: Go to csv source file" opens the source; "Apply changes to source file"; "Apply changes to source file and save" [package.json, doc].

Toolbar and panels in the editor webview (from out/getHtml.js)
- Options bar (collapsible, start state via optionsBarAppearance) with tabs "Read options", "Write options", "Preview".
- Read options: Encoding (Auto detect and a list), Has header, Skip empty lines, Delimiter (with TAB symbol button, auto detect when empty), Comment, QuoteChar, EscapeChar, button "Reset data and apply read options" (opens confirm dialog; uses in-memory snapshot, not re-reading the file).
- Write options: Encoding (Same as read), Write header, Delimiter, Comment, QuoteChar, EscapeChar, Quote all fields, EOL (Same as input, Linux/Mac LF, Windows CRLF).
- Preview tab: "Creates the preview and copies it to the clipboard", "Refresh the preview", shows what will be written.
- Buttons: Add row, Add column, "Apply changes to file and save", "Apply changes to file", Show comments / Hide comments, "Tools" menu with Trim and Transpose, Help (opens the "Features/Shortcuts" modal), "Reload the csv file content (from disk)" (confirm dialog "Reload file content and discard changes"), "Resizes all column widths to match their content", "Resizes all row heights to match their content", "Resets the table content zoom", "Redraws the table. This can fix some measuring issues", readonly toggle, fixed rows top / fixed columns left number inputs ("Set fixed rows top", "Set fixed columns left"), unsaved-changes indicator, save buttons as additional unsaved indicators (setting).
- Side panel (resizable, collapsible, sidePanelAppearance): statistics for selection: "Numbers sum", "Selected cells", "Not empty", "Selected rows", "Selected cols", "Rows count", "Cols count", "Numbers style" (en 3.14 or non-en 3,14) [code getHtml].
- Find widget (Ctrl/Cmd+F, F3 next, Shift+F3 previous, Esc closes): Match case, Match whole cell value, Use regular expression, Trims the cell value before comparing, match count "0/0", "The table has changed, thus the search is outdated. Click to refresh the search." [code findWidget.js, getHtml.js]. Replace is not available (issue #81).
- Dialogs: "Reset data and apply read options", "Reload file content and discard changes", "Source file changed" (Reload / Ignore) shown when the source changes and shouldWatchCsvSourceFile is yesAndNotify.

Grid features (Handsontable 6.5.5 custom fork)
- Sort by clicking column header; multi-column sort with ctrl/cmd click; sorting state is exported; sorting does not auto-refresh after edits [doc Help].
- Drag to rearrange rows and columns (select via the area left of the header text, then drag); resize rows and columns; double click handle autosizes, second double click sets 200px (row 106px) [doc, settings].
- Column and row headers: numbered names, optional Excel letters (showColumnHeaderNamesWithLettersLikeExcel), numbering start index; hover trash icons delete row or column (showDeleteRowHeaderButton / ColumnHeaderButton).
- Row/column hide and unhide; initiallyHiddenColumnNames/Numbers; hidden data is still exported [doc Hints].
- Frozen rows and columns (initiallyFixedRowsTop/ColumnsLeft and toolbar).
- Comment rows: rows whose first cell starts with the comment string are coloured and export only the first cell [doc].
- Drag to auto fill (none, copyOnly, excelLike) fills numbers, month names and dates; alt key forces copy [doc, docs/autoFillBehavior.md referenced].
- Cell editing: Ctrl+Enter or Alt+Enter line break in a cell, Esc cancels, Home/End navigation, selectTextAfterBeginEditCell option, wrapping with row height change (enableWrapping), URL-like text rendered as links (convertUrlsToLinkTags), dark/light text colours (darkThemeTextColor, lightThemeTextColor), font size and family, zoom.
- Paste modes (normal, onlyKeepRowSeparators, onlyKeepColumnSeparators, ignore...) and paste behaviours (overwrite, overwriteExceptEmpty, shift_down, shift_right ...) and scroll behaviour after paste.
- Row/column insertion behaviours and last-row-Enter / last-column-Tab "create row/column" behaviours.
- Number parsing style en or non-en via Big.js/toFormat; regression library bundled (used for auto fill trend).
- Context menu (right click on cells, row or column headers): Insert row above/below, Insert column left/right, Remove row(s)/column(s), Undo, Redo, Copy, Cut, Alignment, Hide column(s), Unhide all columns, Copy column name(s) (joined by copyColumnHeaderNamesSeparator), Edit header cell, "Resize row to 106px", "Resize column to 200px", "Selection to file cursors" with Cursor at cell start / Cursor at cell end / Cursor select entire cell (maps the table selection to cursors in the source file) [code ui.js lines 396-580].
- Shortcuts (code and Help modal): ctrl+ins insert row below, ctrl+shift+ins insert row above, ctrl+shift+alt+arrows insert row/column in that direction, ctrl+shift+alt+minus delete selected rows/cols, meta+s apply, ctrl/meta+f find, f3 / shift+f3, esc; undo/redo with usual shortcuts; Handsontable keyboard navigation.
- Themes: light, dark, high contrast CSS files; font-awesome icons.

Status bar: none. Messages (code out/extension.js): "Open a csv editor first to show the source csv file", "No settings object provided", "Could not find the source file for the editor", "Could not create an editor instance", "Could not save csv file", "Edits could not be applied", "Could not find option: <key> in csv-edit configuration", "unknown setting '<key>', skipping this setting".

Localisation: none; issue #249 requests i18n [GitHub].

## 5. Editing, save behaviour, limits

- Data flow is one way: editor to source file; external changes to the source are not merged unless reloaded [doc].
- "Apply" replaces the source document text with the exported CSV (a VS Code edit that can be undone in the text editor); "Apply and save" also saves the file. For unnamed files Apply and Save closes the editor [doc Known Issues].
- Undo/redo inside the grid; toggling "has header" clears the undo stack; moving columns breaks undo in some cases (issue #71) [doc, GitHub].
- Initial load expands all rows to equal length and shows unsaved indicator; empty lines skipped; quote info retained per column (retainQuoteInformation none, determinedByColumns, full), forceQuoteLeading/TrailingWhitespace, quoteAllFields, quoteEmptyOrNullFields, finalNewLine sameAsSourceFile/add/remove [doc, settings].
- Watch source file: no / yesAndNotify / yesAndAutoReload; auto reload not working for files outside workspace [doc].
- Memory: whole file is stringified and held in the webview and extension; does not scale to large files [doc "How this extension works"]; hard cap 50MB [code].
- Renaming the source file while editor is open breaks the link [doc].

## 6. Security and privacy

- Telemetry: none found in out/*.js and csvEditorHtml/out/*.js [code grep].
- Network: no fetch, XHR or WebSocket in code; only string checks for http:// and https:// to render links (util.js line 416). Clicking a rendered link goes through the webview [code].
- CSP: default-src 'none'; img-src cspSource and data:; script-src cspSource and 'unsafe-inline'; style-src cspSource and 'unsafe-inline'; font-src cspSource [code out/getHtml.js]. 'unsafe-inline' scripts are allowed.
- Webview: enableScripts true, retainContextWhenHidden true [code extension.js 246].
- Workspace trust: no capabilities declaration in package.json [code]. Configuration values may be injected into the webview html as stringified JSON [doc "How this extension works"].
- Hostile files: parsed with PapaParse in the webview; cell content is escaped by Handsontable except URL-to-link conversion [inf].
- SQL write protection: not applicable.

## 7. Dependencies (bundled in thirdParty/)

| Library | Version | Licence file | Use |
|---|---|---|---|
| handsontable (custom fork janisdd/handsontable) | 6.5.5 (branch forCsvEdit6.2.2) | thirdParty/handsontable/LICENSE (Handsontable 6.x was MIT) | grid |
| papaparse (modified fork) | 5.0.0 | LICENSE (MIT) | CSV parse and unparse |
| big.js, toFormat | in thirdParty | LICENCE files | number math and formatting |
| mousetrap + global-bind plugin | in thirdParty | LICENSE | keyboard shortcuts |
| regression | in thirdParty | LICENSE | auto fill trend regression |
| fortawesome free | in thirdParty | LICENSE.txt | icons |
| @vscode/webview-ui-toolkit, dayjs (+customParseFormat) | referenced from node_modules paths in getHtml.js | n/a | UI components, date parsing for auto fill [code] |

## 8. Known limitations and open issues

Open issues sorted by comment count (GitHub API; last line is repo stats):

#151 [13c] [Feature request] Linebreaks in the overview
#163 [8c] Unexpected quoting of cell values that contain leading or trailing spaces
#124 [7c] Quote character " ignored
#117 [5c] Keep unusual format
#10 [5c] No warning about unsaved data if I close the editor but forget to push Apply and Save
#200 [4c] Formula support
#171 [4c] Export as JSON?
#137 [4c] extension not honoring my settings for "autoSave"
#103 [4c] Header row will intermittently be deleted when using "Apply changes to file and save"
#239 [3c] Shift + mouse wheel does not scroll horizontally
#96 [3c] this extension as an editor for csv files
#184 [2c] Saving causes source file changed popup
#81 [2c] Replace
#67 [2c] Make compatible with github codespaces / vs code web
#49 [2c] Column filtering
#249 [1c] [Feature Request] Internationalization (i18n) support & Simplified Chinese translation
#244 [1c] Trying to use preview/copy feature and there doesn't seem to be a way to specify <tab> as a delimter
#236 [1c] [Feature] multi-line header
#235 [1c] Tooltips missing on top buttons
#211 [1c] support for max number of columns
#170 [1c] show changed cells visually
#131 [1c] Moving row after sorting doesn't work
#136 [0c] Add more notes where the undo stack is cleared
#71 [0c] Moving Columns breaks UndoRedo (at least for adding/removing columns)
stars=286 open_issues=26 pushed=2026-10-19T18:53:02Z license=MIT archived=false

Themes: quoting fidelity (#163, #124, #117), data loss or save problems (#10, #103, #184, #137), missing features (#49 filter, #81 replace, #200 formulas, #171 JSON export, #151 linebreak display, #236 multi-line header, #170 changed cells highlight, #211 max columns), platform support (#67 web/codespaces), UI polish (#239 shift wheel, #235 tooltips), i18n (#249).

## 9. Unusual or unique

- True spreadsheet-style editing of CSV with write options (quoting rules, EOL, header, delimiter) separate from read options.
- Live preview of the exact output text.
- "Selection to file cursors" sync between grid selection and text cursors.
- Hosted online twin at edit-csv.net.
- Autofill engine with Excel-like series (numbers, months, dates).
