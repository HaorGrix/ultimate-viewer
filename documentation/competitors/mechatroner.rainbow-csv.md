# Feature inventory: Rainbow CSV (mechatroner.rainbow-csv)

Source: Marketplace vsix 3.24.1 unpacked at work/mechatroner.rainbow-csv/extension, plus GitHub API (read-only). Tags: [doc] documented, [code] found in code, [inf] inferred.

## 1. Identity

| Field | Value | Source |
|---|---|---|
| Id | mechatroner.rainbow-csv | package.json |
| Display name | Rainbow CSV | package.json |
| Publisher | mechatroner | package.json |
| Version | 3.24.1 | package.json |
| VSIX size | 891,494 bytes (unzipped file count 59) | download |
| Min VS Code | ^1.95.0 | package.json engines |
| Activation events | onLanguage for csv, tsv, csv (semicolon), csv (pipe), csv (whitespace), dynamic csv, plaintext; onCommand RBQL, RainbowSeparator, SampleHead, SampleTail | package.json |
| Web extension | Yes: browser entry ./dist/web/extension.js (works on vscode.dev) [doc README Main Features]; Python backend and join-by-file disabled in web [code extension.js "WEB_DISABLED", line 1260 message] | package.json, extension.js |
| Capabilities | hoverProvider true. No untrustedWorkspaces / virtualWorkspaces declaration in package.json | package.json |
| Licence | MIT | package.json, LICENSE.txt |
| Last update (Marketplace) | 2026-01-17 | Marketplace API |
| Installs | about 25.0 million, rating 4.79 (163 ratings) | Marketplace API |
| Repo | https://github.com/mechatroner/vscode_rainbow_csv (586 stars, MIT) | package.json |
| Categories | Data Science, Other, Programming Languages | package.json |

