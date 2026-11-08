# Ultimate Viewer: competitor gap analysis

Written 2026-11-08. Scope: Ultimate Viewer 0.3.0 (unreleased) against 27 other VS Code extensions. Every statement about a competitor comes from its inventory file in `documentation/competitors/` and is cited as "file section N". Statements about Ultimate Viewer (UV) come from `Overview.md` and `package.json` in this repo. Nothing was run. No competitor was installed or tested by us: the inventories are static reads of each package and its repository, so anything about runtime behaviour is inferred unless the inventory says it was found in code.

## How to read this document

Plain-English terms used throughout (the same list is kept in [Glossary.md](Glossary.md)):

- **Extension, viewer, custom editor.** An extension adds features to VS Code. A "custom editor" is how an extension takes over a file type so that double-clicking a PDF opens a viewer instead of garbled text. "Default priority" means the extension grabs the file type automatically. "Option priority" means the user has to pick it through "Open With".
- **Webview.** A small web page that an extension draws inside a VS Code tab. All the viewers here are webviews except Rainbow CSV, hexdump and the OOXML package explorer.
- **CSP (Content Security Policy).** A rule attached to a web page that says which scripts, images and network connections the page may use. A strict CSP stops a booby-trapped document from running code or sending data out. "Nonce" means each page load gets a one-time random token, and only scripts carrying that token run. `unsafe-inline` and `unsafe-eval` are the loosening switches: they let scripts written directly into the page, or built from text at run time, execute. A CSP with those switches gives much less protection.
- **Telemetry.** Anonymous usage reports sent to the publisher's servers.
- **Workspace Trust.** A VS Code feature. When you open an untrusted folder, VS Code puts extensions into "Restricted Mode". An extension has to declare that it is safe there, or it is switched off. "Not declared" means VS Code treats the extension as not safe for untrusted folders.
- **pdf.js.** Mozilla's open-source PDF engine, used by almost every viewer here. **CVE-2024-4367** is a publicly known flaw in pdf.js versions older than 4.2.67: a crafted PDF can run JavaScript through font handling. A strict CSP without `unsafe-eval` blocks the usual attack path.
- **WASM (WebAssembly).** Compiled code that runs inside the web page's sandbox. Safer than a native program because it cannot touch the computer outside the page.
- **Native helper.** A real program shipped inside the extension and run on the user's machine. It has full access to the computer. Several competitors do this.
- **Open VSX and Marketplace.** The two extension stores. Open VSX serves Cursor, VSCodium, Windsurf and others. The Visual Studio Marketplace serves Microsoft VS Code. Install counts from the two are not comparable.
- **Incremental update (PDF).** A way to save changes by adding to the end of the original PDF rather than rewriting it, so the original bytes stay intact.
- **Effort.** small = a few days, medium = one to three weeks, large = more than a month or needs a new engine or a licence review. These are rough engineering estimates, not measurements.
- **nv** in a table means not verified: neither the Overview nor an inventory states it.

### Competitor key (used as column headers)

| Alias | Extension (inventory file) | Installs or downloads, as recorded |
|---|---|---|
| UV | Ultimate Viewer | Open VSX 0.2.0: 2,424 downloads (Overview section 5) |
| CWJ | cweijan.vscode-office | Open VSX 2,383,363 (cweijan.vscode-office.md section 1) |
| OMNI | battlecook.omni-viewer | Open VSX 191,147 (battlecook.omni-viewer.md section 1) |
| MA | Muhammad-Ahmad.xlsx-viewer | Open VSX 513,918 (section 1) |
| RCSV | mechatroner.rainbow-csv | Marketplace about 25.0 million (section 1) |
| ECSV | janisdd.vscode-edit-csv | Marketplace about 2.55 million (section 1) |
| GC | GrapeCity.gc-excelviewer | Marketplace about 6.85 million (section 1) |
| DW | ms-toolsai.datawrangler | Marketplace about 2.41 million (section 1) |
| DP | RandomFractalsInc.vscode-data-preview | Marketplace about 797,000 (section 1) |
| MHEX | ms-vscode.hexeditor | Marketplace 7,522,127 (section 1) |
| SHEX | slevesque.vscode-hexdump | Marketplace 438,850 (section 1) |
| MPDF | mathematic.vscode-pdf | Marketplace 2,867,875 (section 1) |
| TPDF | tomoki1207.pdf | Marketplace 14,414,168 (section 1) |
| APDF | analytic-signal.preview-pdf | Marketplace 382,579 (section 1) |
| PLUS | Aafff623.vscode-office-viewer-plus | Marketplace 81 (section 1) |
| MPE | MaxPowerEngine.officeviewer | Marketplace 251 (section 1) |
| PK | PrasertKana.xlsx-docx-sidekick | Marketplace 794 (section 1) |
| SHAH | ShahilKumar.docxreader | Marketplace 426,586 (section 1) |
| SYNC | SyncfusionInc.Document-Viewer-VSCode-Extensions | Marketplace 71,031 (section 1) |
| ZFU | Takeshi-Fuchi.zip-viewer-fuchi | Marketplace about 572 (section 1) |
| CMP | bircni.compress-preview | Marketplace about 1,040 (section 1) |
| OOX | albert-yu.ooxml-viewer-vscode | Marketplace 21 (section 1) |
| OXE | yuenm18.ooxml-viewer | Marketplace 89,482 (section 1) |
| PPT | LoNebula9.powerpoint-viewer | Marketplace 15,504 (section 1) |
| TIF | kleinicke.tiff-visualizer | Marketplace about 3,400 (section 1) |
| PQT | dvirtz.parquet-viewer | Marketplace about 448,000 (section 1) |
| PQV | lucien-martijn.parquet-visualizer | Open VSX about 76,900 (section 1) |
| SQL | qwtel.sqlite-viewer | Marketplace about 3.75 million (section 1) |

---

## 1. Summary: the 10 most important findings

1. **Among these 27, nobody matches the combination we offer, but each of our selling points is matched by someone.** UV is free, sends nothing anywhere, makes no network requests, applies a per-type nonce CSP, declares both Workspace Trust and virtual workspace support, and registers 74 file extensions (Overview sections 1, 9; `package.json`). The nearest broad competitors are CWJ (paid Pro tier, telemetry on by default, no CSP at all) and OMNI (free, 55 viewers, but 27 of its 40 page templates have no CSP and Office files are view-only). Claim the combination, never a single item as unique.
2. **Two competitors have paid tiers and five send telemetry.** CWJ sells a $28 lifetime Pro licence and contacts `api.office-viewer.app` with the licence key in the URL (cweijan.vscode-office.md sections 1, 6.2). SQL gates all SQLite editing and the 200 MB size limit behind a paid PRO tier and ships "sponsored content" (qwtel.sqlite-viewer.md sections 4, 9). Telemetry is on by default in CWJ, SQL, DW, MHEX and PQV (each file section 6). ZFU shows an advertising slot (Takeshi-Fuchi.zip-viewer-fuchi.md section 4). SYNC is proprietary freeware that disclaims any security or privacy warranty (SyncfusionInc.Document-Viewer-VSCode-Extensions.md section 6). "Free, no ads, no tracking" is a real, checkable difference.
3. **Three PDF viewers ship PDF engines with a known flaw, and two of them are among the most installed.** TPDF (14.4 million installs) ships pdf.js 2.10.377 in the published package even though its changelog says 3.1.81 (tomoki1207.pdf.md sections 1, 6, 9). APDF (382,579 installs, no update since 2021) ships 2.5.207 with no CSP and the inventory marks it affected by CVE-2024-4367 (analytic-signal.preview-pdf.md section 6, marked inferred). CWJ ships pdf.js 3.1 with no CSP (cweijan.vscode-office.md sections 6.3, 9), which is older than the 4.2.67 fix (inferred). UV and MPDF both ship 6.5.438.
4. **Strict CSP is not unique to us.** Of the 27: five use a strict nonce policy without `unsafe-eval` (MHEX, MPDF, MPE, PLUS, PK), seven use no CSP at all or none on most pages (CWJ, OMNI, APDF, PPT, SHAH, SYNC, PQT), seven use a loosened policy (MA, ECSV, GC, TPDF, CMP, OOX, TIF), and eight have no readable or applicable policy. Our marketing should say "strict policy plus no network plus tested against hostile files", not "the only secure viewer".
5. **The largest user bases are in CSV, PDF and hex, where our feature set is thin.** Rainbow CSV has about 25 million installs, TPDF 14.4 million, MHEX 7.5 million, GC 6.85 million, SQL 3.75 million (each file section 1). UV's CSV grid has no dialect controls beyond encoding fidelity, its hex view is read-only, and its PDF viewer has no spread or scroll modes or default-view settings.
6. **Archive extraction is the clearest single missing feature.** CWJ, CMP and ZFU all extract single files, selections or whole archives to disk (cweijan.vscode-office.md UI-125, UI-130; bircni.compress-preview.md section 4; Takeshi-Fuchi.zip-viewer-fuchi.md section 4). UV's archive view lists and previews only. CMP's code also refuses unsafe paths before writing (section 6), a pattern we already follow for display.
7. **PDF page tools and PDF markup are weaker than OMNI and CWJ Pro.** OMNI offers delete, reorder, merge, drawn signatures, underline and strikethrough (battlecook.omni-viewer.md U55 to U59, U50, U52). CWJ Pro adds split, rotate, watermark, page numbers and image export (cweijan.vscode-office.md UI-099, UI-100). UV annotates and fills forms and saves by incremental update, but has none of these page-level tools.
8. **Office rendering fidelity and legacy formats are open gaps.** OOX draws charts, conditional formatting and sparklines in Excel and charts and SmartArt in PowerPoint through a Rust/WASM canvas renderer (albert-yu.ooxml-viewer-vscode.md section 4); MPE renders pptx charts and SmartArt (MaxPowerEngine.officeviewer.md section 4.4). OMNI, PK and SYNC open legacy `.doc` and OMNI also `.ppt`. UV registers no `.doc`, `.ppt`, `.xlsm`, `.dotx` or `.html`.
9. **Many popular competitors are stale, and some are very new.** TPDF: no release since 2022-12-23. APDF: 2021-06-17. SHEX: 2020-09-11. MHEX: 2024-11-03. GC: banner "no longer actively maintained". DP: 2023-04-13. Meanwhile CWJ shipped 40 plus releases in four months and OMNI nine in eight weeks (each file section 1). The PDF and hex slots have room for a maintained, safe entrant, but the fast movers can close feature gaps quickly.
10. **Our own documentation is not yet reliable enough to market from.** The Overview states the extension count three different ways (39, 50 and 45) next to the real 74, repeats the "Not built yet" paragraph four times with conflicting contents, says 4 commands when `package.json` has 5, and does not say whether Word view has search, outline or zoom, whether PowerPoint has slide navigation, whether files reload when changed on disk, or whether the CSV grid detects delimiters. Section 7 lists claims to hold back until these are checked.

---

## 2. Feature matrix

All cells describe the competitor as inventoried. "Part" means partly or with a caveat given in the note. UV cells come from the Overview and `package.json`.

### 2.1 PDF

