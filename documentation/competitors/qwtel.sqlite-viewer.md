# Feature inventory: SQLite Viewer (qwtel.sqlite-viewer)

Source: Marketplace vsix 26.9.1 unpacked at work/qwtel.sqlite-viewer/extension (readme.md, changelog.md of 1,097 lines, package.nls*.json, l10n/bundle.l10n*.json, out/extension.js, sqlite-viewer-core/vscode/build/assets/index.js), GitHub API. Tags: [doc], [code], [l10n] = string found in l10n bundle, [inf]. Free = no tag, [PRO] = paid tier per changelog/strings.

## 1. Identity

| Field | Value | Source |
|---|---|---|
| Id | qwtel.sqlite-viewer | package.json |
| Display name | SQLite Viewer (the readme calls the paid tier "SQLite Viewer PRO") | package.json, l10n |
| Publisher | qwtel | package.json |
| Version | 26.9.1 (changelog top entry v26.9.0 on 2026-09-14; Marketplace lastUpdated 2026-09-24) | package.json, changelog |
| VSIX size / files | 3,555,701 bytes / 38 files | download |
| Min VS Code | ^1.83.1 | package.json |
| Activation | none declared (activates via customEditors) | package.json |
| extensionKind | ["workspace","ui"] | package.json |
| Web extension | Yes, browser entry ./out/extension-browser.js with out/worker-browser.js; "works in VS Code for Web" [doc readme] | package.json |
| Licence | LICENSE.md (GitHub reports NOASSERTION; commercial terms with a paid PRO tier) | package.json, GitHub |
| Homepage | https://vscode.sqliteviewer.app | package.json |
| Installs | about 3.75 million, rating 3.91 (85 ratings) | Marketplace API |
| Repo | https://github.com/qwtel/sqlite-viewer-vscode (315 stars, 16 open issues) | package.json, GitHub |
| Localisation | package.nls for de, es, fr, ja, ko, pt-br; l10n bundles for the same six languages plus English | vsix listing |

Changelog highlights, last 12 months (changelog.md): v26.9.0 (2026-09-14) SQLite and WASM 3.53.4, right sidebar auto-hide fix, PRO open-in-tab JSON language mode; v26.8.0 (2026-08-18) PRO table and column creation, PRO antifreeze (long operations cancelled on navigation), improved keyboard selection, row selection undo history, PRO text input undo history, PRO inline foreign keys in row detail, PRO markdown preview; v26.2.x pre-releases: PRO Backspace sets NULL, per-column date toggle, pragma editor dry-run optimize, boolean input UI, pragma filter, insert empty rows, open empty files as new SQLite DBs, bool column type detection, transaction closes when undo returns to saved state; 25.12.2 PRO date/time support, batch updates, improved logging, pragma editor, export dialog, edit in VS Code, drag and drop file as BLOB, JSON patch, datetime improvements; 25.12.x theme integration (Catppuccin, high contrast); 25.9.0 datetime improvements, UTC default.

## 2. package.json contributes

Keys: languages, customEditors, configuration, commands. No keybindings, no menus, no views contributed.

### Identity fields (package.json)
- name: sqlite-viewer
- displayName: SQLite Viewer
- publisher: qwtel
- version: 26.9.1
- license: LICENSE.md
- homepage: https://vscode.sqliteviewer.app
- engines: {'vscode': '^1.83.1'}; categories: ['Other']; keywords: None
- extensionKind: ['workspace', 'ui']; capabilities: None; extensionDependencies: None; extensionPack: None
- repository: {'type': 'git', 'url': 'https://github.com/qwtel/sqlite-viewer-vscode'}; bugs: None
- main: ./out/extension.js; browser: ./out/extension-browser.js; activationEvents: None
- contributes keys: ['languages', 'customEditors', 'configuration', 'commands']

### customEditors
|viewType|displayName|priority|selectors|
|--|--|--|--|
|sqlite-viewer.view|SQLite Viewer (default)|None|[{'filenamePattern': '*.sqlite'}, {'filenamePattern': '*.sqlite3'}, {'filenamePattern': '*.db'}, {'filenamePattern': '*.db3'}, {'filenamePattern': '*.sdb'}, {'filenamePattern': '*.s3db'}]|
|sqlite-viewer.option|SQLite Viewer|option|[{'filenamePattern': '*'}]|
|sqlite-viewer.readonly|SQLite Viewer (read-only)|option|[{'filenamePattern': '*'}]|

