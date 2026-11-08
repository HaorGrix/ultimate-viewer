# Feature inventory: Data Preview (RandomFractalsInc.vscode-data-preview)

Source: Marketplace vsix 2.3.0 unpacked at work/RandomFractalsInc.vscode-data-preview/extension (README.md, CHANGELOG.md, package.json, out/*.js plain TypeScript output, web/data.view.html, web/scripts), GitHub API. Open VSX hosts older 2.2.0 (2020-11-29). Tags: [doc], [code], [inf].

## 1. Identity

| Field | Value | Source |
|---|---|---|
| Id | RandomFractalsInc.vscode-data-preview | package.json |
| Display name | Data Preview | package.json |
| Publisher | RandomFractalsInc | package.json |
| Version | 2.3.0 (Marketplace lastUpdated 2023-04-13; CHANGELOG dates v2.3.0 as 2021-02-28) | package.json, Marketplace API, CHANGELOG |
| VSIX size / files | 34,433,252 bytes / 9,898 files (node_modules about 130 MB unpacked, not bundled) | download |
| Min VS Code / node | vscode ^1.49.0; node >=10.2.0 | package.json |
| Activation | onCommand data.preview, data.preview.on.side, data.preview.remote; onWebviewPanel data.preview; onLanguage for json, json5, jsonl, hjson, arrow, avro, parquet, config, env, properties, ini, yaml and more | package.json |
| Web extension | No (browser: none); issue #298 asks for it | package.json, GitHub |
| Capabilities | none declared | package.json |
| Licence | Apache-2.0 | package.json |
| Installs | about 797,000, rating 3.87 (52 ratings) | Marketplace API |
| Repo | https://github.com/RandomFractals/vscode-data-preview (592 stars, 69 open issues, last push 2024-01-19) | package.json, GitHub |
| Maintenance | Effectively unmaintained: no release since 2023-04 on the Marketplace, repo quiet since January 2024 | Marketplace API, GitHub |

Changelog highlights (CHANGELOG.md; the file refers to GitHub releases for earlier versions): v2.3.0 (2021-02-28) add .parquet preview (#13); v2.2.0 (2020-09-27) flatten nested object properties for JSON arrays (#168), use jsonc-parser for JSON loading (#222); v2.1.0 (2020-09-22) hide status bar item after launch, adopt asWebviewUri, new categories, update to VS Code 1.49 and refresh libraries for avro, hjson, yaml, json5, excel. Nothing in the last 12 months.

## 2. package.json contributes

Keys: languages, commands, keybindings, menus, configuration. No customEditors (it uses its own webview panels plus preview commands), no views.

### Identity fields (package.json)
- name: vscode-data-preview
- displayName: Data Preview
- publisher: RandomFractalsInc
- version: 2.3.0
- license: Apache-2.0
- homepage: https://github.com/RandomFractals/vscode-data-preview/README.md
- engines: {'vscode': '^1.49.0', 'node': '>=10.2.0'}; categories: ['Data Science', 'Formatters', 'Programming Languages', 'Visualization']; keywords: ['dataViz', 'data tools', 'data preview', 'data schema', 'data view', 'data viewer', 'data inspector 🕵️', 'charts', 'grid', 'editable grid', 'graph', 'large data', 'async data', 'http data', 'remote data', 'data formatter', 'data export', 'data import', 'markdown table', 'json array', 'json line', 'jsonl', 'json5', 'hjson', 'ndjson', 'arrow', 'avro', 'parquet', 'config', 'env', 'properties', 'ini', 'yaml', 'yml', 'Excel', 'workbook', 'spreadsheet', 'csv', 'tsv', 'txt', 'tab', 'dif', 'ods', 'xls', 'xlsb', 'xlsx', 'xlsm', 'xml', 'html']
- extensionKind: None; capabilities: None; extensionDependencies: None; extensionPack: None
- repository: {'type': 'git', 'url': 'https://github.com/RandomFractals/vscode-data-preview'}; bugs: https://github.com/RandomFractals/vscode-data-preview/issues
- main: ./out/extension; browser: None; activationEvents: ['onCommand:data.preview', 'onCommand:data.preview.on.side', 'onCommand:data.preview.remote', 'onWebviewPanel:data.preview', 'onLanguage:json', 'onLanguage:json5', 'onLanguage:jsonl', 'onLanguage:hjson', 'onLanguage:arrow', 'onLanguage:avro', 'onLanguage:parquet', 'onLanguage:config', 'onLanguage:env', 'onLanguage:properties', 'onLanguage:ini', 'onLanguage:yaml', 'onLanguage:md', 'onLanguage:csv', 'onLanguage:tsv', 'onLanguage:excel']
- contributes keys: ['languages', 'commands', 'keybindings', 'menus', 'configuration']


### commands
|id|title|category|icon|enablement|keybinding|
|--|--|--|--|--|--|
|data.preview|Preview Data|Data|{'light': './images/data-preview.svg', 'dark': './images/data-preview-dark.svg'}||ctrl+shift+d (mac None) when None|
|data.preview.on.side|Preview Data on Side|Data|{'light': './images/data-preview-side.svg', 'dark': './images/data-preview-side-dark.svg'}||ctrl+alt+s d (mac None) when None|
|data.preview.remote|Preview Remote Data|Data|||ctrl+shift+r (mac None) when None|

### keybindings
|command|key|mac|when|
|--|--|--|--|
|data.preview|ctrl+shift+d|||
|data.preview.on.side|ctrl+alt+s d|||
|data.preview.remote|ctrl+shift+r|||

### menus (grouped; variants = number of when clauses, usually one per language id)
|menu|command|group|variants|first when|all language ids in when|
|--|--|--|--|--|--|
|explorer/context|data.preview|navigation|1|resourceFilename =~ /.*\.(json\|jsonl\|json5\|hjson\|ndjson\|arrow\|arr\|avro\|parquet\|parq\|config\|env\|properties\|ini\|yaml\|yml\|md\|csv\|tsv\|txt\|tab\|dif\|ods\|xls\|xlsb\|xlsm\|xlsx\|xml\|html)/||
|explorer/context|data.preview.on.side|navigation|1|resourceFilename =~ /.*\.(json\|jsonl\|json5\|hjson\|ndjson\|arrow\|arr\|avro\|parquet\|parq\|config\|env\|properties\|ini\|yaml\|yml\|md\|csv\|tsv\|txt\|tab\|dif\|ods\|xls\|xlsb\|xlsm\|xlsx\|xml\|html)/||
|editor/title|data.preview|navigation|1|resourceFilename =~ /.*\.(json\|jsonl\|json5\|hjson\|ndjson\|arrow\|arr\|avro\|parquet\|parq\|config\|env\|properties\|ini\|yaml\|yml\|md\|csv\|tsv\|txt\|tab\|dif\|ods\|xls\|xlsb\|xlsm\|xlsx\|xml\|html)/||
|editor/title|data.preview.on.side|navigation|1|resourceFilename =~ /.*\.(json\|jsonl\|json5\|hjson\|ndjson\|arrow\|arr\|avro\|parquet\|parq\|config\|env\|properties\|ini\|yaml\|yml\|md\|csv\|tsv\|txt\|tab\|dif\|ods\|xls\|xlsb\|xlsm\|xlsx\|xml\|html)/||
|editor/title/context|data.preview|navigation|1|resourceFilename =~ /.*\.(json\|jsonl\|json5\|hjson\|ndjson\|arrow\|arr\|avro\|parquet\|parq\|config\|env\|properties\|ini\|yaml\|yml\|md\|csv\|tsv\|txt\|tab\|dif\|ods\|xls\|xlsb\|xlsm\|xlsx\|xml\|html)/||
|editor/title/context|data.preview.on.side|navigation|1|resourceFilename =~ /.*\.(json\|jsonl\|json5\|hjson\|ndjson\|arrow\|arr\|avro\|parquet\|parq\|config\|env\|properties\|ini\|yaml\|yml\|md\|csv\|tsv\|txt\|tab\|dif\|ods\|xls\|xlsb\|xlsm\|xlsx\|xml\|html)/||

### languages
|id|aliases|extensions|filenames|filenamePatterns|firstLine|
|--|--|--|--|--|--|
|json|['JSON']|['.json']|None|None|None|
|json5|['JSON5']|['.json5']|None|None|None|
|jsonl|['JSON Line']|['.jsonl', '.ndjson']|None|None|None|
|hjson|['HJSON']|['.hjson']|None|None|None|
|arrow|['Arrow']|['.arrow', '.arr']|None|None|None|
|avro|['Avro']|['.avro']|None|None|None|
|parquet|['Parquet']|['.parquet', '.parq']|None|None|None|
|config|['Configuration']|['.config']|None|None|None|
|env|['Environment']|['.env']|None|None|None|
|properties|['Properties']|['.properties']|None|None|None|
|ini|['INI']|['.ini']|None|None|None|
|yaml|['YAML']|['.yaml', '.yml']|None|None|None|
|csv|['CSV']|['.csv']|None|None|None|
|tsv|['TSV']|['.tsv', '.tab']|None|None|None|
|excel|['Excel']|['.dif', '.ods', '.xls', '.xlsb', '.xlsm', '.xlsx']|None|None|None|

### configuration
|key|type|default|enum|description|
|--|--|--|--|--|
|data.preview.theme|string|"dark"|['light', 'dark', 'dense.light', 'dense.dark', 'vaporwave']|Data Preview UI Theme: light, dark, dense.light, dense.dark \|\| vaporwave (hight constrast blue theme)|
|data.preview.charts.plugin|string|"d3fc"|['d3fc', 'highcharts']|Data Preview Charts library to use: d3fc \|\| highcharts|
|data.preview.create.json.files|boolean|false||Create '.json' data files for Arrow, Avro, Parquet & Excel binary data formats|
|data.preview.create.json.schema|boolean|true||Create '.schema.json' file for Arrow & Avro metadata binary data formats|
|data.preview.openSavedFileEditor|boolean|true||Opens created data file Content Editor on Data Save.|
|data.preview.log.level|string|"info"|['info', 'debug']|Data Preview run log level: info \|\| debug|

<!-- counts commands=3 settings=6 editors=0 -->

### dependencies
{"dependencies": {"@finos/perspective": "^0.4.0", "@finos/perspective-viewer": "^0.4.0", "@finos/perspective-viewer-d3fc": "^0.4.0", "@finos/perspective-viewer-highcharts": "^0.4.0", "@finos/perspective-viewer-hypergrid": "^0.4.0", "apache-arrow": "^0.15.1", "avsc": "^5.4.22", "hjson": "^3.2.1", "js-yaml": "^3.14.0", "json5": "^2.1.3", "jsonc-parser": "2.3.1", "json-spread": "0.3.2", "parquets": "^0.10.10", "properties": "^1.2.1", "snappy": "^6.3.5", "superagent": "^6.1.0", "xlsx": "^0.16.7"}, "devDependencies_count": 11}

Language contributions add ids and extensions: json (.json), json5, jsonl (.jsonl, .ndjson), hjson, arrow (.arrow, .arr), avro, parquet (.parquet, .parq), config, env (.env), properties, ini, yaml (.yaml, .yml), csv, tsv (.tsv, .tab), excel (.dif, .ods, .xls, .xlsb, .xlsm, .xlsx) [package.json].
The menu file-matching rule: resourceFilename =~ /.*\.(json|jsonl|json5|hjson|ndjson|arrow|arr|avro|parquet|parq|config|env|properties|ini|yaml|yml|md|csv|tsv|txt|tab|dif|ods|xls|xlsb|xlsm|xlsx|xml|html)/ [package.json, README].
Keybinding "ctrl+alt+s d" is a chord; keybindings carry no "when" (global) [package.json].

## 3. File types and what the viewer shows

| Extension(s) | Type | Parser | Source |
|---|---|---|---|
| .json .config .jsonl .ndjson | text | JSON.parse and jsonc-parser; non-array config JSON becomes a Property Grid of flat key/value pairs | README, changelog |
| .json5 | text | json5 | README |
| .hjson | text | hjson | README |
| .arrow .arr | binary | apache-arrow Table.from (0.15.1) | README |
| .avro | binary | avsc | package.json deps |
| .parquet .parq | binary | parquets (old kbajalc library) | README |
| .properties .env .ini | text | node-properties | README |
| .yml .yaml | text | js-yaml | README |
| .md | text | tables extracted with a regex (markdownToCsv) | README |
| .csv .tsv .txt .tab | text | Perspective loads the text directly | README |
| .dif .ods .xls .xlsb .xlsx .xlsm .xml .html | binary/text | SheetJS xlsx; multiple sheets selectable ("Select Data Table") | README |
| Remote http(s) URL | remote | superagent download, command "Preview Remote Data" | README, package.json deps |

Viewer: a webview panel with a Perspective data grid (Hypergrid), pivots and charts. Large-file note: "capable of loading a few 10+MB data files with 100+K records"; large streaming is listed under "Next V." [doc].

## 4. UI features

Launch
- Commands: Preview Data (ctrl+shift+d), Preview Data on Side (ctrl+alt+s d), Preview Remote Data (ctrl+shift+r); toolbar icons light/dark; Explorer, editor title and editor tab context menus for matching files; status bar item (right side, priority 300) shown after launch then hidden (changelog #185); quick launch input box for data files in the workspace; "Open Data File or URL" toolbar option [doc, code].
- Webview serialisation restores open panels on VS Code reload including view, sort, filter and pivots ("Persistent Data Preview Settings") [doc, code deserializeWebviewPanel].
- Message: "Open a Data file to Preview." when no file is active [code].

Toolbar and buttons of the webview (web/data.view.html titles and labels)
- Title "Data Preview"; buttons: "Launch new Data Preview", "Open Data File" (input "Enter new Data File Path or URL to Preview"), "Select Data Table" (sheet/table dropdown), "Refresh Data", "Undo", "Redo", "Load Data View .config", "Save Data View .config or Data", "View Data Source", "View Data Console Log" ("Data View Console"), "Data Preview Help", "Buy Coffee" (ko-fi support link), filename link.
- Save menu formats shown in the toolbar: config, arrow, csv, json, json5, hjson, html, md, ods, xml, xlsb, xlsx, yml, properties (labelled with symbols) [code html]. README: save filtered data grid or chart data in .arrow .csv .json(s) .yml .properties plus .ods .xlsb .xlsx .md formats [doc].
- Data grid with sorting (double-click header), filtering, resizable and reorderable columns, columns panel to hide/reorder columns by drag and drop, drag fields into Filter fields (Group By, Split By, Sort, Filter) [doc usage tips].
- Summary with aggregate functions, row and column pivots ("Group By" and "Split By") [doc].
- Aggregate functions: any, avg, count, distinct count, dominant, first by index, last by index, last, high, low, mean, mean by count (README list also notes sum, min, max exist in Perspective) [doc].
- Filter functions: < <= == != > >= for dates and numbers; == != contains in not in begins with ends with for strings and dictionaries; & | and or == != for booleans [doc].
- Chart types: Area, Bar, Candlestick (d3fc only), Heatmap, Line, OHLC (d3fc only), Scatter, Sunburst, Tree Map; charts library selectable d3fc or Highcharts (setting) [doc, settings].
- Property Grid view for config files [doc].
- Themes: light, dark, dense.light, dense.dark, vaporwave (high contrast blue) via data.preview.theme [settings]; theme colour setting request #163.
- Data conversion: save any loaded data to other formats, e.g. CSV/TSV to JSON or YAML; create .json files for binary Arrow, Avro, Parquet and Excel data and .schema.json for Arrow and Avro schema (settings create.json.files, create.json.schema), then open the saved file in the editor (openSavedFileEditor) [doc, settings].
- Save and load Data View .config options (JSON describing view, sort, filters, pivots, chart config) so views can be restored; sample configs in the repo [doc].
- Log: data.preview.log.level info or debug; output channel with logger [settings, code].
- Localisation: none found [listing].

Error messages (code): "Config data file '<name>' doesn't match '<file>'!", "Failed to load '<view>' for document: '<url>'! Error: ...", "No '**/<url>' file(s) found in this workspace!", "Unable to save data file: '<path>'. Error: ...".

## 5. Editing, save behaviour, limits

- Data is read only in the grid but the README calls it an "editable grid" in keywords; edits are not supported in the grid UI beyond view changes [inf].
- Saving: exports the currently filtered view to many formats; Save of the underlying text file refreshes an open preview immediately ("File -> Save (Ctrl+S) your text data file for immediate updates") [doc].
- Undo and Redo apply to view configuration changes (toolbar buttons) [code html].
- Limits: loads a few 10+MB, 100+K record files; parquets backend lacks newer encodings (issues #310 "invalid encoding: PLAIN_DICTIONARY", #338, #314) [doc, GitHub].

## 6. Security and privacy

- Telemetry: none found in out/*.js (grep for telemetry, applicationinsights, gtag empty) [code].
- Network: remote data command downloads from user-provided http(s) URLs using superagent in the extension host [code loadView startsWith http, package.json deps]; the webview includes a ko-fi support link and images referenced from CDNs in README only [code, doc]. The extension host can therefore fetch any URL the user types (SSRF-style risk is limited to the user's own machine) [inf].
- CSP: a Content-Security-Policy meta tag is present in the generated webview HTML (full text not statically readable in the template) [code].
- Workspace trust: no capabilities declaration [package.json].
- Hostile files: parsed in the extension host with old libraries (parquets, avsc, xlsx SheetJS, apache-arrow 0.15.1, js-yaml 3.14, json5); SheetJS "xlsx" 0.x npm versions have known prototype pollution and ReDoS advisories, and js-yaml 3.x had code-execution advisories in `load` before 3.13.1 [inf from the versions listed, not verified against advisories databases].
- SQL: not applicable.

## 7. Dependencies (package.json dependencies)

@finos/perspective, perspective-viewer, perspective-viewer-d3fc, -highcharts, -hypergrid (all ^0.4.0, 2020 Perspective with WebAssembly worker in web/scripts), apache-arrow ^0.15.1, avsc ^5.4.22, hjson ^3.2.1, js-yaml ^3.14.0, json5 ^2.1.3, jsonc-parser 2.3.1, json-spread 0.3.2, parquets ^0.10.10, properties, snappy (native module), superagent, xlsx (SheetJS). Highcharts is a commercial library used by the optional chart plugin (perspective-viewer-highcharts) [package.json, web/scripts]. Licences: Apache-2.0 (own); not verified for each dependency.

## 8. Known limitations and open issues

GitHub open issues by comment count (last line repo stats):

#250 [43c] no preview for csv file
#156 [9c] add numbers and date format config options and example
#238 [7c] Data conversion error from csv to DataPreview mode
#309 [5c] Support for custom File Systems of VSCode
#338 [4c] Pandas Parquet not shown ("loading data" forever)
#316 [3c] how to preview a parquet file?
#298 [3c] Enable as a web extension?
#278 [3c] Live updating of data and plots with incoming data
#254 [3c] csv separator
#214 [3c] add .ndjson / .jsonl support for write
#206 [3c] Customise the mappings between filetypes and data format to activate the preview
#109 [3c] add custom data.view .config json schema and validation to allow devs mod data preview view types, aggregates, etc. in raw json for data previews
#349 [2c] Empty cells should not coerce data type to abc
#310 [2c] invalid encoding: PLAIN_DICTIONARY
#269 [2c] Question: xarray formats (netcdf or zarr)?
#207 [2c] Sum without Group By?
#347 [1c] How to change the data type?
#315 [1c] Initial load of parquet file is clunky
#314 [1c] Incorrect type inferencing for parquet files
#296 [1c] RData support?
#178 [1c] do jsonnet integration discovery ...
#163 [1c] add data preview theme color config setting for light, dark & vaporwave blue themes to blend with the myriad of vscode themes and colors :)
#153 [1c] add kaggle datasets integration
#150 [1c] add data.world integration for public data sets display and explore
#147 [1c] change data.preview .config to load data file or data uri with data.view settings specified in that config file
#112 [1c] add folder data.preview
#16 [1c] add data.preview viewData config liveShare features
#350 [0c] Improve row selection for vaporwave theme
#348 [0c] Extension causes high cpu load
#346 [0c] Open to contribution for nested tables?
#345 [0c] can't to open xlsx files on Windows 10
#343 [0c] Read XML File (Schema xml) in Data Preview to see grid
#342 [0c] How to disable preview by default ?
#337 [0c] [Feature] [.xlsx] select sheet to load from excel file
#336 [0c] Grid view bug for two JSON named arrays
#334 [0c] Incorrect Type inference CSV
#333 [0c] Can't load nyc taxi parquet files
#329 [0c] `*.parquet` not a selectable filetype when opening files in windows
#321 [0c] Numeric column data type (int/float) is determined by the first row value and rounded accordingly
#311 [0c] Optimize Data Preview extension package size
#174 [0c] add data gists support
#170 [0c] add data preview analytics
#167 [0c] add data streaming for text and jsonl data formats
#155 [0c] add .config.json files mapping for data.preview configs
#154 [0c] add Azure blobs, file shares, tables and queues data.preview
#148 [0c] change saveData() in data.providers to async and move fs.writeFile calls to fileUtils
#143 [0c] add better Avro data examples
#138 [0c] add Data Preview 🈸 js-xlsx demos/vscode/README.md collabo PR
#119 [0c] add FTP data.preview
#116 [0c] add data views tree view to show open data views, tables, columns and types from data schema
#88 [0c] add dockerfile Property Grid display with Command/Arguments columns
#40 [0c] add Save Avro data option
#26 [0c] see what changes required to add mongoDB data tables preview 🤔
#25 [0c] add data view config change undo, redo, replay and pause toolbar UI 🤔
#11 [0c] add large data files streaming
#10 [0c] add generated charts svg and png files export
stars=592 open_issues=69 pushed=2024-01-19T20:11:28Z license=Apache-2.0 archived=false

Themes: CSV handling (#250 no preview for csv, #238 conversion error, #254 separator, #349 empty cells coerce type), Parquet (#338, #316, #310, #315, #314), platform (#309 custom file systems, #298 web), formats and mapping (#206, #214 ndjson write, #269 xarray, #296 RData), configurability (#156 number and date formats, #109 config schema, #163 theme colours), live data (#278), analytics (#207 sum without group by, #347 change data type).

## 9. Unusual or unique

- Perspective-based pivot grid and chart engine with Group By and Split By.
- Broadest text-config coverage: .env, .properties, .ini, .yml, .config shown in a property grid.
- Markdown table extraction and conversion between about 15 formats.
- Persisted and shareable Data View .config files.
- Remote URL preview command.
- Ships with a coffee/donation link; unmaintained since 2023.