| Feature | UV | CWJ | OMNI | MPDF | TPDF | APDF | PLUS | SYNC |
|---|---|---|---|---|---|---|---|---|
| Engine | pdf.js 6.5.438 | pdf.js 3.1 | pdf.js 4.10.38 | pdf.js 6.5.438 | pdf.js 2.10.377 shipped | pdf.js 2.5.207 | pdf.js 6.2.108 | PDFium WASM |
| View, thumbnails, outline | Yes | Yes | Part (no outline string found) | Yes | Yes | Yes | Part (thumbnails; no text layer) | Part (5 tools only) |
| Text selection and search | Yes | Yes | No (no search string found, inferred) | Yes | Yes | Yes | No (no text layer) | Yes |
| Annotate (highlight, text, draw, image) | Edit | No | Edit (adds underline, strikeout, signature) | Part (toolbar present, no save, edits lost) | No (disabled) | No | No | No |
| Annotations saved into the file | Yes (incremental) | Pro tools write new files | Yes (flattened or hybrid sidecar) | No (inferred) | No | No | No | No |
| Fill AcroForm fields and save | Yes | nv | No (inferred) | Fill on screen, no save | Fill on screen, no save (shipped build) | No (disabled) | nv | No |
| Password PDF | Yes | Yes | Yes | Yes | Yes | Yes | No (inferred) | No (inferred) |
| Page tools (delete, reorder, merge, split) | No | Pro (paid) | Yes (delete, reorder, merge) | No | No | No | No | No |
| Print | Yes (A4 PDF via host) | Button present | No | Blocked | Button, does not work (#202) | Button, likely blocked (inferred) | No | nv |
| Default zoom, sidebar, scroll settings | No | No | No | 2 settings | 5 settings | None | None | None |
| Reload on file change | nv | Yes | nv | Yes | Yes (reported broken #151, #162) | Likely never (inferred) | nv | nv |
| Strict CSP | Yes | No CSP | None (its PDF page template has no CSP tag) | Yes | Loose | None | Nonce, remote images allowed | None |
| Telemetry | None | Yes | None | None | None | None | None | None |

Sources: cweijan.vscode-office.md UI-092 to UI-102 and section 6; battlecook.omni-viewer.md U44 to U63 and section 6.3; mathematic.vscode-pdf.md sections 4 to 6; tomoki1207.pdf.md sections 4 to 6; analytic-signal.preview-pdf.md sections 4 to 6; Aafff623.vscode-office-viewer-plus.md section 4 item 19; SyncfusionInc.Document-Viewer-VSCode-Extensions.md section 4 item 20.

### 2.2 Word and Office text documents

| Feature | UV | CWJ | OMNI | PLUS | MPE | OOX | PK | SHAH | SYNC |
|---|---|---|---|---|---|---|---|---|---|
| Engine | docx-preview 0.4.1 | eigenpal docx editor | docx-preview | docx-preview 0.3.7 | docx-preview 0.4.0 | Rust WASM canvas | mammoth | mammoth | Syncfusion editor |
| .docx view | View | Edit | View | View | View | View | View | View | Edit |
| Headers, footers, footnotes drawn | nv | inferred | nv | Yes | Yes | Yes | No | No | nv |
| Comments and tracked changes shown | nv | Comments sidebar | No | Yes | No | Off by wrapper | No | No | nv |
| Outline panel | nv | nv | No | Yes | No | No | Yes | Yes | No |
| Search | nv | nv | No | Yes | No | Native find widget | Yes | Yes | Native find widget |
| Zoom | nv | nv | Yes | Yes | No | Yes | Text size | Yes (50 to 300) | No |
| Edit | Opt-in, text and basic formatting, other parts byte-identical | Yes, full editor (third-party library) | No | No | No | No | No | No | Yes, minimal |
| Legacy .doc | No | No | Yes (native parser, LibreOffice fallback) | No | No | No | Text only | No | Yes (native helper) |
| .odt | View | No | No | No | No | No | View | View | No |
| .rtf | View | No | No | No | No | No | No | No | Edit |
| Password-protected | Yes (prompt, read-only) | No | No | No | No | Library can, wrapper does not ask | No (inferred) | No (inferred) | No (inferred) |
| Print | Yes | nv | Yes | No | No | No | No | No | No |
| Compare two git revisions | No | No | No | No | No | No | No | Yes | No |

Sources: cweijan.vscode-office.md UI-056 to UI-064; battlecook.omni-viewer.md U31 to U37; Aafff623 section 4 items 8 to 13; MaxPowerEngine.officeviewer.md U10 to U14; albert-yu.ooxml-viewer-vscode.md sections 4 and 6; PrasertKana section 4 items 31 to 33; ShahilKumar.docxreader.md sections 3, 4; Syncfusion section 4.

### 2.3 Spreadsheets and CSV

| Feature | UV | CWJ | OMNI | MA | GC | PK | MPE | OOX | SYNC | ECSV | RCSV |
|---|---|---|---|---|---|---|---|---|---|---|---|
| .xlsx shows cell styling | Yes | Yes | No (values only) | Yes | Yes (basic) | Yes (basic) | No (values only) | Yes (canvas) | Yes | n/a | n/a |
| .xlsx edit | Edit (lossy, asks first) | Edit | No | Edit | Edit | No | No | No | Edit | n/a | n/a |
| Formula bar | Yes | Yes | No | No | No | No | No | cached values only | hidden | No | No |
| Charts and images in sheets | nv | Images | No | Images in cells | No | No | No | Charts, sparklines, images | nv | n/a | n/a |
| .xls | View | Edit (warns) | View | No | No | View | No | No | Edit | n/a | n/a |
| .ods | View | Edit (warns) | No | No | No | No | No | No | No | n/a | n/a |
| .xlsm / .xltx | No | .xlsm | No | No | .xlsm | gallery only | No | Yes | .xltx | n/a | n/a |
| CSV and TSV edit | Edit | Edit | Edit | Edit | Edit | No | No | No | Edit | Edit | text editor |
| Sort and filter | Yes | Yes | Sort, search | Yes | Yes | Yes | No | No | Yes | Sort | No |
| Find and replace | Find only | Find and replace | Search | Find | No | No | No | No | native find | Find, no replace | n/a |
| Delimiter picker or autodetect | nv | Yes | Yes | comma or semicolon | regex settings | n/a | n/a | n/a | No (TSV commas) | Yes | Yes |
| Non-UTF encodings (GBK, Shift_JIS) | No (UTF-8, UTF-16) | UTF-8 or GBK | No | No | No | n/a | n/a | n/a | n/a | Encoding list | not supported (#127) |
| Largest file stated | 1,048,576 rows (tested 1,000,000) | none in source | none (500 MB README) | none | none | none | 50 MB default | none | none | 50 MB hard | VS Code 50 MB |
| Password-protected workbook | Yes | No | No | No | No | No | Error shown | Wrapper does not ask | No | n/a | n/a |
| Version history | No | No | No | 30 snapshots | No | No | No | No | No | No | No |
| Convert CSV, TSV, XLSX | No | Save-as chooser | No | Yes | No (#8 asks) | No | No | No | No | No | No |
| Telemetry | None | Yes | None | None | None | None | None | None | None | None | None |

Sources: cweijan.vscode-office.md UI-001 to UI-055, section 5; battlecook.omni-viewer.md U1 to U30; Muhammad-Ahmad.xlsx-viewer.md sections 3 to 5; GrapeCity.gc-excelviewer.md sections 3 to 5; PrasertKana section 4; janisdd.vscode-edit-csv.md sections 3, 4, 5; mechatroner.rainbow-csv.md sections 3 to 5.

### 2.4 Slides, e-books, mail, notebooks

| Feature | UV | CWJ | OMNI | PLUS | MPE | OOX | PPT | ZFU |
|---|---|---|---|---|---|---|---|---|
| .pptx view | View | View | View (approximated charts) | View | View, charts and SmartArt | View, charts and SmartArt | View as LibreOffice images | Text only, inside archive |
| Slide thumbnails | nv | Yes | No | No | No | No | No | No |
| Slide navigation, zoom, jump | nv | Keys, zoom | Zoom, jump | No | No | Zoom | Zoom, status | No |
| Legacy .ppt | No | No | Yes | No | No | No | No | No |
| EMF and WMF pictures | nv | nv | nv | Yes | nv | Yes | via LibreOffice | No |
| .odp | View | No | No | No | No | No | No | No |
| EPUB | View | Search, themes, fonts | TOC, scaling, DRM detect | No | No | No | No | No |
| .eml email | View | No | No | No | No | No | No | No |
| Jupyter notebook | View, outputs, KaTeX | No | View | No | No | No | No | No |
| Needs software installed outside the extension | No | Java for .class, Chromium for PDF export | 7z, ffmpeg, LibreOffice optional | No | No | No | LibreOffice and Poppler | No |

Sources: cweijan UI-103 to UI-111, section 6.3; battlecook U38 to U43, U75, U76; Aafff623 items 21; MaxPowerEngine U27 to U32; albert-yu section 4; LoNebula9.powerpoint-viewer.md sections 4, 6; Takeshi-Fuchi section 3.

### 2.5 Markdown and diagrams

| Feature | UV | CWJ | OMNI | MA | PLUS | SYNC |
|---|---|---|---|---|---|---|
| Rendered preview | Yes | Yes (editor) | Yes (option) | Yes (option) | Yes (option) | Yes (editor) |
| Edit | Yes, source mode | WYSIWYG and source | No | Split, WYSIWYG | No | Rich-text editor |
| Math (KaTeX) | Yes | Yes | Yes (README line for KaTeX) | Yes | nv | No |
| Mermaid | Yes | Yes | Yes (own .mmd viewer) | Yes | Yes (own .mmd viewer) | No |
| Graphviz DOT | Yes | No | No | No | No | No |
| PlantUML | Notice only | Yes, but sends source to plantuml.com over http | Yes, own serverless renderer | No | No | No |
| Slides from Markdown | Yes | No | No | No | Marp | No |
| Export HTML, PDF, Word | Yes (PDF is page images) | Yes (PDF needs Chromium) | No | PDF | No | No |
| Contents outline | Yes | Yes | No | Yes | No | No |
| Paste image into workspace | nv | Yes | No | No | No | Image URLs only |
| AI polish | No | Yes (user key or Copilot) | No | No | No | No |
| Read aloud | No | Yes (Edge online voices) | No | No | No | No |

Sources: cweijan UI-065 to UI-091; battlecook section 3 Markdown, Mermaid, PlantUML rows; Muhammad-Ahmad U62 to U75; Aafff623 section 3; Syncfusion section 4 item 21.

### 2.6 Data and databases

| Feature | UV | OMNI | CWJ | DW | DP | PQT | PQV | SQL |
|---|---|---|---|---|---|---|---|---|
| SQLite viewer | Read-only | Header and row preview (.db3) | No (icons only) | No | No | No | No | View free, edit paid |
| SQLite size limit | 200 MB | n/a | n/a | n/a | n/a | n/a | n/a | 200 MB free, none paid |
| SQL query box | One read statement | No | No | No | No | No | Full DuckDB SQL | No ("No query runner") |
| Parquet | View, schema, windowed | View, 10,000 rows from 50 MB | View and edit | View | View (old reader) | Text only, 50 MB cap | View, SQL | n/a |
| Arrow, Feather | View | View | No | No | Yes | No | No | n/a |
| Avro | View | Header only | No | No | Yes | No | Yes | n/a |
| JSONL, NDJSON | No | View and edit | No | Yes | Yes | No | No | n/a |
| Column statistics and charts | No | No | No | Yes | Pivot and charts | No | No | n/a |
| Export query or table | CSV | JSON (Arrow) | No | Export data, code | Many formats | No | CSV, Excel, JSON, ndJSON, Parquet | Paid |
| Hostile-file defences documented | Yes (read-only, worker, time and row caps) | Some | Not stated | Kernel-based | Old libraries | Native reader, inferred risk | No write protection found, inferred | WASM sandbox |

Sources: Overview section 3 Databases and Columnar data; battlecook section 3; cweijan section 3; ms-toolsai.datawrangler.md sections 3, 4, 6; RandomFractalsInc section 3; dvirtz.parquet-viewer.md sections 3, 6; lucien-martijn.parquet-visualizer.md sections 4, 6; qwtel.sqlite-viewer.md sections 3 to 6.

### 2.7 Hex, images, fonts, archives, media

| Feature | UV | MHEX | SHEX | OMNI | CWJ | TIF | CMP | ZFU |
|---|---|---|---|---|---|---|---|---|
| Hex view | Read-only, to 200 MB | Edit, insert, delete, to multi-GB local | Overwrite edit, 5 MB display | No | No | n/a | n/a | n/a |
| Hex diff of two files | No | Yes (experimental) | No (#44 asks) | No | No | n/a | n/a | n/a |
| Data inspector types | int8 to int64, floats, UTF-8, date, bits | 26 incl. float16, LEB128, GUID, CJK | 8 numeric plus string | n/a | n/a | n/a | n/a | n/a |
| Hex search | Hex and text, UTF-16 | Wildcards, regex, replace | String and hex | n/a | n/a | n/a | n/a | n/a |
| Copy as formats | Hex, text, C array | 9 formats | 9 formats incl. Intel HEX | n/a | n/a | n/a | n/a | n/a |
| Common images | Yes | No | No | Yes plus edit and filters | HEIC, TIFF | Yes | No | Inside archives |
| TIFF | Yes (not BigTIFF) | n/a | n/a | No | Yes | Yes incl. BigTIFF, Zstd | No | Yes (preview) |
| PSD | Composite and layer list | n/a | n/a | Layer tree and single-layer view | Layers panel | Composed layers | n/a | n/a |
| HEIC and HEIF | No | n/a | n/a | No | Yes | No | n/a | n/a |
| Fonts | Specimen, axes, glyphs | n/a | n/a | Yes | Glyph grid | n/a | n/a | n/a |
| Archive tree and preview | Yes (many formats) | n/a | n/a | Yes | Yes | n/a | Yes | Yes |
| Archive extraction | No | n/a | n/a | No | Yes | n/a | Yes | Yes |
| Password: zip | Yes | n/a | n/a | n/a | Yes | n/a | No | Yes |
| Password: 7z, RAR | No | n/a | n/a | No | Yes | n/a | No | 7z only |
| Audio and video | mp3, wav, mp4, mov, webm | n/a | n/a | 13 audio and 9 video extensions, waveform | No | n/a | n/a | n/a |
| Drawio, email | Yes (both) | n/a | n/a | No | No | n/a | n/a | n/a |

Sources: Overview section 3; ms-vscode.hexeditor.md sections 4 to 5; slevesque.vscode-hexdump.md sections 4 to 5; battlecook section 3; cweijan sections 3, 4.7, 4.12; kleinicke.tiff-visualizer.md section 3; bircni.compress-preview.md section 4; Takeshi-Fuchi section 3.

### 2.8 Trust, policy and licence (all 27)

CSP wording: "nonce" = strict, "loose" = allows `unsafe-inline` scripts or `unsafe-eval`, "none" = no policy, "n/a" = no webview, "unread" = the inventory could not read it.

| Ext | Telemetry | Unprompted network calls | CSP | Workspace Trust declared | Web build | Price and licence | Latest release recorded |
|---|---|---|---|---|---|---|---|
| UV | None | None | nonce per type, `unsafe-eval` only for spreadsheets | Yes (also virtual) | Yes (verified in headless test) | Free, MIT now, licence undecided | 0.3.0 unreleased |
| CWJ | Yes, default on | Telemetry, licence API, PlantUML over http | none | No | Partial | Free core, Pro $28 | 4.2.3, 2026-10-26 |
| OMNI | None | None (Share is user-triggered) | none on 27 of 40 pages | No | No | Free, MIT | 0.48.0, 2026-10-31 |
| MA | None | KaTeX stylesheet from a CDN on each Markdown open | loose | No | No | Free, MIT | 2.0.8, 2026-11-07 |
| RCSV | None | None | unread | No | Yes | Free, MIT | 3.24.1, 2026-01-17 |
| ECSV | None | None | loose | No | No | Free, MIT | 0.11.9 (store 2026-04-03) |
| GC | None | None | loose | Yes (also virtual) | Yes | MIT text plus commercial Wijmo | 4.2.67, 2026-11-04 |
| DW | Yes, Microsoft plus experiment service | pypi.org, GitHub raw | unread | Effectively required | Yes (Pyodide) | Proprietary, closed source | 1.24.2, 2026-06-10 |
| DP | None | User-typed remote URLs | unread | No | No | Free, Apache-2.0 | 2.3.0, 2023-04-13 |
| MHEX | Yes (file size on open) | None | nonce | Yes (also virtual) | Yes | Free, MIT | 1.11.1, 2024-11-03 |
| SHEX | None | None | n/a | No | No | Free, MIT | 1.8.1, 2020-09-11 |
| MPDF | None | None | nonce | No | No | Free, Apache-2.0 | 0.2.7, 2026-11-07 |
| TPDF | None | None | loose | Yes | No | Free, MIT (repo) | 1.2.2, 2022-12-23 |
| APDF | None | None | none | No | No | No licence stated | 1.0.0, 2021-06-17 |
| PLUS | None | Remote https images if a document references them | nonce | No | No | Free, MIT | 1.2.0, 2026-09-21 |
| MPE | None | None | nonce | No | No | Free, MIT (repo link dead) | 0.0.1, 2026-08-13 |
| PK | None | None | nonce | Yes (also virtual) | No | Free, MIT | 1.1.7, 2026-10-01 |
| SHAH | None | None (runs git) | none | No | No | Free, MIT (README) | 1.4.3, 2026-08-16 |
| SYNC | None found | None found in host code | none | Yes (also virtual) | Manifest says yes, native helper would fail | Proprietary freeware | 4.0.5, 2026-07-13 |
| ZFU | None | None | unclear | No | No | Licence statements conflict; shows ads | 2.2.0, 2026-10-28 |
| OOX | None | Google Fonts URLs in library, likely blocked | loose (`unsafe-eval`) | Yes | No | Free, MIT | 0.1.0, 2026-09-14 |
| OXE | None | None | n/a | No | No | Free, MIT | 2.1.0, 2026-04-02 |
| PPT | None | None | none | No | No | Free, MIT | 1.4.2, 2026-09-07 |
| TIF | None | Image from URL (user-triggered) | loose, `connect-src` any https or http | Yes (also virtual) | Yes | Free, MIT | 1.11.4, 2026-11-01 |
| CMP | None | None | loose | No | No | Free, MIT | 0.7.1, 2026-10-18 |
| PQT | None | None | commented out | Limited | No | Free, MIT | 3.1.1, 2026-08-29 |
| PQV | Yes, many events | AWS SDK for S3 | unread | No | No | Free, MIT | 0.31.1, 2026-01-17 |
| SQL | Yes (install, open) | Licence server and upgrade page | unread | No | Yes | Paid PRO tier, proprietary licence file | 26.9.1, 2026-09-24 |

Sources: each file's sections 1 and 6, plus section 9 where noted in section 5 below.

### 2.9 Cross-cutting features

| Feature | UV | Competitors with it |
|---|---|---|
| Interface languages | English, Bengali (Bengali not reviewed by a native speaker) | SYNC 32 plus English; DW 15; MHEX 15; CWJ 10 (viewer and manifest); SQL 6 plus English; OMNI font viewer 9; MA English and Simplified Chinese; others English only |
| Right-to-left interface toggle | No | MA (toggle, issue #20); CWJ asks (#486) |
| Viewer theme override separate from editor theme | PDF and Word pages only | MA (cycle), PK (colour-blind-safe palettes), CWJ (several), SHAH, GC |
| Settings count | 6 | ECSV 61, MA 36, CWJ 22, DW 16, TIF 16, SHEX 12 |
| Commands in Command Palette | 5 | PK 21, OMNI 57, CWJ 10, TIF 35 |
| Status bar items | None stated | MHEX 3, SHEX 1, RCSV several, TIF several, SYNC 1, SHAH 1 |
| Walkthrough or first-run guide | No | DW (walkthrough); SHAH (welcome pop-up) |
| Open from chat and agent panels | Yes | Not found in any inventory (CWJ sends a selection to Codex, Claude Code or Copilot, which is a different feature) |
| Content sniffing, extension ignored | Yes | OMNI (signature routing with a warning) |
| Open any file in a fallback viewer | Yes | OMNI partly (signature routing); MHEX opens any file in hex; SQL opens any file as SQLite |
| Print from the viewer | Yes (all main types) | OMNI Word only; others blocked or non-working |

---

## 3. Features competitors have that Ultimate Viewer lacks

Rows marked "nv" for UV mean the Overview does not say whether UV has the feature, so the first job is to check. Demand evidence uses only numbers in the inventories: install counts, issue numbers, issue comment counts. Issue numbers belong to the competitor's own tracker.

Recommendation key: build now = fits the offline, safe positioning and is cheap or high demand. Build later = worthwhile after the "now" list. Do not build = conflicts with our safety posture, is outside our scope, or the engineering cost exceeds the value.

### 3.1 PDF

| Feature | Who has it | Demand evidence | Effort | Recommendation and reason |
|---|---|---|---|---|
| Delete, reorder, rotate, extract pages and save | CWJ Pro (UI-100), OMNI (U55, U56) | OMNI 191k downloads; CWJ 2.38M | medium | Build later. Our PDF save already appends an incremental update, so page operations need a new tool (pdf-lib is what CWJ and OMNI use; it is not in our vendored set) and a licence review. |
| Merge PDFs | CWJ Pro (UI-100), OMNI (U57) | same | medium | Build later. Same engine need as above; merge is the most requested page operation in these products. |
| Split by range or each page | CWJ Pro (UI-100) | CWJ Pro is paid, so users pay for it | medium | Build later, together with extract, because both need the same page-copy code. |
| Watermark and page numbers | CWJ Pro (UI-100) | paid feature only | small after engine exists | Do not build. Low value, and it invites the "editor" scope creep we avoid. |
| Export pages as PNG or JPG | CWJ Pro (UI-099) | paid feature only | small | Build later. pdf.js already renders to canvas, so the cost is mostly a save dialog. |
| Drawn signature pad | OMNI (U50); MPDF has it hidden (F13 gated) | none stated | medium | Build later, and label it "drawn signature, not a digital signature" to avoid a legal-looking claim. |
| Underline and strikethrough markup | OMNI (U52) | none stated | small | Build now. Same incremental-update path as our highlight tool. |
| Annotation list panel with change colour, delete, copy text | OMNI (U53, U54) | none stated | medium | Build later. Useful for review work, not urgent. |
| Spread modes (odd, even, none) and scroll modes (horizontal, wrapped, page) | TPDF (F23 to F29), MPDF (F27 to F33), CWJ (UI-095), APDF | TPDF 14.4M installs; TPDF settings #177 (spread default ignored) | medium | Build later. pdf.js supports both, so the work is wiring and testing, not new code. nv how much of the pdf.js viewer UI we expose. |
| Presentation (full-screen) mode | all five pdf.js viewers (CWJ UI-092, MPDF F19, TPDF F16, APDF F9) | none stated | small | Build later. Cheap if our viewer wraps the pdf.js application; we already have a slide mode for Markdown. |
| Hand tool and text-select tool toggles | CWJ UI-095, MPDF F25, F26, TPDF F21, F22 | none stated | small | Build now. Low cost, expected by PDF users. |
| Document properties dialog (title, author, producer, page size) | CWJ UI-096, MPDF F57, TPDF F45 | none stated | small | Build now. Metadata is also a trust signal for suspicious files. |
| Attachments and Layers sidebar tabs | CWJ UI-093, MPDF F40, F41, TPDF F33, F34 | none stated | small | Build later. Attachments listing is cheap; saving an attachment needs the same care as archive extraction. |
| Default zoom, sidebar, scroll and spread settings (per folder) | MPDF (2 settings, resource scope), TPDF (5 settings) | TPDF issues #79, #187, #177, #75, #84 are all about these settings not working | small | Build now. Users clearly want them, and VS Code settings with resource scope are simple to add. |
| Deep links `file.pdf#page=3` and links to other local PDFs | MPDF F85, F86; TPDF 0.1.6 | TPDF issues #217, #166, #129 | medium | Build later. Restrict to the PDF's own folder as MPDF does (security fix #55 there). |
| Reload on file change keeping page and zoom | MPDF F84, TPDF F67, CWJ | TPDF issues #162 (9 comments), #151, #135 | small | Build now if nv turns out "no". Live reload is a top complaint where it fails. |
| Match diacritics find option | MPDF F53, TPDF F41 | none stated | small | Build later. |
| Signature verification | MPDF F36 (gated off) | none | large | Do not build. Verifying signatures properly needs certificate handling outside our scope. |
| Run PDF JavaScript and XFA forms | MPDF F72, F73 (QuickJS sandbox), TPDF F62 | none | large | Do not build. Our current choice (no eval, no XFA) is a security feature. |
| AI alt text, comments (hidden in pdf.js build) | MPDF F14, F61 (gated off) | none | n/a | Do not build. |
| Side-by-side PDF diff | none have it; TPDF issue #70 asks | TPDF #70 | large | Do not build now. |

### 3.2 Word, PowerPoint and Office text

| Feature | Who has it | Demand evidence | Effort | Recommendation and reason |
|---|---|---|---|---|
| Word outline, in-document search, zoom, page thumbnails | PLUS (items 10, 11, 13), PK (items 31), SHAH (items 4, 6) | SHAH 426,586 installs; the SHAH inventory calls its outline, search and zoom "user expectations for a Word viewer" (section 9) | small to medium | Build now, after checking what UV already has (nv). These are table stakes for the Word viewer. |
| Show comments and tracked changes in view | PLUS (item 12), CWJ (comments sidebar UI-057) | none stated | small | Build now. docx-preview has options for both (MPE leaves them off, MaxPowerEngine.officeviewer.md U14). We already treat them as protected content in edit mode. |
| Legacy `.doc` view | OMNI (native parser then LibreOffice), SYNC (native helper), PK (text only) | OMNI 191k; PK documents the text-only limit | large | Build later as a pure code reader in a worker. Do not copy OMNI's LibreOffice fallback or SYNC's native helper: both run outside the page sandbox. |
| Legacy `.ppt` view | OMNI (U42) | none stated | large | Build later, same reasoning as `.doc`. |
| Word templates and macro types: `.dotx`, `.dotm`, `.docm` | PK, OOX, CWJ (`.dotx`), SYNC | none stated | small | Build now. They are zip files with the same structure; registration is the work. Open macro files as data only. |
| `.xlsm`, `.xltx`, `.xltm` | CWJ, GC, OOX, SYNC (`.xltx`) | GC 6.85M installs list `.xlsm` | small | Build now, data only, never run macros. |
| `.pptm`, `.ppsx`, `.potx` | CWJ (`.pptm`), OOX | none stated | small | Build now. |
| Full WYSIWYG Word editing (lists, headers, tables, page setup) | CWJ (UI-056, UI-059), SYNC | CWJ 2.38M | large | Do not build the full editor. Our byte-preserving design is the value. Extend it step by step: lists and highlight need numbering and style edits that we deliberately disabled (Overview section 3, Word editing). |
| Word comments editing | CWJ (comment dialogs, inferred) | none | large | Do not build. |
| Compare two git revisions of a Word file with paragraph highlighting and synced scroll | SHAH (1.4.0; issues #9, #10, #11) | three user requests drove it | large | Build later. Valuable for contracts and reports. Use VS Code's built-in git extension API, not a `git` command line call as SHAH does (Syncfusion and SHAH both shell out; see section 5). |
| Charts and SmartArt in PowerPoint | MPE (ECharts, SmartArt), OOX | none stated | large | Build later. This is the biggest visual fidelity gap in slides. Weigh bundle size (ECharts) and the fact that OOX's renderer is described as written by AI agents (albert-yu.ooxml-viewer-vscode.md section 8). |
| Slide thumbnails sidebar | CWJ (UI-103) | none stated | small | Build now (nv). |
| Slide jump, keyboard navigation, zoom | CWJ (UI-105), OMNI (U40, U41), PPT | none stated | small | Build now (nv). |
| EMF and WMF pictures in slides | PLUS (item 21), OOX | none stated | medium | Build later. |
| Speaker notes | none | n/a | n/a | Do not build now. |
| Marp slide files (`.marp.md`) | PLUS (item 22) | PLUS has 81 installs | small | Do not build. We already have slide mode for Markdown. |
| Open in desktop Word, Excel, PowerPoint button | PK (item 36) | PK 794 installs | small | Build later with `vscode.env.openExternal`, not PK's `cmd /c start` string. Our fallback page already has an "open externally" button. |
| Folder gallery with thumbnails for Excel and Word files | PK (items 34, 35) | PK 794 installs | medium | Do not build now. Pleasant, but low demand. |

### 3.3 Spreadsheets and CSV

| Feature | Who has it | Demand evidence | Effort | Recommendation and reason |
|---|---|---|---|---|
| Delimiter picker and autodetect list (comma, semicolon, tab, pipe, custom) | ECSV (read and write options), RCSV (autodetect), GC (regex), MA, DP | RCSV #154 (8 comments), GC #3, #25; ECSV #244 | small | Build now (nv whether we detect). Very common source of "my CSV shows in one column" bugs. |
| Header row toggle, skip lines, comment prefix | ECSV, RCSV, GC, MA | RCSV #104, #225; ECSV settings | small | Build now. |
| Legacy encodings (GBK, Shift_JIS) | CWJ (UTF-8 or GBK), PLUS (Shift_JIS banner), ECSV (encoding list) | RCSV #127 (9 comments); GC #24 in Chinese; MA about 9 of 27 issue titles in Chinese | small | Build now. The browser's text decoder already supports them; this is the cheapest broad-market win for East Asian users. |
| CSV lint (field count, quoting) as a warning banner | RCSV (CSVLint) | RCSV 25M installs | small | Build later. Show warnings, never rewrite the file. |
| Copy as Markdown table, copy for Excel | RCSV (UI list) | RCSV 25M | small | Build now. Cheap, expected, and we already have copy. |
| Quote and line-ending control on save (quote all, EOL, final newline, preview of exact output) | ECSV (write options, preview tab) | ECSV #163, #124, #117 (quoting fidelity complaints) | medium | Build later. We already preserve encoding and line endings (Overview section 1); explicit controls are an extra. |
| Column header menu with value checklist filter | PK (item 23), GC, MA | none stated | medium | Build later. |
| Freeze first N rows and columns (not just header row) | PK, CWJ, ECSV | none stated | small | Build later. |
| Drag column and row reorder, hide and unhide | ECSV, SQL | ECSV #73 (undo bug after move) | medium | Do not build. Reordering columns in the grid but not in the file confuses users. |
| Drag-fill series (numbers, months, dates) | ECSV (dragToAutoFill) | none stated | medium | Build later. |
| Transpose, trim whitespace tools | ECSV (Tools menu) | none stated | small | Build later. |
| Excel-like column letters, line numbers from source | ECSV, GC (`lineNumbers`) | none stated | small | Build later. |
| Add, rename, duplicate, delete sheets | CWJ (UI-037) | GC #9 asks | medium | Build later, after the xlsx save-fidelity work below. |
| Find and replace across sheets | CWJ (UI-042) | ECSV #81, MA none | medium | Build later. |
| Number format dropdown, text colour, fills, borders, merge, format painter | CWJ (UI-008 to UI-021), MA (U23 to U33) | CWJ 2.38M, MA 514k | large | Build later. Our xlsx save is lossy and asks first (Overview section 3). A formatting toolbar makes the loss more visible. Fix the save path first. |
| Data validation controls (dropdown, checkbox, rating, date) | MA (U53), CWJ (UI-033) | none stated | medium | Build later. |
| Sheet protection honoured | CWJ (UI-040) | none stated | small | Build later. |
| Auto-fit columns | CWJ (UI-030), PK, ECSV | none stated | small | Build now (nv). |
| Ctrl plus wheel zoom for the grid | CWJ (UI-041), OOX | none stated | small | Build later (nv). |
| Insert and delete rows and columns, paste values only, paste format only | CWJ (UI-036), MA (U51), ECSV | none stated | medium | Build later (nv; Overview names Delete, copy, paste and format as selection commands). |
| Convert between CSV, TSV and XLSX | MA (U17, U61), CWJ (UI-044) | GC #8 asks for exactly this | small | Build now. We already parse and write all three. |
| Save `.xls` and `.ods` in place | CWJ (UI-045), SYNC | none stated | medium | Build later with the same "formatting cannot be preserved" prompt CWJ shows. |
| Version history with preview and restore | MA (U16, U58) | none stated | medium | Do not build. VS Code's Local History covers text files; check whether it covers ours before building a private store. MA keeps up to 35 million characters of file content in global storage (MA section 6.4), which is a privacy cost. |
| Data profile: type, completeness, uniqueness, histogram per column | PK (items 11, 12), DW (summary panel) | DW 2.41M installs; DW #473, #23 ask for column metadata | medium | Build later for CSV, XLSX and Parquet. High value for data users, computable in a worker. |
| Record view (one row as fields), tail 10 rows, column colours, focus cell, thousands separators | PK (items 6, 7, 9, 12) | PK 794 installs | small each | Build later for record view and thousands separators; do not build column colours or focus cell. |
| Export active sheet to JSON array, Markdown, PSV | PK (item 10) | none stated | small | Build later. |
| SQL-like query over a CSV (RBQL) | RCSV | RCSV 25M | large | Do not build. RBQL runs user-written JavaScript or a Python process (mechatroner.rainbow-csv.md section 6). A DuckDB-WASM option (section 3.7) is the safer route. |
| Open CSV at the cursor row of the text editor, selection sync with text cursors | ECSV (settings, "Selection to file cursors") | none stated | medium | Do not build. |
| Spreadsheet-style "Edit in VS Code" button back to the text editor | CWJ (UI-005), MA (U4) | none stated | small | Build now. We have "Open as Text"; surface it in the grid toolbar. |
| Pivot tables read and write | CWJ (UI-039) | none | large | Do not build. |
| Excel charts and images drawn | OOX (charts, sparklines, images), CWJ (images) | none stated | large | Build later with the PowerPoint chart work, if it shares a renderer. |
| Conditional formatting drawn | OOX | none stated | medium | Build later. |

### 3.4 Markdown, text formats and diagrams

| Feature | Who has it | Demand evidence | Effort | Recommendation and reason |
|---|---|---|---|---|
| WYSIWYG Markdown editing | CWJ (Vditor fork), MA (turndown round trip), SYNC | CWJ 2.38M; MA issues #23, #27 and CWJ #596, #646 are all round-trip corruption bugs | large | Do not build. Every competitor that does it silently rewrites files (CWJ #596). Our edit mode keeps encoding and line endings. |
| Paste image from clipboard into a configurable workspace path | CWJ (UI-083) | CWJ #394, #309, #262, #256, #246, #308 | medium | Build later. Needs a host file write with path rules; keep it opt-in. |
| Obsidian callouts, wiki links, footnotes, abbreviations, sub and superscript, mark, emoji | CWJ (UI-082), MA (markdown-it plugins) | none stated | small each | Build later (nv which we have). |
| Interactive task-list checkboxes | MA (2.0.5) | none stated | small | Build later. |
| Line numbers in code blocks | MA (`md.showLineNumbers`) | CWJ #643 asks | small | Build now. |
| Text size buttons for Markdown | MA (U67) | MA #26 asks | small | Build later (nv). |
| Split edit with synced scroll, preview left or right | MA (U62) | none stated | medium | Build later (nv; Overview names an edit mode). |
| Formatting toolbar and shortcuts in edit mode | MA (U64 to U66), CWJ (UI-066, UI-086) | none stated | medium | Build later (nv). |
| Real text PDF export of Markdown | CWJ (needs Chromium, fails #648, #603, #503) | CWJ #648, #603, #497, #341, #260 | large | Build later. Our PDF export draws pictures, so text is not selectable (Overview Markdown export). A text PDF would be a real quality gain, but needs a text-drawing PDF writer we do not have. |
| PlantUML rendering | OMNI (own serverless renderer), CWJ (sends source over http) | none stated | medium to large | Build later with a local renderer only. Never use a remote server. |
| Standalone `.mmd` and `.mermaid` files | OMNI, PLUS | none stated | small | Build now. We already render Mermaid. |
| LaTeX `.tex` viewer | OMNI | none stated | medium | Do not build now. |
| Markmap mind map | CWJ (UI-077) | none stated | medium | Do not build. |
| Text-to-speech | CWJ (free since 4.2.3, Edge online voices) | none stated | medium | Build later only with the browser's local speech engine. CWJ's version sends text to a Microsoft endpoint (cweijan.vscode-office.md section 6.2). Overview already lists read-aloud as not built. |
| AI polish, send selection to AI agents | CWJ (UI-073 to UI-075) | CWJ #451, #298 | medium | Do not build. API keys and document text leave the machine; conflicts with our offline claim. |
| SVG code editor with preview, export PNG | CWJ (UI-116, UI-118) | none stated | medium | Do not build. We render SVG safely; editing SVG is a text-editor job. |
| HTML file preview in a sandbox | OMNI (sandboxed iframe, Source tab), PLUS (static, scripts blocked), CWJ (scripts on) | none stated | medium | Build later with scripts disabled and our CSP, like PLUS and OMNI. Never copy CWJ's scripts-enabled version (cweijan.vscode-office.md section 6.3). |
| XML tree viewer (XXE-safe) | OMNI (16 extensions) | none stated | medium | Do not build. VS Code's text editor handles XML well. |
| JSON, YAML, TOML tree viewers, HAR viewer | OMNI | none stated | medium | Do not build. Same reason; HAR also invites sharing. |
| JSONL line editing | OMNI (U72) | DW lists `.jsonl` | medium | Do not build editing. A read-only JSONL table is under section 3.7. |
| `.http` REST client | CWJ (UI-134 to UI-137) | none stated | large | Do not build. Makes network requests by design. |
| Git history graph and quick sync | CWJ (UI-138 to UI-148) | none stated | large | Do not build. Out of scope and executes `git`. |
| Java `.class` decompiler | CWJ (UI-124 area) | none stated | n/a | Do not build. Runs `java` on untrusted files. |
| XMind mind maps | CWJ (UI-123) | none stated | medium | Do not build. |

### 3.5 Images, fonts, audio, video

| Feature | Who has it | Demand evidence | Effort | Recommendation and reason |
|---|---|---|---|---|
| HEIC and HEIF | CWJ (heic2any) | none stated | medium | Decide first. Overview section 3 says the only decoder is LGPL and the owner decision is pending. CWJ's licence status for heic2any was not determinable (cweijan.vscode-office.md section 7). |
| Per-layer PSD rendering and single-layer view | OMNI (U70), CWJ (UI-121), TIF (composed layers) | none stated | medium | Build later. ag-psd (already vendored) can draw layers; the work is blend modes and testing. |
| Folder gallery: next and previous image, wheel to switch | CWJ (UI-112, UI-113) | none stated | small | Build later. |
| Rotate, flip, grid overlay, filters, annotations, save edited copy | OMNI (U64 to U67) | none stated | medium | Rotate and flip: build later. Filters and annotation: do not build. |
| `.cur`, `.apng` | CWJ | none | small | Build now (nv), registration only. |
| BigTIFF, Zstd, LZMA, LERC, JPEG 2000 in TIFF, GeoTIFF coordinates | TIF | TIF 3,400 installs | large | Do not build now. Our TIFF reader reports "clear message" for these (Overview). Revisit if users ask. |
| Histogram, pixel value readout, measurement tools, channel compositing | TIF (docs) | TIF 3,400 installs | large | Do not build. Scientific niche. |
| EXR, HDR, PFM, TGA, PNM, JPEG XL, FITS, DICOM, NetCDF | TIF | TIF 3,400 installs | large | Do not build. Covered only by a scientific audience. |
| Open image from URL | TIF | none | small | Do not build. Network. |
| Audio extensions `.ogg`, `.flac`, `.m4a`, `.aac`, `.aiff`, `.amr` | OMNI | OMNI 191k downloads | small | Build now. Registration only; playback depends on the editor's browser engine, as the Overview already says for video. |
| Video extensions `.mkv`, `.avi`, `.wmv`, `.flv`, `.mts` | OMNI (some via ffmpeg) | OMNI issue #10 (video seek) | n/a | Do not build. OMNI shells out to ffmpeg; the browser engine will not play most of these. |
| Audio waveform and spectrogram, loop region, save region | OMNI (U69) | none stated | medium | Build later. |
| Font features we lack | none; UV already exceeds CWJ and OMNI | n/a | n/a | No gap. |

### 3.6 Archives

| Feature | Who has it | Demand evidence | Effort | Recommendation and reason |
|---|---|---|---|---|
| Extract one file, a selection, a folder or everything, with a save dialog | CWJ (UI-125, UI-130), CMP, ZFU | three of the five archive viewers do it | medium | Build now. Highest-value archive gap. Reuse our unsafe-path detection and refuse names with `..` or absolute paths (the CMP code throws "Unsafe archive entry path", bircni.compress-preview.md section 6). CWJ fixed a Zip Slip bug in 4.1.5 (cweijan.vscode-office.md section 1.1), which shows the risk. |
| Merge or replace on extract-all conflicts | CMP (0.7.0) | none stated | small | Build with extraction. |
| Search box, expand all, collapse all, copy path | CMP | none stated | small | Build now. |
| Resizable columns, keyboard navigation, multi-select checkboxes | CMP, ZFU | none stated | small | Build later. |
| Open any entry in its matching viewer (PDF, Word, Excel, PowerPoint, Markdown) | ZFU (limits: Excel 500 rows, PDF 100 pages) | ZFU 572 installs | medium | Build later. We preview text and images and can open nested archives; routing a PDF or Word entry through our own viewers is a natural next step. |
| Passwords for 7z and RAR | CWJ (UI-127), ZFU (7z) | none stated | large | Build later. Our vendored libarchive 3.7.2 cannot decrypt them (Overview section 3, Password-protected files). CWJ uses `7z-wasm` and `unrar.wasm`; licence terms were not recorded. |
| Add and delete files inside a zip | CWJ (UI-125, UI-126) | none | large | Do not build. A viewer that rewrites archives takes on corruption risk. |
| Extra zip-based extensions: `.ear`, `.aar`, `.crx`, `.cbz`, `.kmz`, `.ipa`, `.appx`, `.msix` | CMP (42 patterns), CWJ (`.crx`) | none stated | small | Build now, registration only. |
| `.dmg` | OMNI (uses system 7z) | none | n/a | Do not build. |
| Single-file `.xz`, `.bz2`, `.lzma` | CMP | none stated | medium | Build later. The Overview says our libarchive build has no raw single-file reader; use a separate decompressor. |
| `.tar.Z`, `.tar.lz`, `.tar.lzma` | ZFU | none | medium | Do not build. Rare. |
| JAR info (Java version, Main-Class) | CWJ (UI-128) | none | small | Build later. |
| Filename encoding switch for zip | CWJ (UI-129) | none | small | Build later. Pairs with the GBK and Shift_JIS work. |
| Partial list after a time limit with Retry | CMP | none | small | Do not build. We cap and stop at 30 seconds (Overview Limits). |

### 3.7 Databases, columnar data and notebooks

| Feature | Who has it | Demand evidence | Effort | Recommendation and reason |
|---|---|---|---|---|
| SQLite editing (cells, rows, schema, undo, save) | SQL (paid PRO) | SQL 3.75M installs | large | Build later as opt-in and off by default, like Word editing. Engineering reason: edits need transactions, a backup, and a clear unsaved state. SQL's free tier has none of this. |
| SQLite database info panel (page size, encoding, user version, journal mode, integrity check) | SQL (Pragma panel, read side) | none stated | small | Build now. Our SQL tab already allows read-only `PRAGMA`; present the common ones as a panel. |
| Foreign key click-through, back and forward navigation | SQL | none stated | medium | Build later. |
| Per-column date interpretation (Unix s, ms, us, Julian, Excel serial, FILETIME) with UTC or local toggle | SQL (section 9) | none stated | medium | Build later. Valuable for forensic and app-data work. |
| JSON pretty view in the cell detail panel, formatted markdown | SQL (#81 asks) | SQL #81 | small | Build now. |
| Table export with options and JSON or SQL output | SQL (paid), PQV (CSV, Excel, JSON, ndJSON, Parquet) | none stated | small to medium | Build later. Our CSV export is capped at 100,000 rows. |
| Read the write-ahead log (`-wal`) | not stated by any | n/a | large | Build later. Overview section 3 Databases says a database with an uncheckpointed WAL shows only the main file. |
| Databases above 200 MB | SQL (paid), SHEX n/a | SQL #57 (over 2 GB fails) | large | Do not build. Needs a different engine; our worker holds the file three times (Overview). |
| `.gpkg` GeoPackage, `.sdb` | SQL (`.gpkg` language, `.sdb` selector) | none | small | Build now, registration only. Header sniffing already opens them via "any file". |
| DuckDB SQL over Parquet and CSV, export to five formats | PQV | PQV 76.9k downloads, 35 open issues | large | Build later with DuckDB compiled to WASM inside our worker sandbox, external file access off. PQV runs a native DuckDB in the extension host with no write protection found (lucien-martijn.parquet-visualizer.md section 6, inferred). |
| `.jsonl` and `.ndjson` read-only table | DW, DP, OMNI | DW 2.41M installs | small to medium | Build now. Reuse the CSV and Parquet grid; fits "never ends on an error page". |
| Column statistics and distribution (mean, median, percentiles, missing, duplicates) | DW, PK, DP | DW 2.41M; DW #473 and #23 ask for it | medium | Build later (see data profile in 3.3). |
| Pivot and Group By with charts | DP (Perspective) | DP 797k, now unmaintained | large | Do not build. |
| Data cleaning steps with generated pandas code, Copilot prompts | DW | DW 2.41M | large | Do not build. Needs a Python kernel and runs user code. |
| Jupyter variable viewer, output renderer | DW | DW 2.41M | large | Do not build. Requires a running kernel. |
| `.parq`, `.pq` extensions | PQV, DP | none | small | Build now, registration only. |
| Date and time format setting for Parquet timestamps, UTC or local | PQV | PQV #121, #219, #256 | small | Build later. |
| Parquet write | CWJ (hyparquet-writer) | none | medium | Do not build. We are a viewer. |
| S3 remote files | PQV (partial, #255) | PQV #56, #255 | large | Do not build. Network and credentials. |
| Preview head or tail of a huge text file | RCSV (Explorer menu) | none | small | Build later. |

### 3.8 Hex

| Feature | Who has it | Demand evidence | Effort | Recommendation and reason |
|---|---|---|---|---|
| Edit bytes: replace, insert, delete, undo, save, hot-exit backup | MHEX (E1 to E18), SHEX (overwrite only) | MHEX 7.5M installs; MHEX #71 (20 comments), #50 (21 comments) | large | Build later as opt-in editing. MHEX still reports data corruption on non-file schemes (MHEX #585, ms-vscode.hexeditor.md section 8), so write paths need tests. |
| Files above 200 MB | MHEX (random access in 128 KB pages for local files) | MHEX opens multi-GB files quickly (ms-vscode.hexeditor.md section 5) | large | Build later. Needs a page-by-page host reader instead of holding the whole file. |
| Hex diff of two files | MHEX (experimental) | MHEX #607, #577, #526; SHEX #44 | medium | Build later. |
| More Copy As formats: Base64, Go, Java, JSON, string literal, Intel HEX | MHEX (9), SHEX (9 incl. Intel HEX) | MHEX 1.11.0 added "Copy As" after request #498 | small | Build now. |
| Wider data inspector: uint24, float16, bfloat16, ULEB128 and SLEB128, GUID, ASCII, octal, binary, UTF-16, GB18030, BIG5, Shift-JIS, ISO-2022-KR | MHEX (26 rows) | MHEX #518, #536, #178, #409 ask for more | small | Build now. Pure arithmetic and `TextDecoder`. |
| Wildcard `??` and regex search, select all matches, replace | MHEX (S1 to S13) | MHEX #179, #177, #116 ask for more | medium | Build later. |
| Select between offsets | MHEX (N2) | none stated | small | Build later. |
| Group size 2, 4, 8 nibbles; 1 to 32 bytes per row | SHEX (`nibbles`), MHEX (1 to 32) | MHEX #44, #377 | small | Build later. |
| Choose text column encoding | SHEX (any iconv encoding) | MHEX #186 | small | Build later. |
| Show or hide decoded text column | MHEX (F6) | none | small | Build later. |
| Debugger memory as live hex | MHEX | none | n/a | Do not build. |
| Status bar offset and selection | MHEX (B1 to B3), SHEX | none | small | Build later (nv). |

### 3.9 Cross-cutting and platform

| Feature | Who has it | Demand evidence | Effort | Recommendation and reason |
|---|---|---|---|---|
| Simplified Chinese interface | MA, CWJ, SYNC | MA: about 9 of 27 issue titles are Chinese (MA section 8); GC #24 in Chinese; CWJ ships Chinese first among its translations | medium | Build later. Machine-written text needs native review, as with our Bengali. |
| More interface languages (Spanish, French, German, Japanese, Korean, Portuguese, Russian) | CWJ (10), DW (15), MHEX (15), SQL (7), SYNC (33) | each of those has the set | medium | Build later, in order of the installed base. |
| Right-to-left interface toggle | MA | MA #20 | medium | Build later. |
| Viewer theme override separate from the editor | MA (cycle), PK (Okabe-Ito palettes), CWJ, SHAH (setting) | SHAH #25, #27 and TPDF #117, #72 | small | Build later. Our automatic contrast correction already covers the unreadable case. |
| Per-type enable switches | SYNC (`enableWord`, `enablePdf`, ...) | OMNI #4 ("How to actually view .docx") shows confusion when many defaults are claimed | small | Build now. We claim default priority on 74 extensions, so give users a clear way out. SYNC writes `workbench.editorAssociations`; MA does too at user level. Prefer a documented command over silent writes. |
| Walkthrough or first-run guide | DW | none | small | Build later. |
| Refresh and reload from disk button | OMNI (U85), MA (U2) | none | small | Build now (nv). |
| Status bar items | MHEX, SHEX, TIF, RCSV | none | small | Build later. |
| Encrypted share links | OMNI (Share, 5-minute expiry, AES-256-GCM) | none | large | Do not build. Network feature; the OMNI privacy text was stale while the feature was live (battlecook.omni-viewer.md section 6.2). |
| Feedback form posting to a Google Form | MA (U76) | none | small | Do not build. |
| Per-type settings volume (ECSV has 61) | ECSV | none | n/a | Do not mimic. Add settings only where users asked (PDF defaults, CSV dialect, hex width). |

---

## 4. Features only Ultimate Viewer has

I checked each item against every inventory. "Not found in any inventory" means none of the 27 files mentions it. That is evidence about these 27, not about the whole marketplace.

| Feature | Result | Evidence checked |
|---|---|---|
| Password-protected `.docx`, `.xlsx`, `.pptx` and OpenDocument files open with a prompt and stay read-only | Not found in any inventory | CWJ: encrypted Office files not supported (cweijan.vscode-office.md section 6.4). OMNI: "Office password-protected files not mentioned anywhere" (section 6.4). MA, PK, SHAH, SYNC, PLUS, MPE, OXE: no handling. OOX: its library can decrypt, but the wrapper never asks for a password (albert-yu.ooxml-viewer-vscode.md section 6). |
| Fill PDF AcroForm fields and save them into the PDF | Not found in any inventory | MPDF and TPDF show editable fields but have no save path (mathematic.vscode-pdf.md section 5; tomoki1207.pdf.md section 5). OMNI has no form filling in its strings (battlecook.omni-viewer.md section 4.5). |
| PDF annotations saved as an incremental update, original bytes kept | Not found in any inventory | OMNI saves a flattened PDF or a "hybrid" file with an embedded sidecar (U59). Others cannot save. |
| Word edits leave every other part of the file byte-identical | Not found in any inventory | CWJ saves what its editor library produces (fidelity not determined). SYNC saves via `saveAsBlob('Docx')`, a rewrite. |
| Draw.io diagram viewer | Not found in any inventory | None of the 27 lists `.drawio`. |
| Graphviz DOT diagrams in Markdown | Not found in any inventory | No inventory mentions Graphviz or DOT rendering. |
| `.eml` email viewer | Not found in any inventory | None lists `.eml`. |
| Rendered OpenDocument presentation (`.odp`) | Not found in any inventory | OXE shows `.odp` only as raw XML parts (yuenm18.ooxml-viewer.md section 3). |
| Opens files that a chat or agent panel loads as plain text | Not found in any inventory | CWJ's "send to Codex or Claude Code" is the reverse direction (cweijan.vscode-office.md UI-075). |
| Automatic contrast correction to WCAG AA over any editor theme, tested on 27 palettes | Not found in any inventory | PK has forced colour-blind-safe themes with a contrast test (PrasertKana section 4 item 30), which is a different mechanism. |
| Tested in real VS Code 1.75.0 and 1.145.2, plus a web build | Not found in any inventory | Other inventories mention test suites (OMNI 30 jest files, PLUS 99 node tests, CMP Playwright) but not a version matrix of real editors. |
| Library files pinned by SHA-256 and checked in CI | Not found in any inventory | MPDF uses release-please, Dependabot and CodeQL (mathematic.vscode-pdf.md section 6), which is a different control. |
| Hostile-sample test set where no sample ran code (68 of 68) | Not found in any inventory | OMNI states safety bounds (battlecook section 9 item 10) but no sample test result. |
| Unified print for PDF, Word, Markdown, spreadsheets, images and others | Not found in any inventory | MPDF blocks printing, TPDF's print does not work (#202), APDF's is likely blocked, OMNI prints Word only. |
| SQLite defences: `query_only`, `trusted_schema=OFF`, one read statement, time and row caps | Partly found | SQL runs SQLite in WASM and the free tier is read-only (qwtel.sqlite-viewer.md section 6), but the specific settings are not listed there. |
| Bengali interface | Not found in any inventory | Language lists in CWJ, DW, MHEX, SQL, SYNC and MA do not include Bengali. |
| Bounded archive reading with declared-size checks, nested archives to four levels with a breadcrumb | Partly found | ZFU lists nested archives (Takeshi-Fuchi section 3). CMP bounds text previews and the list time. The four-level breadcrumb and 1 GiB declared-size refusal are not found elsewhere. |

Not unique, so do not claim: password prompts for PDF (all pdf.js viewers), zip passwords (CWJ, ZFU), content-based file detection (OMNI), parquet, Arrow and Avro viewing (OMNI, DP, PQV and others), notebook viewing (OMNI), font viewing with variable axes (OMNI), PSD and ICNS (CWJ), print for Word (OMNI), and Mermaid and KaTeX (many).

---

## 5. Where competitors are weaker or risky

Everything below is quoted from the inventory named. "Inferred" is the inventory's own label.

### 5.1 Paid tiers, telemetry, ads and tracking

- **CWJ** (cweijan.vscode-office.md): free core plus Pro lifetime licence, $28, activated against `https://api.office-viewer.app/office/license/activate` with the key in a GET query string for refresh; errors are swallowed (sections 1, 6.2, 9). Telemetry uses `@vscode/extension-telemetry` to Azure Application Insights with a hard-coded instrumentation key, on by default. It sends `view.open`, theme name, editor name and the VS Code UI language, plus `markdown.*` events that the README and `telemetry.json` do not declare (sections 6.1, 9). No file names or paths were found in any payload. PlantUML source goes to `http://www.plantuml.com/plantuml/svg/...` over plain http. Exported HTML and PDF load an unpinned Mermaid from jsDelivr. Read Aloud sends text to an unofficial Microsoft Edge endpoint (section 6.2).
- **SQL** (qwtel.sqlite-viewer.md): "Includes paid upgrade and sponsored content" (section 4). The free tier is read-only and capped at 200 MB; PRO unlocks editing, schema changes, export and removes the cap (sections 4, 5). Telemetry events `install` and `open` go to Azure Application Insights and Microsoft OneCollector. The page contacts `https://vscode.sqliteviewer.app` for licence validation (section 6).
- **DW** (ms-toolsai.datawrangler.md): telemetry to `dc.services.visualstudio.com` and OneCollector endpoints, plus an experimentation service at `default.exp-tas.com/vscode/ab` that assigns feature flags. Event names are built dynamically, so the full list cannot be read (section 6). Closed source, a Microsoft licence that caps damages at US $5.00 (section 1).
- **MHEX** (ms-vscode.hexeditor.md section 6): one event, `ms-vscode.hexeditorfileOpen`, with a `filesize` measurement, sent on every file open.
- **PQV** (lucien-martijn.parquet-visualizer.md section 6): feature-usage telemetry including `fileOpened`, `queryStarted`, `onSort`, `onSearch` and page-button clicks, with an opt-out that follows the VS Code setting. It also pulls in the AWS SDK for S3 and STS.
- **ZFU** (Takeshi-Fuchi.zip-viewer-fuchi.md section 4): the webview contains an "AD" label and the text "Advertising space available - contact us to reach VS Code users".
- **MA** (Muhammad-Ahmad.xlsx-viewer.md section 6.2): every Markdown open loads `https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.6.0/katex.min.css`, so the viewer's IP reaches Cloudflare. A Help and Feedback form posts system details, and an email if the user adds one, to a Google Form.

### 5.2 Missing or weak security policy

- **No CSP at all:** CWJ (section 6.3, all viewers, with `enableScripts` true), APDF (section 6, no CSP meta tag), PPT (LoNebula9.powerpoint-viewer.md section 6, plus `localResourceRoots` covering the whole OS temp folder), SHAH (ShahilKumar.docxreader.md section 6), SYNC (section 6, plus `enableCommandUris: true` on the Markdown webview), PQT (the CSP tag is commented out, dvirtz.parquet-viewer.md section 6). OMNI has none on 27 of 40 page templates, including all Office viewers, PDF, CSV and Parquet (battlecook.omni-viewer.md section 6.3).
- **Loose policy:** MA allows `unsafe-inline` scripts and, for Markdown, `unsafe-eval` plus any https image (Muhammad-Ahmad.xlsx-viewer.md section 6.3). ECSV, GC, TPDF and CMP allow `unsafe-inline` scripts. TIF allows `unsafe-eval` and `connect-src` to any https or http host (kleinicke.tiff-visualizer.md section 6). OOX allows `unsafe-eval` and builds its nonce from `Math.random` (albert-yu.ooxml-viewer-vscode.md section 6).
- **Broad file access:** CWJ's Markdown editor adds `vscode.Uri.file("/")`, the whole filesystem root, to its allowed folders, and its HTML viewer runs workspace scripts (cweijan.vscode-office.md section 6.3). PPT can read the whole system temp folder.
- **Workspace Trust not declared** by 18 of the 27 (the exceptions are MHEX, GC, TPDF, PK, SYNC, OOX, TIF and PQT, which declares only limited support; counted from each file's section 1 or 6). DW does not declare it but its commands require a trusted workspace, so it is effectively switched off in Restricted Mode.

### 5.3 Vulnerable or out-of-date engines and libraries

- **APDF:** pdf.js 2.5.207, no CSP, no update since 2021-06-17. The inventory states it is affected by CVE-2024-4367 and that with no CSP a crafted PDF script could read workspace files and send them to any server. This is the inventory's own inference, not tested (analytic-signal.preview-pdf.md section 6).
- **TPDF:** the published package contains pdf.js 2.10.377 although the repo has 3.1.81. Both are older than 4.2.67. A CSP without `unsafe-eval` is a mitigation; not tested (tomoki1207.pdf.md sections 1, 6). No release since 2022-12-23, 106 open items.
- **CWJ:** pdf.js 3.1 (cweijan.vscode-office.md section 9), no CSP. Older than the 4.2.67 fix (our inference).
- **ZFU:** pdfjs-dist ^3.11.174 (Takeshi-Fuchi section 7). Older than 4.2.67 (our inference).
- **DP:** apache-arrow 0.15.1, xlsx 0.16.x, js-yaml 3.14. The inventory notes SheetJS 0.x npm versions have known advisories, inferred and not checked against a database (RandomFractalsInc section 6).
- **SHAH:** mammoth had a directory traversal advisory, fixed by upgrading in 1.4.3 (2026-08-16); issue #14 reported several dependency vulnerabilities (ShahilKumar.docxreader.md sections 1, 6).
- **OMNI:** issue #7 "Plugin uses vulnerable pdf.js version", now on 4.10.38 (battlecook section 8.2).
- **ExcelJS:** UV's Overview records that a crafted `.xlsx` crashed the page on ExcelJS 4.4.0 and opens on `exceljs-hardened` 5.1.0 (Overview section 9). MA depends on `exceljs ^4.3.0` (a range that includes 4.4.0), PK on `^4.4.0` and PQV on `^4.4.0` (Excel export only). Whether their usage hits the same bug is inferred, not tested.
- **MA, CWJ:** xlsx save through ExcelJS can drop charts, pivot tables and macros. MA's inventory says the extension does not document this (Muhammad-Ahmad section 5, inferred).

### 5.4 Code running outside the sandbox

- **SYNC:** runs a bundled .NET 8 program with `child_process.exec` and a quoted command string containing the file path (command-injection risk, inferred). It writes temp JSON files with mode 666. The package is 279 MB because it carries three .NET runtimes, with win-x64, osx-x64 and linux-x64 builds only (SyncfusionInc section 6).
- **ZFU:** ships bundled 7-Zip executables and native modules; it runs `chmod 755` on the binary and passes passwords to 7z as an argument, which the inventory flags as possible command-line exposure (inferred). Path traversal on extraction was not verified (Takeshi-Fuchi section 6).
- **PPT:** needs LibreOffice and Poppler installed; the README does not say so. The executable paths are plain settings that a hostile workspace could set (inferred). The file name is inserted into the page HTML unescaped (inferred) (LoNebula9 section 6).
- **OMNI:** runs `7z`, `tar`, `ffmpeg` and `soffice` from PATH with argument arrays (battlecook section 6.4).
- **SHAH:** runs `git show` for diffs. **SHEX:** `clipboardy` spawns native clipboard tools (slevesque section 6). **CWJ:** runs `git`, `java`, system Chromium, `xclip`, PowerShell and `osascript` (cweijan section 6.3). **RCSV:** RBQL executes user-written JavaScript or Python and loads `~/.rbql_init_source.*` files (mechatroner.rainbow-csv.md section 6, inferred).
- **PQT and PQV:** native Arrow C++ and native DuckDB inside the extension host; a malicious file could target the native reader (inferred) (dvirtz section 6; lucien-martijn section 6). PQV has no write protection on its SQL box (inferred).

### 5.5 Data loss, hijacking and silent changes

- **CWJ:** issue #596 "Markdown silently rewritten and dirty on open"; Ctrl+V was hijacked in every Markdown editor (changelog 3.5.6); a one-time routine deletes the whole VS Code `WebStorage` folder, which also holds other extensions' stored state (impact inferred) (cweijan.vscode-office.md sections 2.3, 8.3, 9).
- **MA:** open issue #30, lost edits during autosave, created 2026-11-06. It writes `workbench.editorAssociations` at user level from toolbar buttons, and keeps up to 30 full snapshots in global storage (Muhammad-Ahmad sections 2.2, 4, 8.2).
- **OMNI:** raw-view CSV save collapses repeated newlines (battlecook section 4.2); every edit rewrites the file with no dirty marker (section 5); 31 default editors take over double-click and cause confusion (issue #4).
- **ECSV:** data loss and save issues #10, #103, #184, #137 (janisdd.vscode-edit-csv.md section 8).
- **MHEX:** issue #585, corruption when saving on non-file schemes (ms-vscode.hexeditor.md section 8).
- **OXE:** version 2.0.3 fixed a bug where the extension could recursively delete all files (#48) (yuenm18.ooxml-viewer.md section 6).

### 5.6 Licensing and honesty of claims

- **SYNC:** proprietary freeware. No modification, redistribution, reverse engineering or derivative works. It disclaims privacy and security warranties. Its FAQ says processing is "pure JavaScript, no server-side processing", but Word, Excel and CSV loading actually run a native .NET program locally (section 6). Two FAQ pages disagree on whether Markdown ships.
- **GC:** the repo banner says the extension is "no longer actively maintained" while yearly licence-refresh releases continue. It bundles the commercial Wijmo library with an embedded key, and issues #19, #13, #5, #12 are about licence validity (GrapeCity.gc-excelviewer.md sections 1, 7, 8).
- **ZFU:** `package.json` says MIT, the README says proprietary and closed (Takeshi-Fuchi section 1).
- **MPE:** the repository link in `package.json` returns 404 and the GitHub owner name differs from the publisher, so the MIT claim cannot be checked against source (MaxPowerEngine section 1).
- **OMNI:** README and the Open VSX privacy text say the share feature is "not currently enabled", but the shipped code registers it and the changelog documents a live API (battlecook section 6.2).
- **TPDF:** the changelog says pdf.js 3.1.81, the shipped file says 2.10.377 (tomoki1207.pdf.md section 9).
- **MHEX:** the published package is older than the 1.11.1 tag and lacks the `copyType` setting (ms-vscode.hexeditor.md section 1).
- **CWJ:** the Pro code ships only as minified bundles; the public repo trails the published build (4.2.2 versus 4.2.3) (cweijan section 9).
- **CWJ and the Marketplace:** the telemetry the README declares is smaller than what the code sends (section 6.1).

### 5.7 Maintenance

TPDF, APDF, SHEX, MHEX, DP and GC are stale (see finding 9). MPDF's repository has issues disabled and says agents open the pull requests (mathematic.vscode-pdf.md section 8). OOX wraps an upstream library that describes itself as written by AI coding agents (albert-yu section 8). PLUS has one commit and 81 installs. MPE has one release and 251 installs.

---

## 6. Top 15 feature recommendations for our roadmap

Ranked by demand, fit with the offline and safe positioning, and effort (small items rank higher at equal demand).

1. **Archive extraction with safe paths.** Extract one entry, a selection or everything through a Save dialog, reject unsafe names, offer merge or replace on conflicts. CWJ, CMP and ZFU all ship it, so users expect it. We already detect unsafe paths and cap sizes, so the dangerous part is half built. Pair it with `.ear .aar .crx .cbz .kmz .ipa .appx .msix` registration and a search box.
2. **CSV dialect and encoding controls.** Delimiter picker with autodetect, header toggle, skip or comment lines, and GBK and Shift_JIS decoding. The CSV audience is the largest in the set (RCSV 25M, GC 6.85M, ECSV 2.55M) and the open issues are about exactly these (RCSV #154, #127, #104, #225; GC #3, #25). Small effort, direct trust benefit: files stop appearing as one column or as garbled text.
3. **PDF view settings and navigation modes.** Default zoom, sidebar, scroll mode and spread mode as settings; hand and select tools; presentation mode; document properties; reload on file change keeping page and zoom (verify first). TPDF has 14.4M installs, and five of its top issues (#79, #187, #177, #75, #84) are settings that did not work. Do it right, per folder.
4. **Word viewer parity.** Outline, search, zoom, optional comment and tracked-change display, and registration of `.dotx .dotm .docm`. SHAH's 426k installs show that these are the baseline. Check the current state first because the Overview is silent.
5. **PDF page tools and more markup.** Underline, strikethrough first (small), then delete, reorder, extract and merge. OMNI and CWJ Pro show demand, and CWJ charges for it. Keep our incremental-update save as the differentiator and label drawn signatures as not digital.
6. **Hex viewer upgrades.** Immediately: Copy As (Base64, Go, Java, JSON, literal, Intel HEX), a wider inspector (float16, bfloat16, LEB128, GUID, uint24, CJK encodings), select between offsets. Later: wildcard and regex search, byte grouping, diff, then opt-in editing and a page-by-page reader for files above 200 MB. MHEX has 7.5M installs and a long list of open requests (#71, #50, #179, #186).
7. **SQLite quality of life.** A database info panel, JSON pretty view in the detail panel, `.gpkg` registration, foreign-key click-through, per-column date interpretation, JSON and SQL export, and a `-wal` reader. SQL has 3.75M installs and keeps these behind a paywall or limits; free and safe is our edge.
8. **JSONL table view and data profile.** A read-only `.jsonl` and `.ndjson` table, `.parq` and `.pq` registration, and a column statistics panel (type, missing, distinct, min, max, histogram) for CSV, XLSX and Parquet, computed in a worker. DW has 2.41M installs and PK's whole pitch is this. No code leaves the page.
9. **Spreadsheet conversion and sheet-level editing.** CSV, TSV and XLSX conversion (GC #8 asks, MA ships it), "Edit in VS Code" button, auto-fit, find and replace, add, rename and delete sheets. Medium effort; reuses parsers we already vendor.
10. **Office format breadth.** `.xlsm .xltx .pptm .ppsx .potx` registration (data only), then a safe pure-code reader for legacy `.doc` and `.ppt`. OMNI, PK and SYNC all open `.doc`. Avoid the LibreOffice and .NET helper routes.
11. **Chart and picture fidelity in xlsx and pptx.** OOX and MPE show it can be done in the page. Large, so plan it after items 1 to 10. Judge bundle size and a licence review of any renderer first.
12. **Localisation.** Simplified Chinese first, then Spanish, Japanese, Portuguese. The inventories show Chinese-speaking users in MA, GC and CWJ. Each language needs a native reviewer, as Bengali still does.
13. **Safe HTML preview, `.mmd` files, local PlantUML.** HTML with scripts off in a sandboxed frame, standalone Mermaid files, and a local PlantUML renderer. OMNI and PLUS prove the demand; CWJ shows the wrong way (scripts on, remote render).
14. **Audio and image breadth.** Register `.ogg .flac .m4a .aac .aiff`, `.cur .apng`, per-layer PSD drawing, folder gallery for images, waveform later. Small to medium; most of it is registration and testing.
15. **First-run clarity and per-type opt-out.** We claim default priority on 74 extensions. OMNI #4 and MA #3, #4, #8 show users getting confused. Add a documented per-type switch, a short walkthrough and a clear "Open as Text" path in the grid toolbar. Do not write `workbench.editorAssociations` silently the way MA and SYNC do.

Items to keep off the roadmap: AI polish and text-to-speech over the network, RBQL and other user-code engines, Python-kernel data cleaning, HTTP client, Git history graph, Java decompile, remote S3 and URL opening, encrypted share links, full Word WYSIWYG, Markdown WYSIWYG.

---

## 7. Claims we must not make in marketing until verified

| Claim to avoid | Why it is risky | Test that would verify it |
|---|---|---|
| "The only secure viewer" or "the only one with a strict CSP" | Five competitors use a strict nonce policy (MHEX, MPDF, MPE, PLUS, PK). | Say instead: "per-type nonce policy, no network, tested against hostile files". Keep a script that prints each viewer page's CSP and fails on `unsafe-inline` or unexpected `unsafe-eval`. |
| "Makes no network requests" | The Overview asserts it from `connect-src`, but images and fonts, remote Markdown images and `img-src` rules were not stated. | Open all 71 samples (plus Markdown with remote image tags and an SVG that references a URL) with network capture on; expect zero requests. |
| "Works fully offline" | Not stated as tested with the network off. | Repeat the sample run on a machine with the network disabled. |
| "Safe to open any file" or "malware-proof" | pdf.js and other libraries have had real flaws (CVE-2024-4367 class). We ship pdf.js 6.5.438. | Run a fuzz or known-bad corpus (malformed PDF, OOXML, TIFF, SQLite, Parquet) and publish the result as "tested against N samples", never as a guarantee. |
| "Lossless editing" | Excel save is lossy and asks first (Overview section 3). Word is byte-preserving on the documents tested. | Round-trip a corpus of real workbooks and documents with charts, pivots, macros and tracked changes; state the exact scope that passes. |
| "Editing is compatible with Word, Excel, Acrobat" | The PDF incremental update was not opened in Acrobat or Preview per the Overview. | Open saved PDFs, Word and Excel files in Acrobat, Preview, Word and LibreOffice and compare. |
| "Works in Cursor, Windsurf, Kiro, VSCodium, code-server, Codespaces, Theia" | Overview section 5 says these are expected, not tested. Antigravity was not re-run after the security upgrades. | Install and run the integration suite in each product, or list only the tested ones. |
| "Accessible, WCAG 2.2 AA compliant" | The audit was reported by agent 2 and not re-run; no human keyboard or screen-reader pass exists (Overview section 6). | Re-run `pnpm run audit:a11y`, then a human pass with NVDA or VoiceOver and keyboard only. |
| "Supports Bengali" | The text is machine-written and unreviewed. | Native reviewer sign-off using `Bengali-Review.csv`. |
| "74 file types" or any extension count | The Overview gives 39, 50, 45 and 74 in different places. The 74 matches `package.json` patterns, but several are zip aliases. | Generate the count from `package.json` and state "74 registered extensions". |
| "Opens any file and never shows an error page" | Verified only on the listed samples. | Run a random-byte and truncated-file fuzz over every viewer. |
| "Handles million-row files" | Measured on one machine under heavy load, with no competitor tested the same way. | Repeat unloaded on a reference machine and report the numbers without comparing to others, unless we run the competitor too. |
| "Smaller or lighter than competitors" | We are 5.6 MB. MPE is 528 KB, MA 2.6 MB, SQL 3.6 MB, CMP 436 KB; CWJ 13.9 MB, OMNI 42 MB, SYNC 279 MB. | State the size, not the comparison. |
| "Free forever", "no ads ever" | The licence (MIT, FSL or AGPL) is undecided (Overview section 10). | Decide and publish the licence first. |
| "Password-protected files: the only viewer that opens them" | True only against these 27 inventories. | Say "opens password-protected Office, OpenDocument, PDF and zip files" without "only". |
| "7z and RAR with passwords" | Not supported (Overview section 3). CWJ shows a password modal for them. | Do not list until a licence-clean decrypting library is added and tested. |
| Competitor statements, for example "CWJ sends your documents to servers" | Inventory facts are narrower: telemetry carries no file names in the code found; PlantUML source and Read Aloud text are sent. | Quote only the facts in section 5, with the version number analysed. |
| Install-count comparisons across stores | Open VSX and Marketplace are different audiences. | Compare within one store, or do not compare. |

---

## 8. Open questions and data gaps

About the competitors:

- CWJ: the Marketplace install count and rating were not obtained, only the Open VSX count. The full Pro gating matrix is in minified code and was not recovered. The Word editor's toolbar and licence (`@eigenpal/docx-editor-react`) are not in the repo, so its feature list and save fidelity are unknown. Package licences were not readable (cweijan.vscode-office.md section 9.1).
- GitHub issue lists could not be read in full for OMNI and MA (rate limited, counts from web pages), and PK's repository page returned Not Found. SYNC has no public issue tracker. MPDF has issues disabled. APDF has no repository.
- CSP text was not readable for DW (generated at run time), PQV, SQL and DP; ZFU's was ambiguous. RCSV has no CSP string found. These eight are "unread" in section 2.8.
- DW telemetry event names cannot be listed (dynamic). SQL's full export format list and the exact copy formats are not in its strings. SYNC's hidden spreadsheet features are whatever the Syncfusion component offers and are undocumented.
- Most inventories give issue comment counts but not dates, reactions or user counts, so "demand" in section 3 is indicative, not quantitative.
- Install counts are store-specific and the inventories give no usage data (active users, retention).
- Nothing was run. All security statements about runtime behaviour (for example whether CSP blocks Google Fonts in OOX, or whether pdf.js 3.1 is exploitable in CWJ) are inferred.
- The inventories do not show how competitors perform on large files, so any speed or memory comparison is unavailable.
- Ratings are missing or based on one to three reviews for many extensions (OMNI, MPE, PK, ZFU, CMP, OOX, TIF).

About Ultimate Viewer (needed before the "nv" cells can be filled):

- Word view: whether search, outline, zoom, comments, tracked changes, headers and footers display. PowerPoint: whether thumbnails, slide jump, zoom or keyboard navigation exist. The Overview describes pptx as "slides with text, tables and shapes" only.
- Whether any viewer reloads when the file changes on disk (Architecture.md has no mention).
- Whether the CSV grid detects delimiters or lets the user choose one; whether Markdown has footnotes, callouts, text size controls and split scroll; whether Ctrl plus wheel zooms the grid.
- Whether xlsx includes charts or images, and what editing operations exist beyond values (insert rows, merge, number formats).
- Whether the print path, Markdown export or any viewer can reach the network or load remote images.
- Documentation errors to fix: the Overview states the registered extension count as 39, 50, 45 and 74; it repeats the "Not built yet" paragraph four times with conflicting lists (some say `.7z` and `.tiff` are missing although they are built); it says 4 commands while `package.json` has 5 (`openWith`, `openAsText`, `openAsHex`, `print`, `showLog`).
- Selectors registered by `package.json` that the competitors cover and we do not: `.doc .ppt .xlsm .xltx .dotx .dotm .docm .pptm .ppsx .potx .html .htm .jsonl .ndjson .mmd .mermaid .tex .heic .heif .cur .apng .ogg .flac .m4a .aac .parq .pq .gpkg .ear .aar .crx .cbz .kmz .ipa .appx .msix .xlsb .xmind .class`. Of these only some are recommended in section 3.
- The licence decision, the Word engine decision and the HEIC decoder decision are all still open (Overview sections 3, 10).
