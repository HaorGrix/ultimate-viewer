# Feature inventory: battlecook.omni-viewer (Omni Viewer)

Inspected on 2026-11-08. Sources: the 0.48.0 .vsix from Open VSX (unzipped, read only), a shallow clone of the repo, the GitHub issues pages. Nothing was installed or run.

Evidence tags used in every table: documented (README, changelog, listing), found in code (package.json, src, templates in the .vsix or repo), inferred (conclusion from code, not stated anywhere).

Paths are relative to `work/battlecook.omni-viewer/vsix/extension/` unless noted. The .vsix ships its own TypeScript source (`src/`) and the unminified webview templates, which made the code-level reading possible. The repo clone is under `work/battlecook.omni-viewer/repo/`.

Scope note: this is a very wide product (55 custom editors). Office-style viewers (Excel, Word, PowerPoint, PDF, CSV, HWP) are covered in full detail. The long tail of developer and ML formats is covered from the README, changelog and package.json, plus code for limits, routing and security. Where I did not read a webview line by line, the row says so.

---

## 1. Identity

| Item | Value | Source / tag |
|---|---|---|
| Marketplace id | battlecook.omni-viewer | package.json, found in code |
| Display name | omni-viewer (README title: VSCode Omni Viewer) | package.json |
| Publisher | battlecook | package.json |
| Version inspected | 0.48.0 (published 2026-10-31 on Open VSX) | Open VSX API, changelog.md |
| VSIX size | 44,140,188 bytes (about 42 MB) | measured |
| Files in VSIX | 2,567 | measured |
| Why so large | node_modules for pdfjs-dist (37 MB), ag-psd (14 MB), katex, plus WASM, plus all webview bundles and shipped src/ and tests | measured, du |
| Min VS Code | ^1.79.0 | package.json engines |
| Activation events | none declared (`activationEvents: []`); VS Code 1.79+ derives onCustomEditor activation from `contributes.customEditors` | found in code |
| Entry point | `./out/extension.js` (Node host only) | package.json main |
| Browser / web extension | No `browser` entry. Not usable in vscode.dev. It also uses `child_process`, `https`, `fs`, `os` | found in code |
| Workspace trust / virtual workspaces | No `capabilities` block at all (no untrustedWorkspaces, no virtualWorkspaces declaration). Defaults apply | found in code (grep package.json) |
| Licence | MIT (Copyright 2024 battlecook) | LICENSE.txt |
| Repo | https://github.com/battlecook/vscode-omni-viewer | package.json |
| Sponsor link | https://github.com/sponsors/battlecook | package.json |
| Categories | Other | package.json |
| Last update | 2026-10-30 changelog entry, Open VSX timestamp 2026-10-31 | changelog, API |
| Open VSX stats | 191,147 downloads, 3 reviews, rating 5.0 | Open VSX API |
| Sibling products | JetBrains plugin (battlecook/intellij-omni-viewer), web app omni-viewer-web.web.app, Android (Google Play), iOS app | README, documented |
| Shared engine | `omni-viewer-core` (own npm package, ^0.22.0, separate repo battlecook/omni-viewer-core) renders many viewers (PDF, LaTeX, HTML, XML, EPUB, notebook, fonts, Arrow, GeoJSON, ML model viewers) | package.json, changelog |
| Test suite | 30 jest test files under `src/__tests__/` | found in code |
| Release cadence | 67 changelog entries between 2025-08-28 (0.0.1) and 2026-10-30 (0.48.0); 9 releases in the last 8 weeks (0.40 to 0.48) | changelog.md |

### 1.1 Changelog highlights, last 12 months (2025-11 to 2026-10)

| Version / date | Highlights |
|---|---|
| 0.48.0 2026-10-30 | Font viewer (.ttf .otf .woff), Arrow IPC / Feather V2 viewer, GeoJSON viewer, signature detection for fonts and Arrow, host read caps 64 / 256 / 128 MiB |
| 0.47.0 2026-10-27 | HTML viewer (sandboxed iframe, Preview and Source tabs, 8 MiB source-only threshold, 64 MiB cap) |
| 0.46.0 2026-10-25 | XML viewer (tree plus source, XPath copy, XXE-safe), EPUB viewer, share upload moved to client-side AES-256-GCM (v2 API) |
| 0.45.0 2026-10-23 | NumPy .npy/.npz, PyTorch .pt2, OpenVINO IR viewers |
| 0.44.0 2026-10-09 | Jupyter notebook viewer, ExecuTorch .pte, HAR viewer, HAR share confirmation |
| 0.43.0 2026-09-05 | Core ML viewer |
| 0.42.0 2026-08-23 | Keras viewer |
| 0.41.0 2026-08-13 | TFLite viewer, webview escaping and deny-by-default CSP on error pages |
| 0.40.0 2026-08-09 | Safetensors viewer rebuilt on core, localisation, theme colours |
| 0.39.0 2026-08-07 | ONNX viewer, GGUF viewer, more file detection |
| 0.38.0 2026-08-01 | LaTeX viewer |
| 0.37.0 / 0.36.0 2026-07 | CSV and PDF viewer work, Parquet changes, Safetensors first version (0.35) |
| 0.34.0 to 0.30.0 2026-06 to 2026-07 | MAT and Proto viewers (0.34), HDF5 (0.33), PCAP and PCAPNG with packet decoding and filtering (0.32), STEP and ReqIF and Data Explorer (0.31), automotive viewers ARXML/A2L/ASC/BLF/MF4 (0.30), DBC viewer (0.29) |
| 0.28.x to 0.23.0 2026-05 to 2026-06 | Markdown viewer (0.26 to 0.28), Parquet fixes (codecs, dates, pagination, column resize), PlantUML (0.25, 0.27), Mermaid (0.25), file sharing first appears (0.24), audio analysis |
| 0.22.0 to 0.17.0 2026-04 | HWP/HWPX (0.22), archive viewer (0.21), YAML and TOML (0.20), JSON viewer (0.19), legacy .doc rendering (0.15 to 0.17) |
| 0.16.0 to 0.8.0 2026-01 to 2026-03 | Legacy .ppt, PDF editor (0.12, merge in 0.13), Word docx (0.11), Excel (0.10), PSD (0.9), HWP first version (0.8) |
| 0.7.0 to 0.3.x 2025-09 to 2025-11 | Parquet viewer (0.6, row limits 0.7), audio region extraction (0.5), image advanced edit mode (0.2), CSV editing (0.1.1) |

(Rows below 0.40 are summarised from changelog headings, not read bullet by bullet. 0.48 to 0.40 were read in full.)

---

## 2. package.json contributes

