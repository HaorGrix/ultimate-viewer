# Master Feature Matrix

Written 2026-11-09 from [File-Types-Reference.md](File-Types-Reference.md), [Extract-API.md](Extract-API.md) and the family pages in [file-types/](file-types/). Sections 1 to 10 were written for the first 74 registered file patterns of the main editor appears once (checked by script against `package.json`). Patterns with identical behaviour share a row. "Not listed" means the reference does not say, not that the feature is absent. "Not documented" means no documented control was found.

## 1. Shared by every pattern

- **Refresh and live refresh:** Refresh button and Ctrl+Alt+R (Cmd+Alt+R) for any file on disk; the file is watched, and a changed file reloads and keeps your place. Setting `autoRefresh`: `unlessEdited` (default), `always`, `off`. Banner "This file changed on disk" with Reload from disk or Keep my version. A password-opened file asks for its password again after a reload.
- **Header:** file name, icon badge, Changes, Copy link (where a place exists), Refresh, Hidden (count badge), Print (where it applies). Status text is announced politely.
- **Themes:** follows the editor theme; a contrast guard fixes weak pairs (27 palettes tested). **Languages:** English interface; document text in any script (Noto Serif Bengali bundled for Bengali).
- **Ask AI:** Alt+Shift+A and the selection bar (Explain, Improve, Summarize, Translate, Ask), with the file path and place. Nothing is sent until you click.
- **Safety:** content decides the viewer, not the name; every file is treated as hostile; size, time and nesting limits; failures end on a preview page with a reason, never an error page. **Update banner** when the extension is updated on disk.
- **Accessibility:** real buttons, roles and names, visible focus, 24 px targets, 320 px layouts, reduced motion. **Commands:** Open With, Open as Text, Open as Hex, Print, Refresh, Ask AI About Selection, Show AI Targets, Open File at a Place, Copy Link to This Place and more (12).

## 2. Master table