Changelog highlights, last 12 months (CHANGELOG.md): 3.24.1 fix config autoadjustment for virtual align (#242); 3.24.0 added "Go To Column" command (#216), improved config autoadjustment for virtual align, fixed autodetection for small .csv files, updated RBQL; 3.23.0 RBQL pipe `|` query chaining, removed python2, Excel export uses current selection range. Earlier: 3.22.0 fewer cosmetic whitespaces in virtual alignment (inlay hint cap workaround, #205); 3.21.0 Copy for Markdown; 3.20.0 Copy for Excel/Sheets, RBQL trims trailing spaces by default; 3.18.0 readability whitespace at field start, optional virtual vertical grid; 3.17.0 alternate row background and column tracking; 3.15.0 group commands under a "Rainbow CSV" submenu; 3.13.0 virtual alignment via inlay hints.

## 2. package.json contributes

Contribution keys present: colors, configuration, submenus, menus, languages, commands, semanticTokenScopes, configurationDefaults, grammars. No keybindings contributed (README suggests user adds one for ToggleColumnTracking). No customEditors, no views.

### Identity fields (package.json)
- name: rainbow-csv
- displayName: Rainbow CSV
- publisher: mechatroner
- version: 3.24.1
- license: MIT
- engines: {'vscode': '^1.95.0'}; categories: ['Data Science', 'Other', 'Programming Languages']; keywords: ['csv', 'tsv', 'highlight']
- extensionKind: None; capabilities: {'hoverProvider': 'true'}; extensionDependencies: None; extensionPack: None
- repository: {'type': 'git', 'url': 'https://github.com/mechatroner/vscode_rainbow_csv'}; bugs: None
- main: ./extension; browser: ./dist/web/extension.js; activationEvents: ['onLanguage:csv', 'onLanguage:tsv', 'onLanguage:csv (semicolon)', 'onLanguage:csv (pipe)', 'onLanguage:csv (whitespace)', 'onLanguage:dynamic csv', 'onLanguage:plaintext', 'onCommand:rainbow-csv.RBQL', 'onCommand:rainbow-csv.RainbowSeparator', 'onCommand:rainbow-csv.SampleHead', 'onCommand:rainbow-csv.SampleTail']
- contributes keys: ['colors', 'configuration', 'submenus', 'menus', 'languages', 'commands', 'semanticTokenScopes', 'configurationDefaults', 'grammars']


### commands
|id|title|category|icon|enablement|keybinding|
|--|--|--|--|--|--|
|rainbow-csv.CSVLint|CSV Lint|Rainbow CSV||||
|rainbow-csv.SetVirtualHeader|Set virtual header|Rainbow CSV||||
|rainbow-csv.SetHeaderLine|Set header line|Rainbow CSV||||
|rainbow-csv.SetCommentPrefix|Set selection as comment prefix|Rainbow CSV||||
|rainbow-csv.RBQL|RBQL Query|Rainbow CSV||||
|rainbow-csv.SetJoinTableName|Set join table name for RBQL|Rainbow CSV||||
|rainbow-csv.ColumnEditBefore|Column edit - Before|Rainbow CSV||||
|rainbow-csv.ColumnEditAfter|Column edit - After|Rainbow CSV||||
|rainbow-csv.ColumnEditSelect|Column edit - Selection|Rainbow CSV||||
|rainbow-csv.RainbowSeparator|Set rainbow separator|Rainbow CSV||||
|rainbow-csv.ToggleColumnTracking|Toggle Column Tracking|Rainbow CSV||||
|rainbow-csv.ExcelCopy|Copy for Excel / Sheets export|Rainbow CSV||||
|rainbow-csv.MarkdownCopy|Copy in Markdown table format|Rainbow CSV||||
|rainbow-csv.RainbowSeparatorOff|Disable Rainbow CSV|Rainbow CSV||||
|rainbow-csv.RainbowSeparatorOn|Re-enable Rainbow CSV|Rainbow CSV||||
|rainbow-csv.ToggleRowBackground|Toggle Alternating Row Background|Rainbow CSV||||
|rainbow-csv.Align|Align CSV Columns with whitespaces|Rainbow CSV||||
|rainbow-csv.Shrink|Shrink CSV table - trim whitespaces|Rainbow CSV||||
|rainbow-csv.VirtualAlign|Virtual Align CSV Columns|Rainbow CSV||||
|rainbow-csv.VirtualShrink|Undo Virtual Align|Rainbow CSV||||
|rainbow-csv.CopyBack|CopyBack|Rainbow CSV||||
|rainbow-csv.SampleHead|Preview big CSV: head|||||
|rainbow-csv.SampleTail|Preview big CSV: tail|||||
|rainbow-csv.GoToColumn|Go to column|Rainbow CSV||||

### menus
|menu|command|when|group|
|--|--|--|--|
|editor/context|rainbow_csv.submenu|||
|rainbow_csv.submenu|rainbow-csv.GoToColumn|editorTextFocus && editorLangId =~ /dynamic csv\|^[ct]sv/|common@7|
|rainbow_csv.submenu|rainbow-csv.SetHeaderLine|editorTextFocus && editorLangId =~ /dynamic csv\|^[ct]sv/|common@7|
|rainbow_csv.submenu|rainbow-csv.SetCommentPrefix|editorTextFocus && editorLangId =~ /dynamic csv\|^[ct]sv/|common@6|
|rainbow_csv.submenu|rainbow-csv.RainbowSeparator|editorTextFocus && editorLangId =~ /dynamic csv\|plaintext\|^[ct]sv/|common@5|
|rainbow_csv.submenu|rainbow-csv.RBQL|editorTextFocus && editorLangId =~ /dynamic csv\|^[ct]sv/|common@4|
|rainbow_csv.submenu|rainbow-csv.ToggleRowBackground|editorTextFocus && editorLangId =~ /dynamic csv\|^[ct]sv/|common@3|
|rainbow_csv.submenu|rainbow-csv.ToggleColumnTracking|editorTextFocus && editorLangId =~ /dynamic csv\|^[ct]sv/|common@2|
|rainbow_csv.submenu|rainbow-csv.RainbowSeparatorOn|editorTextFocus && editorLangId =~ /plaintext/|common@1|
|rainbow_csv.submenu|rainbow-csv.ExcelCopy|editorTextFocus && editorLangId =~ /dynamic csv\|^[ct]sv/|datacopy@1|
|rainbow_csv.submenu|rainbow-csv.MarkdownCopy|editorTextFocus && editorLangId =~ /dynamic csv\|^[ct]sv/|datacopy@2|
|rainbow_csv.submenu|rainbow-csv.Align|editorTextFocus && editorLangId =~ /dynamic csv\|^[ct]sv/|regular_align@1|
|rainbow_csv.submenu|rainbow-csv.Shrink|editorTextFocus && editorLangId =~ /dynamic csv\|^[ct]sv/|regular_align@2|
|rainbow_csv.submenu|rainbow-csv.VirtualAlign|editorTextFocus && editorLangId =~ /dynamic csv\|^[ct]sv/|virtual_align@1|
|rainbow_csv.submenu|rainbow-csv.VirtualShrink|editorTextFocus && editorLangId =~ /dynamic csv\|^[ct]sv/|virtual_align@2|
|rainbow_csv.submenu|rainbow-csv.ColumnEditSelect|editorTextFocus && editorLangId =~ /dynamic csv\|^[ct]sv/|wgroup@1|
|rainbow_csv.submenu|rainbow-csv.ColumnEditBefore|editorTextFocus && editorLangId =~ /dynamic csv\|^[ct]sv/|wgroup@2|
|rainbow_csv.submenu|rainbow-csv.ColumnEditAfter|editorTextFocus && editorLangId =~ /dynamic csv\|^[ct]sv/|wgroup@3|
|rainbow_csv.submenu|rainbow-csv.RainbowSeparatorOff|editorTextFocus && editorLangId =~ /dynamic csv\|^[ct]sv/|xgroup@1|
|explorer/context|rainbow-csv.SampleHead|config.rainbow_csv.enable_context_menu_head \|\| resourceLangId =~ /plaintext\|^[ct]sv/|rainbow_csv|
|explorer/context|rainbow-csv.SampleTail|config.rainbow_csv.enable_context_menu_tail|rainbow_csv|

### submenus [{"id": "rainbow_csv.submenu", "label": "Rainbow CSV"}]

### languages
|id|aliases|extensions|filenames|filenamePatterns|firstLine|
|--|--|--|--|--|--|
|csv|['CSV', 'csv']|['.csv']|None|None|None|
|tsv|['TSV', 'tsv']|['.tsv', '.tab']|None|None|None|
|csv (pipe)|['CSV (pipe)', 'csv (pipe)']|[]|None|None|None|
|csv (whitespace)|['CSV (whitespace)', 'csv (whitespace)']|[]|None|None|None|
|csv (semicolon)|['CSV (semicolon)', 'csv (semicolon)']|[]|None|None|None|
|dynamic csv|['Dynamic CSV', 'dynamic csv']|[]|None|None|None|

### grammars
|language|scopeName|path|
|--|--|--|
|csv|text.csv|./syntaxes/csv.tmLanguage.json|
|tsv|text.tsv|./syntaxes/tsv.tmLanguage.json|
|csv (pipe)|text.psv|./syntaxes/pipe_simple.tmLanguage.json|
|csv (whitespace)|text.wspcsv|./syntaxes/wspcsv.tmLanguage.json|
|csv (semicolon)|text.scsv|./syntaxes/scsv.tmLanguage.json|
|dynamic csv|text.dynamiccsv|./syntaxes/dynamic_csv.tmLanguage.json|

### configuration
|key|type|default|enum|description|
|--|--|--|--|--|
|rainbow_csv.enable_sticky_header|boolean|true||Enable sticky header line at the top.|
|rainbow_csv.enable_separator_autodetection|boolean|true||Enable automatic content based separator autodetection.|
|rainbow_csv.autodetect_separators|array|["TAB", ",", ";", "\|"]||Enable automatic content-based separator autodetection for the specified list of separators (multicharacter separators are supported).|
|rainbow_csv.autodetection_min_line_count|number|10||Minimum number of non-comment lines in file for content-based autodetection.|
|rainbow_csv.highlight_rows|boolean|false||Highlight rows with alternate background colors by default.|
|rainbow_csv.virtual_alignment_mode|string|"disabled"|['disabled', 'manual', 'always'] ['Disabled. Align only when "VirtualAlign" command is executed', 'Align when "Align" Status Bar button is clicked', 'Automatically align all files']|Virtual alignment based on VSCode inlay hints that doesn't change underlying file content.|
|rainbow_csv.virtual_alignment_char|string|"middot"|['middot', 'space'] ['Middle dot', 'Whitespace']|Virtual alignment character.|
|rainbow_csv.virtual_alignment_vertical_grid|boolean|false||Show vertical grid in virtual alignment mode.|
|rainbow_csv.enable_tooltip|boolean|true||Enable column-info tooltip on hover.|
|rainbow_csv.enable_tooltip_column_names|boolean|true||Show column names in tooltip.|
|rainbow_csv.enable_cursor_position_info|boolean|true||Keyboard input text cursor: show info about the cursor CSV column in the status bar.|
|rainbow_csv.double_width_alignment|boolean|true||If enabled treat double width unicode chars e.g. Chinese or Japanese chars as double wide when aligning.|
|rainbow_csv.enable_auto_csv_lint|boolean|true||Automatically run linter for every CSV file.|
|rainbow_csv.csv_lint_detect_trailing_spaces|boolean|false||CSV Lint: detect leading and trailing whitespaces in fields and show warning.|
|rainbow_csv.comment_prefix|string|""||Comment lines prefix, e.g. "#". Set to empty string to disable.|
|rainbow_csv.rbql_output_dir|string|"TMP"||Output directory for RBQL result sets, can be `TMP`, `INPUT` or a custom absolute path. `TMP` - output in system tmp dir(default), `INPUT` - output in the same dir as input file, otherwise use provided path as the output directory e.g. `/path/to/custom/dir`.|
|rainbow_csv.rbql_with_headers_by_default|boolean|false||RBQL treats the first line as header by default.|
|rainbow_csv.rbql_strip_spaces|boolean|true||RBQL strips (trims) leading and trailing spaces from each field as a preprocessig step.|
|rainbow_csv.enable_context_menu_head|boolean|false||Enable "Preview CSV head" option in File Explorer context menu for all files.|
|rainbow_csv.enable_context_menu_tail|boolean|false||Enable "Preview CSV tail" option in File Explorer context menu for all files.|
|rainbow_csv.enable_debug_logging|boolean|false||Dev Mode: Enable Debug Logging. Run command [Developer: Show Logs...] -> [rainbow_csv_debug_channel] to see the output.|

### colors
```
[
 {
  "id": "rainbowtrack1",
  "description": "Color for column tracking one.",
  "defaults": {
   "dark": "#ff0000",
   "light": "#ff0000",
   "highContrast": "#ff0000",
   "highContrastLight": "#ff0000"
  }
 },
 {
  "id": "rainbowtrack2",
  "description": "Color for column tracking two.",
  "defaults": {
   "dark": "#00ff00",
   "light": "#00ff00",
   "highContrast": "#00ff00",
   "highContrastLight": "#00ff00"
  }
 },
 {
  "id": "rainbowtrack3",
  "description": "Color for column tracking three.",
  "defaults": {
   "dark": "#0000ff",
   "light": "#0000ff",
   "highContrast": "#0000ff",
   "highContrastLight": "#0000ff"
  }
 }
]
```

### semanticTokenScopes
```
[
 {
  "language": "dynamic csv",
  "scopes": {
   "rainbow1": [
    "rainbow1"
   ],
   "rainbow2": [
    "keyword.rainbow2"
   ],
   "rainbow3": [
    "entity.name.function.rainbow3"
   ],
   "rainbow4": [
    "comment.rainbow4"
   ],
   "rainbow5": [
    "string.rainbow5"
   ],
   "rainbow6": [
    "variable.parameter.rainbow6"
   ],
   "rainbow7": [
    "constant.numeric.rainbow7"
   ],
   "rainbow8": [
    "entity.name.type.rainbow8"
   ],
   "rainbow9": [
    "markup.bold.rainbow9"
   ],
   "rainbow10": [
    "invalid.rainbow10"
   ],
   "comment": [
    "comment"
   ]
  }
 }
]
```

### configurationDefaults
```
{
 "[dynamic csv][csv][tsv][csv (semicolon)][csv (pipe)][csv (whitespace)]": {
  "editor.semanticHighlighting.enabled": true
 }
}
```

<!-- counts commands=24 settings=21 editors=0 -->

### dependencies
{"dependencies": null, "devDependencies_count": 9}

Hidden/internal command registered in code but not in package.json: rainbow-csv.InternalTest [code extension.js line 2786]. The status bar "Choose Separator", "Query", "Copy Back", "Align"/"Shrink" and "CSVLint" items invoke commands listed above.

## 3. File types opened and what the viewer shows

Rainbow CSV is a text-editor enhancement, not a custom editor. The file stays in the normal VS Code text editor.

| Type | Language id | Handling |
|---|---|---|
| .csv | csv | comma separator, quotes respected [doc] |
| .tsv, .tab | tsv | TAB separator [doc] |
| any file | csv (semicolon) | via files.associations or command [doc] |
| any file | csv (pipe) | pipe separator [doc] |
| any file | csv (whitespace) | consecutive whitespace merged [doc] |
| any file | dynamic csv | any char or string separator, multiline quoted fields RFC-4180 [doc] |
| Plain Text, .csv | autodetect | content-based detection from TAB , ; and pipe (configurable list) [doc] |
| .js .xml .html and other non-table files | RBQL only | only NR and a1 available [doc] |
| big files | preview | Explorer context "Preview big CSV: head / tail" opens a sample (warns if file under 1MB: "not big enough, showing the full file instead") [code extension.js 2214] |

Large file limits: needs "Editor: Large File Optimizations" off above 300K lines or 20MB; features disabled by VS Code over 50MB [doc README].

## 4. UI features (every user-visible item)

Colouring and display
- Column colours: 10 rainbow semantic token classes rainbow1..rainbow10 plus comment token (dynamic csv) and TextMate grammars for each dialect [code package.json semanticTokenScopes, grammars]. Semantic highlighting forced on for csv languages by configurationDefaults [code].
- Colour customisation through VS Code theme token customisations (docs link) [doc].
- Column tracking: up to 3 columns with extra decorations using theme colours rainbowtrack1 (red), rainbowtrack2 (green), rainbowtrack3 (blue), all editable, with high contrast defaults [code package.json colors]. Message "Unable to track more than N columns" when limit exceeded [code line 691]. Message "Unable to track comments" [code line 676].
- Alternating row background (odd/even) via command or setting highlight_rows [doc].
- Sticky header line (setting enable_sticky_header, default on, uses VS Code sticky provider class StickyHeaderProvider) [code line 470].
- Hover tooltip with column number, header name and value info (enable_tooltip, enable_tooltip_column_names) [code line 2255].
- Status bar cursor info: shows the CSV column under the text cursor (enable_cursor_position_info) [doc settings].
- Double width Unicode (CJK) aware alignment (double_width_alignment) using bundled wcwidth [code contrib/wcwidth].
- Comment lines supported via comment_prefix and "Set selection as comment prefix" command; used by lint, autodetect, align, shrink, column edit [doc].

Alignment
- Virtual Align (inlay hints, file not modified): modes disabled, manual (status bar click), always; fill char middle dot or space; optional vertical grid; "Undo Virtual Align" [doc/code].
- Whitespace Align: inserts spaces in the file; Shrink trims leading and trailing spaces [doc]. Message "No trailing whitespaces found, skipping" [code 1551].
- Status bar buttons: "Align" and "Shrink" (tooltips: "Click to virtually align", "Click to remove virtual alignment from this file", "Click to align table with extra whitespaces", "Click to shrink table - trim whitespaces from fields") [code lines 875-893].

Status bar items (all from code)
- "Choose Separator..." (tooltip "Click to choose Dynamic CSV separator").
- "Align" / "Shrink" (see above).
- CSVLint report item (right side, priority 1000; short text with full report as tooltip; click to re-run) [code 901-918].
- "Query" (tooltip "Click to run SQL-like RBQL query").
- "Copy Back" (tooltip "Copy to parent table: <basename>") shown on RBQL result tabs.
- Cursor column info item.

Editing helpers
- Multi-cursor column edit: Before, After, Selection modes (ColumnEditBefore/After/Select) [doc].
- Go to column: prompts "Enter column number (1-based)" [code 2685].
- Set virtual header: user provides header text via input box without changing file; stored in global state keyed rbql_header_info:<path> [code 292-420].
- Set header line: choose which line is the header [doc, Issue #104].
- Copy for Excel / Sheets (uses selection range if any) and Copy as Markdown table. Messages "Success: You can now Paste (Ctrl+V..." [code 2565, 2644].
- Disable Rainbow CSV / Re-enable (restore original language, offered for plaintext) [code].
- CSVLint: checks consistent double quoting per row and equal field count per row; optional leading/trailing whitespace warning; runs automatically for every CSV file (enable_auto_csv_lint) [doc].
- Content-based separator autodetection with minimum line count (default 10) and configurable candidates incl. multicharacter [doc].
- Preview big file head/tail via Explorer context menu (hidden unless setting enabled or file is plaintext/csv/tsv) [code package.json menus].

RBQL query console (webview rbql_client.html, rbql_client.js)
- Query input box with suggest popup (rbql_suggest.js) offering column names and join table headers.
- Query history toggle button (up/down triangle), history entries clickable, "Clear history"; history persisted in global state key rbql_query_history [code].
- Enter key runs query when no suggestion is active [code line 369].
- "Query settings" gear panel: "Input table has header" checkbox; "Output format" dropdown ("Same as input (Default)" plus others); "Encoding" (UTF-8, Binary/Latin-1); "Backend language for RBQL" (JavaScript, Python requires python installed); "Edit UDF..." button opens ~/.rbql_init_source.js or .py [code rbql_client.html lines 414-448].
- Error panel "Error while executing RBQL query!" with Details section; link to RBQL docs; embedded cheat sheet of Main Features, Supported SQL Keywords [code html 470-514].
- Result opens as a new editor tab (a first-class table) that can be queried again and copied back to parent via Copy Back [doc/code].
- RBQL language [doc rbql_core/README.md]: SELECT, UPDATE, WHERE, ORDER BY ASC/DESC, [LEFT|INNER|STRICT LEFT] JOIN (file path or named table, set via "Set join table name for RBQL"), DISTINCT, GROUP BY, TOP N, LIMIT N, AS, SELECT * EXCEPT, UNNEST(), like(), WITH (header)/(noheader), pipe chaining; aggregates COUNT, ARRAY_AGG, MIN, MAX, ANY_VALUE, SUM, AVG, VARIANCE, MEDIAN; variables a1..aN, b1..bN, NR, NF, a.name, a["any name"]; Python or JS expressions; UDF files. Limitations: no nested queries, join only on column equality, aggregate functions cannot be inside outer expressions.

Empty states and messages (code): "Invalid file", "Unable to preview file", "Python backend for RBQL is not supported in web version, please use JavaScript backend." plus RBQL warnings displayed as warning toasts.

Localisation: none found; no l10n or nls files in the vsix [code listing].

## 5. Editing, save, limits

- Edits happen in the normal text editor, so VS Code undo/redo and save apply. Whitespace Align/Shrink and ColumnEdit modify the buffer; virtual align does not.
- RBQL output written to files in rbql_output_dir (TMP system dir by default, INPUT dir, or custom absolute path) [doc setting]. Result strip_spaces default on.
- Limits: VS Code large file mode (300K lines or 20MB) and 50MB hard cap [doc]. Virtual align limited by VS Code inlay hint count (issue #205, workaround in 3.22.0).

## 6. Security and privacy

- Telemetry: none found; grep for telemetry, fetch, XMLHttpRequest, WebSocket, http clients in extension.js, rbql_*.js yielded no network calls [code]. The only URLs are documentation links in the RBQL panel and comments.
- Network: none at runtime [code]. Web extension build also has no network code visible [inf].
- Webview CSP: rbql_client.html and dialect_select.html are loaded by adjust_webview_paths; content security policy not individually verified (grep for "Content-Security" in extension.js returned nothing) [code].
- Workspace trust: not declared in package.json [code]. Note RBQL executes user-written JS (eval-based engine) or Python in a child process (child_process.spawn at extension.js line 1096, windowsHide true) and loads ~/.rbql_init_source.py/js UDF files from the home directory. In a hostile workspace a crafted query is still user-typed, but UDF files and python availability are an execution surface [inf from rbql_core/README.md].
- Hostile files: highlighting is regex/semantic based; lint and RBQL read file contents as text [inf].
- SQL write protection: not applicable (no database).

## 7. Dependencies

No runtime npm dependencies (devDependencies 9). Bundled: RBQL core (JS and Python implementations, rbql_core/), contrib/wcwidth (MIT-style licence file), contrib/textarea-caret-position (used by query suggest popup position) [code]. Python RBQL uses stdlib; optional pandas and sqlite adapters exist in rbql_core/rbql (rbql_pandas.py, rbql_sqlite.py, rbql_json.py, rbql_ipython.py) but are library-only, not wired to the extension UI [code listing].

## 8. Known limitations and open issues

Repo stats and top open issues by comment count (GitHub API, pulled 2026-11-08; last line is repo stats):

#205 [10c] Virtual align fails to "keep up" with scroll
#127 [9c] Don't support Chinese GBK encoding
#55 [9c] Extension causes high cpu load
#154 [8c] Autodetection of separators not working?
#237 [6c] Cannot reenable sticky headers once disabled...
#240 [5c] DISTINCT returns duplicate identical values
#196 [5c] escape value on paste
#145 [5c] Limit Rainbow CSV loading to custom file extensions
#229 [4c] Column Headers Collapse in Sticky Header While Scrolling
#225 [4c] How to skip n lines from a CSV,TSV file?
#175 [4c] Rainbow CSV does not appear in status bar and does not execute command from palette
#151 [4c] "Align CSV Columns" shifts number with 4 spaces to the right
#143 [4c] Sticky headers don't work
#111 [4c] RBQL (JavaScript) always triple-quotes quoted string results
#104 [4c] Add preference to choose header line
#37 [4c] JOIN isn't working when Align feature is on
#254 [2c] Add rainbow highlighting support for tab-separated (TSV) files
#239 [2c] CSV with newlines inside quoted field does not work
#201 [2c] Add fallback to "simple" dialect for comma and semicolon -separated content autodetection
#162 [2c] Wrong URL followed when two columsn with URLs next to each other
#155 [2c] First 2 columns are always the same (white) color
#139 [2c] Clicking Rainbow CSV on CSV files does nothing and removes the tray items
#129 [2c] Consider skipping first (metadata) row during autodetection if the number of fields in it is inconsistent with other rows.
#112 [2c] Support for single-quote escape char in CSV
#108 [2c] Feature suggestion: Use "sep=" hint if present
#91 [2c] allow setting escape character
#90 [2c] allow parsing headers in comment line
#17 [2c] stops spellRight from working in csv files
#233 [1c] motorola framwear download
#231 [1c] Automatically add missing fields in rows
#208 [1c] Query does not work if header size is different to data
#198 [1c] Unable to write to Workspace Settings because no workspace is opened
#169 [1c] Allow multiple comment prefixes (setting: rainbow_csv.comment_prefix)
#160 [1c] Extension doesn't follow `files.autoGuessEncoding: true` setting
#138 [1c] comment_prefix should comment to end of line always
#120 [1c] Use `frictionless.js` to detect csv dialect and schema and to validate data
#97 [1c] Support markdown injection
#94 [1c] Add support for PSV files (pipe-separated values)
#33 [1c] Add a preference to allow for custom colours
#31 [1c] Add an option for an independent color for delimiters
#250 [0c] Show source line numbers in CSV preview
#245 [0c] Support for WSV with tabs
#244 [0c] virtual align  doesn't appear immediately in breadcrumbs
#241 [0c] [Help] 👍 VSCode feature request for better ux with rainbow csv
#235 [0c] Enable_auto_csv_lint causes well formatted lines to disappear
#222 [0c] "Input table has header" do not show all the columns
#219 [0c] Use user-specific temp dir as output dir by default
#217 [0c] Allow backslash-doublequote to be treated as an escape sequence
#210 [0c] Enhancement Suggestion: Use regex for "separator character/string"
#209 [0c] Custom Terminator similar to custom Separator
#206 [0c] Set quoted_rfc mode by default
#204 [0c] activationEvents now trigger warnings in vscode
#203 [0c] Tooltip cut off for long column names
#195 [0c] Allow to hide separator when aligned
#187 [0c] Add support for WSV (Whitespace Separated Values)
#184 [0c] Columns are wrongly colored in faulty CSV
#183 [0c] Virtual Header by filename regex/glob
#182 [0c] Request: Shrink on save
#181 [0c] Issue with VS Code 1.92.2 - no colors
#180 [0c] How to add a hex separator?
#177 [0c] Azure Data Studio
#174 [0c] Column suggestions for the join table B do not show correct names if file B has comments
#172 [0c] Allow multiple RBQL windows
#167 [0c] Consider disabling largeFileOptimizations by default for CSV family of filetypes. 
#164 [0c] [Feature] RBSQL output with text wrap and max width
#159 [0c] RBQL doesn't support print statements or file open/close in UDF files for Python
#146 [0c] Add a way to separate output directory setting for different systems
#126 [0c] Add option to disable individual lints
#122 [0c] Extension breaks intellisense/custom completions
#119 [0c] Consider becoming a verified publisher
#74 [0c] Support formatting with the Align CSV Columns command
stars=586 open_issues=76 pushed=2026-03-01T02:55:18Z license=MIT archived=false

Themes: performance and large files (#55 high CPU, #205 virtual align scroll), separator autodetection (#154, #201, #129), sticky header problems (#237, #229, #143), quoting/escape support (#112, #91, #239, #196, #111), headers and skipping lines (#104, #225, #90), encoding (#127 GBK), RBQL bugs (#240 DISTINCT duplicates, #37 JOIN with align).

## 9. Unusual or unique

- Highlighting without altering file text, plus RBQL SQL-like query engine on plain text.
- Virtual alignment using inlay hints (unique trick, subject to VS Code limits).
- Also runs on vscode.dev.
- Query results become a new table on which you can chain more queries; "Copy Back" returns the result to the parent table.
- The same RBQL engine exists as a Python/JS library and CLI.