Contribution keys present: `customEditors`, `commands`, `menus`. Absent: configuration (so zero user settings), keybindings, views, languages, grammars, snippets, themes, walkthroughs.

### 2.1 customEditors (55 viewTypes, 134 filename patterns, 133 unique)

Priority `default` means the viewer is opened on double-click. `option` means it only appears under "Open With..." or "Reopen Editor With...".

| viewType | Display name | Priority | Patterns |
|---|---|---|---|
| omni-viewer.archiveViewer | Archive Viewer | default | *.zip *.rar *.7z *.dmg *.jar *.apk *.tar *.tgz *.tar.gz *.tbz2 *.tar.bz2 *.txz *.tar.xz *.gz |
| omni-viewer.audioViewer | Audio Viewer | default | *.mp3 *.wav *.pcm *.aiff *.aif *.aifc *.amr *.awb *.ogg *.flac *.ac3 *.aac *.m4a |
| omni-viewer.videoViewer | Video Viewer | default | *.mp4 *.mts *.m2ts *.avi *.mov *.wmv *.flv *.webm *.mkv |
| omni-viewer.imageViewer | Image Viewer | option | *.jpg *.jpeg *.png *.gif *.bmp *.webp *.svg |
| omni-viewer.csvViewer | CSV Viewer | option | *.csv *.tsv |
| omni-viewer.dbcViewer | DBC Viewer | option | *.dbc |
| omni-viewer.arxmlViewer | ARXML Viewer | option | *.arxml |
| omni-viewer.a2lViewer | A2L Viewer | option | *.a2l *.A2L |
| omni-viewer.ascViewer | ASC Viewer | option | *.asc |
| omni-viewer.blfViewer | BLF Viewer | option | *.blf |
| omni-viewer.mf4Viewer | MF4 Viewer | option | *.mf4 |
| omni-viewer.avroViewer | Avro Viewer | default | *.avro |
| omni-viewer.bagViewer | BAG Viewer | default | *.bag |
| omni-viewer.stpViewer | STEP Viewer | option | *.stp *.step |
| omni-viewer.db3Viewer | DB3 Viewer | default | *.db3 |
| omni-viewer.reqifViewer | ReqIF Viewer | option | *.reqif |
| omni-viewer.pcapViewer | PCAP Viewer | default | *.pcap |
| omni-viewer.pcapngViewer | PCAPNG Viewer | default | *.pcapng |
| omni-viewer.harViewer | HAR Viewer | default | *.har |
| omni-viewer.jsonViewer | JSON Viewer | option | *.json |
| omni-viewer.yamlViewer | YAML Viewer | option | *.yaml *.yml |
| omni-viewer.jsonlViewer | JSONL Viewer | option | *.jsonl *.ndjson *.jsonlines |
| omni-viewer.tomlViewer | TOML Viewer | option | *.toml |
| omni-viewer.htmlViewer | HTML Viewer | option | *.html *.htm |
| omni-viewer.markdownViewer | Markdown Viewer | option | *.md *.markdown |
| omni-viewer.latexViewer | LaTeX Viewer | option | *.tex *.latex *.ltx |
| omni-viewer.notebookViewer | Jupyter Notebook Viewer | option | *.ipynb |
| omni-viewer.xmlViewer | XML Viewer | option | *.xml *.xsd *.xsl *.xslt *.wsdl *.xlf *.xliff *.rss *.atom *.xaml *.kml *.gpx *.resx *.csproj *.vcxproj *.nuspec |
| omni-viewer.epubViewer | EPUB Viewer | default | *.epub |
| omni-viewer.mermaidViewer | Mermaid Viewer | option | *.mmd *.mermaid |
| omni-viewer.plantumlViewer | PlantUML Viewer | option | *.puml *.plantuml *.iuml |
| omni-viewer.protoViewer | Proto Viewer | option | *.proto |
| omni-viewer.parquetViewer | Parquet Viewer | default | *.parquet |
| omni-viewer.shpViewer | Shapefile Viewer | default | *.shp |
| omni-viewer.hdf5Viewer | HDF5 Viewer | default | *.h5 *.hdf5 *.he5 |
| omni-viewer.matViewer | MAT Viewer | default | *.mat |
| omni-viewer.numpyViewer | NumPy Viewer | default | *.npy *.npz |
| omni-viewer.safetensorsViewer | Safetensors Viewer | default | *.safetensors |
| omni-viewer.onnxViewer | ONNX Viewer | default | *.onnx |
| omni-viewer.tfliteViewer | TFLite Viewer | default | *.tflite *.lite |
| omni-viewer.pteViewer | ExecuTorch Viewer | default | *.pte |
| omni-viewer.pt2Viewer | PyTorch Export Viewer | default | *.pt2 |
| omni-viewer.openvinoViewer | OpenVINO IR Viewer | option | *.xml |
| omni-viewer.kerasViewer | Keras Viewer | default | *.keras |
| omni-viewer.coremlViewer | Core ML Viewer | default | *.mlmodel *.mlpackage |
| omni-viewer.ggufViewer | GGUF Viewer | default | *.gguf |
| omni-viewer.hwpViewer | HWP Viewer | default | *.hwp *.hwpx |
| omni-viewer.psdViewer | PSD Viewer | default | *.psd |
| omni-viewer.excelViewer | Excel Viewer | default | *.xlsx *.xls |
| omni-viewer.wordViewer | Word Viewer | default | *.docx *.doc |
| omni-viewer.pdfViewer | PDF Editor | default | *.pdf |
| omni-viewer.pptViewer | PowerPoint Viewer | default | *.ppt *.pptx |
| omni-viewer.fontViewer | Font Viewer | default | *.ttf *.otf *.woff |
| omni-viewer.arrowViewer | Arrow IPC / Feather V2 Viewer | default | *.arrow *.feather |
| omni-viewer.geojsonViewer | GeoJSON Viewer | option | *.geojson |

Totals: 31 default editors, 24 option editors. The one duplicate pattern is `*.xml` (xmlViewer and openvinoViewer). All tagged found in code (package.json).

Important behavioural point: because 31 viewers are `default`, installing Omni Viewer takes over double-click for PDF, docx, xlsx, pptx, doc, xls, ppt, zip, mp3, mp4 and about 25 other types. A user wanting VS Code's own handling must use Reopen Editor With. (inferred from priority values)

### 2.2 commands (57)

All have category "Omni Viewer". No keybindings are contributed. No `when` clauses on the command palette entries (none in `commandPalette` menu), so every "Open With OmniViewer" command is visible in the palette. (found in code)