| Viewer | Patterns | Open | Password | Link / go to place | Print | Export / convert | Ask AI | Hidden-content scan | Review changes compares | Agent reading (extract) | Search / filter | Keyboard | Refresh / live refresh |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| PDF | `*.pdf` | Edit: annotations, form fill (kept byte for byte) | Yes (PDF engine) | `#page=12`, search, rect | Yes | No (print to PDF app) | yes | Yes | Text per page | Text per page, outline, annotations, form values; no OCR | Search box, Ctrl+F, Enter to run, 5,000 matches | Ctrl+F, Ctrl+= / Ctrl+- zoom, Ctrl+P | Yes |
| Spreadsheet: XLSX | `*.xlsx` | Edit (rewritten on save, asks first) | Yes, then read-only | `#Sheet1!B7` | Yes (20,000 rows, 60 cols) | None | yes | Yes | Cells per sheet | Sheets as tables, formulas, hidden sheets marked | Search, sort, filter | Grid keys, Ctrl+Z/Y, Ctrl+B/I/U, Ctrl+S | Yes |
| Spreadsheet: legacy and ODS | `*.xls` `*.ods` | View | XLS no; ODS yes (ODF 1.2 AES) | `#Sheet1!B7` | Yes | None | yes | Yes | Cells per sheet | Same as XLSX | Search, sort, filter | Grid keys | Yes |
| Spreadsheet: CSV, TSV | `*.csv` `*.tsv` | Edit (text; keeps BOM and line ending) | n/a | `#row=3&column=2`, `#Sheet1!B7` | Yes | None | yes | Text scan | Cells | Quote-aware parse, delimiter detection, row window | Search, sort, filter | Grid keys, Ctrl+Z/Y, Ctrl+S | Yes |
| Markdown | `*.md` `*.markdown` | Edit (text) | n/a | `#L40`, `#heading=` | Yes | HTML, PDF, Word; slide mode | yes | Yes | Lines | Text as is | Not documented for the rendered view | Ctrl+Z/Y; slide keys (arrows, Space, Home, End, F, Esc) | Yes |
| Word | `*.docx` | View; Edit if `editWordDocuments` is on (original bytes kept) | Yes, then read-only | `#heading=`, `#paragraph=5` | Yes | None | yes | Yes | Paragraphs | Paragraphs, headings, tables, comments, tracked changes | Not documented | Ctrl+P, Ctrl+Alt+R | Yes |
| Text documents | `*.odt` `*.rtf` | View | ODT yes (ODF 1.2 AES); RTF n/a | None | Yes | None | yes | Not listed | Paragraphs | Text (no pictures) | None | Ctrl+P, Ctrl+Alt+R | Yes |
| Book and mail | `*.epub` `*.eml` | View | n/a | None | Yes | None | yes | Not listed | Paragraphs | EPUB chapters; EML headers, body, attachment list | None | Ctrl+P, Ctrl+Alt+R | Yes |
| PowerPoint | `*.pptx` | View | Yes, then read-only | `#slide=3` | No | None | yes | Yes | Slides | Slides, notes, tables, hidden slides marked | None | Ctrl+Alt+R | Yes |
| OpenDocument slides | `*.odp` | View | Yes (ODF 1.2 AES) | None | Yes | None | yes | Not listed | Slides | Slides, notes | None | Ctrl+P | Yes |
| ZIP | `*.zip` | View | Yes (ZipCrypto, WinZip AES; not Zip64) | `#entry=src/a.txt` | No | None | yes (preview text) | Names only | Entry names and sizes | Entry list, one text entry by name; encrypted entries not read | None | Tab, Enter or Space on a file | Yes |
| ZIP-based packages | `*.jar` `*.war` `*.apk` `*.vsix` `*.whl` `*.nupkg` `*.xpi` | View | Through the ZIP engine (not tested per extension) | `#entry=` | No | None | yes (preview text) | Names only | Bytes or size and hash | As ZIP | None | As ZIP | Yes |
| TAR and gzip | `*.tar` `*.gz` `*.tgz` | View | n/a | `#entry=` | No | None | yes (preview text) | Names only | Entry names and sizes | Entry list, one text entry | None | As ZIP | Yes |
| 7z | `*.7z` | View | No | `#entry=` | No | None | yes (preview text) | Names only | Entry names and sizes | No: error "unsupported" | None | As ZIP | Yes |
| Other archives | `*.rar` `*.cab` `*.xz` `*.txz` `*.bz2` `*.tbz2` `*.tbz` `*.zst` `*.tzst` | View | RAR no; others n/a | `#entry=` | No | None | yes (preview text) | Not listed | Bytes or size and hash | Type only (signature), hex preview | None | As ZIP | Yes |
| Audio and video | `*.mp3` `*.wav` `*.mp4` `*.mov` `*.webm` | View (streamed, no size cap) | n/a | None | No | None | No | No | Bytes or size and hash | Type only (MP3, WAV, MP4, WebM) | None | Player controls | Yes |
| Images (web formats) | `*.png` `*.jpg` `*.jpeg` `*.gif` `*.webp` `*.bmp` `*.svg` `*.ico` `*.avif` | View (SVG drawn with scripts blocked) | n/a | None | Yes | None | yes (picture size on request) | JPEG, PNG, GIF, WebP metadata; SVG as XML | Pixels for PNG, JPEG, GIF, WebP, BMP; others bytes | Type, size, EXIF subset (GPS flag only) | None | Arrow keys pan, Ctrl+wheel zoom | Yes |
| Images (TIFF, PSD, ICNS) | `*.tif` `*.tiff` `*.psd` `*.icns` | View (TIFF pages, PSD merged image, ICNS sizes) | n/a | None | Yes | None | yes (picture size on request) | No | Bytes | Type only (PSD, ICNS) | None | Arrow keys pan, Ctrl+wheel zoom | Yes |
| SQLite | `*.db` `*.sqlite` `*.sqlite3` `*.db3` `*.s3db` `*.sl3` | View (read-only SQL) | SQLCipher no | `#table=orders&row=10` | No | CSV (table or query, 100,000 rows) | yes | Header facts | Schema and row counts | Schema, row counts, sample rows | Object filter, table filter | Grid keys, Ctrl+Enter runs SQL, Ctrl+C / Ctrl+Shift+C copy | Yes |
| Fonts | `*.ttf` `*.otf` `*.woff` `*.woff2` `*.ttc` | View | n/a | None | No | None | No | No | Bytes | Name table, container, table list | None | Tab | Yes |
| draw.io | `*.drawio` `*.dio` `*.drawio.xml` | View | n/a | None | No | SVG | yes (selected text) | `.drawio.xml` as XML; others not listed | Lines | Shape labels and connections | Search in diagram | Arrows pan, + / - zoom, 0 fit | Yes |
| Columnar data | `*.parquet` `*.arrow` `*.feather` `*.arrows` `*.avro` | View (windowed table) | Parquet encryption no | None | No | CSV, JSON | yes | No | Bytes | Schema, metadata, row window | Filter (small tables), sort | Grid keys, Ctrl+Home / Ctrl+End | Yes |
| Notebooks | `*.ipynb` | View (cells never run) | n/a | None | No | None | yes | Not listed | Lines | Markdown and code cells, text outputs | None | Tab | Yes |
| Any file (second editor) | `*` | View: shown by content, else preview page with text or hex | n/a | `#offset=0x1F40` in hex | Text preview only | None | Yes | Text, JSON, XML, HTML scanned | Lines or bytes | Text as is; unknown binary: size, hex preview | Hex search (bytes, UTF-8, ASCII, UTF-16), Ctrl+F | Ctrl+F in hex | Yes |

