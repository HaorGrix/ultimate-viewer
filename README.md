# FileGrix

By [HaorGrix](https://haorgrix.com/), developed by Musfiqur Tuhin.

FileGrix opens PDF, Word, Excel, PowerPoint, CSV, Markdown, EPUB, archives, SQLite, Parquet, notebooks, images, audio, video and many more file types in an editor tab, inside VS Code and editors built on it. You can search a document, edit some of them, export or print them, and hand a selection to the AI agent you already use. It runs on your computer. FileGrix's own code makes no network calls and has no telemetry.

![Spreadsheet in FileGrix](images/spreadsheet.png)

FileGrix was called Ultimate Viewer until version 0.3.0. The extension id inside the editor is still `ultimate-viewer`, and its settings and commands still start with `ultimateViewer.`, so your existing settings keep working.

## Open

Double-click a file in the Explorer and it opens in a FileGrix tab. The viewer is chosen from what is inside the file, not only its name. If a file cannot be shown, you get a preview with buttons to open it as text, as bytes (hex view), in another application or in its folder, not an error page.

- 323 file patterns open by default and 204 more text and code types open in FileGrix too, with a button to switch to the normal editor (see "File types" below). A second editor, "any file", is offered under **Open With...** for every other file and is never picked automatically.
- Password-protected PDF, Word, Excel, PowerPoint, OpenDocument and zip files ask for the password and open read-only, so saving can never remove the protection. The password stays in memory. 7-Zip and RAR passwords are not supported.
- Open a file at a place from a link such as `report.pdf#page=12`, `sales.xlsx#Sheet1!B7` or `guide.md:40`, or with **Open File at a Place...**. **Copy Link to This Place** makes one.
- Not every extension should be taken over. **Choose File Types** lets you opt a family out, after showing the exact change to `workbench.editorAssociations`.
- Files opened by a chat panel or an AI agent as plain text are handed to the viewer in the same tab.

![Archive viewer](images/archive.png)

## Work with it: edit, export, print

- **PDF:** continuous scrolling, selectable text, search, outline, thumbnails, zoom, rotate, scroll and spread modes, presentation mode, document properties. Add highlight, underline, strikethrough, text, drawing, images and form fields; they are saved as an incremental update, so the original bytes stay at the start of the file. Page tools (delete, rotate, extract, merge, reorder) write a new PDF through the Save dialog and never change the open file.
- **Spreadsheets** (`.xlsx`, `.xls`, `.ods`, `.csv`, `.tsv` and relatives): formula bar, sheet tabs, sort, filter, freeze header row, find and replace, auto-fit columns, insert and delete rows and columns, selection summary, a data profile, and **Save a copy as** CSV, TSV, XLSX or JSON with a warning about what the new format loses. `.xlsx` is edited and saved; `.xls` is read-only. Saving an Excel file rebuilds it from what the viewer shows, so charts, pivot tables and macros can be lost; FileGrix asks first.
- **Word:** reading with an outline, search, zoom, and switches for comments and tracked changes. Editing is off by default (`ultimateViewer.editWordDocuments`); when on, text and basic formatting are written into the original file.
- **Markdown:** code highlighting, maths, Mermaid and Graphviz diagrams, contents sidebar, edit mode, slide mode, and export to HTML, PDF and Word (`.docx`).
- **Other viewers:** PowerPoint with a slide bar, EPUB, email, SQLite (read-only), Parquet and Arrow (read-only, export to CSV or JSON), archives (browse, search, extract selected entries), fonts, draw.io (export a page as SVG), images with zoom and pan, streamed audio and video, and a hex view.
- **Print** from the Print button, `Ctrl+P` / `Cmd+P` or **FileGrix: Print**. The editor blocks the system print dialog inside a webview, so FileGrix makes a PDF and opens it in your PDF application (in the browser build it asks where to save it).
- **Review changes:** when an open file is rewritten on disk (for example by an AI agent), a Changes button compares it with the previous version, the Git version or the last saved version, for lines, JSON keys, cells, paragraphs, slides, PDF pages, archive entries, database schema, bytes or pictures. You can accept it or revert after a confirmation. Earlier versions are kept in memory only.

## Ask AI

FileGrix contains no AI model. It does two things around the agents you already use.

1. **Send a selection.** Select text in any viewer and a small bar offers Explain, Improve, Summarize, Translate and Ask. FileGrix builds a prompt that includes the file and the place (PDF page, sheet and cell range, Markdown line, byte range) and hands it to the target you choose, or puts it on the clipboard. Nothing is sent until you click, and FileGrix makes no network call. Targets are listed by **Show AI Targets**; you can add your own in `ultimateViewer.ai.customTargets`. The routes are built from each agent's published commands; the clipboard route works with any agent.
2. **Give agents reading tools.** Editor language model tools (describe, read, read part) and a stdio MCP server (`dist/mcp/server.js`) let an agent read PDF, Office and other files as text and structure, in pieces. They are read-only, limited to folders you allow, and every result is marked as untrusted data. Desktop editors only. Use **Copy MCP Server Configuration** and **Show Agent Tools Status**.

## Trust

- **Offline, no telemetry.** FileGrix's own code makes no network requests and sends no usage data.
- **Every file is treated as hostile.** Size, time and nesting limits apply; no code from a file is run (notebooks are drawn and never run, macros never run); Markdown is sanitised; archive entry names are shown as text; unsafe archive entries and symbolic links are never written. Each viewer page has its own strict content security policy.
- **Hidden-content check.** A **Hidden** button in the viewers finds what a reader cannot see but an AI agent would read: hidden or white text, comments, tracked changes, speaker notes, hidden sheets and slides, invisible and look-alike characters, and wording aimed at AI agents. It says what it could not check and exports a Markdown report. It runs on your computer.
- **Review of changes.** See "Review changes" above. Nothing is changed without a click and a confirmation.
- **Your files stay yours.** Lossy saves ask first; password-protected files open read-only.

No software can promise that every file is safe. See [SECURITY.md](SECURITY.md) for how to report a problem.

## Supported editors

| Editor | Status |
|---|---|
| VS Code 1.145.2, macOS (Apple Silicon) | Tested in a real editor |
| VS Code 1.75.0 (the minimum), macOS (Apple Silicon) | Tested in a real editor |
| Antigravity IDE 2.6.0 | Used by hand by the author; not re-run after the latest changes |
| VS Code on Windows and Linux, VS Code Insiders | Expected to work, not tested |
| Cursor, Windsurf, Kiro, VSCodium, Trae, Positron, code-server | Expected to work (VS Code based), not tested |
| vscode.dev and github.dev | Partial: the web build runs in a test browser editor; print, agent tools and the MCP server are off |
| Remote SSH, WSL, Dev Containers, Codespaces | Partial: not run in a real remote window; print falls back to a save dialog |
| Zed, JetBrains IDEs, Visual Studio | Not supported |

The extension asks for VS Code 1.75 or newer (`engines.vscode ^1.75.0`). Editors older than 1.85 show a one-time notice. Details: [documentation/Editor-Compatibility.md](documentation/Editor-Compatibility.md).

## File types

The 323 patterns FileGrix opens by default, by family:

| Family | Patterns |
|---|---|
| PDF (1) | `.pdf` |
| Word and OpenDocument text (6) | `.docx` `.dotx` `.dotm` `.docm` `.odt` `.rtf` |
| Spreadsheets and CSV (8) | `.xlsx` `.xlsm` `.xltx` `.xltm` `.xls` `.ods` `.csv` `.tsv` |
| Presentations (5) | `.pptx` `.pptm` `.ppsx` `.potx` `.odp` |
| Markdown and Mermaid (4) | `.md` `.markdown` `.mmd` `.mermaid` |
| E-books and email (2) | `.epub` `.eml` |
| Images (16) | `.png` `.apng` `.jpg` `.jpeg` `.gif` `.webp` `.bmp` `.svg` `.ico` `.cur` `.avif` `.tif` `.tiff` `.psd` `.icns` `.jfif` |
| Audio and video (11) | `.mp3` `.wav` `.ogg` `.flac` `.m4a` `.aac` `.aiff` `.amr` `.mp4` `.mov` `.webm` |
| Archives (31) | `.zip` `.tar` `.gz` `.tgz` `.7z` `.rar` `.cab` `.xz` `.txz` `.bz2` `.tbz2` `.tbz` `.zst` `.tzst` `.jar` `.war` `.apk` `.vsix` `.whl` `.nupkg` `.xpi` `.ear` `.aar` `.crx` `.cbz` `.kmz` `.ipa` `.appx` `.msix` `.aab` `.egg` |
| SQLite databases (8) | `.db` `.sqlite` `.sqlite3` `.db3` `.s3db` `.sl3` `.gpkg` `.sdb` |
| Columnar and line data (Parquet, Arrow, Avro, JSONL) (9) | `.parquet` `.parq` `.pq` `.arrow` `.feather` `.arrows` `.avro` `.jsonl` `.ndjson` |
| Packages and disk images (13) | `.iso` `.img` `.dmg` `.snap` `.rpm` `.gem` `.msi` `.asar` `.pak` `.pkg` `.rdb` `.nib` `.scpt` |
| Statistics and database files (Stata, SPSS, SAS, R, ORC, DuckDB, Access) (11) | `.dta` `.sav` `.sas7bdat` `.xpt` `.rds` `.rdata` `.rda` `.orc` `.duckdb` `.accdb` `.mdb` |
| Fonts (5) | `.ttf` `.otf` `.woff` `.woff2` `.ttc` |
| Legacy Office, e-books, Visio, iWork, mail, calendars and contacts (17) | `.doc` `.wps` `.ppt` `.pps` `.xlsb` `.ott` `.vsdx` `.pages` `.numbers` `.key` `.mobi` `.azw3` `.fb2` `.msg` `.ics` `.vcf` `.mbox` |
| Executables, libraries and other binary files (25) | `.exe` `.dll` `.so` `.elf` `.o` `.dylib` `.a` `.lib` `.pdb` `.class` `.dex` `.wasm` `.pyc` `.core` `.crdownload` `.crf` `.del` `.len` `.priors` `.stat` `.tab_i` `.nbc` `.nbi` `.keystream` `.ap_` |
| Scientific arrays (HDF5, NetCDF, MATLAB, FITS) (7) | `.hdf5` `.h5` `.hdf` `.nc` `.netcdf` `.mat` `.fits` |
| Certificates and keys (15) | `.pem` `.crt` `.cer` `.csr` `.der` `.p12` `.pfx` `.jks` `.pub` `.gpg` `.pgp` `.asc` `.sops` `.age` `.jwt` |
| Machine-learning files (NumPy, ONNX, GGUF, safetensors, pickle, PyTorch) (13) | `.npy` `.npz` `.safetensors` `.gguf` `.onnx` `.tflite` `.mlmodel` `.pkl` `.pickle` `.joblib` `.pth` `.pt` `.ckpt` |
| Animation, build log, game and snapshot files (7) | `.riv` `.binlog` `.ytd` `.nex` `.sna` `.s7dcl` `.udt` |
| Small formats (fonts, profiles, logs, shortcuts, feeds) (17) | `.sst` `.db-wal` `.db-shm` `.pfb` `.afm` `.eot` `.icc` `.bcmap` `.dia` `.ani` `.tiktoken` `.gcode` `.torrent` `.lnk` `.url` `.atom` `.rss` |
| 3D models, point clouds and CAD (20) | `.stl` `.obj` `.ply` `.pcd` `.gltf` `.glb` `.3mf` `.dae` `.fbx` `.usd` `.usda` `.usdz` `.las` `.dxf` `.step` `.stp` `.iges` `.igs` `.dwg` `.blend` |
| Maps and GIS (KML, GPX, Shapefile, MBTiles) (5) | `.kml` `.gpx` `.shp` `.dbf` `.mbtiles` |
| More image formats (TGA, DDS, HDR, EXR, HEIC, camera RAW) (18) | `.tga` `.dds` `.ppm` `.pgm` `.pnm` `.hdr` `.exr` `.heic` `.heif` `.jxl` `.jp2` `.xcf` `.dng` `.raw` `.cr2` `.nef` `.arw` `.svgz` |
| Design files (Sketch, Figma, XD, Illustrator, EPS) (6) | `.sketch` `.fig` `.xd` `.ai` `.eps` `.ps` |
| More audio and video containers (12) | `.mkv` `.avi` `.flv` `.m4v` `.3gp` `.wmv` `.wma` `.mpeg` `.mpg` `.opus` `.midi` `.mid` |
| Medical images and 3D scenes (DICOM, NIfTI, tractography, Gaussian splats, Babylon.js, Blockbench) (8) | `.dcm` `.nii` `.nii.gz` `.tck` `.splat` `.gsplat` `.babylon` `.bbmodel` |
| Diagrams and notebooks (4) | `.drawio` `.dio` `.drawio.xml` `.ipynb` |

A second entry, "FileGrix Text and Code", opens 204 text, code and configuration types by default; the switch button goes to the normal editor.

Which formats can be edited and saved is in the sections above; everything not mentioned there is read-only. The per-type pages are in [documentation/file-types/](documentation/file-types/) and the full list is [documentation/File-Types-Reference.md](documentation/File-Types-Reference.md).

## Settings

| Setting | Default | What it does |
|---|---|---|
| `ultimateViewer.maxFileSizeMB` | 100 | Largest document to load. Media and images are streamed. |
| `ultimateViewer.allowEditing` | true | Turn off for a read-only viewer. |
| `ultimateViewer.confirmLossySave` | true | Ask before overwriting Excel files. |
| `ultimateViewer.editWordDocuments` | false | Allow editing Word documents. |
| `ultimateViewer.openFromChatsAndAgents` | true | Open files from chat panels and agents in the viewer. |
| `ultimateViewer.pageAppearance` | original | `match-theme` recolours PDF and Word pages for dark themes. |
| `ultimateViewer.pdf.defaultZoom` | actual | Starting PDF zoom. |
| `ultimateViewer.pdf.defaultSidebar` | none | Starting PDF sidebar. |
| `ultimateViewer.pdf.scrollMode` | vertical | PDF scroll mode. |
| `ultimateViewer.pdf.spreadMode` | none | PDF spread mode. |
| `ultimateViewer.contentFont` | notoSerif | Font for document text in any script: `notoSerif` (bundled, covers Bengali) or `editor`. |
| `ultimateViewer.autoRefresh` | unlessEdited | What an open viewer does when its file changes on disk: `always`, `unlessEdited` or `off`. |
| `ultimateViewer.extract.maxCharacters` | 400000 | Most characters one headless extraction returns. |
| `ultimateViewer.extract.timeoutSeconds` | 30 | Seconds one extraction may run. |
| `ultimateViewer.extract.includeComments` | true | Include comments and tracked changes in extracted text, marked as such. |
| `ultimateViewer.agentTools.enabled` | true | Let AI agents read documents through editor language model tools. |
| `ultimateViewer.agentTools.mcpAutoRegister` | false | Offer the MCP document reader to the editor's agent. |
| `ultimateViewer.hiddenContent.autoScan` | badge | After a file opens: `badge`, `banner` or `off`. |
| `ultimateViewer.review.enabled` | true | The Changes button and in-memory earlier versions. |
| `ultimateViewer.review.maxBaselineMB` | 50 | Memory for earlier versions of open files. |
| `ultimateViewer.review.autoShowChip` | true | Count chip after a live reload. |
| `ultimateViewer.ai.enabled` | true | The Ask AI toolbar on a selection. |
| `ultimateViewer.ai.defaultTarget` | empty | The AI target used last. |
| `ultimateViewer.ai.confirmBeforeSend` | true | Show what will be sent before the first send of a session. |
| `ultimateViewer.ai.maxChars` | 20000 | Most characters of a selection that are sent. |
| `ultimateViewer.ai.allowAutoRun` | false | Allow routes that start the agent working at once. |
| `ultimateViewer.ai.customTargets` | empty | Your own AI targets (a command and arguments). |
| `ultimateViewer.links.enabled` | true | Act on links to a place in a file. |
| `ultimateViewer.links.copyFormat` | path | What Copy Link to This Place copies: `path`, `uri` or `both`. |

## Commands

**Open With FileGrix** (also in the Explorer menu), **Open as Text**, **Open as Hex**, **Print** (`Ctrl+P` / `Cmd+P` in a viewer), **Refresh** (`Ctrl+Alt+R` / `Cmd+Alt+R`), **Ask AI About Selection** (`Alt+Shift+A`), **Show AI Targets**, **Open File at a Place...**, **Copy Link to This Place** (`Ctrl+Alt+L` / `Cmd+Alt+L`), **Choose File Types**, **Copy MCP Server Configuration**, **Show Agent Tools Status**, **Show Log**.

## Themes and accessibility

Colours come from your editor's theme, light, dark or high contrast, and the viewer follows a theme change at once. If a theme leaves a colour pair too hard to read, the viewer corrects it toward WCAG AA contrast. Controls have names, focus is visible and motion respects "reduce motion". A human review with a screen reader has not been done yet; please report problems in the issue tracker.

## Development and licence

See [CONTRIBUTING.md](CONTRIBUTING.md) and [documentation/Architecture.md](documentation/Architecture.md). Third-party libraries and their licences are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

MIT licence. Copyright 2026 HaorGrix.