| Command id | Title | Icon | Notes |
|---|---|---|---|
| omni-viewer.refresh | Refresh Viewer | $(refresh) | editor/title; calls refreshActiveViewer |
| omni-viewer.shareFile | Share with Omni Viewer | $(cloud-upload) | editor/title and explorer/context |
| omni-viewer.openSharedLink | Open Shared Link | $(cloud-download) | editor/title; prompts for share URL or id |
| omni-viewer.openArchiveViewer | Open With OmniViewer | none | one per viewer, same title |
| omni-viewer.openAudioViewer, openVideoViewer, openImageViewer, openCsvViewer, openDbcViewer, openArxmlViewer, openA2lViewer, openAscViewer, openBlfViewer, openMf4Viewer, openAvroViewer, openBagViewer, openStpViewer, openDb3Viewer, openReqifViewer, openPcapViewer, openPcapngViewer, openHarViewer, openJsonViewer, openYamlViewer, openJsonlViewer, openTomlViewer, openHtmlViewer, openMarkdownViewer, openLatexViewer, openNotebookViewer, openXmlViewer, openEpubViewer, openMermaidViewer, openPlantumlViewer, openProtoViewer, openParquetViewer, openShpViewer, openHdf5Viewer, openMatViewer, openNumpyViewer, openSafetensorsViewer, openOnnxViewer, openTfliteViewer, openPteViewer, openPt2Viewer, openOpenVinoViewer, openKerasViewer, openCoremlViewer, openGgufViewer, openHwpViewer, openPsdViewer, openExcelViewer, openWordViewer, openPptViewer, openFontViewer, openArrowViewer, openGeojsonViewer | Open With OmniViewer | none | each runs signature check first, may reroute with a warning |

Note: there is no `openPdfViewer` command in package.json, though a PDF custom editor exists. (found in code; PDF opens by default priority)

Behaviour of every open command (src/extension.ts): reads the file signature via `FileUtils.detectViewerType`; if the signature says a different viewer fits better it opens that one and shows the warning "Opened with a different viewer because the file signature matched <viewType>. <reason>".

### 2.3 menus

| Location | Item | When | Group |
|---|---|---|---|
| editor/title | omni-viewer.refresh | `activeCustomEditorId =~ /^omni-viewer\./` | navigation@1 |
| editor/title | omni-viewer.shareFile | same | navigation@2 |
| editor/title | omni-viewer.openSharedLink | same | navigation@3 |
| explorer/context | 54 per-viewer "Open With OmniViewer" items | `resourceExtname == '.ext' \|\| ...` per viewer (Core ML adds `!explorerResourceIsFolder`) | navigation |
| explorer/context | omni-viewer.shareFile | `!explorerResourceIsFolder` | 7_modification |

Total menu entries: 3 editor/title plus 55 explorer/context = 58. (found in code)

### 2.4 configuration

None. The extension contributes no settings at all. (found in code, `configuration` key absent). Size limits are hard-coded constants (section 5).

### 2.5 Other contributes

Views, viewsContainers, languages, grammars, snippets, themes, walkthroughs, keybindings: none. (found in code)

Environment variable read: `SOFFICE_PATH` (optional path to LibreOffice) in `src/utils/fileUtils.ts`. (found in code)

---

## 3. File types opened

"View-only" means the webview offers no way to change the file on disk. All viewers are registered as read-only custom editors (`registerCustomEditorProvider` with no document model, `supportsMultipleEditorsPerDocument: false`), so none of them use VS Code's dirty-state, undo stack or Save command. Editing features that exist write to disk directly through message handlers. (found in code, src/extension.ts, utils/messageHandlers)

| Format / extensions | Mode | What the viewer shows | Source |
|---|---|---|---|
| Audio: mp3 wav pcm aiff aif aifc amr awb ogg flac ac3 aac m4a | view, plus save of a region | Waveform (WaveSurfer.js 7), spectrogram, region selection with loop, volume, speed, info (duration, sample rate, channels, bit depth, size, format). PCM treated as raw s16le mono 16 kHz. aiff, aifc, ac3, amr, awb are transcoded to WAV by an external ffmpeg if present | README, utils/fileUtils/media.ts |
| Video: mp4 mts m2ts avi mov wmv flv webm mkv | view, plus save region | Play/pause/stop, loop region, speed 0.25x to 4x, 10 s skip, volume, info. Playback depends on the webview codec support | README, videoViewer.html |
| Image: jpg jpeg png gif bmp webp svg | view plus an edit mode | See section 4. Option priority, not default | README, templates/image |
| PSD | view | Layer tree, per-layer visibility eye, "View" single layer modal, composite vs layer-by-layer redraw, checkerboard, file info. ag-psd 30.1.0 | README |
| Font: ttf otf woff | view | Sample text editor, size, variable-font axes, glyph browser with Unicode search, metadata, licences. WOFF2 and collections unsupported. 64 MiB cap | README |
| Archive: zip rar 7z dmg jar apk tar tgz tar.gz tbz2 tar.bz2 txz tar.xz gz | view | Entry listing (first 1000 entries), preview of text entries up to 512 KB entry limit and 64 KB preview text, gzip preview limit 64 MiB. Uses system `7z` and `tar` via execFile | utils/fileUtils/archive.ts |
| CSV, TSV | view and edit | See section 4.2. Option priority | README, csvViewer.js |
| Excel xlsx, xls | view only | See 4.1 | README, excelViewer.js |
| Word docx, doc | view only | See 4.3 | README, wordViewer.js |
| PowerPoint pptx, ppt | view only | See 4.4 | README, pptViewer.js |
| PDF | view and edit | See 4.5 | README, pdfViewer templates |
| HWP, HWPX | view | Document render through @rhwp/core (WASM) and hwp.js | README |
| Parquet | view | Table, search, sort, pagination, copy TSV, column resize. Limits: 150 MB refuse, 50 to 150 MB first 10,000 rows, under 50 MB all. Codecs via hyparquet-compressors | README, changelog |
| Arrow IPC, Feather V2 (arrow, feather) | view, export JSON | Search, sort, pages, schema, metadata, JSON preview, copy TSV/JSON, export JSON via save dialog. 256 MiB input cap, 10,000 retained rows. Feather V1 unsupported | README |
| Avro | view | Container metadata, codec, schema preview, header bytes | README |
| JSON | view (option) | Tree viewer, also reroutes HAR or GeoJSON content | README, fileUtils |
| JSONL, NDJSON, jsonlines | view and edit | Line-by-line inline edit, hover popup, click-to-edit popup, live validity indicators, syntax colour. Writes via updateLine, deleteLine, insertLine messages straight to disk | README, textMessageHandlers.ts |
| YAML, TOML | view (option) | Parsed tree (yaml 2.8 package, own TOML parser) | package.json, src |
| HTML, HTM | view (option) | Preview in sandboxed iframe (scripts, external resources and navigation blocked), Source tab. Over 8 MiB opens in source view; 64 MiB cap | README |
| Markdown | view (option) | Rendered markdown (marked 16, highlight.js, DOMPurify) | package.json, issue 1 |
| LaTeX tex latex ltx | view and edit | Not a TeX compiler. Outline sidebar, KaTeX math, tables, theorems, cross-reference links, unrendered TikZ/includegraphics shown as source with badge. Preview, Split, Source views. Edit source with undo/redo, save in place (Ctrl/Cmd+S) or save a copy | README, latexMessageHandlers.ts |
| Jupyter .ipynb | view | nbformat 4, outputs as saved, never executed. Search, hide code/outputs, per-cell expand, sanitised HTML. 64 MiB cap. Images resolved relative to notebook folder, 16 MiB each | README, changelog |
| XML family (16 extensions) | view | Tree plus source with linked selection, namespaces, error list, search, XPath/value/XML copy, virtualised panes. XXE-safe. 64 MiB cap | README |
| EPUB | view | TOC, chapters, next/previous and arrow keys, text scaling Ctrl/Cmd +/-/0, book info and cover, sanitised content, DRM detection. 256 MiB cap | README |
| Mermaid mmd mermaid | view (option) | Diagram render (mermaid 11) | package.json |
| PlantUML puml plantuml iuml | view (option) | Serverless render (puml-canvas-js). Diagram / Split / Source views, zoom, light/dark render toggle, copy source, file info | README |
| Proto | view (option) | Parsed .proto structure (own parser src/utils/protoParser.ts) | src |
| DBC | view (option) | CAN messages and signals table, search, node filter, comments, value tables, raw source | README |
| ARXML, A2L, ASC, BLF, MF4 | view (option) | Structure summaries, ASC log table, BLF and MF4 header/hex previews | README |
| BAG, STEP, DB3 (SQLite), ReqIF, PCAP, PCAPNG | view | Header and record summaries; DB3 reads sqlite_master and previews rows; STEP entity counts; ReqIF specs and objects | README |
| HAR | view | Request table with waterfall, filters, details, timings, cookies. Parsed in a worker. 100 MB cap | README |
| Shapefile .shp | view | Map via leaflet, proj4, shapefile package | package.json, src/utils/fileUtils/gis.ts |
| GeoJSON | view (option) | Offline SVG map, 7 geometry types, feature inspector, pan/zoom, keyboard navigation. 128 MiB cap | README |
| HDF5 h5 hdf5 he5 | view | Group/dataset tree, shape and dtype, superblock summary (v0 to v3), header hex dump | README |
| MAT | view | MATLAB file viewer (own parser src/utils/matParser.ts) | src |
| NumPy npy npz | view | Array selector, dtype, shape, paged grid, 100,000 value preview, no unpickling | README |
| Safetensors, ONNX, TFLite, ExecuTorch, PT2, OpenVINO IR, Keras, Core ML, GGUF | view | ML model structure only; weights are never decoded. See README sections; details in section 4.7 | README |

