# Feature inventory: Data Wrangler (ms-toolsai.datawrangler)

Source: Marketplace vsix 1.24.2 unpacked at work/ms-toolsai.datawrangler/extension. The extension is Microsoft, closed source (license "SEE LICENSE IN LICENSE.txt", a Microsoft software licence; the GitHub repo microsoft/vscode-data-wrangler is a public issue tracker and release-notes repo, with the code shipped only as bundles). Facts come from package.json, package.nls*.json, readme.md, ThirdPartyNotices.txt, the English UI string tables embedded in the webview bundles (out/dataWrangler*.bundle.js, extracted with a script that read key:"value" pairs as text, never executed), the public GitHub CHANGELOG.md and the GitHub issues API. Tags: [doc], [code] = string or structure in bundles, [inf].

## 1. Identity

| Field | Value | Source |
|---|---|---|
| Id | ms-toolsai.datawrangler | package.json |
| Display name | Data Wrangler | package.json |
| Publisher | ms-toolsai (Microsoft) | package.json |
| Version | 1.24.2 (Marketplace lastUpdated 2026-06-10) | package.json, Marketplace API |
| VSIX size / files | 18,113,116 bytes / 197 files (out/ bundles total about 23 MB unpacked) | download |
| Min VS Code | ^1.82.0 | package.json |
| Activation | onNotebook:jupyter-notebook, onNotebook:interactive, onLanguage:python (plus customEditor, commands) | package.json |
| Web extension | Yes: browser entry ./out/extension.web.bundle.js; works in vscode.dev with Pyodide (11 pyodide references in extension.js); commands openFile and walkthroughCsv are disabled when isWeb | package.json, code |
| Capabilities | none declared for untrustedWorkspaces; commands require isWorkspaceTrusted in their enablement, so the extension is effectively unavailable in untrusted workspaces [package.json enablement clauses] | package.json |
| Licence | Microsoft proprietary licence text (LICENSE.txt: DISCLAIMER, damages limitation to US $5.00); third-party notices include Apache-2.0 and others (ThirdPartyNotices.txt 51,004 lines) | LICENSE.txt, ThirdPartyNotices.txt |
| Installs | about 2.41 million, rating 4.53 (74 ratings) | Marketplace API |
| Repo (issues only) | https://github.com/microsoft/vscode-data-wrangler (615 stars, 274 open issues, last push 2025-12-03; GitHub licence NOASSERTION) | package.json, GitHub |
| Dependencies on other extensions | extensionDependencies is empty, but it requires the Jupyter (ms-toolsai.jupyter) and Python (ms-python.python) extensions at runtime for local interpreters [doc readme], and a Python runtime >= 3.8 with pandas [doc] | package.json, readme |
| Localisation | package.nls and l10n bundles for cs, de, es, fr, hu, it, ja, ko, pl, pt-br, ru, tr, zh-cn, zh-tw and a pseudo-locale (qps-ploc): 15 languages plus English | vsix listing |

Changelog (packaged changelog.md only points to GitHub; GitHub CHANGELOG.md fetched 2026-11-08 tops out at version 1.22.0, older than the shipped 1.24.2, so notes for 1.23 and 1.24 are not published there): 1.22.0 opt-in setting dataWrangler.outputRenderer.enabledTypes for Polars, NumPy and others in notebook output, data slicing control for multi-dimensional data, lower memory file exports, sum in numeric column statistics, Python version metadata in the runtime dropdown, FlashFill metadata and variable-name fixes; 1.20.x error message and required-field indicators, screen reader announcements, form labelling, GeoDataFrame and Python 3.12 debugging fixes; 1.18.0 Data Wrangler in Jupyter notebook outputs (output renderer), Copilot prompt widget in Edit mode shown by default, CSV export preserves initial delimiter; 1.16.0 loading performance, quick filter by string, fixed 200px default column width. Release dates are not in the file.

## 2. package.json contributes

Keys: jupyterVariableViewers, languages, icons, keybindings, commands, customEditors, notebookRenderer, views, viewsContainers, menus, configuration, walkthroughs, languageModelTools (13 keys).

### Identity fields (package.json)
- name: datawrangler
- displayName: Data Wrangler
- publisher: ms-toolsai
- version: 1.24.2
- license: SEE LICENSE IN LICENSE.txt
- homepage: https://github.com/microsoft/vscode-data-wrangler
- engines: {'vscode': '^1.82.0'}; categories: ['Data Science', 'Machine Learning']; keywords: ['jupyterVariableViewers', 'data', 'data quality', 'data viewer', 'data editor', 'data import', 'data export', 'ETL', 'Data Science', 'data cleaning', 'data cleansing', 'data wrangling', 'data visualization', 'data analysis', 'data exploration', 'data summary', 'data transformation', 'data prep', 'data preparation', 'Exploratory Data Analysis', 'EDA', 'Business Intelligence', 'insights', 'graphs', 'charts', 'plots', 'visualization', 'Jupyter', 'Jupyter Notebook', 'csv', 'tsv', 'parquet', 'power query', 'Stata', 'Excel', 'xls', 'xlsx', 'jsonl', 'dataset', 'DataFrame', 'data frame', 'data table', 'table', 'grid', 'spreadsheet', 'python', 'numpy', 'pandas', 'code generation', 'code generator']
- extensionKind: None; capabilities: None; extensionDependencies: []; extensionPack: None
- repository: {'type': 'git', 'url': 'https://github.com/microsoft/vscode-data-wrangler'}; bugs: {'url': 'https://github.com/microsoft/vscode-data-wrangler/issues'}
- main: ./out/extension.js; browser: ./out/extension.web.bundle.js; activationEvents: ['onNotebook:jupyter-notebook', 'onNotebook:interactive', 'onLanguage:python']
- contributes keys: ['jupyterVariableViewers', 'languages', 'icons', 'keybindings', 'commands', 'customEditors', 'notebookRenderer', 'views', 'viewsContainers', 'menus', 'configuration', 'walkthroughs', 'languageModelTools']