### commands
|id|title|category|icon|enablement|keybinding|
|--|--|--|--|--|--|
|sqlite-viewer.addFileNestingPatterns|Add SQLite File Nesting Patterns|SQLite Viewer||||
|sqlite-viewer.enterLicenseKey|Activate License Key|SQLite Viewer||||
|sqlite-viewer.removeLicenseKey|Deactivate License Key|SQLite Viewer||||
|sqlite-viewer.enterAccessToken|Offline License Activation|SQLite Viewer||||
|sqlite-viewer.exportTable|Export Table|SQLite Viewer||||

### languages
|id|aliases|extensions|filenames|filenamePatterns|firstLine|
|--|--|--|--|--|--|
|sql|None|['.sqlite', '.sqlite3', '.db', '.db3', '.sdb', '.s3db', '.gpkg']|None|None|None|

### configuration
|key|type|default|enum|description|
|--|--|--|--|--|
|sqliteViewer.maxFileSize|number|200||The maximum file size in MB the extension will attempt to load. Set to 0 to disable the limit. The internal limit is 4GB, but platform limits may apply earlier.  __Warning__: Opening large files may cause poor performance, freezes, and system-wide memory pressure.  [Upgrade to PRO](https://vscode.sqliteviewer.app) to remove all size restrictions and unlock additional features.|
|sqliteViewer.instantCommit|string|"remote-only"|['never', 'remote-only', 'always'] ['%sqlite-viewer.config.instantCommit.never%', '%sqlite-viewer.config.instantCommit.remoteOnly%', '%sqlite-viewer.config.instantCommit.always%']|When this setting is enabled, changes to the database are committed immediately. This setting is ignored for read-only databases.  __Warning__: When this setting is enabled, undo and redo functionality is achieved through "inverted" SQLite statements, which are not guaranteed to work (e.g. another process has modified the same row, etc.)|
|sqliteViewer.doubleClickBehavior|string|"modal"|['modal', 'vscode'] ['%sqlite-viewer.config.doubleClickBehavior.modal%', '%sqlite-viewer.config.doubleClickBehavior.vscode%']|Controls the behavior when double-clicking on a cell in the table view.  - **Modal Dialog**: Opens the row in an integrated modal dialog (default) - **VS Code Editor**: Opens the cell value in a separate VS Code editor tab (PRO feature)|
|sqliteViewer.checkConstraintPresets|object|{"Valid datetime": "datetime(\"{column}\") IS NOT NULL", "Valid date": "date(\"{column}\") IS NOT NULL", "Valid JSON": "json_valid(\"{column}\")", "Valid JSONB": "json_valid(\"{column}\", 0x04)", "Positive number": "\"{column}\" > 0", "Max length (255)": "length(\"{column}\") <= 255", "Email (simple)": "\"{column}\" LIKE '%@%.%'", "Enum/In list": "\"{column}\" IN ('value1', 'value2')"}||Custom check constraint presets for column creation. Key = label shown in dropdown, Value = SQL expression (use "{column}" placeholder)|
|sqliteViewer.foreignKeyClausePresets|array|["ON DELETE CASCADE", "ON DELETE SET NULL", "ON DELETE CASCADE ON UPDATE CASCADE", "ON DELETE SET NULL ON UPDATE CASCADE", "ON DELETE RESTRICT", "ON UPDATE CASCADE", "ON UPDATE SET NULL"]||Custom foreign key clause presets for column creation. Each item is a SQL clause|
|sqliteViewer.defaultValueExpressionPresets|object|{"Current timestamp": "CURRENT_TIMESTAMP", "Current date": "CURRENT_DATE", "Unix timestamp": "strftime('%s', 'now')", "UUID (random)": "lower(hex(randomblob(4)) \|\| '-' \|\| hex(randomblob(2)) \|\| '-' \|\| '4' \|\| substr(hex(randomblob(2)), 2) \|\| '-' \|\| substr('89ab', 1 + (abs(random()) % 4), 1) \|\| substr(hex(randomblob(2)), 2) \|\| '-' \|\| hex(randomblob(6)))", "Random positive integer": "abs(random())", "Random BLOB (16 bytes)": "randomblob(16)", "Empty JSONB object": "jsonb('{}')"}||Custom default value expression presets for column creation. Key = label shown in dropdown, Value = SQL expression|
|sqliteViewer.markdownPreviewStyles|object|{"p": "margin:0.6em 0", "h1,h2,h3,h4,h5,h6": "margin:0.9em 0 0.45em;line-height:1.25", "h1": "font-size:1.25em", "h2": "font-size:1.1em", "h3": "font-size:1em", "h4,h5,h6": "font-size:0.95em", "ul,ol": "padding-left:1.5em;margin:0.6em 0", "li": "margin:0.25em 0", "blockquote": "margin:0.75em 0;padding:0.25em 0 0.25em 0.75em;opacity:0.9", "hr": "border:0;margin:1em 0", "table": "border-collapse:collapse;display:block;overflow:auto;scrollbar-width:thin", "thead th,tbody th,tbody td": "padding:0.25em 0.5em;word-break:normal;overflow-wrap:normal;white-space:normal", "code": "padding:0.1em 0.25em;border-radius:3px", "pre": "overflow:auto;margin:0.6em 0;padding:0.6em;border-radius:4px;scrollbar-width:thin", "pre code": "padding:0;background:none", "img": "max-width:100%;height:auto"}||Custom CSS for the markdown preview in cell content. Key = CSS selector, Value = declaration block (e.g. "margin:0.6em 0").|

<!-- counts commands=5 settings=7 editors=3 -->

### dependencies
{"dependencies": {"@scure/base": "^2.3.0", "@std/encoding": "npm:@jsr/std__encoding", "@vscode/codicons": "^0.0.45", "codicons": "npm:@vscode/codicons@^0.0.45", "@vscode/extension-telemetry": "^1.5.2", "@vscode/vsce": "^3.9.2", "@vscode/vscode-languagedetection": "^1.0.23", "@worker-tools/typed-event-target": "^1.0.0", "@workers/typed-event-target": "npm:@jsr/workers__typed-event-target@^1.0.0", "@workers/v8-value-serializer": "npm:@jsr/workers__v8-value-serializer@^0.5.9", "file-type": "=19.6.0", "jose": "=5.10.0", "json-merge-patch": "^1.0.2", "json5": "^2.2.3", "sql-formatter": "^15.8.2", "whatwg-stream-to-async-iter": "^0.6.2"}, "devDependencies_count": 8}

Custom editor display names from package.nls.json: view = "SQLite Viewer (default)", option = "SQLite Viewer", readonly = "SQLite Viewer (read-only)", and a fourth nls name wasm = "SQLite Viewer (read-only, in-memory)" that has no matching entry in contributes.customEditors of this version [code package.nls.json].

Additional setting not shown in the table above: customColumnTypes (nls strings describe fields typeName, uiAffinity, codicon, extname, mimeType) exists in the nls file; the table lists only the keys present in package.json (7 settings) [code].

## 3. File types

- Default custom editor selectors: *.sqlite, *.sqlite3, *.db, *.db3, *.sdb, *.s3db. Language "sql" association also lists .gpkg (GeoPackage) [package.json].
- "Open With" options for any file (selector *): SQLite Viewer, SQLite Viewer (read-only).
- Viewer shows: left sidebar of Tables, Views (Experimental), Indices; main virtualized grid per table; right sidebar with Selection, Table Info, Pragma tabs [l10n].
- Command "Add SQLite File Nesting Patterns" groups .db-wal, .db-shm, .db-journal under the db file in Explorer [package.json].
- Empty files can be opened and initialised as SQLite databases [PRO changelog v26.2.x].
- Standalone web app twin at sqliteviewer.app [doc readme].

## 4. UI features

Free tier (documented as read-only)
- Fast virtualized grid with sorting and filtering per column (filter box "Filter...", Exact, Non-empty, Invert, Reset Filters, "Filter {0} rows...") [readme, l10n].
- Paging indicator "Page {0} / {1}", row count "{0} rows", "Rows:" with "({0} selected)" [l10n].
- Pin and unpin column or row ("Pin column", "Unpin row" etc.), column hide/show ("Show Column", "Hide Column"), column reorder (PRO for write), resizing [l10n, changelog].
- Table explorer with filter box "Filter tables...", "Collapse All", "Expand All", Go Back and Go Forward navigation, per-table row counts, "N/A" for unopened views; double-click expands/collapses [l10n, changelog].
- Toggle Left Side Bar and Toggle Right Side Bar; right sidebar auto-hides when narrow [l10n, changelog].
- Row detail: open in modal dialog (double-click default) with Previous row / Next row / Close modal; or open cell in a VS Code editor tab ("Edit value in VS Code Tab to the Side"); setting doubleClickBehavior modal or vscode [l10n, settings].
- Cell value viewers: text areas with "Copy to clipboard" buttons, hex view toggle ("Switch to hexadecimal", "Omitted {0} hex string"), "Save this BLOB as a file", "Download" button, JSON patch (PRO), markdown preview toggle (PRO), human-readable date, relative-to-now date, ISO-like, raw date cycling [l10n, changelog].
- Type/affinity tooltips: "Type of value", "Column type/affinity", Primary Key ({0}/{1}) badge, Foreign Key badge, NotNull, generated and alias columns marked, hidden columns marked [l10n].
- Primary key tooltips list all referencing tables [changelog 26.2.2].
- Selection: keyboard selection with Shift+Arrow, Enter, Escape; Ctrl/Cmd+A; row selection undo/redo history; warning at more than 10,000 rows selected with offer to open export menu ("Large Selection Warning") [changelog, l10n].
- Copy as (clipboard formats menu "Copy as") [l10n]; formats not enumerated in strings.
- Table Info panel: Type, Name, Properties (Without Row ID, Strict), CREATE SQL, Indices, Storage Size, Export table, Danger Zone [l10n].
- Pragma panel: read and set journal mode, auto vacuum, busy timeout, cache size, cache spill, foreign keys, defer foreign keys, ignore check constraints, journal size limit, locking mode, max page count, mmap size, page size, query only, recursive triggers, secure delete, synchronous, temp store, trusted schema, user version, WAL auto checkpoint; read-only info: encoding, page count, freelist count, schema version, application ID, data version, file format; actions: quick check, integrity check, foreign key check, optimize (Default or Dry Run), WAL checkpoint, incremental vacuum, shrink memory; filter box "Filter pragmas..." (the pragma editor itself is [PRO]) [l10n, changelog].
- Welcome empty state: "Open or drop a SQLite file.", "You can also view a sample:", "Load a sample", "Recently Opened", "Open file picker..." [l10n].
- Empty database: "This database has no tables yet." [l10n].
- Theme integration with VS Code colours, Catppuccin and high contrast fixes [changelog].
- Sponsored content: README states "Includes paid upgrade and sponsored content"; webview code links to hydejack.com?ref=vscode [code assets/index.js].

PRO tier (paid; strings and changelog)
- Editing: cell editing, batch updates across selected rows, insert row (Insert, Insert and Add Another), insert empty row when allowed, delete rows (Delete key or Cmd/Ctrl+Backspace), Backspace sets NULL, boolean input UI, date inputs, UTC/local toggle per column, JSON patch, drag and drop file as BLOB, "Delete BLOB", inline foreign keys expandable and editable in row detail with nested levels and Collapse All, text input undo history, markdown preview with sqliteViewer.markdownPreviewStyles CSS.
- Schema editing: Create table (sidebar field), add column (type presets including custom types, Unique, Primary Key, Auto Increment, Default Value presets, Check Constraint presets, Foreign Key with clause presets, Generated Column), edit column for empty tables, drop column, drop table, rename columns, table options Without Row ID and Strict (only when table is empty) [l10n].
- Transactions: instant commit (never / remote-only / always), undo and redo, save, save a copy, warnings for more than 32,766 modified cells and for ALTER/DROP TABLE changesets that cannot be undone; delete with FK failure offers "Defer foreign keys and retry" [l10n, settings].
- Export: Export dialog and "Export Table" command; options Format, Include CREATE statement, Include column headers, Batch size, BLOB cutoff, Rows to export, Visible columns; flow with progress "Exporting {0} from {1}", "Counting rows...", "Writing file...", "Successfully exported {0} rows to {1}", cancel [l10n]. The list of formats is selected through "Select export format"; names not in the l10n bundle [inf].
- No size cap (free tier default sqliteViewer.maxFileSize 200 MB) [settings].
- License activation commands: Activate License Key, Deactivate License Key, Offline License Activation (JWT access token, for Business Edition) [package.json, l10n].

Messages and errors (l10n): "Failed to open database", "Document is read-only", "Database too large to save as a copy", "Failed to read file from VS Code", "Cannot write in current environment. If you are connected to remote host, make sure SQLite Viewer is installed", "SQLite Viewer Free only supports reading data", "Upgrade to PRO to view this field", "Database is too large. Upgrade to SQLite Viewer PRO to remove all size restrictions".

Status bar: none found [code]. Query runner: none ("No query runner" is a listed caveat in the readme) [doc].

## 5. Editing, save behaviour, limits

- Free: read-only and cached; files must be under 200 MB and are loaded into memory (internal limit 4GB, platform limits earlier) [doc, setting].
- PRO: edits run in a transaction; saved on Save, or committed instantly per sqliteViewer.instantCommit (ignored for read-only databases); undo/redo for edits and separately for row selection and text inputs; transaction is closed when undo returns to saved state; antifreeze cancels long operations when navigating [changelog].
- Remote and web: instant commit default remote-only [setting]; database written back through the extension host; temp files .shm/.wal left behind (issue #77).
- Large file issues: >2GB DB cannot open (#57).

## 6. Security and privacy

- Telemetry: yes. @vscode/extension-telemetry ^1.5.2 sends events "install" and "open" [code sendTelemetryEvent]; endpoints bundled include Azure Application Insights and Microsoft OneCollector (dc.services.visualstudio.com, breeze.aimon.applicationinsights.io, eastus-8.in.applicationinsights.azure.com, mobile.events.data.microsoft.com, browser.events.data.microsoft.com, eastus.livediagnostics.monitor.azure.com) [code out/extension.js]. The library honours VS Code's telemetry.telemetryLevel setting by design [inf from library behaviour].
- Network: license validation against https://vscode.sqliteviewer.app (registration API, access token JWT, "No response from license validation service", "License validation request timed out"); a checkout/landing page (preview.sqlite-viewer-pro-landing-page.pages.dev, localhost:8788 development URL) loaded in the webview ("Failed to load the upgrade page"); gravatar.com reference; links to open-vsx.org and marketplace [code, l10n].
- Language detection of cell contents uses @vscode/vscode-languagedetection with a bundled TensorFlow.js model (out/group1-shard1of1-SXCO46LY.bin), run locally [code listing, dependencies].
- CSP: header built by the extension (variable, not statically readable in the bundle) [code]; webview enableScripts and retainContextWhenHidden true.
- Workspace trust: no capabilities declaration in package.json [code].
- SQL write protection: free tier is read-only; read-only custom editor variants and in-memory WASM mode exist; the database engine is SQLite compiled to WebAssembly (out/worker.js, assets/sqlite3.wasm), no native binaries [code listing, doc "no native dependencies"].
- Hostile databases: parsed in a WASM sandbox in a worker; PRAGMA trusted_schema is exposed in the pragma panel [l10n]. Issue #96 is an antivirus false positive on the bundle.

## 7. Dependencies (package.json dependencies, partial)

@scure/base ^2.3.0, @std/encoding (jsr), @vscode/codicons ^0.0.45, @vscode/extension-telemetry ^1.5.2, @vscode/vsce ^3.9.2 (listed as dependency), @vscode/vscode-languagedetection ^1.0.23 (TensorFlow.js), @worker-tools/typed-event-target ^1.0.0, @workers/typed-event-target (jsr); webview bundle includes marked (markdown), clipboard-polyfill, virtualstate/navigation; SQLite and SQLite WASM 3.53.4 (SQLite is public domain). Full version list is in package.json dependencies (output truncated at 400 chars in the table helper).

## 8. Known limitations and open issues

GitHub open issues by comments (last line is repo stats):

#57 [6c] Could not Open .DB File More than 2GB
#94 [4c] Promise.withResolvers is not a function, VSCode Insider in WSL2, Ubuntu24
#99 [3c] Blank viewer in VS Code 1.139.0 (works in 1.138)
#91 [2c] Every time a click a table name lately, it opens a new browser window with a URL that that's the DB name and table in it
#90 [2c] [Bug/Feature]: Support encrypted base
#81 [2c] Feature request: add formatted view for JSON or other formats for column values
#30 [2c] [feature] CSV viewing
#73 [1c] Feature Request: Add ability to select cells/rows/columns for copying their values (incl. headers)
#7 [1c] Bug Report: Couldn't show table normal in ssh remote console
#98 [0c] Getting PRO to work in code-server (browser) on VPS
#96 [0c] PUA.Html.Exploit.CVE_2012_0469-1 FOUND
#95 [0c] Add url parameter to pass initial initial sql query
#93 [0c] cant see anything
#83 [0c] A minor visual bug
#77 [0c] Temp files (.shm, .wal) not removed when closing VS Code tab for Viewer
#34 [0c] Pressing the 'download' button in a table cause exception
stars=315 open_issues=16 pushed=2026-09-24T10:07:55Z license=NOASSERTION archived=false

Themes: large file limits (#57), VS Code version compatibility (#94 Promise.withResolvers, #99 blank viewer on 1.139), remote/SSH and code-server (#7, #98), unwanted new browser window on table click (#91), encryption (#90), formatted/JSON column view (#81), cell range copy (#73), CSV import/view (#30), initial SQL query by URL (#95), temp files (#77), download exception (#34), antivirus false positive (#96).

## 9. Unusual or unique

- Freemium model: free read-only viewer with an in-product PRO upsell, sponsored content and licence server.
- SQLite via WebAssembly means web and remote support with no native modules.
- Deep PRAGMA control panel and schema editor (PRO).
- Date interpretation engine (Julian, Excel serial, FILETIME, .NET ticks, Unix seconds/ms/us) with UTC/local toggle per column.
- Inline foreign key expansion with nested editing.
- Local ML language detection for cells opened in a VS Code tab.
- Localised into 7 languages.