Total distinct format families: 55 viewTypes covering 133 unique filename patterns. Signature routing adds content-based opening for extensionless or mislabelled files. (found in code)

---

## 4. UI features

IDs (U1, U2 ...) are used so features can be counted.

### 4.1 Excel viewer (xlsx, xls). View only. Code: templates/excel/

| ID | Feature | Detail | Tag |
|---|---|---|---|
| U1 | Header bar | Shows an emoji plus file name, then "Sheet N, X rows, Y columns, size" | found in code (excelViewer.html) |
| U2 | Sheet selector | Dropdown "Sheet:" listing all sheets (not tabs at the bottom) | found in code |
| U3 | Search box | "Search in table..." filters rows live across all columns, plus Clear button | found in code |
| U4 | Column sort | Click header sort button, aria-label "Sort by <header>"; number-aware vs text (locale lowercase) comparison | found in code |
| U5 | Pagination | 100 rows per page, Previous and Next buttons, "Page X of Y" | found in code (rowsPerPage = 100) |
| U6 | Copy to Clipboard | Copies filtered rows as tab-separated text | found in code |
| U7 | Copy JSON | Copies current sheet as JSON | found in code |
| U8 | Toggle View | Switches table and raw JSON view | found in code |
| U9 | Column width | Auto estimates widths clamped to 80 to 1200 px | found in code |
| U10 | Shortcuts | Ctrl/Cmd+F focus search, Ctrl/Cmd+C copy, Ctrl/Cmd+J copy JSON | found in code (keydown handler) |
| U11 | Loading and error states | "Loading Excel file... Parsing Excel data..." then an error box | found in code |
| U12 | Share and Open Link buttons | Header buttons "Share" and "Open Link" injected into every webview | found in code (templateUtils.ts) |

Not present: cell colours, fonts, borders, merged cells display, formulas, images, charts, frozen panes, editing. Values only (SheetJS 0.20.3 `sheet_to_json`). (inferred from src/utils/fileUtils/tabular.ts, which reads raw rows, plus README)

### 4.2 CSV / TSV viewer and editor. Code: templates/csv/

| ID | Feature | Detail | Tag |
|---|---|---|---|
| U13 | Header info | Row count, column count, file size | found in code |
| U14 | Search | Real-time filter across columns, Clear button | found in code |
| U15 | Sort | Header sort buttons, numeric/text aware | found in code |
| U16 | Pagination | 100 rows per page, Previous/Next | found in code |
| U17 | Copy to Clipboard | Tab-separated, filtered rows | found in code |
| U18 | Copy JSON | Refuses above a size threshold with message "JSON data is too large (X MB). Cannot copy to clipboard." | found in code |
| U19 | Toggle View | Table view and Raw view; button text switches between "Raw View" and "Table View" | found in code |
| U20 | Raw editing | Raw view becomes an editable textarea, placeholder "Edit CSV data here...", debounced 300 ms save, paste handling, "Paste is only available in Raw View." | found in code |
| U21 | Cell editing | Click a cell to edit inline; Enter commits, Escape cancels | found in code |
| U22 | Header editing | Click a header to rename; Enter/Escape | found in code |
| U23 | Context menu (right click) | Items: Add Row, Add Column, Delete Row, Delete Column, Insert Row Above, Insert Row Below, Insert Column Left, Insert Column Right (menu differs by view) | found in code |
| U24 | Column resize | Drag column borders | found in code (handleColumnResize) |
| U25 | Undo / redo | Ctrl/Cmd+Z, Shift+Ctrl/Cmd+Z, Ctrl/Cmd+Y; toasts "Undo", "Redo", "Nothing to undo", "Nothing to redo" | found in code |
| U26 | Toasts | "Data copied to clipboard!", "New row added", "New column X added", "Cannot delete the last row", "Cannot delete the last column", "Row inserted above row N", "Please right-click on a table cell" | found in code |
| U27 | Delimiter detection | Comma, semicolon, tab, pipe; saves using the detected delimiter | README, found in code |
| U28 | Save behaviour | Every edit rewrites the whole file on disk immediately via `workspace.fs.writeFile` (no Save button in table view, no VS Code dirty marker, no backup). Quoting: values with delimiter, quote, newline or edge spaces are quoted | found in code (textMessageHandlers.ts) |
| U29 | Shortcuts | Ctrl/Cmd+F search, +C copy, +J JSON | found in code |
| U30 | Korean string leak | A parse error toast is hard-coded in Korean ("CSV 파싱 오류") | found in code (csvViewer.js line 1754) |