## 3. Pattern index (all 95)

| # | Pattern | Viewer row |
|---|---|---|
| 1 | `*.pdf` | PDF |
| 2 | `*.xlsx` | Spreadsheet: XLSX |
| 3 | `*.xls` | Spreadsheet: legacy and ODS |
| 4 | `*.csv` | Spreadsheet: CSV, TSV |
| 5 | `*.tsv` | Spreadsheet: CSV, TSV |
| 6 | `*.md` | Markdown |
| 7 | `*.markdown` | Markdown |
| 8 | `*.docx` | Word |
| 9 | `*.zip` | ZIP |
| 10 | `*.mp3` | Audio and video |
| 11 | `*.wav` | Audio and video |
| 12 | `*.mp4` | Audio and video |
| 13 | `*.mov` | Audio and video |
| 14 | `*.webm` | Audio and video |
| 15 | `*.png` | Images (web formats) |
| 16 | `*.jpg` | Images (web formats) |
| 17 | `*.jpeg` | Images (web formats) |
| 18 | `*.gif` | Images (web formats) |
| 19 | `*.webp` | Images (web formats) |
| 20 | `*.bmp` | Images (web formats) |
| 21 | `*.svg` | Images (web formats) |
| 22 | `*.pptx` | PowerPoint |
| 23 | `*.odt` | Text documents |
| 24 | `*.ods` | Spreadsheet: legacy and ODS |
| 25 | `*.odp` | OpenDocument slides |
| 26 | `*.rtf` | Text documents |
| 27 | `*.epub` | Book and mail |
| 28 | `*.eml` | Book and mail |
| 29 | `*.tar` | TAR and gzip |
| 30 | `*.gz` | TAR and gzip |
| 31 | `*.tgz` | TAR and gzip |
| 32 | `*.7z` | 7z |
| 33 | `*.rar` | Other archives |
| 34 | `*.cab` | Other archives |
| 35 | `*.xz` | Other archives |
| 36 | `*.txz` | Other archives |
| 37 | `*.bz2` | Other archives |
| 38 | `*.tbz2` | Other archives |
| 39 | `*.tbz` | Other archives |
| 40 | `*.zst` | Other archives |
| 41 | `*.tzst` | Other archives |
| 42 | `*.jar` | ZIP-based packages |
| 43 | `*.war` | ZIP-based packages |
| 44 | `*.apk` | ZIP-based packages |
| 45 | `*.vsix` | ZIP-based packages |
| 46 | `*.whl` | ZIP-based packages |
| 47 | `*.nupkg` | ZIP-based packages |
| 48 | `*.xpi` | ZIP-based packages |
| 49 | `*.ico` | Images (web formats) |
| 50 | `*.avif` | Images (web formats) |
| 51 | `*.db` | SQLite |
| 52 | `*.sqlite` | SQLite |
| 53 | `*.sqlite3` | SQLite |
| 54 | `*.db3` | SQLite |
| 55 | `*.s3db` | SQLite |
| 56 | `*.sl3` | SQLite |
| 57 | `*.tif` | Images (TIFF, PSD, ICNS) |
| 58 | `*.tiff` | Images (TIFF, PSD, ICNS) |
| 59 | `*.psd` | Images (TIFF, PSD, ICNS) |
| 60 | `*.icns` | Images (TIFF, PSD, ICNS) |
| 61 | `*.ttf` | Fonts |
| 62 | `*.otf` | Fonts |
| 63 | `*.woff` | Fonts |
| 64 | `*.woff2` | Fonts |
| 65 | `*.ttc` | Fonts |
| 66 | `*.drawio` | draw.io |
| 67 | `*.dio` | draw.io |
| 68 | `*.drawio.xml` | draw.io |
| 69 | `*.parquet` | Columnar data |
| 70 | `*.arrow` | Columnar data |
| 71 | `*.feather` | Columnar data |
| 72 | `*.arrows` | Columnar data |
| 73 | `*.avro` | Columnar data |
| 74 | `*.ipynb` | Notebooks |
| 75 | `*.dotx` | Documents |
| 76 | `*.dotm` | Documents |
| 77 | `*.docm` | Documents |
| 78 | `*.xlsm` | Spreadsheets |
| 79 | `*.xltx` | Spreadsheets |
| 80 | `*.xltm` | Spreadsheets |
| 81 | `*.pptm` | Presentations |
| 82 | `*.ppsx` | Presentations |
| 83 | `*.potx` | Presentations |
| 84 | `*.mmd` | Markdown, text and code |
| 85 | `*.mermaid` | Markdown, text and code |
| 86 | `*.cur` | Images |
| 87 | `*.apng` | Images |
| 88 | `*.ogg` | Audio and video |
| 89 | `*.flac` | Audio and video |
| 90 | `*.m4a` | Audio and video |
| 91 | `*.aac` | Audio and video |
| 92 | `*.aiff` | Audio and video |
| 93 | `*.amr` | Audio and video |
| 94 | `*.gpkg` | Databases |
| 95 | `*.sdb` | Databases |