### customEditors
|viewType|displayName|priority|selectors|
|--|--|--|--|
|jupyter-data-wrangler|Data Wrangler|option|[{'filenamePattern': '{*.csv,*.tsv,*.parquet,*.xls,*.xlsx,*.jsonl}'}]|

### commands
|id|title|category|icon|enablement|keybinding|
|--|--|--|--|--|--|
|dataWrangler.reportIssue|Report issue|Data Wrangler||(dataWrangler.dataWranglerActive \|\| dataWrangler.dataViewerActive \|\| dataWrangler.outputRendererActive) && isWorkspaceTrusted||
|dataWrangler.clearCachedKernel|Clear cached runtime|Data Wrangler||isWorkspaceTrusted||
|dataWrangler.changeKernel|Change selected runtime|Data Wrangler||dataWrangler.dataWranglerActive && isWorkspaceTrusted||
|dataWrangler.openInDataWrangler|Open in Data Wrangler|Data Wrangler|$(data-wrangler)|isWorkspaceTrusted||
|dataWrangler.applyOperation|Apply step|Data Wrangler||dataWrangler.canApplyOperation && dataWrangler.dataWranglerActive && isWorkspaceTrusted|shift+enter (mac None) when dataWrangler.canApplyOperation && dataWrangler.dataWranglerActive && dataWrangler.focusedElementAllowsShortcuts && !inputFocus && isWorkspaceTrusted|
|dataWrangler.discardOperation|Discard step|Data Wrangler||dataWrangler.canDiscardOperation && dataWrangler.dataWranglerActive && isWorkspaceTrusted|escape (mac None) when dataWrangler.canDiscardOperation && dataWrangler.dataWranglerActive && dataWrangler.focusedElementAllowsShortcuts && !inputFocus && isWorkspaceTrusted|
|dataWrangler.previewOperation|Perform operation|Data Wrangler||dataWrangler.canPreviewOperation && dataWrangler.dataWranglerActive && isWorkspaceTrusted||
|dataWrangler.undoOperation|Undo step|Data Wrangler||dataWrangler.canUndoOperation && dataWrangler.dataWranglerActive && isWorkspaceTrusted|ctrl+z (mac cmd+z) when dataWrangler.canUndoOperation && dataWrangler.dataWranglerActive && dataWrangler.focusedElementAllowsShortcuts && !inputFocus && isWorkspaceTrusted|
|dataWrangler.runPerformanceTests|Run performance tests|Data Wrangler||!isWeb && isWorkspaceTrusted && config.dataWrangler.debug||
|dataWrangler.showTelemetryData|Show telemetry data|Data Wrangler||(dataWrangler.dataWranglerActive \|\| dataWrangler.dataViewerActive) && isWorkspaceTrusted && config.dataWrangler.debug||
|dataWrangler.openSettings|Data Wrangler Settings|Data Wrangler|$(settings-gear)|||
|dataWrangler.openExperiments|Data Wrangler Experiments|Data Wrangler|$(beaker)|||
|dataWrangler.openFile|Open File|Data Wrangler||!isWeb||
|dataWrangler.walkthroughCsv|Open Walkthrough CSV file|Data Wrangler||!isWeb||
|dataWrangler.openWalkthrough|Open Walkthrough|Data Wrangler|$(book)|||
|dataWrangler.revealSourceFileInFileExplorer|Reveal Source File in Explorer View|Data Wrangler||(dataWrangler.dataWranglerActive \|\| dataWrangler.dataViewerActive) && isWorkspaceTrusted||
|dataWrangler.openNotebookVariable|View data|Data Wrangler|$(data-wrangler)|notebookKernel =~ /^ms-toolsai.jupyter\// && isWorkspaceTrusted||
|dataWrangler.dataViewerClearSorts|Clear sorts|Data Wrangler|$(trash)|dataWrangler.dataViewerActive && isWorkspaceTrusted||
|dataWrangler.dataViewerClearFilters|Clear filters|Data Wrangler|$(trash)|dataWrangler.dataViewerActive && isWorkspaceTrusted||
|dataWrangler.openSourceFileInBasicEditor|Open Source File in Basic Editor|Data Wrangler|$(go-to-file)|(dataWrangler.dataWranglerActive \|\| dataWrangler.dataViewerActive) && dataWrangler.isSessionFromFile && isWorkspaceTrusted||

### keybindings
|command|key|mac|when|
|--|--|--|--|
|dataWrangler.undoOperation|ctrl+z|cmd+z|dataWrangler.canUndoOperation && dataWrangler.dataWranglerActive && dataWrangler.focusedElementAllowsShortcuts && !inputFocus && isWorkspaceTrusted|
|dataWrangler.applyOperation|shift+enter||dataWrangler.canApplyOperation && dataWrangler.dataWranglerActive && dataWrangler.focusedElementAllowsShortcuts && !inputFocus && isWorkspaceTrusted|
|dataWrangler.discardOperation|escape||dataWrangler.canDiscardOperation && dataWrangler.dataWranglerActive && dataWrangler.focusedElementAllowsShortcuts && !inputFocus && isWorkspaceTrusted|
|dataWrangler.revealNL2CodeWidget|ctrl+i|cmd+i|dataWrangler.canRevealNL2CodeWidget && dataWrangler.dataWranglerActive && dataWrangler.focusedElementAllowsShortcuts && !inputFocus && isWorkspaceTrusted|