Risk worth noting: raw-view save normalises line endings and collapses multiple newlines; the saved file uses `\n` and may drop blank lines (found in code, `replace(/\n+/g,'\n')`).

### 4.3 Word viewer (docx, doc). View only. Code: templates/word/

| ID | Feature | Detail | Tag |
|---|---|---|---|
| U31 | Document render | docx-preview (vendored, Apache 2.0) with JSZip | found in code |
| U32 | Zoom | Buttons "Zoom out", "Zoom in", "Reset", live percent label; Ctrl+= and Ctrl+- and Ctrl+0; Ctrl+mouse wheel | found in code (handleWheel) |
| U33 | Print | "Print" button and Ctrl+P | found in code |
| U34 | File info | File name, file size only | found in code |
| U35 | Legacy .doc | Native binary parser first (src/utils/docBinaryParser.ts), then LibreOffice (`soffice`) conversion only if needed | README, found in code |
| U36 | Embedded workbook preview in .doc | Shows extracted tables and simple SVG chart previews | README |
| U37 | Errors | Loading and error panels | found in code |

No outline panel, no search, no page thumbnails, no comments or tracked changes view, no export. (inferred, none found in html or js)

### 4.4 PowerPoint viewer (pptx, ppt). View only. Code: templates/ppt/, src/utils/pptxXmlParser.ts, pptBinary*.ts

| ID | Feature | Detail | Tag |
|---|---|---|---|
| U38 | Slide list render | Vertical list of slides, built from the zip XML with custom parser (title, body text, images, shapes, tables, charts approximated with canvas) | found in code |
| U39 | Slide count | Header "N slides" | found in code |
| U40 | Zoom | "-", "+", "Reset", percent; range 50% to 250% in 10% steps; Ctrl+= / Ctrl+- / Ctrl+0 | found in code (MIN_SCALE 0.5, MAX_SCALE 2.5) |
| U41 | Slide jump | "Slide" dropdown to jump to a slide | found in code |
| U42 | Legacy .ppt | Standalone binary parser first; then LibreOffice PDF conversion rendered with bundled pdf.js | README, found in code |
| U43 | Size cap | 50 MB, message "File too large (X MB). Maximum size is 50MB." | found in code |

Not present: speaker notes, animations, transitions, slide thumbnails sidebar, presenter mode, SmartArt fidelity, export. (inferred)

### 4.5 PDF editor. Code: templates/pdf/, utils/messageHandlers/pdfMessageHandlers.ts, UI from omni-viewer-core

String keys read from the bundled catalog (`out/pdf_keys` in my notes; source `templates/pdf/js/pdfViewer.js`).

| ID | Feature | Detail (English label) | Tag |
|---|---|---|---|
| U44 | Page view | Pages render with pdf.js 4.10.38; label "pages", "Go to page" | found in code |
| U45 | Thumbnails | "Page thumbnails" sidebar | found in code |
| U46 | Zoom | "Zoom in", "Zoom out", "Fit to width", "Fit to height" | found in code |
| U47 | Page layout | "Single page", "Two pages (odd pages left)", "Two pages (even pages left)" under "View options" | found in code |
| U48 | Match theme colours | "Match theme colors" toggle (recolour pages to VS Code theme) | found in code |
| U49 | Add text | "Add text" with "Text size" and "Text color"; "Click a page to place the text." | found in code |
| U50 | Signature | "Signature" draw pad, "Signature color", "Clear", "Use signature", "Click a page to place the signature." | found in code |
| U51 | Highlight | "Highlight color"; "Select text to highlight it." | found in code |
| U52 | Underline and strikethrough | "Underline color", "Strikethrough", "Strikethrough color", "Text markup options" | found in code |
| U53 | Annotation list | "Annotations" panel, "Close annotations", empty state "No highlights, underlines, or strikethroughs yet." | found in code |
| U54 | Annotation actions | "Delete annotation", "Change color", "Copy text" | found in code |
| U55 | Page delete | "Delete page" | found in code |
| U56 | Page reorder | Drag and drop thumbnails; "Reset pages" | README, found in code |
| U57 | Merge PDF | "Merge PDF" opens a file picker; "PDF merged. Save or Save as to keep the changes." / "Unable to merge this PDF."; picked file read in host with maxBytes limit | found in code |
| U58 | Save | "Save" (overwrites original via writeback) and "Save as" (save dialog, filter "PDF files", then reopens in Omni PDF editor); toast "PDF saved: <name>" | found in code |
| U59 | Save mode | "Compact" (flattened, smaller, no editable sidecar) vs hybrid; hybrid embeds a re-editable sidecar (layer JSON plus base PDF) so text, highlight, underline and strikeout stay editable when reopened in Omni viewers; other readers see flattened pages | found in code (saveMode: 'hybrid') |
| U60 | Password PDFs | Prompt "This PDF requires a password.", field "Password", button "Open", error "Incorrect password. Try again." | found in code |
| U61 | States | "Loading PDF...", "Unable to load this PDF.", "Saving PDF...", "PDF operation cancelled.", "Unable to load the PDF worker asset.", "PDF editing is unavailable on this platform", "Choosing a file to merge is unavailable on this platform" | found in code |
| U62 | Localisation | PDF catalog in 5 locales: English, Japanese, Simplified Chinese, Traditional Chinese, Korean (5 values for `pdf.zoomIn`) | found in code |
| U63 | Isolation | styleIsolation 'shadow' (shadow DOM), `isEvalSupported: false` for pdf.js | found in code |

Not present in strings: text search in the PDF, print, form filling, page rotate, OCR, comments, bookmarks. (inferred from the 60 catalog keys)

### 4.6 Other viewers: UI features by viewer (README documented, code spot-checked)

