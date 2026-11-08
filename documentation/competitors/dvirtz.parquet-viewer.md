# Feature inventory: parquet-viewer (dvirtz.parquet-viewer)

Source: Marketplace vsix 3.1.1 unpacked at work/dvirtz.parquet-viewer/extension (README.md, CHANGELOG.md, dist/src/*.js, package.json, packages/parquet-reader), GitHub API. Tags: [doc], [code], [inf].

## 1. Identity

| Field | Value | Source |
|---|---|---|
| Id | dvirtz.parquet-viewer | package.json |
| Display name | parquet-viewer | package.json |
| Publisher | dvirtz | package.json |
| Version | 3.1.1 (2026-08-29) | package.json, CHANGELOG |
| VSIX size / files | 74,810,139 bytes / 3,371 files (about 147 MB unpacked node_modules plus six native prebuilds) | download |
| Min VS Code / node | vscode ^1.91.1; engines.node >=21.0.0 | package.json |
| Activation | none declared; activates through the customEditor contribution | package.json |
| Web extension | No (browser: none; uses a native addon and node streams). Issue #47 requests vscode web | package.json, GitHub |
| Capabilities | untrustedWorkspaces supported "limited", restrictedConfigurations parquet-viewer.logging.folder | package.json |
| Licence | MIT | package.json |
| Last update | 2026-08-29 (Marketplace lastUpdated 2026-08-29) | Marketplace API |
| Installs | about 448,000, rating 3.48 (23 ratings) | Marketplace API |
| Repo | https://github.com/dvirtz/vscode-parquet-viewer (50 stars, 5 open issues, pushed 2026-11-05) | package.json, GitHub |

Changelog, last 12 months (CHANGELOG.md): 3.1.1 (2026-08-29) restrict logging.folder (#199) plus dependency bumps; 3.1.0 (2026-06-17) customise JSON output file extension (#188), headless integration tests; 3.0.2 (2026-04-14) README badges; 3.0.1 (2025-11-21) Windows ARM64 build, Arrow upgrade, Node upgrade; 3.0.0 (2025-11-19) breaking: removed parquet-tools support and deprecated settings, raised minimum VS Code version.

## 2. package.json contributes

Keys: configuration, customEditors. No commands, no keybindings, no menus, no views, no languages. The "reopen" action is a link inside the editor webview, not a command.

### Identity fields (package.json)
- name: parquet-viewer
- displayName: parquet-viewer
- publisher: dvirtz
- version: 3.1.1
- license: MIT
- homepage: https://github.com/dvirtz/vscode-parquet-viewer
- engines: {'node': '>=21.0.0', 'vscode': '^1.91.1'}; categories: ['Other']; keywords: ['parquet', 'spark', 'viewer']
- extensionKind: None; capabilities: {'untrustedWorkspaces': {'supported': 'limited', 'restrictedConfigurations': ['parquet-viewer.logging.folder']}}; extensionDependencies: None; extensionPack: None
- repository: {'type': 'git', 'url': 'https://github.com/dvirtz/vscode-parquet-viewer.git'}; bugs: {'url': 'https://github.com/dvirtz/vscode-parquet-viewer/issues', 'email': 'smcbreen@microsoft.com'}
- main: ./dist/src/extension; browser: None; activationEvents: None
- contributes keys: ['configuration', 'customEditors']

### customEditors
|viewType|displayName|priority|selectors|
|--|--|--|--|
|parquetViewer.parquetViewer|Parquet Viewer|None|[{'filenamePattern': '*.parquet'}]|

### configuration
|key|type|default|enum|description|
|--|--|--|--|--|
|parquet-viewer.logging.panel|boolean|false||Write diagnostic logs to an output panel|
|parquet-viewer.logging.folder|string|""||Write diagnostic logs under the given directory|
|parquet-viewer.logging.level|string|"info"|['off', 'fatal', 'error', 'warn', 'info', 'debug', 'trace']|Log level|
|parquet-viewer.backend|string|"arrow"|['parquets', 'arrow', 'parquet-wasm']|Which backend to use for reading the files|
|parquet-viewer.json.space|['string', 'number']|0||JSON indentation space, passed to `JSON.stringify` as is, see [mdn](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/stringify#parameters) for details.|
|parquet-viewer.json.asArray|boolean|false||Format output JSON as one big array|
|parquet-viewer.format|string|"json"|['json', 'csv']|Textual representation format|
|parquet-viewer.csv.separator|string|", "||CSV field separator|
|parquet-viewer.json.extension|string|"json"||Extension of JSON formatted output|

<!-- counts commands=0 settings=9 editors=1 -->

### dependencies
{"dependencies": {"@dvirtz/parquets": "^0.11.6", "@vscode-logging/logger": "^1.2.3", "@vscode-logging/wrapper": "^1.0.1", "apache-arrow": "^15.0.0", "color-string": "^1.6.0", "parquet-reader": "file:packages/parquet-reader", "parquet-wasm": "^0.5.0", "split2": "^4.2.0"}, "devDependencies_count": 26}

Note: README documents parquet-viewer.json.extension as "parquet-vierer.json.extension" (typo in README) and lists default backend `parquets` whereas package.json default is `arrow` [doc vs code mismatch].

## 3. File types and what the viewer shows

- Only *.parquet (customEditor selector filenamePattern *.parquet, default priority) [package.json].
- The custom editor is a stub webview containing text "Click here to view contents" and it immediately opens a read-only virtual text document with URI scheme `parquet` whose path is <file>.parquet.as.<ext> where ext is json (configurable) or csv [code parquet-editor-provider.js, parquet-document.js]. The content is the file rendered as text:
  - JSON: one JSON object per row, one per line (JSON Lines) or one big array (json.asArray), optional indentation (json.space number or string) [doc, settings].
  - CSV: header line from first row keys, then values joined by csv.separator (default ", ") [code csv-formatter.js]. No quoting or escaping implemented in the formatter: values are joined with the separator [code, inf].
- Display is plain text in a normal VS Code editor: no grid, sort, filter, schema view, statistics or charts.
- A file system watcher on the parquet path refreshes the virtual document when the file or settings change [code parquet-document.js line 60].

## 4. UI features (complete list: the extension is minimal)

1. Auto-open of text view when a .parquet file is opened [doc README "automatically"].
2. A link "here" in the webview to reopen the text view after closing it [doc, code].
3. Backend selection: arrow (Apache Arrow C++ via a prebuilt N-API addon packages/parquet-reader, "latest and greatest parquet features"), parquet-wasm (Rust Arrow/Parquet in WASM; supports most compressions except LZ4), parquets (TypeScript fork, parquet 1.0.0 with snappy only; deprecated) [doc README Backends].
4. Deprecation toast for the parquets backend: "Backend parquets is deprecated and will be removed in a future version. Please switch to another backend" with actions "Open settings", "Ignore" (remembered in global state key 'ignore deprecation warning'), "View documentation" [code settings.js].
5. Output format json or csv; JSON space and array options; JSON file extension option (for associating the virtual file with other extensions) [settings].
6. Size limit: output truncated at 50 MB; a final line {"warning":"file size exceeds 50MB limit"} is appended [code FILE_SIZE_MB_LIMIT = 50; doc README "Size limit"].
7. Error handling: read errors shown as an error toast "while reading <path>: <error>" and written into the document [code parquet-document.js line 95].
8. Logging: Output panel (logging.panel), log folder (logging.folder, restricted in untrusted workspaces), level off, fatal, error, warn, info, debug, trace; uses @vscode-logging/logger [settings, code].
9. Pairing recommendations: JSON Table Viewer (needs asArray) and Edit CSV for tabular views [doc README "A richer view"].

No status bar item, no toolbar, no localisation, no keyboard shortcuts, no row paging (streams record batches and stops at the byte limit) [code].

## 5. Editing, save, limits

- Read only: the virtual `parquet` scheme document cannot be saved back to Parquet [inf from TextDocumentContentProvider].
- Limit: 50 MB of rendered text; very large parquet files are truncated, not paged [code].
- Memory: streamed through record batch transform (apache-arrow RecordBatch stream) so memory use is bounded by the 50 MB cap plus buffers [code record-batch-transform.js, inf].

## 6. Security and privacy

- Telemetry: none found; only local logger [code grep: no telemetry or fetch, the only URL is the documentation link in settings.js].
- Network: none at runtime; the "View documentation" action opens https://github.com/dvirtz/vscode-parquet-viewer#backends in the browser [code].
- Webview CSP: the CSP meta tag in parquet-editor-provider.js is commented out (`<!-- <meta http-equiv="Content-Security-Policy" ...> -->`), so the stub webview has no CSP; scripts are limited to a nonce-tagged inline script and the HTML contains no file content except the file path used as an href [code line "Content-Security-Policy" in parquet-editor-provider.js]. Webview title is the boilerplate "browser-amd-editor".
- Workspace trust: untrustedWorkspaces "limited" with logging.folder restricted (fix in 3.1.1 for #199) [package.json, changelog].
- Hostile files: parsed by native Arrow C++ code (arrow backend) or WASM or JS; a malicious Parquet file could exploit the native reader because it runs in the extension host with full privileges [inf]. The Marketplace package ships six native prebuilds: win32-arm64, win32-x64, linux-arm64, linux-x64, darwin-arm64, darwin-x64 [code listing].
- SQL: not applicable.

## 7. Dependencies (package.json dependencies)

| Library | Version | Use |
|---|---|---|
| @dvirtz/parquets | ^0.11.6 | TypeScript parquet reader (deprecated backend) |
| parquet-wasm | ^0.5.0 | WASM backend (Rust arrow/parquet) |
| parquet-reader (local packages/parquet-reader) | file | native N-API wrapper around Arrow C++ |
| apache-arrow | ^15.0.0 | record batch streams |
| @vscode-logging/logger, @vscode-logging/wrapper | ^1.2.3, ^1.0.1 | logging |
| color-string | ^1.6.0 | present in dependencies, no visible use [inf] |
| split2 | ^4.2.0 | line splitting |
| 26 devDependencies | n/a | build and test |

Licences: parquet-wasm ships LICENSE_APACHE and LICENSE_MIT [code listing]; others not enumerated.

## 8. Known limitations and open issues

GitHub open issues (last line is repo stats):

#30 [5c] bundle the extension
#142 [1c] test extension using vsix only
#106 [0c] add a nodejs-polars backend
#47 [0c] enable using in vscode web
stars=50 open_issues=5 pushed=2026-11-05T00:08:40Z license=MIT archived=false

Themes: packaging and size (#30 bundle the extension, #142 vsix-only tests), new backend request (#106 nodejs-polars), web support (#47). Structural limitations: text only view, 50 MB cap, no schema or metadata, no filtering.

## 9. Unusual or unique

- Three interchangeable parquet engines (native Arrow, WASM, pure JS).
- Presents data as a virtual JSON or CSV text document so any other extension can provide the grid.
- 74.8 MB package because it ships native binaries for six platforms and the full node_modules tree (3,371 files).