### menus (grouped; variants = number of when clauses, usually one per language id)
|menu|command|group|variants|first when|all language ids in when|
|--|--|--|--|--|--|
|commandPalette|dataWrangler.openInDataWrangler|navigation|1|!isWeb && ((resourceExtname == .csv && config.dataWrangler.enabledFileTypes.csv) \|\| (resourceExtname == .tsv && config.dataWrangler.enabledFileTypes.tsv) \|\| (resourceExtname == .parquet && config.dataWrangler.enabledFileTypes.parquet) \|\| (resourceExtname == .xlsx && config.dataWrangler.enabledFileTypes.xlsx) \|\| (resourceExtname == .xls && config.dataWrangler.enabledFileTypes.xls) \|\| (resourceExtname == .jsonl && config.dataWrangler.enabledFileTypes.jsonl))||
|commandPalette|dataWrangler.runPerformanceTests||1|||
|editor/title|dataWrangler.openInDataWrangler|navigation|1|!isWeb && ((resourceExtname == .csv && config.dataWrangler.enabledFileTypes.csv) \|\| (resourceExtname == .tsv && config.dataWrangler.enabledFileTypes.tsv) \|\| (resourceExtname == .parquet && config.dataWrangler.enabledFileTypes.parquet) \|\| (resourceExtname == .xlsx && config.dataWrangler.enabledFileTypes.xlsx) \|\| (resourceExtname == .xls && config.dataWrangler.enabledFileTypes.xls)  \|\| (resourceExtname == .jsonl && config.dataWrangler.enabledFileTypes.jsonl))||
|editor/title|dataWrangler.openSourceFileInBasicEditor|navigation|1|(dataWrangler.dataWranglerActive \|\| dataWrangler.dataViewerActive) && dataWrangler.isSessionFromFile||
|editor/title|dataWrangler.openWalkthrough|navigation@1|1|dataWrangler.dataWranglerActive \|\| dataWrangler.dataViewerActive||
|editor/title|dataWrangler.openSettings|navigation@2|1|dataWrangler.dataWranglerActive \|\| dataWrangler.dataViewerActive||
|editor/title|dataWrangler.openExperiments|navigation@3|1|dataWrangler.dataWranglerActive \|\| dataWrangler.dataViewerActive||
|editor/title/context|dataWrangler.openInDataWrangler|navigation|1|!isWeb && ((resourceExtname == .csv && config.dataWrangler.enabledFileTypes.csv) \|\| (resourceExtname == .tsv && config.dataWrangler.enabledFileTypes.tsv) \|\| (resourceExtname == .parquet && config.dataWrangler.enabledFileTypes.parquet) \|\| (resourceExtname == .xlsx && config.dataWrangler.enabledFileTypes.xlsx) \|\| (resourceExtname == .xls && config.dataWrangler.enabledFileTypes.xls) \|\| (resourceExtname == .jsonl && config.dataWrangler.enabledFileTypes.jsonl))||
|explorer/context|dataWrangler.openInDataWrangler|navigation|1|!isWeb && ((resourceExtname == .csv && config.dataWrangler.enabledFileTypes.csv) \|\| (resourceExtname == .tsv && config.dataWrangler.enabledFileTypes.tsv) \|\| (resourceExtname == .parquet && config.dataWrangler.enabledFileTypes.parquet) \|\| (resourceExtname == .xlsx && config.dataWrangler.enabledFileTypes.xlsx) \|\| (resourceExtname == .xls && config.dataWrangler.enabledFileTypes.xls) \|\| (resourceExtname == .jsonl && config.dataWrangler.enabledFileTypes.jsonl))||
|notebook/toolbar|dataWrangler.openNotebookVariable|navigation|1|notebookKernel =~ /^ms-toolsai.jupyter\// && notebookType == 'jupyter-notebook' && isWorkspaceTrusted && jupyter.ispythonnotebook && jupyter.kernel.isjupyter||
|interactive/toolbar|dataWrangler.openNotebookVariable|navigation|1|isWorkspaceTrusted && notebookKernel =~ /^ms-toolsai.jupyter\// \|\| isWorkspaceTrusted && !notebookKernel||
|view/title|dataWrangler.dataViewerClearSorts||1|view == data-viewer-sorts-view||
|view/title|dataWrangler.dataViewerClearFilters||1|view == data-viewer-filters-view||

### views
```
{
 "data-wrangler-primary": [
  {
   "type": "webview",
   "id": "jupyter-data-wrangler-operations-view",
   "name": "Operations",
   "when": "dataWrangler.dataWranglerActive && isWorkspaceTrusted"
  },
  {
   "type": "webview",
   "id": "jupyter-data-wrangler-summary-view",
   "name": "Data summary",
   "when": "(dataWrangler.dataWranglerActive || dataWrangler.dataViewerActive) && isWorkspaceTrusted"
  },
  {
   "type": "webview",
   "id": "jupyter-data-wrangler-cleaning-steps-view",
   "name": "Cleaning steps",
   "when": "dataWrangler.dataWranglerActive && isWorkspaceTrusted"
  },
  {
   "type": "webview",
   "id": "data-viewer-filters-view",
   "name": "Filters",
   "visibility": "collapsed",
   "when": "dataWrangler.dataViewerActive && isWorkspaceTrusted"
  },
  {
   "type": "webview",
   "id": "data-viewer-sorts-view",
   "name": "Sorts",
   "visibility": "collapsed",
   "when": "dataWrangler.dataViewerActive && isWorkspaceTrusted"
  }
 ],
 "data-wrangler-secondary": [
  {
   "type": "webview",
   "id": "jupyter-data-wrangler-code-preview-view",
   "name": "Code preview",
   "when": "dataWrangler.dataWranglerActive && isWorkspaceTrusted"
  }
 ]
}
```

### viewsContainers
```
{
 "activitybar": [
  {
   "id": "data-wrangler-primary",
   "title": "Data Wrangler",
   "icon": "$(data-wrangler)"
  }
 ],
 "panel": [
  {
   "id": "data-wrangler-secondary",
   "title": "Data Wrangler",
   "icon": "$(data-wrangler)"
  }
 ]
}
```