| ID | Viewer | Feature | Tag |
|---|---|---|---|
| U64 | Image | Toolbar: Rotate, Flip Horizontal, Flip Vertical, Reset, Fit to Screen, Zoom Out, Zoom In, Toggle grid overlay (with cell width and height inputs), Edit Mode toggle, Save Filtered | found in code (imageViewer.html ids) |
| U65 | Image | Zoom 10% to 500%; keys + = - 0 f g, Ctrl/Cmd+S (save filtered), ArrowLeft and ArrowRight (both click Rotate) | found in code (imageViewerMain.js) |
| U66 | Image | Filters: sliders for brightness, contrast, saturation, grayscale; presets Normal, Bright, Dark, Vintage, B&W; save filtered image to workspace via prompt | found in code |
| U67 | Image | Edit mode: Add Text, Add Circle, Add Rectangle, Select tool, Delete Selected, properties panel (shape colour, fill opacity, border colour, border opacity, text, font size). Not mentioned in README | found in code |
| U68 | Video | Play/pause/stop, loop region, speed, skip 10 s, volume, keys Space, arrows, Home, End, +, -, 0 | found in code |
| U69 | Audio | Waveform, spectrogram, region loop, volume, speed, save region file | README, found in code |
| U70 | PSD | Layer tree with eye toggles, View modal | README |
| U71 | Archive | Entry tree/list, text preview | README |
| U72 | JSONL | Edit lines, hover popup, validity indicator | README |
| U73 | HAR | Summary figures, waterfall, filters (method, status class, type, domain), search with body toggle, details tabs, Share confirmation | README |
| U74 | XML | Tree, node inspector, source link, search next/prev, matches-only filter, copy XPath/value/XML | README |
| U75 | EPUB | TOC, chapter nav, arrows, text scale, book info | README |
| U76 | Notebook | Cell search, hide code, hide outputs, expand cell | README |
| U77 | LaTeX | Outline sidebar, Preview/Split/Source, in-place source edit with undo/redo, save and save copy | README, latexMessageHandlers.ts |
| U78 | PlantUML | Diagram/Split/Source, zoom, light/dark, copy source | README |
| U79 | Parquet and Arrow | Search, sort, paginate, copy TSV/JSON, column resize (parquet), export JSON (arrow) | README, issues 16, 17 |
| U80 | DBC | Message table, signal table, node filter, comments, value tables, raw source | README |
| U81 | Font | Sample text, size, axes, glyph search, paginated glyphs, metadata and licences | README |
| U82 | GeoJSON | Pan/zoom, keyboard nav, feature properties inspector | README |
| U83 | ML models (Safetensors, ONNX, TFLite, ExecuTorch, PT2, OpenVINO, Keras, Core ML, GGUF) | Graph views, tensor/operator/layer inspectors, validation warnings, search and copy JSON | README |
| U84 | HDF5, NumPy, MAT | Tree, array grid with slicing, header hex | README |
| U85 | Refresh | Editor title refresh icon reloads the file from disk in any Omni webview | found in code |
| U86 | Share | Editor title cloud-upload icon and explorer context menu; per-webview header buttons "Share" and "Open Link" | found in code |
| U87 | Share dialogs | Progress "Omni Viewer: uploading <file>...", info "Share link copied to clipboard: <url> The link is valid for 5 minutes only, then it expires." with button "Open in Browser"; input box "Enter Omni Viewer share URL or share ID" with placeholder `https://omni-viewer-web.web.app/share/<id>#k=<key> or <id>` | found in code (shareCommand.ts) |
| U88 | HAR share warning | Modal warning with button "Share Anyway" for .har or any HAR shown in the HAR viewer | found in code |
| U89 | Explorer context | "Open With OmniViewer" on 54 file type groups | found in code |
| U90 | Signature mismatch toast | "Opened with a different viewer because the file signature matched <viewType>. <reason>" | found in code |
| U91 | Theme | Webviews map to VS Code colour variables (changelog 0.40) | documented |
| U92 | Webview localisation | Core catalogs: font viewer in 9 locales (English, Italian, French, German, Thai, Japanese, Simplified and Traditional Chinese, Korean). PDF in 5. Legacy webviews (Excel, Word, PPT, CSV, image, video) are English only with emoji labels | found in code |

Drag and drop: only PDF page reorder (U56). There is no drag-and-drop file open. No status bar items and no custom context menu inside Excel, Word or PPT webviews. The only in-webview context menu found is CSV (U23). (found in code, grep)

Localisation of the extension itself: no `package.nls.*` files and no `l10n` folder; command titles are English only. (found in code)

### 4.7 Smart file detection (cross-cutting)

Code: `src/utils/fileUtils.ts` (about 2000 lines). Reads magic bytes before opening. Detects PDF, images, audio, video, Parquet, Office (ZIP member names such as `ppt/`), CSV-style text (counts repeated delimiters in first 10 lines), JSONL, HAR (`log.entries`), GeoJSON (64 KiB sample), NumPy (`\x93NUMPY`), TFLite (`TFL3`), ExecuTorch (`ET12`), PT2 (`archive_format`), Keras (HDF5 probe), Core ML, EPUB (stored `mimetype`), OpenVINO (`<net version>` and `<layers>`), fonts, Arrow. Extension is a hint, not a rule. (found in code)

---

## 5. Editing features

| Area | Editable? | Behaviour | Tag |
|---|---|---|---|
| CSV, TSV | yes | Cell, header, row, column edits and raw text edit; direct disk writes on every change; undo/redo inside webview only | found in code |
| JSONL | yes | Per-line update, delete, insert, multi-insert, multi-delete; each rewrites the file (reads lines, splits on `\n`, writes back) | found in code |
| LaTeX | yes | Source editing with undo/redo, Ctrl/Cmd+S saves in place or as a copy | README, found in code |
| PDF | yes | Annotations, signatures, page delete and reorder, merge, Save and Save As, hybrid sidecar | found in code |
| Image | yes (derived output) | Annotate shapes and text, apply filters, save as new image file to the workspace; does not overwrite original | README, found in code |
| Audio, video | region export | Save selected region as a file (`saveRegionFile` message) | found in code |
| Word, PowerPoint, Excel | no | View only | found in code |
| Everything else | no | Read only | found in code |

Save behaviour summary: no VS Code custom document model, so no dirty indicator, no Ctrl+S integration (except LaTeX and PDF which have their own save), no hot-exit backup, no revert. Edits are immediate writes. (found in code)

Size limits found in code and README:

| Scope | Limit |
|---|---|
| Audio, video, image (host reads into base64) | 50 MB (`MAX_FILE_SIZE` in utils/fileUtils/media.ts and fileUtils.ts) |
| PPT, PPTX | 50 MB |
| CSV, JSONL, Parquet text-like (README) | 500 MB hard, 200 MB recommended |
| Parquet | refuse at 150 MB, first 10,000 rows from 50 MB |
| Share upload | 1 MiB minus 1 byte, measured on the encrypted envelope |
| HAR | 100 MB |
| Core ML, Keras, NumPy, PT2, PTE, ONNX in-memory | 512 MB |
| OpenVINO topology | 256 MB; .bin 512 MB |
| EPUB, Arrow | 256 MiB |
| GeoJSON | 128 MiB |
| HTML, Font, Notebook, XML | 64 MiB |
| Archive entry preview | 512 KB per entry, 64 KB of text shown, 1000 listed entries |
| Notebook relative images | 16 MiB each |

---

## 6. Security and privacy

### 6.1 Telemetry

None found. Grepping `src/` for telemetry, applicationinsights, sentry, gtag, mixpanel, posthog, google-analytics returned only an unrelated test string ("Engine telemetry frame"). There is no use of `vscode.env.isTelemetryEnabled`. (found in code)

### 6.2 Network calls

| Call | Where | When | Data sent | Tag |
|---|---|---|---|---|
| POST https://omni-viewer-share-624036133562.us-west1.run.app/v2/share-upload-tokens | src/shareCommand.ts | user clicks Share | `{platform:"vscode"}` | found in code |
| POST .../v2/shares?expires_in_minutes=5 (multipart) | same | after token | fields `platform=vscode`, `is_paid_user=false`, file `encrypted.bin` (AES-256-GCM envelope, key never sent). Header `X-Upload-Token` | found in code |
| GET .../v2/shares/<id>/download (or /v1 for links without key) | same | user runs Open Shared Link | share id | found in code |
| GET <download_url> (signed storage URL) | same | after ticket | none | found in code |
| Opens browser to https://omni-viewer-web.web.app/share/<id>#k=<key> | same | click "Open in Browser" | key in fragment only | found in code |
| fetch(documentUri) in HWP webview | templates/hwp/js/hwpViewerMain.js | HWP open | local webview URI | found in code |
| fetch(audioUrl) and fetch(url) in audio webview | templates/audio/js/... | audio open | local data/webview URI | found in code |

No update checks, no CDN script loads found in extension code. pdf.js is loaded from the extension's own node_modules through a webview URI. (found in code)

Share flow security properties (found in code, src/utils/shareCrypto.ts and shareCommand.ts): client-side AES-256-GCM, fresh 32-byte key and 12-byte nonce per share, filename sealed inside the envelope, key in URL `#k=` fragment as 43-char base64url, 5 minute default expiry, filename sanitised on download (slashes, control chars replaced, `.` and `..` rejected), downloaded files written to an `mkdtemp` folder in the OS temp directory and then opened with `vscode.open`.

Documentation inconsistency: README and `open-vsx-listing-privacy.md` say the share flow is "not currently enabled" and describe it as planned. The shipped 0.48.0 code registers `omni-viewer.shareFile` and `omni-viewer.openSharedLink`, contributes menus for them and injects Share and Open Link buttons into every webview, and the changelog documents the live v2 API. So the share feature is live and the privacy text is stale. (found in code vs documented)

### 6.3 Webview content security policy

| Viewers | CSP | Tag |
|---|---|---|
| corePreview (font, arrow, geojson), Core ML, EPUB, HAR, HTML, Keras, Notebook, NumPy, OpenVINO, PT2, PTE, TFLite, XML | Yes. `default-src 'none'`, nonce-based script-src, restricted style/img/font. HTML viewer allows `frame-src 'self'` and `img-src data:` | found in code |
| Excel, Word, PPT, PDF, CSV, JSON, JSONL, YAML, TOML, Markdown, Mermaid, PlantUML, LaTeX, Parquet, Audio, Video, Image, PSD, Archive, DBC, automotive, Proto, SHP, HWP, ONNX, GGUF, Safetensors | No CSP meta tag in the HTML template. Only error pages get a deny-by-default CSP (viewerProviderUtils.ts) | found in code (27 of 40 html templates lack it; 13 have one) |

Consequence (inferred): the Office viewers inject file-derived content into pages without a CSP backstop. Word output comes from docx-preview, which builds DOM from the file. Scripts run with `enableScripts` in webviews. A malicious document that finds an escape in a renderer has no policy layer to stop script. The 0.41.0 changelog says dynamic filenames and error text are escaped. This is the weakest part of the security posture relative to the core-based viewers.

`localResourceRoots`: default extension folder, extended for large audio to the audio file's directory (audioViewerProvider.ts) and for HWP. (found in code)

### 6.4 Other security points

| Topic | Finding | Tag |
|---|---|---|
| Workspace trust | No declaration. Extension runs in untrusted workspaces with full behaviour | found in code |
| Child processes | Runs `7z` and `tar` (execFile, bounded maxBuffer), `ffmpeg` (spawn, audio transcode), `soffice` (spawn, legacy doc/ppt). Resolved from PATH or `SOFFICE_PATH`; no shell string, arguments passed as array | found in code |
| Password-protected files | PDF supported with in-viewer prompt; encrypted EPUB reported as protected; Office password-protected files not mentioned anywhere | found in code |
| Macros and scripts | Office macros are never executed. Notebooks never executed. Scripts and remote resources blocked in HTML, notebook, EPUB viewers | README, found in code |
| XML | External entities never loaded; internal entity expansion budgeted | README |
| NumPy, pickle | Object arrays listed but never unpickled | README |
| ML models | Weights never decoded, parsers run in worker threads with cancellation | README, changelog |
| External links | Opened via host after http/https/mailto check (EPUB, notebook, LaTeX handlers) | found in code |
| Sanitisation | DOMPurify 3.4 and @braintree/sanitize-url used | package.json |
| Source maps shipped | `out/*.js.map` included in the VSIX | found in code |
| Dependency licences visible | jszip dual MIT/GPLv3 (used under MIT), lodash MIT, katex MIT, pdf.js Apache 2.0, SheetJS Apache 2.0, docx-preview Apache 2.0 | LICENSE files in bundles |
| Console noise | extension logs "Omni Viewer extension is now active!" and the extension path to the console on activation | found in code |

---

## 7. Dependencies (runtime, from package.json)

