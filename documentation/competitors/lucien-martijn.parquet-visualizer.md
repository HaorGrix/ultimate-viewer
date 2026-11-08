# Feature inventory: Parquet Visualizer (lucien-martijn.parquet-visualizer)

Source: Open VSX vsix 0.31.1 unpacked at work/lucien-martijn.parquet-visualizer/extension (README.md, CHANGELOG.md, package.json, out/extension.js 970 KB bundle, out/worker.js 1.36 MB, media/scripts/*.js), GitHub API. Tags: [doc], [code], [inf].

## 1. Identity

| Field | Value | Source |
|---|---|---|
| Id | lucien-martijn.parquet-visualizer | package.json |
| Display name | Parquet Visualizer | package.json |
| Publisher | lucien-martijn | package.json |
| Version | 0.31.1 (Open VSX timestamp 2026-01-17) | package.json, Open VSX API |
| VSIX size / files | 34,636,752 bytes / 256 files | download |
| Min VS Code / node | vscode ^1.74.0; node >18.0.0 | package.json |
| Activation | activationEvents is an empty array (activates through the custom editor) | package.json |
| Web extension | No (no browser entry; native DuckDB binding). Open issue #35 requests vscode web | package.json, GitHub |
| Capabilities | none declared | package.json |
| Licence | MIT | package.json |
| Open VSX stats | about 76,900 downloads, 3 reviews, average 5.0 | Open VSX API |
| Repo | https://github.com/Data-Lake-Visualizer/vscode-parquet-visualizer (43 stars, 35 open issues, pushed 2026-02-19) | package.json, GitHub |

Changelog, last 12 months (CHANGELOG.md; releases shown go to 2026-01-17): 0.31.0 (2026-01-16) Avro file format support; 0.30.7 (2026-01-11) CTE queries fixed, UX improved by using actual read functions in the editor; 0.30.6 list type formatting; 0.30.5 Excel export filters unsupported column types, handles stuck "Exporting..." state and file cleanup, integer/float type checks in TableWrapper; 0.30.4 struct type parsing for complex types; 0.30.3 DuckDB node-api bindings included in vsix; 0.30.2 BigInt handling in query-result JSON; 0.30.1 schema key references for Ace completions; 0.30.0 and earlier: working AWS remote, selecting/copying column names, column tooltips on hover, search/copy/export on data and schema tabs, keep page on page-size change, parquet-wasm works with DuckDB, CSV support, runQueryOnStartup setting (older), Brotli support via DuckDB 1.1.3, sort on data view and on whole dataset query view, "all" page size, resizable query editor, WSL/Windows open-folder after export.

## 2. package.json contributes

Keys: configuration, customEditors. No commands, keybindings, menus, views, languages.

### Identity fields (package.json)
- name: parquet-visualizer
- displayName: Parquet Visualizer
- publisher: lucien-martijn
- version: 0.31.1
- license: MIT
- homepage: https://github.com/Data-Lake-Visualizer/vscode-parquet-visualizer
- engines: {'vscode': '^1.74.0', 'node': '>18.0.0'}; categories: ['Visualization', 'Data Science', 'Formatters', 'Other']; keywords: ['parquet', 'csv', 'avro', 'visualizer', 'table', 'schema', 'SQL', 'duckdb', 'query']
- extensionKind: None; capabilities: None; extensionDependencies: None; extensionPack: None
- repository: {'type': 'git', 'url': 'https://github.com/Data-Lake-Visualizer/vscode-parquet-visualizer.git'}; bugs: {'url': 'https://github.com/Data-Lake-Visualizer/vscode-parquet-visualizer/issues', 'email': 'lucienmartijn@gmail.com'}
- main: ./out/extension.js; browser: None; activationEvents: []
- contributes keys: ['configuration', 'customEditors']

### customEditors
|viewType|displayName|priority|selectors|
|--|--|--|--|
|parquet-visualizer.parquetVisualizer|Parquet Visualizer|None|[{'filenamePattern': '*.parquet'}, {'filenamePattern': '*.parq'}, {'filenamePattern': '*.pq'}, {'filenamePattern': '*.csv'}, {'filenamePattern': '*.avro'}]|

### configuration
|key|type|default|enum|description|
|--|--|--|--|--|
|parquet-visualizer.backend|string|"duckdb"|['duckdb', 'parquet-wasm']|Choose a backend for reading the parquet file.|
|parquet-visualizer.defaultQuery|string|"SELECT *\r\nFROM data\r\nLIMIT 1000;"||Default SQL query template. The `FROM data` clause will be automatically replaced with the appropriate DuckDB function (`read_parquet('path')` for Parquet files or `read_csv('path')` for CSV files) based on the file type. You can customize the query structure (SELECT columns, WHERE clauses, LIMIT, etc.) and the function name will be automatically substituted.|
|parquet-visualizer.RunQueryKeyBinding|string|"Ctrl-Enter"||Default Key Binding for running queries. If Ctrl is written, it will be translated to Command for mac and vica versa. E.g., Ctrl-E will be synonymous to Command-E.|
|parquet-visualizer.defaultPageSizes|['array']|["20", "All"]||Set the default page size for data and query tab.|
|parquet-visualizer.dateTimeFormat|string|"ISO8601"||Set datetime format for columns of timestamp type. Defaults to ISO8601. You can set a custom format like `YYYY-MM-DD HH:mm:ss.SSS Z`. Find rules for formatting [here](https://www.npmjs.com/package/date-and-time#formatdateobj-arg-utc).|
|parquet-visualizer.outputDateTimeFormatInUTC|boolean|true||Outputs the datetime format for timestamp columns in UTC or in local time.|
|parquet-visualizer.logging.panel|boolean|false||Write diagnostic logs to an output panel.|
|parquet-visualizer.logging.folder|string|null||Write diagnostic logs under the given directory.|
|parquet-visualizer.logging.level|string|"info"|['off', 'fatal', 'error', 'warn', 'info', 'debug', 'trace']|Log level.|

<!-- counts commands=0 settings=9 editors=1 -->

### dependencies
{"dependencies": {"@aws-sdk/client-s3": "^3.735.0", "@aws-sdk/client-sts": "^3.735.0", "@duckdb/node-api": "^1.4.3-r.2", "@vscode-logging/logger": "^2.0.0", "@vscode-logging/wrapper": "^2.0.0", "@vscode/extension-telemetry": "^0.9.7", "apache-arrow": "^15.0.0", "comlink": "^4.4.2", "date-and-time": "^3.6.0", "exceljs": "^4.4.0", "ini": "^5.0.0", "parquet-wasm": "^0.6.0", "vscode-uri": "^3.0.8"}, "devDependencies_count": 20}

Note: the README configuration table lists defaultPageSizes default ["20","50","100","500","all"] while package.json default is ["20","All"], and the README omits logging settings (doc vs code mismatch).

## 3. File types and what the viewer shows

| Extension | Handling | Source |
|---|---|---|
| .parquet, .parq, .pq | Parquet via DuckDB (default) or parquet-wasm | package.json selectors |
| .csv | CSV via DuckDB read_csv (query template substitutes FROM data) | selectors, setting description |
| .avro | Avro (added 0.31.0) | selectors, changelog |

Custom editor with default selectors for *.csv means this extension competes with other CSV editors for .csv files [inf]. The webview has tabs: Query (first tab), Data, Schema, Metadata [doc, code]. Header text "Parquet Visualizer".

## 4. UI features

Tabs: Query, Data, Schema, Metadata (">Data<", ">Schema<", ">Metadata<", ">Query<", ">Results<" in webview) [code].

Data tab [doc, code]
- Tabular grid (Tabulator 5.5.2) with pagination: Prev, Next, First Page, Last Page, "Page Size" dropdown (defaultPageSizes, "All" option), "Showing ..." counter.
- Sort by header click; "Reset Sort"; search box "Search rows"; copy page to clipboard ("Copy page to clipboard"); export; column name selection and copy; tooltip on column hover; HTML in cells is checked and escaped (0.x "add a check whether cell contains HTML") [changelog].
- Click a struct, list or complex cell to open a popup with the full value [doc "Inspect Struct Value"].
- Timestamp formatting via dateTimeFormat (ISO8601 default or custom date-and-time pattern) and UTC or local output.

Query tab
- SQL editor (Ace, SQL mode) with column-name autocomplete including names with spaces and struct handling; default query template (defaultQuery) where "FROM data" is replaced by read_parquet('path') or read_csv('path'); keyboard shortcut Ctrl/Cmd-Enter to run (configurable RunQueryKeyBinding); Run and Clear buttons moved to the top; resizable editor; "query is already running" guard; CTE support [doc, code, changelog].
- Results grid with pagination, search over the whole result set, sort over the whole result set, copy to clipboard ("Data copied from <tab>"), "Export" menu with "To CSV", "To Excel", "To JSON", "To ndJSON", "To Parquet" via showSaveDialog ("Export Results as <format>"), toast "Exported query result to <path>" with an "Open folder" button; Excel export casts unsigned columns to bigint and filters unsupported column types [doc, code, changelog].
- Query results schema is available as the result schema, not the file schema [changelog].

Schema tab: columns with types, pagination, popup for struct type [doc]. Metadata tab: file metadata in tabular form [doc].

Theme: light or dark CSS chosen from the VS Code colour theme and updated live [doc "Color Theme"].
Messages: "An unexpected error occurred while loading the editor.", "Failed to get data for data tab.", "Failed to run the initial query." [code].
Status bar: none found. Localisation: none [code].

## 5. Editing, save, limits

- Read only for the source file. Issue #33 asks for SQL-based edit support; not implemented.
- Query results can be exported to disk; exporting uses an in-memory DuckDB table created with an atomic CREATE OR REPLACE ... AS (CTAS) [changelog "atomically create or replace a table"].
- Limits: DuckDB runs on :memory: database in a worker (worker.js, DuckDBInstance.create(":memory:")); "All" page size can load a lot into the webview; no documented row cap [code, inf]. BROTLI parquet handled via DuckDB since 1.1.3; parquet-wasm backend supports all codecs except LZ4 [doc].

## 6. Security and privacy

- Telemetry: yes. @vscode/extension-telemetry ^0.9.7 with Azure Application Insights endpoints (dc.services.visualstudio.com, breeze.aimon.applicationinsights.io, westeurope-5.in.applicationinsights.azure.com, westeurope.livediagnostics.monitor.azure.com). Events (code): extensionActivated, fileOpened, fileParsingResult, fileParsingFallback, queryStarted, queryResultsCopied, queryResultsExported, onSearch, onSort, pageSizeChanged, firstPageButtonClicked, prevPageButtonClicked, nextPageButtonClicked, lastPageButtonClicked, popupOpenened (sic). README states: it respects isTelemetryEnabled and onDidChangeTelemetryEnabled and sends zero events when disabled [doc, code].
- Network: telemetry only plus AWS SDK for S3 and STS (@aws-sdk/client-s3, client-sts) for the "add working aws remote" feature; the credentials and sts strings appear in code. Issue #255 reports S3 files cannot be opened directly, so the S3 path may be partial [code, changelog, GitHub].
- CSP: the extension sets a Content-Security-Policy meta tag in the generated webview HTML; the full string is built dynamically and was not statically readable in the minified bundle [code].
- Workspace trust: no capabilities declaration [package.json].
- SQL write protection: none found. Users can run arbitrary DuckDB SQL on an in-memory database, and DuckDB can read other local files (read_csv, read_parquet, glob) and may write via COPY ... TO; no enable_external_access, access_mode or lock_configuration setting was found in the bundle (grep returned nothing) [code, inf]. A hostile workspace cannot run queries on its own, but a query pasted by a user is unrestricted.
- Hostile files: parsed by the native DuckDB binding in the extension host (native @duckdb/node-api in out/node_modules/@duckdb) and by parquet-wasm; a malicious file could target DuckDB or Arrow parsers [inf]. Cell HTML is checked before display [changelog].
- Issue #252 notes a behavioural regression about DuckDB extensions from the system install [GitHub].

## 7. Dependencies (package.json dependencies)

| Library | Version | Use |
|---|---|---|
| @duckdb/node-api | ^1.4.3-r.2 | primary backend and SQL engine (native) |
| parquet-wasm | ^0.6.0 | alternate backend |
| apache-arrow | ^15.0.0 | arrow data handling |
| @aws-sdk/client-s3, @aws-sdk/client-sts | ^3.735.0 | S3 remote access |
| @vscode/extension-telemetry | ^0.9.7 | telemetry |
| @vscode-logging/logger, wrapper | ^2.0.0 | logging |
| exceljs | ^4.4.0 | Excel export |
| comlink | ^4.4.2 | worker messaging |
| date-and-time | ^3.6.0 | timestamp formatting |
| ini | ^5.0.0 | AWS config parsing [inf] |
| vscode-uri | ^3.0.8 | URIs |
| Frontend in media/scripts | Tabulator 5.5.2, Ace editor (src-min), Font Awesome | grid, SQL editor, icons |
20 devDependencies. Licences not shipped as separate files for most libraries [listing].

## 8. Known limitations and open issues

Open issues by comment count (last line repo stats; 35 open):

#133 [19c] Feature Request - Support for VSCode Custom File Systems
#132 [10c] problems opening parquet file on Intel Macbook Pro
#211 [6c] Error: too small to be a Parquet file
#217 [5c] Error when opening parquet files
#121 [4c] Exporting as Excel: Date fields come out in the format dd-mm-yy
#248 [3c] bug (major) : No information shown when trying to use the last version
#205 [3c] Feature Request: Add a "Data (Transposed)" tab which puts the table columns along the rows
#212 [2c] query with CTE does not work
#124 [2c] Feature: Data View - Add icons showing data type of columns
#94 [2c] Feature: Query View - Fields
#93 [2c] Feature: Query View - Running -> Cancel button
#219 [1c] Support microsecond precision (`SSSSSS`) in `parquet-visualizer.dateTimeFormat`
#216 [1c] Feature Request : add map visualisation when geo parquet ?
#214 [1c] Feature Request: Add "Fit to Page" option in page size dropdown
#129 [1c] Feature: Save last exported path between sessions
#95 [1c] Feature: Query View - Mouse-over copy button on td (single value)/th (whole column)
#82 [1c] Feature: Query View - Add Copy All button
#256 [0c] DD/MM/YYYY View Support for Date32
#255 [0c] Unable to open files directly from S3
#254 [0c] Allow excluding specific file types
#252 [0c] Behavior regression: Extensions in system duckdb are no longer used
#247 [0c] bug (minor): numbers with underscores in SQL statement do not get proper coloring
#246 [0c] bug (minor): add missing autocomplete entrees to mode-sql.js
#245 [0c] feature request: popover copy option
#243 [0c] feature request: copy options
#242 [0c] feature request: right-click context menu copy single value / copy column / copy table / copy table without headers / copy row / copy row without headers / copy selected (default) options
#225 [0c] feature request: fallback query, specified path for projects / folders
#200 [0c] error viewing query results and data on remote server
#186 [0c] feature: improve auto complete with struct types
#149 [0c] Feature: Add commas to numeric statistics and possibly dataset for ints/floats
#59 [0c] improve column selection in data tab
#56 [0c] Add support for downloading parquet files from AWS
#35 [0c] add support for vscode web
#33 [0c] add edit parquet support w/ SQL
stars=43 open_issues=35 pushed=2026-02-19T16:32:56Z license=MIT archived=false

Themes: remote and filesystem (#133 custom file systems, #200 remote server, #255 S3, #56 AWS download, #35 web), file opening errors (#211, #217, #132, #248), DuckDB behaviour (#212 CTE, #252 extensions), dates and numbers (#121, #219, #256, #149), UX (#205 transposed view, #124 type icons, #94 field list, #93 cancel button, #214 fit page size, #129 save export path, #95/#82/#245/#243/#242 copy options, #254 exclude file types, #225 fallback query), maps (#216), editing (#33).

## 9. Unusual or unique

- Full SQL (DuckDB) over the file with autocomplete, plus export of results to five formats including Parquet and Excel.
- Handles CSV and Avro in addition to Parquet.
- Two switchable engines (DuckDB, parquet-wasm).
- Product telemetry on feature usage (page buttons, sort, search) with an opt-out that follows the VS Code setting.
- 34.6 MB package due to native DuckDB and the AWS SDK.