### languages
|id|aliases|extensions|filenames|filenamePatterns|firstLine|
|--|--|--|--|--|--|
|data-wrangler|None|['- Data Wrangler', '[DW]']|None|None|None|

### configuration
|key|type|default|enum|description|
|--|--|--|--|--|
|dataWrangler.startInEditModeForNotebookEntrypoints|boolean|false||Opens data directly in editing mode when entering from a Jupyter notebook file.|
|dataWrangler.columnInsights.displayOnOpen|boolean|true||Whether to display the column insights the moment a dataset is loaded.|
|dataWrangler.useRelativePath|boolean|false||Enable path resolution for local files relative to the root directory of the connection. Note that this setting only applies to local interpreter connections.|
|dataWrangler.debug|boolean|false||Enable debugging features for troubleshooting the Data Wrangler extension.|
|dataWrangler.enabledFileTypes|object|{"csv": true, "tsv": true, "parquet": true, "xlsx": true, "xls": true, "jsonl": true}||File extensions to offer to open with Data Wrangler.|
|dataWrangler.defaultViewingFilterOptions|string|"basic"|['basic', 'advanced']|Default filter mode to use when in viewing mode.|
|dataWrangler.grid.defaultColumnWidth|integer|200||The default width of a column in pixels.|
|dataWrangler.panels.displayOnTabFocus|boolean|true||Whether to reveal Data Wrangler panels when the tab is focused (either from launching or from tab switching). Note that some panels may still be shown if required, e.g., if an error occurs while loading.|
|dataWrangler.outputRenderer.enabled|boolean|false||Enable the Data Wrangler output viewer.|
|dataWrangler.outputRenderer.columnInsights.displayByDefault|boolean|false||Display column insights immediately when the output viewer is shown (if insights are available).|
|dataWrangler.outputRenderer.pagination.defaultSize|number|10|[10, 25, 50]|Default page size for the output viewer.|
|dataWrangler.outputRenderer.enabledTypes|object|{"pandas.core.frame.DataFrame": true, "pandas.DataFrame": true, "pandas.core.series.Series": true, "pandas.Series": true, "numpy.ndarray": false, "builtins.list": false, "builtins.dict": false, "torch.Tensor": false, "tensorflow.python.framework.ops.EagerTensor": false, "xarray.core.dataarray.DataArray": false, "polars.dataframe.frame.DataFrame": false, "polars.series.series.Series": false, "pyspark.sql.dataframe.DataFrame": false, "pyspark.sql.connect.dataframe.DataFrame": false}||Output types to show the custom Data Wrangler renderer. WARNING: these are converted to Pandas for viewing which can be slow for some datasets, so enable at your own risk. If conversion fails, the default renderer will be used instead.|
|dataWrangler.experiments.fastCsvParsing|boolean|false||**Experimental** enable fast CSV parsing using the PyArrow engine. Requires the `pyarrow` package and `pandas>=1.4.0`. [Read more about PyArrow support in Pandas](https://pandas.pydata.org/pandas-docs/stable/user_guide/io.html#specifying-the-parser-engine).|
|dataWrangler.experiments.autoDetectCsvDelimiter|boolean|false||**Experimental** automatically detect the delimiter when opening CSV files.|
|dataWrangler.experiments.datatypes.pyspark|boolean|false||**Experimental** allow loading from PySpark DataFrame variables.|
|dataWrangler.experiments.copilot.enabled|boolean|false||**Experimental** enable Copilot powered features in Data Wrangler. Note that this feature requires both the [GitHub Copilot Chat VS Code extension](command:extension.open?%5B%22github.copilot-chat%22%5D) and having an active [Copilot Subscription](https://github.com/features/copilot).|

### jupyterVariableViewers
```
[
 {
  "command": "dataWrangler.launchDataViewer",
  "title": "%command.dataWrangler.launchDataViewer.title%",
  "dataTypes": [
   "DataFrame",
   "list",
   "dict",
   "ndarray",
   "Series",
   "Tensor",
   "EagerTensor",
   "DataArray"
  ]
 }
]
```

### icons
```
{
 "data-wrangler": {
  "description": "Data Wrangler icon",
  "default": {
   "fontPath": "media/iconfont.woff",
   "fontCharacter": "D"
  }
 }
}
```

### notebookRenderer
```
[
 {
  "id": "microsoft.datawrangler-renderer",
  "entrypoint": "./out/notebookOutputRenderer.bundle.js",
  "displayName": "Data Wrangler renderer",
  "mimeTypes": [
   "application/vnd.microsoft.datawrangler.viewer.v0+json"
  ],
  "requiresMessaging": "always",
  "dependencies": []
 }
]
```

### walkthroughs
```
[
 {
  "id": "dataWranglerWelcome",
  "title": "%contributes.walkthroughs.dataWranglerWelcome.title%",
  "description": "%contributes.walkthroughs.dataWranglerWelcome.description%",
  "when": "workspacePlatform != webworker",
  "steps": [
   {
    "id": "openDataWrangler",
    "title": "%contributes.walkthroughs.dataWranglerWelcome.steps.openDataWrangler.title%",
    "description": "%contributes.walkthroughs.dataWranglerWelcome.steps.openDataWrangler.description%",
    "media": {
     "image": {
      "dark": "media/walkthrough/openDataWrangler-dark.svg",
      "light": "media/walkthrough/openDataWrangler-light.svg",
      "hc": "media/walkthrough/openDataWrangler-dark.svg",
      "hcLight": "media/walkthrough/openDataWrangler-light.svg"
     },
     "altText": "%contributes.walkthroughs.dataWranglerWelcome.steps.openDataWrangler.media.altText%"
    },
    "when": "!isWeb"
   },
   {
    "id": "openDataWrangler-web-variant",
    "title": "%contributes.walkthroughs.dataWranglerWelcome.steps.openDataWrangler.title%",
    "description": "%contributes.walkthroughs.dataWranglerWelcome.steps.openDataWrangler-web-variant.description%",
    "media": {
     "image": {
      "dark": "media/walkthrough/openDataWrangler-dark.svg",
      "light": "media/walkthrough/openDataWrangler-light.svg",
      "hc": "media/walkthrough/openDataWrangler-dark.svg",
      "hcLight": "media/walkthrough/openDataWrangler-light.svg"
     },
     "altText": "%contributes.walkthroughs.dataWranglerWelcome.steps.openDataWrangler.media.altText%"
    },
    "when": "isWeb"
   },
   {
    "id": "cleanDataUsingOperations",
    "title": "%contributes.walkthroughs.dataWranglerWelcome.steps.cleanDataUsingOperations.title%",
    "description": "%contributes.walkthroughs.dataWranglerWelcome.steps.cleanDataUsingOperations.description%",
    "media": {
     "image": {
      "dark": "media/walkthrough/cleanDataUsingOperations-dark.svg",
      "light": "media/walkthrough/cleanDataUsingOperations-light.svg",
      "hc": "media/walkthrough/cleanDataUsingOperations-dark.svg",
      "hcLight": "media/walkthrough/cleanDataUsingOperations-light.svg"
     },
     "altText": "%contributes.walkthroughs.dataWranglerWelcome.steps.cleanDataUsingOperations.media.altText%"
    }
   },
   {
    "id": "applyYourChanges",
    "title": "%contributes.walkthroughs.dataWranglerWelcome.steps.applyYourChanges.title%",
    "description": "%contributes.walkthroughs.dataWranglerWelcome.steps.applyYourChanges.description%",
    "m
```

### languageModelTools
```
[
 {
  "name": "get_variable_data",
  "displayName": "Get variable data",
  "modelDescription": "Get the data for a variable",
  "inputSchema": {
   "type": "object",
   "properties": {},
   "required": []
  }
 }
]
```

<!-- counts commands=20 settings=16 editors=1 -->

### dependencies
{"dependencies": {"@azure-notebooks/shared-react-components": "0.1.0", "@dw/components": "0.0.1-alpha.4", "@dw/engines": "0.0.1-alpha.4", "@dw/messaging": "0.0.1-alpha.4", "@dw/orchestrator": "0.0.1-alpha.4", "@dw/visualization-highcharts": "0.0.1-alpha.4", "@fluentui/react": "^8.107.6", "@jupyterlab/services": "^6.6.6", "@nteract/monaco-editor": "^5.0.0", "@vscode/codicons": "^0.0.36", "@vscode/dts": "^0.4.1", "@vscode/extension-telemetry": "^0.9.7", "@vscode/l10n": "^0.0.18", "@vscode/webview-ui-toolkit": "^1.1.0", "fs-extra": "^11.1.1", "inversify": "^6.0.2", "lodash.clonedeep": "^4.5.0", "markdown-it": "^14.1.0", "portfinder": "^1.0.32", "react": "^18.2.0", "react-dom": "^18.2.0", "reflect-metadata": "^0.1.13", "semver": "^7.5.3", "tcp-port-used": "^1.0.2", "tmp": "^0.2.1", "uuid": "^9.0.0", "vscode-jsonrpc": "^8.1.0", "vscode-tas-client": "^0.1.84", "ws": "^8.17.1"}, "devDependencies_count": 57}

Additional contributions summarised from the raw package.json: notebook renderer id microsoft.datawrangler-renderer for mime type application/vnd.microsoft.datawrangler.viewer.v0+json (requiresMessaging always); jupyterVariableViewers command dataWrangler.launchDataViewer for types DataFrame, list, dict, ndarray, Series, Tensor, EagerTensor, DataArray; language model tool get_variable_data ("Get the data for a variable") exposed to Copilot chat; icon font glyph "data-wrangler"; walkthrough dataWranglerWelcome with steps openDataWrangler (and web variant), cleanDataUsingOperations, applyYourChanges (and more); sample file walkthrough.csv.

## 3. File types and what the viewer shows

| Source | How it opens | Notes |
|---|---|---|
| .csv .tsv .parquet .xls .xlsx .jsonl | custom editor "Data Wrangler" (priority option, so "Open With" or the explorer/title/palette command "Open in Data Wrangler"); each type can be switched off via dataWrangler.enabledFileTypes | package.json |
| pandas DataFrame, Series (and with setting: Polars, NumPy ndarray, list, dict, torch Tensor, PySpark DataFrame (experimental), xarray DataArray) in a Jupyter notebook or Interactive Window | "View data" notebook toolbar button, "Open 'df' in Data Wrangler" under cell output, variable viewer, output renderer, debugger watch (open issue #220) | package.json, readme, changelog |
| Notebook cell output | compact output viewer with pagination (page size 10, 25, 50) | settings |
| Compressed CSV | not supported (issue #250) | GitHub |

Two modes: Viewing (explore, filter, sort) and Editing (operations, cleaning steps, code preview); files default to Editing mode only (readme: "for other file types, the current default is Editing mode only"), notebook entry points default to Viewing unless startInEditModeForNotebookEntrypoints is on [doc readme]. All work happens in a sandboxed copy inside a Python kernel: "The original dataset is not modified until you explicitly export your changes" [doc].

## 4. UI features

Layout (views contributed): activity bar container "Data Wrangler" with webview views Operations, Data summary, Cleaning steps, Filters (collapsed), Sorts (collapsed); bottom panel container "Data Wrangler" with view "Code preview"; the central data grid is the custom editor [package.json].

Title bar buttons in the editor: Open Walkthrough (book), Data Wrangler Settings (gear), Data Wrangler Experiments (beaker), Open Source File in Basic Editor, Open in Data Wrangler [package.json menus].

Palette commands (category Data Wrangler): Report issue, Clear cached runtime, Change selected runtime, Open in Data Wrangler, Apply step (shift+enter), Discard step (escape), Perform operation, Undo step (ctrl/cmd+z), Run performance tests (debug only), Show telemetry data (debug only), Data Wrangler Settings, Data Wrangler Experiments, Open File, Open Walkthrough CSV file, Open Walkthrough, Reveal Source File in Explorer View, View data (notebook), Clear sorts, Clear filters, Open Source File in Basic Editor; also keybinding ctrl/cmd+i "revealNL2CodeWidget" for the Copilot natural-language prompt [package.json].

Data grid and viewing [code strings]
- Scrollable grid with quick insights in each header (distribution or frequency, missing and distinct values), togglable ("Hide column insights" / "Show column insights", setting columnInsights.displayOnOpen), default column width 200 px (grid.defaultColumnWidth).
- Header context menu: Sort ascending, Sort descending, Add filter, Perform advanced filter, View filter settings, Manage all filters, Remove filter, Clear all filters for column, Show/Hide advanced filter options, Reset to basic filter, "Removing matching rows", quick search "Search value", View sort settings, "Sort order: N of M", Remove sort, "Missing values first", Manage all sorts.
- Cell context menu: Copy cell, Copy row, Copy rows. Missing value placeholder "Missing value". Multi-select rows.
- Filter conditions (operation Filter): equals and not equals families, Greater than, Greater than or equal to, Less than, Less than or equal to, Is missing, Is not missing, Is true, Is false, Starts with, Ends with, Contains; Case sensitive / Case insensitive; multiple filters combined, filter order.
- Data summary panel: Data shape (rows, columns), Rows, Columns, Rows with missing values, Duplicate rows, Missing values by column, Data type, per-column Statistics: Mean, Median, Minimum, Maximum, 25th percentile, 75th percentile, Sum, Standard deviation, Kurtosis, Skew; warning when loaded with truncation ("Statistics may not reflect the whole data set") and for unsupported data types [code].
- Viewing mode filters: dataWrangler.defaultViewingFilterOptions basic or advanced.
- Data slicing control for multi-dimensional arrays (1.22.0) [changelog].
- Accessibility: screen reader announcements, labelled controls, axe-core shipped (out/axe-core) [changelog, listing].

Editing mode: operations (all names below come from the English string table, each with help text) [code]

| Category | Operation | What it does |
|---|---|---|
| Load | Load data from CSV (delimiter arg), Excel (XLS/XLSX), JSON Lines, Parquet, variable | initial load step |
| Columns | Drop columns; Select columns (drops all others); Rename column; Clone column; Change column type (with replacement for missing values) | |
| Missing data | Drop missing values (drop condition Any / All / minimum number of required values with threshold); Fill missing values (Mean, Median, Mode / Most common value, Propagate backward, Propagate forward, Custom value) | |
| Rows | Drop duplicate rows (by selected columns); Filter; Sort (Ascending, Descending, multiple columns); Drop outliers (offered as a suggestion) | |
| Text | Split text (delimiter, max splits, regex); Strip whitespace; Convert text to lowercase; Convert text to uppercase; Capitalize first character; Calculate text length; Find and replace (match full string, match case, regular expression) | "Capitalize all words" appears as a string too [code] |
| Numeric | Round (decimals); Round down (floor); Round up (ceiling); Scale by min/max values (new minimum, new maximum) | |
| Encoding | One-hot encode (encode missing values); Multi-label binarizer (text split delimiter) | |
| Aggregation | Group by and aggregate: aggregation types Count, First value, Last value, Number of distinct values, Mode, All values are true, Any value is true, Minimum, Maximum, Index of max value, Index of min value, Sum, Mean, Standard deviation, Variance, Standard error of the mean, Skew, Product of all values (plus others up to 20 entries; Median appears in statistics) | multiple aggregations, "Add aggregation" |
| Programming | Create column from formula (Python expression); Custom operation (custom pandas code with variable df) | |
| By example (FlashFill) | String transform by example; DateTime formatting by example; Arithmetic by example; New column by example | "Enter an example" cell edit; success, failed and suggested icons on cells; FlashFill appears 34 times in the extension bundle |
| Copilot | Natural-language prompt widget (ctrl/cmd+i) and Copilot chat integration (needs GitHub Copilot Chat; setting experiments.copilot.enabled; shown by default since 1.18.0) | |

Operation total from string tables: 35 operations with help text (4 load types and variable load included) plus Drop outliers via suggestions.

Editing workflow [doc readme, code]
- Operations panel with search ("search through all built-in operations", organised by category); parameter form with "Target column(s)" and required-field markers.
- Live preview with data diff overlay on the grid (changed cells highlighted); Apply step (shift+enter), Discard step (escape), Undo step (ctrl/cmd+z), "Perform operation".
- Cleaning steps panel: history list; undo a specific step; edit only the most recent operation ("Only the most recent operation can be edited."); selecting a step highlights its changes and shows its code. Issue #62 requests edit, delete, reorder, toggle of any step.
- Code preview panel: generated Python and pandas code per operation; editable (edits show their effect in the grid); "Copy all code", "Copy code to clipboard", "Copy changed line(s)", syntax highlighting (Monaco based).
- Suggestions (automatic): Fill missing values with {value}, Split on '{delimiter}', Split on regex, Convert to {type}, Drop column (constant, duplicate, empty or index column with stated reason), One-hot encode, Multi-label binarize, Drop duplicate rows, Drop missing values, Drop outliers; "Suggestions" group in the Operations panel.
- Export menu: "Export code" (Export to notebook: "Export code back to Notebook and exit", "Export code as new Notebook", copy code) and "Export data" ("Export as file", "Exporting {formatName} file..."; formats include CSV and Parquet by file type; CSV export preserves the delimiter and named index) [code strings].
- Runtime selection: "Change selected runtime" and "Clear cached runtime"; Python version metadata in the dropdown; dataWrangler.useRelativePath for relative local file paths; experiments fastCsvParsing (PyArrow engine), autoDetectCsvDelimiter, datatypes.pyspark, copilot.enabled.
- Walkthrough with sample CSV; "Report issue" command with diagnostic data.

Status bar: none found. Panels auto reveal on tab focus (panels.displayOnTabFocus). Messages (code): "Failed to get suggestions.", "No suggestions.", "Missing required dependencies: {0}", "Selected columns do not exist", "Column {0} already exists. Please choose a different name.", "No code exporter found", "No data exporter found", "No engine available for translation", "Stringified UUID is invalid".

## 5. Editing, save behaviour, limits

- Non-destructive: edits live in the kernel; data written only through Export data or Export code. "Open Source File in Basic Editor" and "Reveal Source File" jump back to the file [doc, package.json].
- Cell edits: no free-form cell editing (issue #44 asks for it); only FlashFill example cells.
- Undo: undo a step or the last operation; session persistence not supported (issue #193).
- Limits: data is loaded into a Python kernel (memory bound); "Data was loaded with truncation enabled. Statistics may not reflect the whole data set" indicates truncation for large frames; issue #436 asks for a row-limit control [code, GitHub]. Python >= 3.8 required [doc].
- Web version uses Pyodide in the browser [code].

## 6. Security and privacy

- Telemetry: yes, to Microsoft. readme: "collects usage data and sends it to Microsoft ... respects the telemetry.telemetryLevel setting". Endpoints in the bundle: dc.services.visualstudio.com, breeze.aimon.applicationinsights.io, mobile.events.data.microsoft.com/OneCollector/1.0, browser.events.data.microsoft.com/OneCollector/1.0, plus the experimentation service default.exp-tas.com/vscode/ab (feature flag A/B assignment). A debug command "Show telemetry data" displays what is sent. Event names are generated dynamically (sendTelemetryEvent(e.name)) so a full list is not statically available [doc readme, code].
- Network: telemetry and experimentation as above; pypi.org/pypi (package metadata lookups for dependency checks), raw.githubusercontent.com (a fetch of a resource from GitHub), localhost:8888 (Jupyter server default); Pyodide CDN loading in the web build [code]. File data stays in the kernel; Copilot features send prompts and column info to GitHub Copilot when enabled [inf from Copilot integration].
- Code execution: Data Wrangler injects Python code into the user's Jupyter kernel to load, transform and export data, and custom operations and "Create column from formula" run arbitrary user Python in that kernel [doc, inf]. Trusted-workspace gating is therefore enforced (commands require isWorkspaceTrusted) [package.json].
- CSP: each webview view sets its own policy generated at runtime (not statically readable in bundles) [code].
- Hostile files: opened via pandas readers in the kernel (pandas pickling is not used for these formats); parse bugs would sit in pandas/pyarrow/openpyxl/xlrd [inf].
- SQL: not applicable (pandas operations, not SQL; issue #355 asks for DuckDB).

## 7. Dependencies

package.json dependencies include @dw/components, @dw/engines, @dw/messaging, @dw/orchestrator, @dw/visualization-highcharts (0.0.1-alpha.4, internal Microsoft packages), @fluentui/react ^8.107.6, @azure-notebooks/shared-react-components 0.1.0, Jupyter lab packages and more (list truncated in the table helper; see work/ms-toolsai.datawrangler/extension/package.json). Bundled: Highcharts via visualization-highcharts (insight charts), Monaco-based code preview (dataWranglerCodePreview bundle is 4.7 MB), axe-core, codicons, fonts, Pyodide support. ThirdPartyNotices.txt lists the full third-party set. Python side: pandas (>=1.4.0 for the PyArrow engine), pyarrow (optional, 9 references), openpyxl and xlrd for Excel [code, doc].

## 8. Known limitations and open issues

GitHub issues (first 100 by comment count; repository shows 274 open; last line repo stats):

#586 [18c] Data Wrangler Tab not showing variable name
#73 [18c] feature request: Reorder columns
#44 [16c] Feature request: edit individual cells
#631 [15c] When using pandas 3.0.0, data wrangler renderer not used when displaying dataframe below notebook cell.
#487 [12c] The plugin lacks several key features
#84 [11c] Feature request - better tools to view cells with long content
#62 [10c] Cleaning steps improvements - edit, delete, reorder, toggle and more
#386 [9c] Feature request: support for GeoDataFrame
#380 [8c] could we add a feature to display df.columns in the left side bar?
#193 [8c] Feature Request: Save and Restore Data Wrangler Sessions
#59 [8c] Excel interaction
#682 [7c] Copilot does not work in data wrangler
#564 [7c] 未能更新数据帧: Did not receive expected JSON output
#474 [7c] persistent bug
#452 [7c] DataWrangler Cell output Box too big with pd.DataFrame.head(n<5)
#436 [7c] Feature Request: Allow limit on number of rows and data brought back in data view
#355 [7c] Feature Request: DuckDB support
#351 [7c] searching for values 
#311 [7c] Feature Request: Support for MultiIndex DataFrames
#220 [7c] Open dataframe from debug watch
#166 [7c] Feature request: Support R Language
#394 [6c] Question/feature request: View dataframes nested in larger objects
#304 [6c] Feature Request: Adding color highlighting
#299 [5c] Add Data Wrangler to flat Python file
#250 [5c] Feature Request: Support opening compressed CSV files
#192 [5c] Open CSV files in Viewing Mode by default
#599 [4c] Title of dataframe not shown in data wrangler view
#596 [4c] Tittle Error
#499 [4c] Can't open file
#473 [4c] View metadata for each column
#417 [4c] Feature: Support vertical scrollbar (infinite-scrolling) in notebook outputs
#262 [4c] Feature request: Option to increase font size of data table
#249 [4c] when to support torch and numpy data?Please
#179 [4c] Feature Request: Copy Columns Option
#154 [4c] Feature Request: Support opening tabular data files in other formats and parquet files
#24 [4c] Data linking?
#23 [4c] Ability to view all classes of an categorical column.
#671 [3c] Cell block execution hangs when Data Wrangler is enabled
#591 [3c] Data frame name incorrect
#579 [3c] Cannot open table
#573 [3c] Data Wranglerでファイルとしてcsvファイルでエクスポートすると文字化けする
#539 [3c] 🐞 Bug Report: Data Wrangler fails to connect to kernel unless triggered via notebook cell
#516 [3c] Feature: Add "Refresh data button" for local files
#513 [3c] Click type to change type
#477 [3c] Feature request: Add better copying support
#463 [3c] Usability: Unable to view contents of a cell that very long without hovering and looking at tooltip
#446 [3c] [Feature Request] - Add settings toggle to view missing values based on the null type.
#385 [3c] FEATURE REQUEST: Native xarray dataset support
#342 [3c] Opening from a csv file, support Polars code execution in custom operations
#328 [3c] Suggestion: Data View Enhancements for Better User Experience
#300 [3c] Feature request: Support for frozen columns
#227 [3c] column width not optimized
#185 [3c] Feature Request: Support for Julia 
#50 [3c] Difficulty differentiating cleaned and uncleaned cells
#17 [3c] Feature request : add support for Ibis syntax
#686 [2c] Data Wrangler unable to start Kernel
#622 [2c] Feature Request: Add Polars as the Default DataFrame Processing Package
#612 [2c] Name of new tabs
#604 [2c] variable name on tab
#601 [2c] Add support for marimo notebooks
#595 [2c] Data Wrangler - File name not shown
#594 [2c] Large Table Display Error
#585 [2c] Tab title defaults to 'Data grid' instead of the dataframe name
#584 [2c] Stuck on Loading Variables
#528 [2c] Impossible to display dataframe in data wrangler while debugging main.py
#524 [2c] pyspark.sql.dataframe.DataFrame is not native support
#517 [2c] Feature: Squeeze dimmensions
#490 [2c] feature request : support for 'cupy.ndarray'
#486 [2c] Feature Request: Supporting Dask Dataframes
#485 [2c] Feature Request: Add row detailed view support
#480 [2c] [Feature Request] Dense View for NumPy Arrays
#479 [2c] Feature: Option to open the sheet with sheet name
#472 [2c] Support for xarray.core.dataset.Dataset
#433 [2c] Feature: Ability to reload data viewer after debugger session restarts (.py files)
#406 [2c] Require support on modin.pandas library
#357 [2c] Feature request: Auto-adjust column widths
#320 [2c] Feature Request: Add option to open data wrangler to view data in a new window when selecting "View data" on a Jupyter Notebook
#285 [2c] DW fails to display DataFrame in dict where key is Enum member
#269 [2c] Settings, Enabled File Types, is not taking effect
#252 [2c] Feature Request:  Add feature to list distinct values when filtering
#234 [2c] Can't use python snippet in custom operation
#158 [2c] Support for dataframe pivot
#101 [2c] Issue Subject: Addition of Functionality to Save Custom Operations
#40 [2c] feature request : be able to choose truncate method for big file
#22 [2c] JSON Support
#692 [1c] Failed to access Copilot. Please make sure you are signed into GitHub to access GitHub Copilot Free. If you just installed the extension, you may also need to reload VS Code.
#669 [1c] Update Changelog
#666 [1c] dataview
#665 [1c] CAN'T OPEN DATA WRANGLER INSIDE THE NOTEBOOK CHUNK OUTPUT
#661 [1c] cant see results
#659 [1c] Data Wrangler not opening
#657 [1c] [Bug] Data Wrangler Interactive integration broken: renderer listed but unusable, and "Open Notebook Variable" command absent under active Interactive kernel
#647 [1c] Never finishes connecting to runtime
#629 [1c] Add .parq file support
#628 [1c] do not open csv file
#618 [1c] dash
#617 [1c] open error
#609 [1c] Feature request: Change the float display format
#608 [1c] Name of the Pandas dataframes not showing up in the title
#606 [1c] IbJo 
stars=615 open_issues=274 pushed=2025-12-03T03:05:48Z license=NOASSERTION archived=false

Themes: missing editing features (#44 edit cells, #73 reorder columns, #62 cleaning step management, #487 missing key features, #84 long cell viewing, #351 value search, #304 colour highlighting, #473 column metadata, #23 view categorical classes, #513 click type to change), data sources (#386 GeoDataFrame, #311 MultiIndex, #355 DuckDB, #166 R language, #249 torch/numpy, #250 compressed CSV, #154 more formats, #59 Excel interaction, #220 debug watch, #394 nested objects), reliability (#586, #631 pandas 3.0, #564 JSON output error, #474, #671 cell execution hangs, #539 kernel connection, #579, #499), notebook output UI (#452, #417), Copilot (#682), exports (#573 CSV mojibake), sessions (#193), performance and size (#436), file refresh (#516), appearance (#262 font size), and naming (#599, #596, #591 titles and names).

## 9. Unusual or unique

- Generates reproducible pandas code for every step and exports it back into a notebook.
- FlashFill-style programming by example for strings, dates and arithmetic.
- Copilot natural-language data operations plus a language-model tool exposing notebook variable data to chat.
- Three surfaces: file editor, notebook output renderer, and a variable viewer.
- Runs in vscode.dev with Pyodide.
- Closed source with a public issue tracker only; the shipped version is ahead of the public changelog.