## 4. Known gaps behind the table

- ODT, ODP, RTF and EPUB are basic text viewers: the reference documents 0 feature rows for them.
- 7z and RAR cannot be opened with a password; 7z cannot be read by agents.
- Legacy `.doc` and `.ppt` are not registered and cannot be read or scanned; `.xlsm`, `.xlsb`, `.dotx` open only through Open With and are not tested in a real editor.
- The scan of hidden content is a list of what was looked for, not proof that a file is safe.
- Print cannot be used for PowerPoint, archives, databases, columnar data, fonts, diagrams, notebooks, audio and video.

## 11. Engines added in 0.3.0 (generated from documentation/engines)

These engines were added after the sections above were written. The package now registers 304 file patterns that open by default and 203 that open on request. Each page lists what the engine opens, its limits and what is not decoded.

| Engine | What it covers |
|---|---|
| [3D, CAD and map viewers](engines/3d-maps.md) | What opens: STL, OBJ, PLY, PCD, glTF, GLB, 3MF, Collada (dae), FBX, USD (text and binary through the three.js USD loader), usdz, LAS (thinned point cloud), DXF (2D entities drawn as SVG), STEP and IGES (header and entity counts only), DWG (version header only; |
| [Binary and special types (bin6)](engines/bin6.md) | Seven extensions open by default in the small-format pane (`misc-viewer`). Parsers are in `src/webview/engines/bin6/bin6Formats.js`; `bin6View.js` registers them and draws through `UVMiscView.createMiscView`. Header and structure only. Nothing is run, fetched  |
| [Binary engine](engines/binaries.md) | Shows the structure of executable and binary files, and inspects binary files of unknown type. It is read only. Nothing in a file is run, disassembled or sent anywhere, and no signature is verified. The files are in `src/webview/engines/binaries/`; the viewer  |
| [Convert engine](engines/convert.md) | FileGrix converts files in two ways. Every result goes through the editor's Save dialog, or opens as a new unsaved document. Nothing is written next to the original silently, and nothing uses the network. |
| [Certificates and keys engine](engines/crypto.md) | Shows what a certificate, key, key store or encrypted-file header contains, without ever showing a secret. It is read only: no editing, no saving, no network, and no revocation or online lookups of any kind. Web addresses found inside a certificate (OCSP, CRL, |
| [Tree value editor and SQLite row editor](engines/editors-tree-sql.md) | Both editors are off when `ultimateViewer.allowEditing` is off or the file is read-only. Neither one writes to disk by itself: a change is first reviewed and applied to the open document, and the file is written only when the person saves (Save, or the editor' |
| [Archive and image editors](engines/editors2.md) | Two small editors that work on a copy. Both are off unless the setting `ultimateViewer.allowEditing` is on, and neither writes over the file you opened: the result always goes through the editor's Save dialog as a new file, so nothing is saved silently. |
| [Extra image, design and media formats](engines/images-media.md) | FileGrix opens 40 more file types by default. Pixel formats are drawn in the image pane (zoom, fit, 1:1, details). Everything else opens in a details pane that shows what is stored in the file and, where one exists, the embedded preview. Nothing is sent anywhe |
| [Legacy documents engine](engines/legacy-docs.md) | Opens older Office files, e-books, Visio and iWork bundles, and mail, calendar and contact files in one read-only viewer (`legacy`, pane `legacy-viewer`). Two more types reuse existing viewers: `.xlsb` goes to the spreadsheet viewer (read-only) and `.ott` to t |
| [Medical images and 3D scenes](engines/medical-3d.md) | What opens by default: DICOM (`.dcm`), NIfTI (`.nii`, `.nii.gz`), MRtrix tractography (`.tck`), 3D Gaussian splats (`.splat`, `.gsplat`), Babylon.js scene JSON (`.babylon`) and Blockbench models (`.bbmodel`). One viewer (`med3d`, pane `med3d-viewer`) handles a |
| [Small formats (misc engine)](engines/misc-formats.md) | One viewer pane (`misc-viewer`) draws the result of a small parser for each of 17 formats. Each parser is a pure module in `src/webview/engines/misc/` that returns a plain model: a title, a list of label and value rows, notes, filterable tables and optionally  |
| [Machine-learning file engine](engines/ml.md) | FileGrix opens machine-learning model and array files and shows their metadata and structure. It never loads the weights, never runs a model, and never runs anything stored in a file. |
| [Packages and disk images engine](engines/packages.md) | This engine opens installers, packages and disk images for reading. It never installs, mounts, runs or extracts anything. It lists what the file says it contains and states plainly which parts it did not decode. |
| [Scientific array engine](engines/sci-arrays.md) | Opens `.hdf5`, `.h5`, `.hdf`, `.nc`, `.netcdf`, `.mat` and `.fits`. The viewer shows the structure of the file as a tree (groups, datasets, variables, HDUs, columns), and for the selected item its type, dimensions, attributes, a short preview of the first valu |
| [Statistics and database file engine](engines/stats-db.md) | This engine opens files from statistics packages and a few databases. It shows what the file says about itself (version, labels, variables) and the first rows of data where the format allows. The files are untrusted input: every size is bounded and nothing in  |
| [The switch rule: FileGrix and the normal text editor](engines/switch-rule.md) | FileGrix runs inside many editors (VS Code, VSCodium, Cursor, Windsurf, Kiro, Antigravity and others). This page says which editor opens a file by default and how a person switches. Every label names the editor that is running, read from `vscode.env.appName`,  |
| [Text and code engine](engines/text.md) | Opens 203 text, code and configuration file types, all under the editor entry "FileGrix Text and Code" (`ultimateViewer.text`, priority "option"): 185 in the code viewer with a light editor and 18 (HTML, diff, log, subtitles, HTTP files and profiles) in their  |
| [Tree mode (structured text)](engines/trees.md) | The text and code viewer (see [text.md](text.md)) has a Code | Tree toggle for structured files. Tree mode shows the file as a collapsible outline. It is read-only: editing happens in Code mode, and the Edit button is off while the tree is shown. A tree is a v |
| [Special text views](engines/views.md) | Six viewers for text files that a plain code view shows poorly. They belong to the same editor entry as the text engine ("FileGrix Text and Code", `ultimateViewer.text`, priority "option"): the normal editor stays the default and FileGrix opens these files on  |