| Package | Version | Use |
|---|---|---|
| @braintree/sanitize-url | ^7.1.2 | URL sanitising (markdown/mermaid) |
| @rhwp/core | ^0.7.3 | HWP/HWPX rendering (WASM, assets synced by script) |
| ag-psd | ^30.1.0 | PSD parsing |
| apache-arrow | ^21.2.0 | Arrow IPC / Feather |
| docx-preview | ^0.3.7 (vendored copy in templates/word/vendor) | DOCX render |
| dompurify | ^3.4.12 | Sanitising HTML |
| fzstd | ^0.1.1 | Zstd decompression |
| highlight.js | ^11.11.1 | Code highlighting |
| hwp.js | ^0.0.3 | HWP parsing |
| hyparquet, hyparquet-compressors | ^1.26.2, ^1.1.1 | Parquet |
| jszip | ^3.10.1 | OOXML and archive reading |
| katex | ^0.16.47 | Math rendering |
| leaflet | ^1.9.4 | Maps (SHP) |
| lz4js | ^0.2.0 | LZ4 |
| marked | ^16.4.2 | Markdown |
| mermaid | ^11.15.0 | Diagrams |
| music-metadata | ^11.8.3 | Audio tags/info |
| omni-viewer-core | ^0.22.0 | Core viewers (PDF, LaTeX, HTML, XML, EPUB, notebook, font, Arrow, GeoJSON, ML models) |
| pdf-lib | ^1.17.1 | PDF editing |
| pdfjs-dist | ^4.10.38 | PDF rendering (issue 7 asked for a vulnerable version fix; now 4.10.38) |
| proj4 | ^2.20.9 | Projections for SHP/GeoJSON |
| puml-canvas-js | ^0.10.0 (author's own) | PlantUML |
| shapefile | ^0.6.6 | SHP |
| wavesurfer.js | ^7.12.3 | Audio waveform |
| xlsx (SheetJS) | 0.20.3 from cdn.sheetjs.com tarball | XLS/XLSX read |
| yaml | ^2.8.3 | YAML parse |

26 runtime dependencies. Bundled with webpack 5 and TypeScript 5. Dev: jest 29, eslint 8, ts-loader. Also a WASM audio engine (`src/wasm/audio_engine.js`, built from `src/wasm/build.sh`). (found in code)

---

## 8. Known limitations and open issues

### 8.1 README caveats

- "Known Issues: Large file handling optimization needed."
- `.ts` video files conflict with TypeScript, so MPEG-TS needs Open With.
- Audio playback depends on the webview browser engine's codec support.
- LaTeX preview is partial: no TeX engine, external files unresolved, no BibTeX or TikZ.
- Font viewer: WOFF2 and collections unsupported. Arrow: Feather V1 unsupported. Core ML: `.mlpackage` folder bundles must be opened by inner file or zip.
- Many ML viewers refuse files above 512 MB.

### 8.2 Open issues on GitHub

The GitHub API was rate limited (60 per hour, no login allowed), so counts come from the issues web pages. Open: 1. Closed: 14 (issues 1 to 18 with gaps; numbers 6, 8, 13 are pull requests or absent).

| # | State | Title | Created | Theme |
|---|---|---|---|---|
| 12 | open | minor issues | 2026-04-28 | misc |
| 18 | closed | Feature request: GGUF viewer | 2026-08-03 | new format |
| 17 | closed | Parquet viewer missing pagination | 2026-07-27 | data viewers |
| 16 | closed | Add column width resizing and cell copy support for Parquet viewer | 2026-06-09 | data viewers |
| 15 | closed | Cannot display the date field in parquet file properly | 2026-06-04 | data viewers |
| 14 | closed | Parquet viewer doesn't support compression codec | 2026-06-01 | data viewers |
| 11 | closed | Column-wise sorting button does not appear on xlsx file | 2026-04-21 | spreadsheets |
| 10 | closed | The video does not support scaling or progress bar dragging | 2026-04-15 | media |
| 9 | closed | Failed to load PowerPoint file | 2026-04-08 | Office |
| 7 | closed | Plugin uses vulnerable pdf.js version | 2026-04-02 | security |
| 5 | closed | Error loading FLAC and WAV audio files (Cannot read properties of undefined) | 2026-03-16 | media |
| 4 | closed | How to actually view .docx | 2026-03-11 | Office |
| 3 | closed | VsCodium sandbox refuses to load css of the Image viewer | 2026-03-07 | compatibility |
| 2 | closed | Not working on antigravity? | 2026-03-04 | compatibility |
| 1 | closed | Adding markdown support | 2025-11-01 | new format |

Themes: forks and other editors (VSCodium, Antigravity, Cursor), Parquet viewer gaps, Office load failures, security (pdf.js). The author responds and closes quickly. Issue 4 ("How to actually view .docx") points to the default-priority hijack and discoverability confusion. (inferred)

### 8.3 Gaps visible from the code

- No cell styling, formulas, charts or images in Excel; no editing of xlsx.
- No Office password handling.
- Word and PowerPoint viewers are basic compared with dedicated renderers (no outline, no search, no thumbnails, no notes).
- No settings at all, so no user control over limits or default behaviour.
- No Workspace Trust or virtual workspace support; desktop only; relies on host tools (7z, tar, ffmpeg, soffice) that may be missing, with fallbacks.
- No CSP on 27 of 40 webview templates.
- English-only UI in the Office, CSV, image, video webviews.
- Direct disk writes for CSV and JSONL with no dirty state.
- Very large VSIX (42 MB).

---

## 9. Unusual or unique

1. Breadth: 55 viewers, 133 file patterns. Includes automotive (DBC, ARXML, A2L, ASC, BLF, MF4), robotics (ROS bag), packet captures, CAD (STEP), ML formats (ONNX, GGUF, Safetensors, TFLite, ExecuTorch, PT2, OpenVINO, Keras, Core ML) and Korean HWP. No other extension in the set comes close.
2. Signature-based routing that overrides the file extension and warns the user.
3. Encrypted ephemeral share links (client-side AES-256-GCM, 5 minute expiry, 1 MiB cap, key in the URL fragment) built into a viewer. Unique feature. Also the "Open Shared Link" import.
4. PDF editor with a "hybrid" save that embeds an editable annotation sidecar so annotations survive reopening in Omni viewers.
5. Legacy .doc and .ppt handled by native binary parsers with LibreOffice as a fallback.
6. Shared engine across VS Code, JetBrains, web, Android and iOS (omni-viewer-core).
7. Ships its own TypeScript source, tests and source maps inside the VSIX.
8. Stale privacy text: documents the share feature as planned while it is live.
9. Cursor is named in the README as a supported host. Open VSX publishing is part of the release flow (`publish:ovsx` script).
10. Several of the newest viewers state explicit safety bounds (worker parsing, cancellation on tab close, no weight decoding, XXE budgets), a sign the author is hardening against hostile files.
