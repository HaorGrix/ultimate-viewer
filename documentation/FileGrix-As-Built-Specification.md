# FileGrix: As-Built Product and Technical Specification (version 0.3.0)

This document mirrors the owner's vision specification (`another.md`) section by section and states, for every capability, what is built today. This file is Part A. It covers the header block and sections 1, 2 and 3 of the vision.

**How to read the status words.** Four words only.

- **BUILT**: it works, the code is in the repository, test files that exercise it exist, and an evidence file is named.
- **PARTIAL**: some of it works. The Evidence column says exactly what works and what does not. For file formats, PARTIAL also covers a format that opens only in the preview page or the hex view (both explained in section 3.2).
- **PLANNED**: it has a row in the roadmap documents (`documentation/Roadmap-Decisions.md`, `documentation/Publishing-Plan.md`) and is not built.
- **NOT PLANNED**: no roadmap row schedules it, or the roadmap refuses it. The Evidence column gives the reason. The owner can change any of these decisions.

**How the evidence was gathered.** The repository is `Tooling/ultimate-viewer` (read only; extension id `ultimate-viewer`, product name FileGrix per `brand.config.json`, version 0.3.0 per `package.json`). Source paths and documentation paths were opened and read. Test files named in Evidence were confirmed to exist. The test suites were not run for this document, so BUILT means "implemented, documented from code, and a test file for it exists". Where the repository documents disagree with each other, the disagreement is noted (see "Differences found" at the end of this part).

**Two terms used throughout.**

- The **preview page** is the page every file lands on when it has no dedicated viewer or when its viewer fails. It shows the file name, type, size and either a text preview (first 200 KB, no syntax highlighting) or a hex preview (first 4,096 bytes), plus buttons to open the file another way (`documentation/file-types/hex-and-other.md`).
- The **any-file editor** (`ultimateViewer.any`, pattern `*`, priority `option`) is a second custom editor that never opens a file by itself. It appears under "Open With..." for any file, which is how an unregistered file reaches the preview page or the hex view (`package.json`, `contributes.customEditors`).

---

## Header block

| Item | Vision | As built |
|---|---|---|
| Product name | FileGrix | The product name is FileGrix (`brand.config.json`, `productName`). The extension id, settings prefix (`ultimateViewer.*`) and commands still carry the earlier name "Ultimate Viewer" so existing installs update in place (`documentation/Release-Notes-0.3.0.md`). The custom editor is titled "FileGrix Document Viewer" (`package.json`). |
| Product category | Universal Developer File Toolkit and File Format Intelligence Platform | Only the first part exists: an IDE extension that views, inspects and exports files. The format-intelligence platform (registry, website, database) does not exist. See section 2. |
| Initial product | IDE extension | Built. A VS Code compatible extension, `engines.vscode` `^1.75.0` (`package.json`). |
| Initial distribution | Open VSX Registry and Microsoft Visual Studio Marketplace | Not published. `documentation/Publishing-Plan.md` states "Nothing here has been done: no account created, nothing pushed or published". `documentation/Release-Notes-0.3.0.md` is a draft ("Not published"). The brand file names two publisher ids: `haorgrix` on the Visual Studio Marketplace and `musfiqurtuhin` on Open VSX. A packaged file `ultimate-viewer-0.3.0.vsix` exists in the repository root. |
| Primary audience | Developers, AI-assisted developers, data engineers, researchers, designers, technical professionals | The built features target developers who work with documents, data files and AI agents (Ask AI, agent tools, MCP server). Designer and researcher formats (3D, CAD, scientific) are largely not built. See section 3. |
| Long-term vision | Identify, view, explore, inspect, understand, search, compare, convert, transform, organize, automate | Status per verb is in section 1. |
| Core tagline | Every File. Every Format. Every Tool. | Not used in the repository. The store description in `brand.config.json` lists the supported families instead (PDF, Word, Excel, PowerPoint, CSV, Markdown, EPUB, archives, SQLite, Parquet, notebooks). |
| Product philosophy | Universal toolkit regardless of format, application, platform or environment | The built product is deliberately narrower and stricter: offline, no network call from its own code, no telemetry, every file treated as hostile input (`documentation/Roadmap-Decisions.md`, "Our promises"). It targets VS Code family editors, not every environment. Coverage is 107 registered file patterns plus a hex view for any file. |

---

## Executive summary

**Product today:** an IDE extension (version 0.3.0, unreleased) that identifies and opens 107 registered file extensions, edits a subset, exports and converts a smaller subset, and connects documents to the AI agent the person already uses. It contains no AI model, makes no network calls and sends no telemetry.

**Where the vision stands.** Counts are capability rows in the tables below, counted by script in each part:

| Part | Sections | BUILT | PARTIAL | PLANNED | NOT PLANNED | Rows |
|---|---|---|---|---|---|---|
| A | 1 to 3: vision, format registry, viewing engine | 100 | 144 | 6 | 49 | 299 |
| B | 4 to 9: inspectors, data studio, diagnostics, archives, media, comparison | 42 | 89 | 3 | 163 | 297 |
| C | 10 to 13: conversion, transformation, workspace, search | 40 | 36 | 2 | 205 | 283 |
| D | 14 to 21: AI and MCP, automation, IDE, compatibility, security, architecture, products, roadmap | 107 | 117 | 10 | 80 | 314 |
| **All** | | **289** | **386** | **21** | **497** | **1,193** |

**What NOT PLANNED means in this document.** It means "not built and not scheduled". It covers two different things that the rows tell apart: items the roadmap documents deliberately refuse (for example JSON, YAML, TOML and HAR viewers, recorded in Roadmap-Decisions.md), and items that no document has decided on at all. The second group is large, because the vision is far wider than the current product. Read a NOT PLANNED row as "an open decision" unless it quotes a recorded reason.

**Strongest areas (BUILT):** viewing and opening the registered formats, passwords, print, Markdown export, spreadsheet and data export, PDF annotation and page tools, archive extraction, review of changes, hidden-content scan, reading tools and an MCP server for agents, live refresh, themes and accessibility, the release and brand tooling.

**Largest gaps against the vision:** the public format registry (website, database, API); the API and token inspectors; the log, test and coverage explorers; comparison of two arbitrary files or folders; workspace-wide search and project intelligence; most conversions (Word to PDF, image, audio and video, PDF to Markdown); a CLI, SDK and desktop app.

**Findings to act on before release (from the checks behind this document)**
1. **Secrets and agent reads.** Nothing excludes `.env` files, private keys or credentials from the agent reading tools, and there is no secret masking. A `.env` inside an allowed workspace root is read as plain text. This is the most important gap to close before the agent tools are promoted.
2. **Stale repository documents.** `File-Types-Reference.md` section 5 and `Overview.md` still say `.xlsm`, `.xltx`, `.dotx` and `.docm` are unregistered, although `package.json` registers them (107 patterns). `Morning-Report.md` still lists wave 3 as not built and old test counts. `archives.md` still lists 21 archive extensions.
3. **Unverified items.** Agent integrations are not run in real editors; Cursor, Windsurf and Kiro are untested; macro-enabled Office files, audio, `.cur` and GeoPackage were never opened with real files; screenshots and clips for the store do not exist yet.
4. **Release decisions** still with the owner: pre-release or stable, accounts and repository move, the push, tag and every publish step.

**Evidence quality.** Each part's author read the documentation and checked that every cited source and test file exists. Unit tests were run for this document (3,234 passed, 1 skipped). Browser (624) and real-editor (75) counts come from the last full runs and were not repeated for this document. Not every claim was traced line by line through the code.

---

# 1. Product Vision and Core Capabilities

**As built.** The extension is a set of file viewers inside the editor, a hex view and preview page for everything else, a read-only change reviewer, an Ask AI bar that sends a selection to an agent the person chooses, and a headless text extractor exposed to agents as editor language-model tools and as a stdio MCP server (MCP is the Model Context Protocol, a standard way for AI tools to call functions). It contains no AI model and makes no network call. The headline numbers from `package.json`: 107 file patterns registered on the main editor, 1 pattern (`*`) on the any-file editor, 13 commands, 3 language-model tools.

| Capability | Status | Evidence |
|---|---|---|
| 1. Identify: determine the real format, version, signature | PARTIAL | Content-based detection exists: the page reads the first bytes (and the first 64 KB of text) and the content decides the viewer, not the name (`src/webview/formats.js`, `src/webview/registry.js`, `test/formats.test.js`). The headless reader detects 32 kinds by extension then magic bytes (`src/extract/detect.ts`). Not built: reporting a version, a signature, a confidence level or a format identity to the person. The preview page shows only a type label and a size. |
| 2. View: open files in specialised viewers | BUILT | 14 viewer families for 107 patterns. See section 3.2 and `documentation/File-Types-Reference.md`. Tests: `test/matrix.test.ts`, `test/formats.test.js`, `test/viewers.test.js`, `test/e2e/formats.e2e.mjs`. |
| 3. Explore: navigate documents, archives, packages, datasets, internal structure | BUILT | Archive tree with nested archives up to 3 levels (`src/webview/zipView.js`, `test/archives.test.js`); SQLite object list and schema (`src/webview/sqliteView.js`, `test/sqlite.test.js`); Parquet/Arrow/Avro schema panel with row groups (`src/webview/dataView.js`, `test/data.test.js`); PDF outline and thumbnails (`src/webview/pdfView.js`); Word and notebook outlines (`src/webview/docxTools.js`, `src/webview/notebookView.js`). Not built: exploring a folder as a tree, PE/ELF/Mach-O sections, HDF5 groups. |
| 4. Inspect: properties, metadata, encoding, signatures, binary structure | PARTIAL | Hex view with byte selection, offset, search and a data inspector (`src/webview/hexView.js`, `hexCore.js`, `test/hexCore.test.js`, `test/e2e/hex.e2e.mjs`); image EXIF subset (`src/webview/mediaView.js`); PDF document properties (`src/webview/pdfDocInfo.js`, `test/pdfDocInfo.test.js`); font name table and OpenType features (`src/webview/fontView.js`); SQLite Info tab (`src/webview/sqliteInfo.js`, `test/sqliteInfo.test.js`). Not built: a general metadata panel for every file, signature display, header parsing for executables. |
| 5. Understand: structured information for AI agents | BUILT | Headless extraction of about 30 formats (`src/extract/`, `documentation/Extract-API.md`); 3 language-model tools and an MCP server (`src/agent/`, `src/mcp/main.ts`, `documentation/Agent-Tools.md`); Ask AI selection bar with fixed untrusted-text markers (`src/webview/aiToolbar.js`, `src/ai/`, `documentation/AI-Agent-Integration.md`). Tests: `test/extract/`, `test/agent/mcpServer.e2e.test.ts`, `test/aiContext.test.js`, `test/aiTargets.test.ts`. |
| 6. Search: by filename, extension, content, metadata, meaning | PARTIAL | Search inside an open file: PDF (5,000 matches), spreadsheet (200,000 matches), Word, draw.io, hex bytes and text (`documentation/Master-Feature-Matrix.md`, search column). Not built: searching across files by name, content, metadata or meaning. The roadmap has no row for it; VS Code's own search covers file names and text. |
| 7. Compare: files, folders, documents, datasets, media, versions | PARTIAL | Review changes compares an open file with its previous version, Git HEAD or last saved version, with a comparison engine per family (`src/review/`, `documentation/Review-Changes.md`, `test/review/`, `test/reviewCore.test.js`). Not built: comparing two chosen files or two folders. PLANNED: hex diff of two files (roadmap 3.8.3, release 0.5.0), compare Word revisions from Git (3.2.10, 0.5.0). NOT PLANNED: side-by-side PDF diff (3.1.21, one request, large effort). |
| 8. Convert: between compatible formats with conversion engines | PARTIAL | Markdown to HTML, PDF and Word (`src/webview/mdExport.js`, `mdPdf.js`, `test/mdexport.test.js`, `test/mdpdf.test.js`); spreadsheet "Save a copy as" CSV, TSV, XLSX, JSON (`src/webview/sheetIO.js`, `test/sheetIO.test.js`); Parquet/Arrow/Avro to CSV and JSON; SQLite to CSV; draw.io page to SVG. No conversion engine registry; each export is code inside its viewer. |
| 9. Transform: format, optimise, compress, extract, restructure | PARTIAL | PDF page tools: delete, rotate, extract, merge, reorder into a new file (`src/webview/pdfPagesUi.js`, `pdfPagesCore.js`, `test/pdfPagesCore.test.js`); archive extraction with safe paths (`src/webview/archiveExtractUi.js`, `src/archiveExtract.ts`, `test/archivePaths.test.ts`); PDF annotation; spreadsheet and Markdown editing. Not built: compress, optimise, create archives. |
| 10. Automate: individual, batch, workflow operations | NOT PLANNED | No batch or workflow feature in the code. No roadmap row. Single operations only. A developer script `scripts/extract-cli.mjs` prints extraction JSON for one file (`documentation/Extract-API.md`); it is not a shipped product interface. |
| 11. Integrate: IDEs, AI coding agents, CLI, MCP clients, future apps | PARTIAL | IDE: built. AI agents: Ask AI to a menu of named agent targets plus custom targets (`src/ai/targets.json`, `documentation/AI-Agent-Targets.md`), language-model tools. MCP: a stdio server (`src/mcp/main.ts`, command "Copy MCP Server Configuration"). CLI: developer script only. SDK and desktop application: no code, no roadmap row. |

## 1.1 Three Fundamental Product Layers

**As built.** Only the middle layer exists in a reduced form, and it lives inside the extension. There is no Registry layer. Of the interfaces, the IDE extension and an MCP server exist.

| Layer | Status | Evidence |
|---|---|---|
| FileGrix Registry (catalog of formats, extensions, MIME types, signatures, relationships) | NOT PLANNED | No registry data store, schema or service exists in the repository. The nearest things are the hand-written table in `documentation/File-Types-Reference.md` (107 rows) and the detection tables in `src/webview/formats.js` and `src/extract/detect.ts`. No roadmap row. See section 2. |
| FileGrix Core Engine (identify, parse, inspect, extract, compare, convert, transform) | PARTIAL | Identification and parsing exist as page modules (`src/webview/formats.js` and the viewer modules) and as a headless Node module (`src/extract/`, with a worker pool in `src/extract/service.ts`, `test/extract/`). The two are separate code paths, not one engine. Compare is `src/review/`. Conversion is spread across viewers. There is no engine that is callable outside the extension except through the language-model tools and the MCP server. |
| FileGrix Interfaces: IDE extension | BUILT | `package.json`, `src/extension.ts`, `src/viewerProvider.ts`. |
| FileGrix Interfaces: MCP server | BUILT | `src/mcp/main.ts`, `test/agent/mcpProtocol.test.ts`, `test/agent/mcpServer.e2e.test.ts`, `documentation/Agent-Tools.md`. Desktop editors only; not registered in browser editors. |
| FileGrix Interfaces: CLI | PARTIAL | `scripts/extract-cli.mjs` (developer script that prints JSON; `documentation/Extract-API.md`). Not packaged as a user command. |
| FileGrix Interfaces: public website, SDK, desktop application | NOT PLANNED | No code and no roadmap row. `brand.config.json` has a `homepage` field (`https://haorgrix.com/`) only. |

## 1.2 Product Boundaries

**As built.** The boundaries in the vision match what was built. The extension does not try to replace an editor, an image editor, a database administration tool, an antivirus or an AI assistant. Several boundaries are stated as promises in the repository.

| Boundary | Status | Evidence |
|---|---|---|
| Complement existing applications rather than replace them | BUILT | The preview page offers "Open as Text", "Open in hex view", "Open with another app" and "Show in folder" (`src/webview/fallbackView.js`, `documentation/file-types/hex-and-other.md`). Word and Excel editing is limited and lossy by design, with a confirmation before overwriting (`documentation/Overview.md`, setting `ultimateViewer.confirmLossySave`). |
| Not a full code editor | BUILT | Plain text and source code are left to the normal editor by default; they open in FileGrix only through "Open With" (`documentation/file-types/markdown-text-code.md`). |
| Not a professional image editor | BUILT | The image viewer is read only (`documentation/file-types/images.md`). |
| Not a video production application | BUILT | Media uses the editor's own player; no editing (`documentation/file-types/audio-video.md`). |
| Not a database administration platform | BUILT | SQLite opens with `PRAGMA query_only = ON`; only single read statements run (`documentation/file-types/databases.md`, `test/sqlite.test.js`). |
| Not an antivirus product | BUILT | The hidden-content scan states "This is a list of what was looked for, not proof that a file is safe." (`documentation/File-Types-Reference.md`, section 4.8). |
| Not an AI coding assistant | BUILT | "FileGrix contains no AI model, and nothing is sent until you click." (`documentation/Release-Notes-0.3.0.md`). |

---

# 2. FileGrix Universal File Format Registry

**As built.** The registry, as described in the vision (a database of 2,000+ format records, an identification engine with confidence levels, a capability registry, a conversion compatibility registry, a public website, a research queue and a source aggregation pipeline), is **not built** and no roadmap document schedules it. What exists is smaller and internal:

1. A hand-written table of every registered file pattern: `documentation/File-Types-Reference.md`, section 2 (107 rows, one per pattern in `package.json`; the document records that a script confirmed the rows match `package.json`). Companion: `documentation/Master-Feature-Matrix.md` (95 patterns).
2. Detection code in the page: `src/webview/formats.js` (content sniffing and the type label table) and per-viewer detect functions.
3. Detection code in the headless reader: `src/extract/detect.ts` (89 extensions mapped to 32 kinds, 44 further code and config extensions and names read as text, 13 magic-byte checks) and the signature list in `src/extract/extractors/binary.ts` (12 named signatures used only to label unknown binaries).

None of these is a public product, an API, or a database with provenance fields. The vision places the registry on a website shared by the extension, CLI and MCP; the extension has no network access by design (`documentation/Roadmap-Decisions.md`, "Our promises"), so a registry website would be a separate product that the roadmap does not contain.

| Capability | Status | Evidence |
|---|---|---|
| Registry as a standalone public product shared with extension, CLI, MCP | NOT PLANNED | No code, no roadmap row. The extension makes no network call, so it could not read a hosted registry without breaking that promise (`documentation/Roadmap-Decisions.md`). |
| Internal format table (what viewer opens what, limits, tests per pattern) | BUILT | `documentation/File-Types-Reference.md` section 2; the match with `package.json` is also checked by `test/matrix.test.ts`, which runs the host rules for each registered pattern. |

## 2.1 Format Categories

**As built.** There is no catalog of 27 families. The extension groups its viewers into 14 family pages (documents, email, spreadsheets, presentations, Markdown/text/code, images, audio-video, archives, databases, columnar data, fonts, diagrams, notebooks, hex and other; `documentation/File-Types-Reference.md`). Of the vision's 27 families, at least one viewer exists for these: Documents and Publications, Text and Markup (Markdown only), Images, Audio, Video, Archives, Structured Data (CSV, TSV, JSON Lines, Parquet, Arrow, Avro), Databases (SQLite), Fonts, Email (EML), and part of Scientific (Jupyter notebooks). The rest have no dedicated viewer: 3D and CAD, Executables, Libraries and Packages (except zip-based packages such as `.jar`, `.whl`, `.vsix`, which open as archives), Geographic (GeoPackage opens as database tables only), Network and Protocol, Cryptographic and Certificate, Game Assets, Virtualisation and Container, Development and Debugging Artifacts, Legacy and Obsolete, and Proprietary formats. Those can still be opened in the hex view through "Open With".

| Capability | Status | Evidence |
|---|---|---|
| Catalog of 27 format families with category and subcategory | NOT PLANNED | No catalog exists; no roadmap row. |
| Internal grouping of supported formats into viewer families | BUILT | `documentation/File-Types-Reference.md` (14 family pages under `documentation/file-types/`); `src/webview/registry.js`, `src/webview/builtinViewers.js`. |
| Coverage of both common and highly specialised formats | PARTIAL | 107 registered patterns across consumer and developer formats. Industrial, scientific, historical formats are not covered (section 3.1). |

## 2.2 Individual Format Record Structure

**As built.** No canonical record exists. Facts that the vision lists as record fields are scattered in code and documents. The table says where each block lives today.

| Record block | Status | Evidence |
|---|---|---|
| A. Identity (official name, ID, family, version, vendor, lifecycle) | NOT PLANNED | No format IDs, versions or vendors are stored. The nearest is the type label table (about 30 labels such as "PDF document", "Zip archive") in `src/webview/formats.js`. |
| B. Extension information (primary, alternative, historical extensions) | PARTIAL | Extension to viewer mapping for 107 patterns in `package.json` and `documentation/File-Types-Reference.md`; extension to kind mapping for 89 extensions in `src/extract/detect.ts`. No alias, historical or ambiguity data. |
| C. Technical identification (MIME, PRONOM PUID, magic bytes, offsets, rules, confidence) | PARTIAL | Magic bytes and offsets are in code: for example PDF `%PDF-` in the first 1,024 bytes, tar `ustar` at byte 257, SQLite `SQLite format 3` in the first 16 bytes (`src/webview/formats.js`, `src/extract/detect.ts`, `src/webview/sqliteView.js`). MIME types exist only for media (audio/mp3, audio/wav, video/mp4, video/quicktime, video/webm; `documentation/file-types/audio-video.md`). No PUID, no footer signatures, no confidence field. |
| D. Technical documentation (structure, encoding, endianness, compression, limitations, spec links) | PARTIAL | Written per viewer family in `documentation/file-types/*.md` (limits, encodings, compression codecs, known limits). Not per format and not structured; no specification links. |
| E. Ecosystem (apps that open/create/convert, related and successor formats) | NOT PLANNED | Not stored. `documentation/Competitor-Gap-Analysis.md` compares competing extensions, not format ecosystems. |
| F. FileGrix capabilities (identify, extract, preview, convert support, limitations per format) | PARTIAL | Per pattern in `documentation/File-Types-Reference.md` (view or edit, size limit, features, tests) and `documentation/Master-Feature-Matrix.md` (columns for password, links, print, export, Ask AI, hidden-content scan, review compare, agent reading, search). A table in a document, not a record. |
| G. Registry information (sources, provenance, licence, verification, revision history) | NOT PLANNED | None stored. `documentation/File-Types-Reference.md` section 6 describes how that document's own numbers were verified, but there is no per-record provenance. |

## 2.3 Format Identification Engine

**As built.** Identification exists as an internal step that picks a viewer. It is not an engine with a result object. The page reads the first bytes, decides the kind, and shows the viewer or the preview page. When the file's name and content disagree, content wins (`documentation/File-Types-Reference.md`, section 1). Magic bytes checked in `src/webview/formats.js` include PDF, PNG, JPEG, GIF, WebP, BMP, ICO, AVIF, MP3, WAV, MP4, MOV, WebM, zip, gzip, 7z, RAR, xz, bzip2, zstd, cab, tar, OLE (legacy Office), RTF, EML headers, SVG, HTML, JSON; TIFF, PSD, ICNS, fonts, SQLite, Parquet, Arrow, Avro and draw.io are recognised by their own viewers' detect functions. Run on the real modules on 2026-11-09 according to `documentation/File-Types-Reference.md` section 6.2.

Identification methods:

| Method | Status | Evidence |
|---|---|---|
| File extension identification | BUILT | `package.json` (107 patterns), `src/extract/detect.ts` `extensionOf`, `test/matrix.test.ts`. |
| MIME type identification | PARTIAL | Only for the five media types; no general MIME database. `documentation/file-types/audio-video.md`. |
| Magic byte identification | BUILT | `src/webview/formats.js`, `src/extract/detect.ts` `sniffMagic`, `test/formats.test.js`. |
| Binary signature matching | PARTIAL | Hand-coded checks per kind, not a signature database. `src/extract/extractors/binary.ts` holds a list of 12 signatures used to label unknown binaries in the headless reader. |
| Header pattern matching | PARTIAL | For example email headers must appear in the first 40 lines; draw.io needs `<mxfile` or `<mxGraphModel` in the first 4,096 bytes (`documentation/file-types/documents.md` EML section, `documentation/file-types/diagrams.md`). |
| Footer pattern matching | NOT PLANNED | No footer signature is checked anywhere in the detection code. No roadmap row. |
| Container signature identification | BUILT | A zip is classified by its members: `word/document.xml` is Word, `xl/workbook.xml` is Excel, `ppt/presentation.xml` is PowerPoint, `mimetype` for OpenDocument and EPUB (`src/webview/formats.js`, `test/formats.test.js`). |
| Internal structure analysis | PARTIAL | The same member checks; SQLite header; Arrow versus Feather versus stream by header (`src/webview/dataFormat.js`). |
| Metadata-based identification | PARTIAL | Brand of an ISO media file (`ftyp` brands separate AVIF, MOV, M4A, MP4, HEIC; `documentation/file-types/audio-video.md`). |
| Content-based identification | BUILT | Text versus binary by the first 64 KB; JSON Lines, email, SVG, HTML, notebook and CSV by content or name (`src/webview/formats.js`). |
| Version identification where possible | PARTIAL | Office encryption version (Agile or Standard), ODF 1.2 encryption, PDF version in document properties, Jupyter nbformat in the notebook summary. No general version field. |
| Format family identification | PARTIAL | Internal kind names only (`src/extract/types.ts`); no family attribute shown. |
| Multi-signature analysis | PARTIAL | The headless detector compares extension with magic and prefers the content on a mismatch (`src/extract/detect.ts` `detectKind`). |

Advanced identification:

| Capability | Status | Evidence |
|---|---|---|
| Unknown file identification | PARTIAL | Unknown binary gets "Binary file" type and a hex preview; no further identification. `src/webview/fallbackView.js`. |
| Extensionless file identification | PARTIAL | Content decides when the file is opened through the any-file editor; the headless reader falls back to magic bytes then text check (`src/extract/detect.ts`). |
| Incorrect extension detection, extension and content mismatch detection | PARTIAL | A binary file with a registered extension whose content is not that type gets "The contents do not look like a {type} file. It may be damaged, or have the wrong extension." (`src/webview/viewer.js`). Only for binary content; a text file under a registered name is not flagged. No test file names this message (the string appears only in `src/webview/viewer.js` and `src/webview/i18n.js`). |
| Multiple candidate identification, ambiguous format detection | NOT PLANNED | The detector returns one answer. No roadmap row. |
| Proprietary format identification | PARTIAL | PSD (`8BPS`), ICNS (`icns`), Matroska signature. Few others. |
| Legacy format identification | PARTIAL | OLE compound files are recognised and labelled "Legacy Office file (.doc, .xls or .ppt)"; password-protected Office wrapped in OLE is recognised (`src/webview/formats.js`, `src/extract/detect.ts`). |
| Container and embedded format identification | PARTIAL | Nested archives open up to 3 levels (`src/webview/zipView.js`); a `.gz` that holds a non-tar file is opened as that file. Embedded files in PDF are listed by the hidden-content scan only (`src/webview/hidden/pdfScan.js`). |
| Corrupted file recognition | PARTIAL | Damaged files end on the preview page with a reason, for example "This gzip file is damaged or incomplete", "This archive is damaged or incomplete" (`documentation/file-types/archives.md`). No generic corruption score. |
| Format variant identification | PARTIAL | TIFF (classic and BigTIFF), Arrow file versus stream, Standard versus Agile encryption (`documentation/file-types/images.md`, `documentation/file-types/columnar-data.md`). |

Identification result contents:

| Result field | Status | Evidence |
|---|---|---|
| Detected format, format family, detected extension | PARTIAL | The preview page shows "Type" (label) and "Size" only (`src/webview/fallbackView.js`). The headless result returns `kind` (`src/extract/types.ts`, `documentation/Extract-API.md`). |
| Format version, detected MIME type, actual versus expected extension | NOT PLANNED | Not returned. The mismatch is expressed as a sentence, not as two fields. No roadmap row. |
| Identification method, matching signature, byte offset, confidence level, alternative candidates, supporting evidence | NOT PLANNED | Not returned. The hex view lets a person see bytes at an offset by hand. No roadmap row. |
| Suggested inspection tools, available processing capabilities | PARTIAL | The preview page offers Open as Text, Open in hex view, Open with another app, Show in folder (`src/webview/fallbackView.js`). |

## 2.4 Format Intelligence and Technical Inspection

**As built.** Technical inspection is done by the hex view and by metadata panels inside individual viewers. There are no format-aware byte overlays (the hex doc states "no structure templates").

| Capability | Status | Evidence |
|---|---|---|
| File header and footer inspection, magic byte visualisation, hexadecimal structure, ASCII representation, byte offset mapping | BUILT | Hex view: offset column, 8/16/32 bytes per row, text column, go to offset (decimal or `0x`), search as hex, UTF-8, ASCII, UTF-16 LE or BE, selection, copy as hex, text, C array, Base64, Go, Java, JSON array, string literal, Intel HEX (`src/webview/hexView.js`, `hexCore.js`, `hexExtra.js`, `test/hexCore.test.js`, `test/hexExtra.test.js`, `test/hexView.test.js`, `test/e2e/hex.e2e.mjs`). A person finds the footer by pressing Ctrl+End. Files up to 200 MB; streaming for larger files is PLANNED (roadmap 3.8.2, hex 0.6.0). |
| Binary representation | PARTIAL | Data inspector at the cursor shows int8 to int64, uint, float32, float64, a "Bits" row, a UTF-8 character and Unix time, in little and big endian (`documentation/file-types/hex-and-other.md`). No separate binary (bit) dump view. |
| Internal block identification, container structure exploration | PARTIAL | Archive entries; Parquet row groups and Arrow record batches with sizes and compression (`src/webview/dataView.js`); SQLite objects and Info tab (`src/webview/sqliteInfo.js`); font table list. No generic block map. |
| Embedded file identification, embedded resource detection | PARTIAL | Archive entry names; embedded files, JavaScript and actions in PDFs reported by the hidden-content scan (`src/webview/hidden/pdfScan.js`, `test/hidden/`). The scan is a list of what was looked for, not a proof. |
| Metadata block inspection, metadata standards | PARTIAL | JPEG EXIF subset (camera, lens, date, exposure, aperture, ISO, focal length, software); PNG text chunks and XMP/IPTC text in the hidden-content scan; PDF title, author, producer, dates; font names; Parquet key-value metadata (200 entries) (`src/webview/mediaView.js`, `src/webview/hidden/imageScan.js`, `src/webview/pdfDocInfo.js`, `src/webview/dataView.js`). |
| Compression block detection, compression algorithm identification | PARTIAL | Parquet compression per row group; Avro codec; zip, gzip, zstd, tar kinds by signature; compression ratio checks (zip bomb guard) (`documentation/file-types/archives.md`, `columnar-data.md`). |
| Encoding identification | PARTIAL | CSV and TSV: UTF-8, UTF-16 (byte order mark) or Windows-1252 detected; encoding, separator, quote and header chosen in the Format panel (`src/webview/csvDialect.js`, `src/encoding.ts`, `test/data.test.js`). Legacy encodings such as GBK and Shift_JIS are a roadmap item (3.3.3, listed BUILD NOW) not confirmed built here. |
| Encryption identification | PARTIAL | Encrypted PDF, Office (Agile and Standard), ODF 1.2, zip (ZipCrypto, WinZip AES), 7z/RAR, SQLCipher and Parquet encryption are recognised and given a message or a password prompt (`documentation/File-Types-Reference.md` section 4.10, `test/cryptoCore.test.js`, `test/cryptoOffice.test.js`, `test/cryptoOdf.test.js`, `test/cryptoZip.test.js`, `test/passwordFlow.test.js`). |
| Endianness detection, internal version detection, format version differences, specification compatibility, format family relationships, container relationships, external dependencies, known format limitations (as data) | NOT PLANNED | Not stored or detected; limits are written in prose in `documentation/file-types/*.md`. Depends on the registry layer, which has no roadmap row. |

## 2.5 Format Capability Registry

**As built.** No capability registry exists. The closest artefact is the per-pattern table in `documentation/File-Types-Reference.md` and the capability columns of `documentation/Master-Feature-Matrix.md`.

| Capability | Status | Evidence |
|---|---|---|
| Independent capability records for each of 12 dimensions (identify, inspect, extract metadata, extract content, parse structure, preview, validate, compare, convert, create, transform, compress/decompress) | NOT PLANNED | No records. Per-pattern coverage of view/edit, Ask AI, review compare, agent reading, print, export is tabulated in `documentation/Master-Feature-Matrix.md`. |
| Capability status vocabulary (Full, Partial, Metadata Only, Signature Only, Planned, Unsupported, Unknown) | NOT PLANNED | Not modelled. The headless reader reports "coverage" lines per extraction (what was and was not read; `src/extract/context.ts`), which is the nearest idea. |
| Test results and version information per capability | PARTIAL | `documentation/File-Types-Reference.md` lists tests per pattern, and `test/matrix.test.ts` asserts the host rules (editing, streaming, takeover, script permissions) for every registered pattern. Test results are not stored as data. |

## 2.6 Conversion Compatibility Registry

**As built.** No registry of conversion pairs. Conversions exist as code in the viewers.

| Capability | Status | Evidence |
|---|---|---|
| Database of source to destination conversion pairs with engine, fidelity, metadata preservation, dependencies, validation results | NOT PLANNED | Not built. No roadmap row. |
| The conversions that do exist, with loss warnings | PARTIAL | Spreadsheet "Save a copy as" warns before writing what is lost (formats, formulas, extra sheets) (`src/webview/sheetIO.js`, `documentation/file-types/spreadsheets.md`, `test/sheetIO.test.js`). Markdown export to HTML, PDF (pages are pictures, text not selectable), Word (`documentation/file-types/markdown-text-code.md`). Parquet/Arrow/Avro to CSV and JSON; SQLite table or query to CSV; draw.io to SVG. |

## 2.7 Public FileGrix Format Registry Website

**As built.** No website for the registry exists in the repository, and no roadmap row schedules one.

| Capability | Status | Evidence |
|---|---|---|
| Routes `/formats`, `/formats/all`, `/formats/{category}`, `/formats/{format-slug}`, `/extensions/{extension}`, `/mime/{mime-slug}`, `/signatures`, `/compare` | NOT PLANNED | No code. |
| Global search, category browser, alphabetical index, family browser, recently added/updated, popular, legacy and developer collections, unknown file guide, format comparison, related formats, extension, MIME, PUID and signature lookup | NOT PLANNED | No code. The in-repository documents are Markdown files, not a site. |
| Format pages with identity, signatures, capabilities, conversion compatibility, sources and verification history | NOT PLANNED | No code. `documentation/file-types/*.md` are internal documents per viewer family. |

## 2.8 Registry Discovery and Research

**As built.** Nothing in this section exists. The nearest feature is the hex view, which lets a person look at an unknown file by hand.

| Capability | Status | Evidence |
|---|---|---|
| Discover new extensions, unregistered MIME types, unknown magic signatures, proprietary, legacy, application-specific and industry-specific formats, new versions and variants, emerging standards | NOT PLANNED | No crawler, queue or corpus tooling. No roadmap row. |
| Detect duplicate and conflicting records, suggest new records, research and verification queue | NOT PLANNED | No records exist to deduplicate. No roadmap row. |

## 2.9 Registry Data Sources

**As built.** No external format source is integrated. A search of `package.json`, `src/` and the documentation found no use of PRONOM, Library of Congress, Apache Tika, libmagic, Siegfried, DROID or TrID as data sources. Third-party libraries that the extension bundles are listed in `THIRD-PARTY-NOTICES.md` and `documentation/Dependency-Review.md`; they are parsers, not format registries.

| Capability | Status | Evidence |
|---|---|---|
| Primary sources: PRONOM, Library of Congress Sustainability of Digital Formats, Apache Tika | NOT PLANNED | Not integrated; no roadmap row. |
| Additional sources: IANA media types, RFC Editor, libmagic, Siegfried, DROID, TrID, WHATWG, W3C, ISO/IEC, IETF, ECMA, vendor documentation, open-source specifications, scientific registries | NOT PLANNED | Not integrated; no roadmap row. |
| Source attribution, original identifiers, provenance, licensing, update history of imported records | NOT PLANNED | No imported records. |

## 2.10 Registry Management and Data Quality

**As built.** None of the registry management functions exist, because there is no registry. Some quality checks exist for the internal documentation and the detection table.

| Capability | Status | Evidence |
|---|---|---|
| Canonical records, version records, family relationships, extension mapping database, MIME mapping database, signature database, specification database, capability database, conversion database, source and provenance database, verification database | NOT PLANNED | Not built. Extension mapping exists as code and tables (see section 2.2 B). |
| Duplicate detection, alias resolution, extension, MIME and signature conflict detection, version relationship validation, broken reference detection, missing documentation detection, source attribution validation, completeness scoring | NOT PLANNED | Not built for registry data. Related checks for the documents: a script confirmed that every `package.json` pattern appears once in `documentation/File-Types-Reference.md` and that links between those pages resolve (`documentation/File-Types-Reference.md` section 6.1); `test/matrix.test.ts` runs for every registered pattern. |
| Automated source updates, change detection, record revision history, deprecation and lifecycle tracking | NOT PLANNED | Not built. |
| Community contributions, manual verification, contributor attribution | PARTIAL | The repository has `CONTRIBUTING.md` and `CODE_OF_CONDUCT.md` for the extension code. There is no contribution flow for format records. |
| Data export | NOT PLANNED | No registry data to export. |

## 2.11 Format Coverage Targets

**As built.** The vision defines three metrics: Registered, Identifiable, Processable. The nearest figures that can be stated from the repository, with the caveat that none of them is a curated, traceable record:

- **Registered**: 107 file patterns on the main editor plus 1 on the any-file editor (`package.json`). There are no registry records. The patterns are not 107 distinct formats: for example `.jar`, `.war`, `.apk`, `.vsix`, `.whl`, `.nupkg`, `.xpi`, `.ear`, `.aar`, `.crx`, `.cbz`, `.kmz`, `.ipa`, `.appx`, `.msix` are all zip files with different names and open in the archive viewer.
- **Identifiable**: the page identifies by content roughly 40 kinds (see 2.3 for the list). The headless detector maps 89 extensions to 32 kinds and 44 more names as code text.
- **Processable**: 14 viewer families open the 107 patterns. For the headless reader, 32 kinds are extracted.

| Target | Status | Evidence |
|---|---|---|
| Initial: 100+ well-documented format records | PARTIAL | 107 documented patterns with a viewer, limits and tests each (`documentation/File-Types-Reference.md`). They are patterns, not records with the fields of section 2.2. |
| Expansion: 500+ curated records | NOT PLANNED | No registry and no roadmap row for a record target. Individual format additions are scheduled by feature (for example legacy `.doc` and `.ppt` in 0.6.0, HEIC in 0.5.0, `documentation/Roadmap-Decisions.md`), which is viewer breadth, not registry records. |
| Large-scale: 1,000+ curated records | NOT PLANNED | No registry, no roadmap row. |
| Long-term: 2,000+ curated records | NOT PLANNED | No registry, no roadmap row. |
| Track Registered, Identifiable, Processable as separate metrics | NOT PLANNED | Not tracked. This part of the document gives the three figures above once, by hand. |

---

# 3. Universal File Viewing Engine

**As built.** This is the part of the vision that exists. The extension registers a main custom editor (`ultimateViewer.preview`, "FileGrix Document Viewer") for 107 file patterns and a second any-file editor. The page works out the real type from the content and chooses one of 14 viewer families. A file that cannot be drawn lands on the preview page, never an error page. Every file is treated as hostile input: size, time, entry and nesting limits apply, no document code is ever run, and the page can load nothing from the network (`documentation/File-Types-Reference.md`, section 1).

**Rules used in the format tables of section 3.1.**

- The Status describes the dedicated viewing experience the vision asks for.
- BUILT: the extension registers the extension and a viewer that renders the content as the vision intends; Evidence names the viewer file and tests. Where a limit matters (for example "view only", "values only") the Evidence says so.
- PARTIAL: either a dedicated viewer renders only part of the file (the Evidence says which part), or the extension is not registered and the file can be seen only on the preview page (text) or in the hex view (binary) through "Open With". "Preview only" and "hex only" in the Evidence mean exactly that.
- PLANNED: a roadmap row exists; the interim behaviour is stated.
- NOT PLANNED: the roadmap refuses it or no roadmap row exists; the reason is stated.
- Text types that are not registered (JSON, YAML, XML, source code, logs) open in the normal VS Code text editor by default, not in FileGrix. They reach FileGrix only through "Open With" (`documentation/file-types/markdown-text-code.md`).

## 3.1 Supported File Categories and Formats

### A. Documents and Publications

| Format | Status | Evidence |
|---|---|---|
| PDF `.pdf` | BUILT | `src/webview/pdfView.js` (pdf.js engine), `pdfAnnotate.js`, `pdfPagesUi.js`, `pdfPresent.js`; tests `test/pdfAnnotate.test.js`, `test/pdfViewModes.test.js`, `test/e2e/pdf-view.e2e.mjs`, `test/e2e/pdf-annotate.e2e.mjs`. |
| Word `.docx` | BUILT | `src/webview/docxEditView.js`, `docxTools.js`, `docxModel.js`, `docxZip.js`; view by default, byte-preserving edit when `ultimateViewer.editWordDocuments` is on; tests `test/docxTools.test.js`, `test/docxZip.test.js`, `test/e2e/word-view.e2e.mjs`, `test/e2e/word-edit.e2e.mjs`. |
| Word `.doc` | PLANNED | Roadmap 3.2.3, BUILD LATER, release 0.6.0, pure-code reader only (`documentation/Roadmap-Decisions.md`). Today not registered; through Open With: type "Legacy Office file (.doc, .xls or .ppt)" on the preview page with a hex preview. The headless reader refuses it with "Legacy binary Word (.doc) files are not read" (`src/extract/extractors/legacyDoc.ts`). |
| Word `.docm` | BUILT | Registered; same viewer as `.docx`, always read only, macros never run (`documentation/file-types/documents.md`; `test/docxTools.test.js`, `test/e2e/word-view.e2e.mjs`). |
| Excel `.xlsx` | BUILT | `src/webview/spreadsheetView.js`, `sheetGrid.js`, `sheetIO.js`; editable, saved by rewriting the workbook (lossy, asks first); tests `test/sheetIO.test.js`, `test/e2e/edit.e2e.mjs`. |
| Excel `.xls` | BUILT | Registered; values of each sheet only, no formatting, read only, no password support (`documentation/file-types/spreadsheets.md`; `test/sheetIO.test.js`). |
| Excel `.xlsm` | BUILT | Registered 2026-11-10; opens in the same grid, read only, macro part never read (`documentation/file-types/spreadsheets.md`; `test/e2e/formats.e2e.mjs`). |
| PowerPoint `.pptx` | BUILT | `src/webview/pptxView.js`, `pptxNav.js`; slides as scaled cards with notes, a slide bar with previous/next/jump/zoom; charts, SmartArt and embedded objects show "Unsupported content"; tests `test/pptxView.test.js`, `test/pptxNav.test.js`, `test/e2e/pptx.e2e.mjs`. |
| PowerPoint `.ppt` | PLANNED | Roadmap 3.2.4, BUILD LATER, release 0.6.0 (`documentation/Roadmap-Decisions.md`). Today: Open With shows the preview page only. |
| OpenDocument `.odt` | PARTIAL | Registered; paragraphs of text in reading order only, no formatting, tables, images or headers (`src/webview/docView.js`, `documentation/file-types/documents.md`; `test/formats.test.js`). Password-protected ODF 1.2 AES files open read only. |
| OpenDocument `.ods` | BUILT | Registered; cell values of each table in the spreadsheet grid, no formatting, up to 256 sheets, read only (`documentation/file-types/spreadsheets.md`; `test/sheetIO.test.js`). |
| OpenDocument `.odp` | PARTIAL | Registered; slide titles and paragraphs only, no shapes, pictures or notes (`src/webview/docView.js`, `documentation/file-types/presentations.md`; `test/formats.test.js`). |
| RTF `.rtf` | PARTIAL | Registered; body text paragraphs only; fonts, colours, pictures, tables skipped (`documentation/file-types/documents.md`; `test/formats.test.js`). |
| Plain text `.txt` | PARTIAL | Not registered; opens in the normal text editor. Through Open With: preview page, first 200 KB, no highlighting, "Show more" adds 200 KB (`src/webview/fallbackView.js`). |
| Markdown `.md`, `.markdown` | BUILT | `src/webview/markdownView.js`, `md.js`, `mdRich.js`; rendered view, contents sidebar, edit mode, export, slides; tests `test/markdown.test.js`, `test/mdrich.test.js`, `test/mdexport.test.js`, `test/e2e/mdrich.e2e.mjs`. |
| reStructuredText `.rst` | PARTIAL | Not registered, not in the roadmap. Preview only (text). |
| AsciiDoc `.adoc`, `.asciidoc` | PARTIAL | Not registered, not in the roadmap. Preview only (text). |
| EPUB `.epub` | PARTIAL | Registered; title, author and chapters as sanitised text. The EPUB table of contents is not used; images, audio and video become bracketed alternative text (`documentation/file-types/documents.md`; `test/formats.test.js`). |
| Email `.eml` | BUILT | Registered; subject, From/To/Cc/Date, body (text part preferred, HTML turned to text), attachment list; attachments never opened (`src/webview/docView.js`, `documentation/file-types/email.md`; `test/formats.test.js`, `test/e2e/formats.e2e.mjs`). |
| Email `.msg` | PARTIAL | Not registered, not in the roadmap. An OLE binary; Open With shows the preview page with a hex preview. No dedicated viewer. |
| HTML `.html`, `.htm` | PLANNED | Roadmap recommendation 13: safe HTML preview with scripts off, release 0.5.0 (`documentation/Roadmap-Decisions.md`). Today: shown as source on the preview page, nothing rendered, no scripts run (`documentation/File-Types-Reference.md` section 5). |

### B. Structured Data and Configuration

| Format | Status | Evidence |
|---|---|---|
| JSON `.json` | PARTIAL | Not registered. Preview page; JSON is printed with two-space indent when the whole file is shown (`documentation/file-types/markdown-text-code.md`). JSON tree viewer: NOT PLANNED, roadmap 3.4.19, the normal editor handles it. Review changes compares JSON by key paths (`src/review/jsonDiff.ts`). |
| JSONC `.jsonc` | PARTIAL | Not registered; preview only. Headless reader maps it to JSON (`src/extract/detect.ts`). |
| JSON Lines `.jsonl`, `.ndjson` | BUILT | Registered; a table: columns are the top-level keys, one row per line, skipped lines counted; limits 256 MB, 1,000,000 rows, 500 columns (`src/webview/jsonlSource.js`; `test/gapA.test.js`, `test/e2e/gap-a.e2e.mjs`). |
| XML `.xml` | PARTIAL | Not registered; preview only. XML tree viewer NOT PLANNED (roadmap 3.4.18). Exception: a `.xml` that holds a draw.io diagram opens as a diagram through Open With. |
| YAML `.yaml`, `.yml` | PARTIAL | Not registered; preview only. Tree viewer NOT PLANNED (roadmap 3.4.19). |
| TOML `.toml` | PARTIAL | Not registered; preview only. Tree viewer NOT PLANNED (roadmap 3.4.19). |
| INI `.ini` | PARTIAL | Not registered, not in the roadmap; preview only. |
| Properties `.properties` | PARTIAL | Not registered, not in the roadmap; preview only. |
| Environment files `.env` | PARTIAL | Not registered; preview only, text shown as stored without masking. |
| CSV `.csv` | BUILT | Registered; editable grid; large files (over 1 MiB) as a windowed text table, up to 1,048,576 rows and 16,384 columns; encoding and separator panel; data profile (`src/webview/spreadsheetView.js`, `sheetText.js`, `csvDialect.js`, `dataProfile.js`; `test/sheetText.test.js`, `test/e2e/sheet-virtual.e2e.mjs`). |
| TSV `.tsv` | BUILT | Same as CSV with tabs (`test/sheetText.test.js`, `test/e2e/edit.e2e.mjs`). |
| Parquet `.parquet` | BUILT | Registered (also `.parq`, `.pq`); windowed table, schema panel, row details, export CSV or JSON, codecs uncompressed, SNAPPY, GZIP, BROTLI, ZSTD, LZ4; encrypted files refused (`src/webview/dataView.js`, `dataSources.js`; `test/data.test.js`, `test/e2e/data.e2e.mjs`). |
| Apache Arrow `.arrow`, `.feather` | BUILT | Registered (also `.arrows`); IPC files and streams in the same viewer (`src/webview/dataView.js`; `test/data.test.js`). |
| Avro `.avro` | BUILT | Registered; the viewer's own reader, codecs null, deflate, snappy (`src/webview/avroReader.js`; `test/data.test.js`). |
| SQLite `.db`, `.sqlite`, `.sqlite3` | BUILT | Registered (also `.db3`, `.s3db`, `.sl3`, `.gpkg`, `.sdb`); see section 3.2 Database Viewer (`src/webview/sqliteView.js`; `test/sqlite.test.js`, `test/e2e/sqlite.e2e.mjs`). |
| DuckDB `.duckdb` | PARTIAL | Not registered, no roadmap row for the file format. Hex view only through Open With. The roadmap item 3.7.10 (DuckDB-WASM SQL over Parquet and CSV, 0.7.0) is a query engine, not a `.duckdb` reader. |

### C. Developer and Engineering Files

| Format | Status | Evidence |
|---|---|---|
| LOG `.log` | PARTIAL | Not registered; preview only. File and place references inside `.log` files are made clickable by the editor integration (`documentation/File-Types-Reference.md` section 4.7, `src/linkScan.ts`, `test/links.test.ts`). |
| DIFF `.diff`, PATCH `.patch` | PARTIAL | Not registered, not in the roadmap; preview only, no diff colouring. Review changes produces a unified diff for text files, which is a different feature (`src/review/lineDiff.ts`). |
| Source maps `.map` | PARTIAL | Not registered; JSON text on the preview page. No mapping view. |
| HAR `.har` | NOT PLANNED | Roadmap 3.4.19: refused, same reason as the XML tree viewer, and HAR files invite sharing sensitive traffic logs (`documentation/Roadmap-Decisions.md`). Text on the preview page via Open With. |
| HTTP requests `.http`, `.rest` | NOT PLANNED | Roadmap 3.4.21: a REST client makes network requests, which breaks the no-network promise. |
| API collections: Postman, Insomnia, Bruno exports | PARTIAL | JSON or YAML text on the preview page; no collection viewer; no roadmap row. |
| OpenAPI / Swagger | PARTIAL | JSON or YAML text on the preview page; no roadmap row. |
| GraphQL `.graphql`, `.gql` | PARTIAL | Preview only; the headless reader reads `graphql` as code text (`src/extract/detect.ts`). |
| Protocol Buffers `.proto` | PARTIAL | Preview only; the headless reader reads `proto` as code text. |
| WSDL and SOAP XML | PARTIAL | XML text on the preview page; no roadmap row. |
| JUnit XML, NUnit, xUnit | PARTIAL | XML text on the preview page; no roadmap row. |
| LCOV and Cobertura | PARTIAL | Text or XML on the preview page; no roadmap row. |
| SARIF | PARTIAL | JSON text on the preview page; no roadmap row. |
| CPU profiles `.cpuprofile` | PARTIAL | JSON text on the preview page only (subject to the 100 MB host cap); no profile view; no roadmap row. |
| Heap profiles `.heapprofile`, `.heapsnapshot` | PARTIAL | JSON text on the preview page only; large snapshots exceed the 100 MB default host cap (`ultimateViewer.maxFileSizeMB`); no roadmap row. |
| Trace files `.trace` | PARTIAL | Preview page or hex view depending on content; no roadmap row. |

### D. Images and Visual Assets

| Format | Status | Evidence |
|---|---|---|
| PNG `.png` | BUILT | `src/webview/imageView.js`, `mediaView.js`; zoom 5 percent to 3,200 percent, pan, fit, 1:1, size, details panel (`test/formats.test.js`, `test/e2e/viewer.e2e.mjs`). |
| JPEG `.jpg`, `.jpeg` | BUILT | Same pane, plus EXIF details (camera, lens, taken, exposure, aperture, ISO, focal length, software) (`test/image.test.js`, `test/e2e/viewer.e2e.mjs`). |
| WebP `.webp` | BUILT | Same pane; drawn by the editor's browser engine (`test/formats.test.js`). |
| AVIF `.avif` | BUILT | Registered; drawn by the editor's browser engine; if it cannot draw it, the preview page shows the reason (`documentation/file-types/images.md`; `test/formats.test.js`). |
| GIF `.gif` | BUILT | Same pane; animation playback is decided by the browser engine, there is no pause button (`documentation/file-types/images.md`). Animation was not verified in the viewer's code. |
| SVG `.svg` | BUILT | Drawn as an image from a blob so scripts and external fetches never run (`test/formats.test.js`). |
| APNG `.apng` | BUILT | Registered 2026-11-10; found by the PNG signature; animation depends on the engine (`documentation/file-types/images.md`; `test/viewers.test.js`). |
| BMP `.bmp` | BUILT | Same pane (`test/formats.test.js`). |
| TIFF `.tiff`, `.tif` | BUILT | Decoded in a worker with utif2; page picker for multi-page files; limits 256 MB and 100 megapixels (`src/webview/rasterView.js`, `imgFormats.js`; `test/e2e/images-fonts.e2e.mjs`). |
| ICO `.ico` | BUILT | Drawn by the browser engine; no picker for the sizes inside the file (`test/formats.test.js`). |
| ICNS `.icns` | BUILT | Every icon size in a picker, largest first; JPEG 2000 icons marked "not shown" (`src/webview/rasterView.js`; `test/imgformats.test.js`, `test/e2e/images-fonts.e2e.mjs`). |
| HEIC / HEIF `.heic`, `.heif` | PLANNED | Roadmap 3.5.1, BUILD LATER, 0.5.0, waiting for an owner decision because the only decoder known is LGPL. Today classed as binary: preview page with a hex preview. |
| Photoshop `.psd` | BUILT | Merged (flattened) image shown; layers are listed read only with dimensions, colour mode, bit depth; limits 256 MB and 50 megapixels. Per-layer rendering is PLANNED (roadmap 3.5.2, 0.5.0) (`src/webview/rasterView.js`; `test/e2e/images-fonts.e2e.mjs`). |
| Camera RAW `.dng`, `.cr2`, `.nef`, `.arw` | NOT PLANNED | Listed as "not built" in `documentation/Overview.md` section 3; no roadmap row. Hex view only through Open With. |
| Other vector and design formats | PARTIAL | `.cur` is registered and drawn (`documentation/file-types/images.md`). Other vector and design formats such as `.ai`, `.eps`, `.sketch`, `.fig`: not registered; hex view or preview only. `.drawio.png` is listed as not built (`documentation/Overview.md`). |

### E. Audio and Video

| Format | Status | Evidence |
|---|---|---|
| MP3 `.mp3` | BUILT | Registered; the editor's own audio player; streamed, no size cap; no autoplay (`src/webview/mediaView.js`; `test/viewers.test.js`, `test/host.test.ts`). |
| WAV `.wav` | BUILT | Same (`test/formats.test.js`, `test/host.test.ts`). |
| FLAC `.flac` | PARTIAL | Registered 2026-11-10 on the audio player. Whether it plays depends on the codecs of the editor's browser engine, which the repository did not verify; otherwise the preview page opens (`documentation/file-types/audio-video.md`; `test/viewers.test.js`). |
| AAC `.aac` | PARTIAL | Registered; same engine dependency; the AAC signature is weak so the name is also used. |
| OGG `.ogg` | PARTIAL | Registered; same engine dependency. |
| M4A `.m4a` | PARTIAL | Registered; opened as MP4 by its `ftyp` brand; same engine dependency. |
| Opus `.opus` | PARTIAL | Not registered; no signature check; hex view only through Open With. |
| AIFF `.aiff` | PARTIAL | Registered; same engine dependency. |
| MP4 `.mp4` | BUILT | Registered; the editor's video player (`test/viewers.test.js`, `test/host.test.ts`). |
| MOV `.mov` | BUILT | Registered; player depends on codecs inside the file (`test/formats.test.js`). |
| MKV `.mkv` | NOT PLANNED | Roadmap 3.5.11: refused, because the competing approach shells out to ffmpeg, a native helper the project refuses (`documentation/Roadmap-Decisions.md`). A Matroska file shares the WebM signature and may play if the engine supports it when opened through Open With. |
| AVI `.avi` | NOT PLANNED | Roadmap 3.5.11, same reason. Today classed as binary: hex preview. |
| WebM `.webm` | BUILT | Registered; player (`test/viewers.test.js`). |
| MPEG `.mpeg`, `.mpg` | PARTIAL | Not registered, not named in the roadmap; hex view only through Open With. |
| Other formats of the media engine | PARTIAL | `.amr` is registered. Anything else: hex preview only. |

### F. 3D, CAD and Model Files

**Note.** No 3D or CAD viewer exists. `documentation/Overview.md` section 3 lists "3D models" under "Not built" and `documentation/File-Types-Reference.md` section 5 says: "No viewer. Text-based files appear on the text preview, binary ones on the hex preview." No roadmap row schedules one. All rows below are PARTIAL on that basis (preview page for text-based files, hex view for binary files), except where the format is a zip (USDZ, 3MF) and so also opens as an archive.

| Format | Status | Evidence |
|---|---|---|
| STL `.stl` | PARTIAL | Not registered; ASCII STL on the preview page, binary STL in hex view only. |
| OBJ `.obj` | PARTIAL | Not registered; text on the preview page (a compiled `.obj` object file would be binary). |
| GLTF `.gltf` | PARTIAL | Not registered; JSON on the preview page. |
| GLB `.glb` | PARTIAL | Not registered; hex view only. |
| FBX `.fbx` | PARTIAL | Not registered; hex view only. |
| PLY `.ply` | PARTIAL | Not registered; text header on the preview page or hex view. |
| 3MF `.3mf` | PARTIAL | Not registered; a zip, so Open With can show its entries in the archive viewer by content; no model view. Not run. |
| COLLADA `.dae` | PARTIAL | Not registered; XML on the preview page. |
| USD `.usd`, `.usdz` | PARTIAL | Not registered; `.usdz` is a zip and may show in the archive viewer; no model view. Not run. |
| DXF `.dxf` | PARTIAL | Not registered; text on the preview page. |

### G. Archives and Compression

| Format | Status | Evidence |
|---|---|---|
| ZIP `.zip` | BUILT | `src/webview/zipView.js`, `archiveCore.js`; tree, entry preview, nested archives, passwords (ZipCrypto, WinZip AES), extraction (`test/archives.test.js`, `test/cryptoZip.test.js`, `test/e2e/archives.e2e.mjs`). |
| RAR `.rar` | BUILT | Registered; list and preview through libarchive 3.7.2 compiled to WebAssembly; passwords not supported (`documentation/file-types/archives.md`; `test/archives.test.js`, `test/e2e/archives.e2e.mjs`). |
| 7-Zip `.7z` | BUILT | Same engine; no passwords; the headless reader cannot list 7z (`test/archives.test.js`). |
| TAR `.tar` | BUILT | The viewer's own reader with long names and header checksums (`test/archives.test.js`). |
| GZIP `.gz`, `.tgz` | BUILT | Inflated up to 100 MB; a tar inside is listed, any other file is opened as itself (`test/e2e/formats.e2e.mjs`, `test/extract/extractors.test.ts`). |
| BZIP2 `.bz2` | PARTIAL | Registered; `.tar.bz2` works; a single `.bz2` file is refused with a message. Single-file support is PLANNED (roadmap 3.6.10, 0.5.0). |
| XZ `.xz` | PARTIAL | Registered; `.tar.xz` works; a single `.xz` file is refused with a message. Single-file support is PLANNED (roadmap 3.6.10, 0.5.0). |
| Zstandard `.zst` | BUILT | Registered (also `.tzst`); inflated up to 64 MB; a tar inside is listed (`test/archives.test.js`). |
| Additional archive and compression formats | BUILT | Also opened: `.cab`, `.txz`, `.tbz2`, `.tbz`, `.tzst`, and zip-based packages `.jar`, `.war`, `.apk`, `.vsix`, `.whl`, `.nupkg`, `.xpi`, `.ear`, `.aar`, `.crx`, `.cbz`, `.kmz`, `.ipa`, `.appx`, `.msix` (`test/archives.test.js`, `test/gapA.test.js`). Not built: ISO, DMG, DEB, RPM. |

### H. Fonts and Typography

| Format | Status | Evidence |
|---|---|---|
| TrueType `.ttf` | BUILT | `src/webview/fontView.js`, `fontCore.js`; Specimen, Glyphs, Characters and Details tabs (`test/fontcore.test.js`, `test/e2e/images-fonts.e2e.mjs`). |
| OpenType `.otf` | BUILT | Same viewer. |
| WOFF `.woff` | BUILT | Same viewer; details read by opentype.js. |
| WOFF2 `.woff2` | PARTIAL | Specimen works through the browser. Names and glyph details cannot be read (no decompressor): Details shows container facts and the Characters tab offers Unicode blocks only (`documentation/file-types/fonts.md`). |
| Embedded OpenType `.eot` | PARTIAL | Not registered, no roadmap row; hex view only through Open With. |

### I. Executables and Binary Artifacts

**Note.** No executable parsing exists. The vision says to provide "metadata, signatures, headers, and binary inspection" initially. What exists is the hex view (offset, selection, search, data inspector, copy formats). The hex doc states "no structure templates". No roadmap row. All rows are PARTIAL on that basis: hex view only through Open With or the "Open as Hex" command.

| Format | Status | Evidence |
|---|---|---|
| Windows PE `.exe`, `.dll` | PARTIAL | Hex view only. No header parsing. |
| Linux ELF executables, `.so` | PARTIAL | Hex view only. |
| macOS Mach-O `.dylib` and executables | PARTIAL | Hex view only. |
| WebAssembly `.wasm` | PARTIAL | Hex view only. (The extension uses WebAssembly internally for SQLite, libarchive and Graphviz; that is not viewing `.wasm` files.) |
| Object files `.o`, `.obj` | PARTIAL | Hex view only. |
| Static libraries `.a`, `.lib` | PARTIAL | Hex view only. |
| Dynamic libraries `.so`, `.dll`, `.dylib` | PARTIAL | Hex view only. |

Hex view evidence for all rows above: `src/webview/hexView.js`, `hexCore.js`, `test/hexCore.test.js`, `test/e2e/hex.e2e.mjs`; limit 200 MB per file.

### J. Certificates and Cryptographic Files

**Note.** No certificate or key parser exists. PEM, CRT and CER are text and open on the preview page, shown exactly as stored (no parsing, no redaction); DER, PKCS#12 and CSR in binary form open in the hex view. A related decision: signature verification in PDF is NOT PLANNED because it needs certificate and trust-store handling outside the project's scope (roadmap 3.1.18).

| Format | Status | Evidence |
|---|---|---|
| PEM `.pem` | PARTIAL | Preview page text only. |
| CRT `.crt`, CER `.cer` | PARTIAL | Preview page text if PEM-encoded, hex view if DER. |
| DER `.der` | PARTIAL | Hex view only. |
| PKCS#12 `.p12`, `.pfx` | PARTIAL | Hex view only. No password handling. |
| CSR `.csr` | PARTIAL | Preview page text if PEM-encoded. |
| Supported public-key formats | PARTIAL | Preview page text or hex view. |
| Protected private-key metadata inspection | NOT PLANNED | No roadmap row. Private-key text would be shown unredacted on the preview page if opened through Open With; no metadata-only mode exists. |

### K. Notebooks and Scientific Data

| Format | Status | Evidence |
|---|---|---|
| Jupyter Notebook `.ipynb` | BUILT | `src/webview/notebookView.js`, `notebookCore.js`; cells and saved outputs, never run; sanitised HTML and SVG outputs; outline; limits 50 MB and 5,000 cells (`test/notebookCore.test.js`, `test/notebookView.test.js`, `test/e2e/notebook.e2e.mjs`). |
| HDF5 `.h5`, `.hdf5` | PARTIAL | Not registered, no roadmap row; hex view only through Open With. |
| FITS `.fits` | NOT PLANNED | Roadmap 3.5.8: refused ("Scientific audience only", each format is a decoder to maintain against hostile files). |
| GeoJSON `.geojson` | PARTIAL | JSON text on the preview page; no map. |
| KML `.kml` | PARTIAL | XML text on the preview page; no map. (`.kmz` is a zip and opens in the archive viewer.) |
| GPX `.gpx` | PARTIAL | XML text on the preview page; no map. |
| Additional scientific and geospatial formats through specialised handlers | PARTIAL | `.gpkg` (GeoPackage) opens as SQLite tables with geometry shown as BLOB, no map (`documentation/file-types/databases.md`). Other scientific formats: NOT PLANNED per roadmap 3.5.8 (EXR, HDR, PFM, TGA, PNM, JPEG XL, FITS, DICOM, NetCDF). |

### Also built (formats the extension supports that the vision does not list)

- **Diagrams:** draw.io `.drawio`, `.dio`, `.drawio.xml` (own offline renderer, pages, search, SVG export; `src/webview/drawioView.js`, `test/drawio.test.js`, `test/e2e/drawio.e2e.mjs`). Mermaid `.mmd`, `.mermaid` (`src/webview/diagramFile.js`, `test/diagramFile.test.js`).
- **Office relatives:** Word templates `.dotx`, `.dotm`; Excel templates and macro files `.xltx`, `.xltm`; PowerPoint `.pptm`, `.ppsx`, `.potx` (read only; macros never run).
- **Columnar aliases:** Parquet `.parq`, `.pq`; Arrow stream `.arrows`.
- **SQLite relatives:** `.db3`, `.s3db`, `.sl3`, `.gpkg` (GeoPackage), `.sdb`.
- **Cursor:** `.cur`.
- **Audio:** `.amr`.
- **Archive relatives and packages:** `.cab`, `.txz`, `.tbz2`, `.tbz`, `.tzst`, `.jar`, `.war`, `.apk`, `.vsix`, `.whl`, `.nupkg`, `.xpi`, `.ear`, `.aar`, `.crx`, `.cbz`, `.kmz`, `.ipa`, `.appx`, `.msix`.
- **Any file:** the hex view and the preview page for every other file.

## 3.2 Purpose-Built Viewer Experiences

**As built.** The vision lists ten viewer experiences. Seven exist in some form (document, spreadsheet, presentation, Markdown, image, audio/video, archive, database, hex), one does not (3D). The tables below map each bullet of the vision to what exists, using the feature lists in `documentation/file-types/*.md`. Features that belong to every viewer (refresh, theme, Ask AI, print, links, hidden-content scan, review changes) are in `documentation/File-Types-Reference.md` section 4.

### Document Viewer (PDF, Word, ODT, RTF, EPUB, EML)

| Vision feature | Status | Evidence |
|---|---|---|
| Page navigation | PARTIAL | PDF: previous/next, page box, scroll modes vertical, horizontal, wrapped, single page, spreads (`src/webview/pdfView.js`, `pdfViewModes.js`; `test/pdfViewModes.test.js`). Word: continuous scroll, no page navigation. ODT, RTF, EPUB, EML: flowing text. |
| Zoom and search | PARTIAL | PDF: 20 percent to 320 percent, Fit, Ctrl+F search up to 5,000 matches, F3 (`test/e2e/pdf-view.e2e.mjs`). Word: 50 to 300 percent zoom and search with match case, up to 5,000 matches (`src/webview/docxTools.js`; `test/docxTools.test.js`). The older Word docs say "no zoom control"; the 2026-11-10 section of `documentation/file-types/documents.md` adds it. Other document types: no zoom, no search. |
| Thumbnails | PARTIAL | PDF only: thumbnail column, click to scroll (`src/webview/pdfView.js`). A slide thumbnail sidebar for PowerPoint is PLANNED (roadmap 3.2.12, 0.4.1). |
| Text selection and copying | BUILT | PDF text layer is real selectable text; Word, ODT, RTF, EPUB, EML are DOM text (`documentation/file-types/documents.md`). Caveat: a scanned PDF has no text layer and there is no OCR. |
| Document outline | PARTIAL | PDF outline (bookmarks, nested to 7 levels) and Word headings list (`src/webview/docxTools.js`). Not in ODT, RTF, EPUB. |
| Table of contents | PARTIAL | PDF outline serves as table of contents. The EPUB table of contents is not used. |
| Annotations and highlighting where supported | BUILT | PDF: highlight in 5 colours, underline, strikethrough, text box, drawing, image, form-field filling, undo and redo, saved as an incremental update that keeps every original byte (`src/webview/pdfAnnotate.js`, `pdfAnnotateCore.js`, `pdfMarkup.js`; `test/pdfAnnotate.test.js`, `test/pdfMarkupCore.test.js`, `test/e2e/pdf-annotate.e2e.mjs`, `test/e2e/pdf-markup.e2e.mjs`). Word: no highlight (button disabled), no comment editing (roadmap 3.2.9 NOT BUILDING). |
| Embedded image and table rendering | PARTIAL | PDF and Word render images and tables. ODT, RTF: not drawn. EPUB: images replaced by alternative text. EML: no inline images. |
| Page extraction and export | PARTIAL | PDF page tools: delete, rotate, extract with a page list such as `1-3, 5, 8-`, merge up to 19 other PDFs, reorder; results go to a Save dialog as a new file (`src/webview/pdfPagesUi.js`, `pdfPagesCore.js`; `test/pdfPagesCore.test.js`). Not built: export pages as PNG or JPG (PLANNED, roadmap 3.1.5, 0.4.1). Print goes through a temporary PDF opened in the operating system's PDF app (`src/printFile.ts`; `test/print.test.js`). |
| Document metadata inspection | PARTIAL | PDF: properties dialog with title, author, subject, keywords, creator, producer, dates, PDF version, page count, page size, file size (`src/webview/pdfDocInfo.js`; `test/pdfDocInfo.test.js`). EPUB: title and author. EML: headers. Word, ODT, RTF: no properties dialog. |

### Spreadsheet Viewer (XLSX, XLS, ODS, CSV, TSV)

| Vision feature | Status | Evidence |
|---|---|---|
| Multiple sheet navigation, sheet navigation | BUILT | Sheet tabs with arrow keys, Home, End; a tab change clears sort, filter and search (`src/webview/spreadsheetView.js`; `test/e2e/sheet-tools.e2e.mjs`). Adding, renaming or deleting sheets is PLANNED (roadmap 3.3.13, 0.5.0). |
| Formula and cached value inspection | PARTIAL | Formula bar shows the active cell's content; the grid shows the result stored in the file. The viewer does not calculate formulas; a formula typed by the user shows as `=FORMULA` text (`documentation/file-types/spreadsheets.md`). |
| Spreadsheet-style table presentation | BUILT | Row and column headers, selection, drag-resize; the grid draws only visible cells so a million-row sheet opens as fast as a small one (`src/webview/sheetWindow.js`, `sheetGrid.js`; `test/sheetWindow.test.js`, `test/e2e/sheet-virtual.e2e.mjs`). |
| Cell formatting | PARTIAL | `.xlsx`: fonts, sizes, colours, borders, alignment, wrap shown and editable. `.xls`, `.ods`, CSV: values only. Number formats, conditional formatting, charts and images are not drawn (roadmap 3.3.31, 3.3.32 BUILD LATER, 0.6.0). |
| Merged cell support | BUILT | Merged cells drawn and merge or unmerge in `.xlsx` (`src/webview/cellModel.js`; `test/cellModel.test.js`). |
| Sorting and filtering | BUILT | Sort ascending or descending by the active column and per-column text filter; the file is not changed; sorting and filtering progress shown for large sheets (`test/sheetTools.test.js`). A value-checklist filter menu is PLANNED (roadmap 3.3.7, 0.5.0). |
| Search | BUILT | Search box, up to 200,000 matches, Enter for next; find and replace panel with Match case, Entire cell, This sheet or All sheets (`src/webview/sheetTools.js`, `sheetToolsUi.js`; `test/sheetTools.test.js`). |
| Column statistics | PARTIAL | Status bar shows Count, Sum, Avg, Min, Max for a selection (`test/sheetTools.test.js`). A data Profile panel for CSV and TSV and for Parquet shows type, values present, missing, distinct, smallest and largest, with no histogram (`src/webview/dataProfile.js`, `profileView.js`; `test/data.test.js`). No mean, median or percentiles. |
| Freeze panes | PARTIAL | Freeze header row (row 1) only. Freeze first N rows and columns is PLANNED (roadmap 3.3.8, 0.4.1). |
| CSV / Excel export | BUILT | "Save a copy as" CSV, TSV, XLSX, JSON through the Save dialog, with a warning listing what is lost; copies of a CSV keep its encoding, byte order mark and line ending (`src/webview/sheetIO.js`; `test/sheetIO.test.js`). |

### Presentation Viewer (PPTX, ODP)

| Vision feature | Status | Evidence |
|---|---|---|
| Slide navigation | BUILT | Previous, Next, slide number box, PageUp, PageDown, Home, End (`src/webview/pptxNav.js`; `test/pptxNav.test.js`, `test/e2e/pptx.e2e.mjs`). `.odp`: scrolling cards only. |
| Fullscreen presentation | NOT PLANNED | The PowerPoint viewer has no slide show mode. Only Markdown has a slides mode (`documentation/file-types/presentations.md`, "Known limits"). No roadmap row. |
| Slide thumbnails | PLANNED | Roadmap 3.2.12, BUILD LATER, 0.4.1. |
| Text and image inspection | PARTIAL | Text shapes, pictures (PNG, JPEG, GIF, WebP, SVG, BMP), tables and grouped shapes are drawn; charts, SmartArt, embedded objects show "Unsupported content" (chart and SmartArt fidelity is PLANNED, roadmap 3.2.11, 0.6.0). |
| Embedded media preview | NOT PLANNED | No audio or video in slides is played. No roadmap row. |
| Slide extraction and export | PARTIAL | Speaker notes are shown and the headless reader returns slide text with a slide range (`src/extract/extractors/pptx.ts`; `test/extract/extractors.test.ts`). No export of slides as files. No roadmap row for export. |

### Markdown and Documentation Viewer

| Vision feature | Status | Evidence |
|---|---|---|
| Live Markdown rendering | PARTIAL | Rendered view with GitHub-style rules (marked + DOMPurify) and an edit mode with a toolbar. Not side by side: no live preview next to the editor (a split edit with synced scroll is PLANNED, roadmap 3.4.7, 0.5.0). Reloads when the file changes on disk (`src/webview/markdownView.js`, `md.js`; `test/markdown.test.js`). |
| Mermaid diagrams | BUILT | Fenced `mermaid` blocks drawn with security level strict, redrawn on theme change; standalone `.mmd` and `.mermaid` files (`src/webview/mdRich.js`; `test/mdrich.test.js`, `test/diagramFile.test.js`). Graphviz `dot` blocks also drawn (`src/webview/mdGraphviz.js`); PlantUML is not drawn (PLANNED, roadmap 3.4.10, 0.7.0, local renderer only). |
| Mathematical notation | BUILT | KaTeX inline, display and fenced `math` blocks, with trust off (`test/mdrich.test.js`). |
| Code highlighting | BUILT | highlight.js with token colours corrected to a 4.5:1 contrast ratio (`test/mdrich.test.js`). |
| Table rendering | BUILT | GitHub-style tables (`test/markdown.test.js`). |
| Internal anchor navigation | BUILT | GitHub-style heading ids prefixed `user-content-`, contents sidebar with the heading in view marked, in-page `#` links scroll (`src/webview/mdToc.js`; `test/mdrich.test.js`). |
| Local image and resource rendering | PARTIAL | Only `data:image/...` pictures are drawn; local and remote images become an "Image not shown" placeholder because nothing is fetched (`documentation/file-types/markdown-text-code.md`, "Known limits"). Relative links to other files do nothing. |
| GitHub-style documentation presentation | PARTIAL | GFM rules, tables, task-list checkboxes are not drawn (the `input` tag is removed, derived from the code, not run). Front matter shown as a collapsed table. Callouts, wiki links, footnotes are PLANNED (roadmap 3.4.3, 0.4.1). |

### Image Viewer

| Vision feature | Status | Evidence |
|---|---|---|
| Zoom and pan | BUILT | Buttons, keys (+, -, 0, arrows), Ctrl+wheel, drag; 5 percent to 3,200 percent; pixel-art smoothing off when each pixel covers two or more screen pixels (`src/webview/imageView.js`; `test/image.test.js`). |
| Rotate and fit-to-screen | PARTIAL | Fit to window and 1:1 built. Rotate is not in the image pane (the only rotate control in the repository is the PDF page rotate). Rotate and flip are PLANNED (roadmap 3.5.4, BUILD LATER, 0.5.0). |
| Image dimensions and resolution | PARTIAL | Pixel width and height shown; "resolution" in dots per inch is not shown. |
| EXIF and metadata | PARTIAL | JPEG only: camera, lens, taken, exposure, aperture, ISO, focal length, size in file, software. Other formats show format and dimensions only. TIFF shows raw tags in the details panel. PNG, XMP, IPTC text fields are read only by the hidden-content scan (`src/webview/hidden/imageScan.js`). |
| Transparency visualisation | NOT PLANNED | Not in the image pane's controls and no roadmap row. |
| Color profile information | NOT PLANNED | Not shown; no roadmap row. How colours are managed is left to the browser engine. |
| Pixel color sampling | NOT PLANNED | Not in the controls; no roadmap row. |
| Image comparison | PARTIAL | Review changes compares a picture with an earlier version of itself (PNG, JPEG, GIF, WebP, BMP): changed pixel count, side by side, swipe slider, difference heat map (`src/review/`, `src/webview/reviewCore.js`; `test/reviewCore.test.js`, `test/e2e/review.e2e.mjs`). Comparing two arbitrary images: not built. |
| Animated GIF playback | PARTIAL | A standard image element is used; playback is decided by the editor's browser engine and there is no pause control. Not verified in the viewer's code (`documentation/file-types/images.md`). |

### Audio and Video Viewer

| Vision feature | Status | Evidence |
|---|---|---|
| Playback controls, timeline navigation | PARTIAL | The editor's built-in player. The viewer adds no buttons or keys of its own; the exact control set is not verified in the repository (`documentation/file-types/audio-video.md`). |
| Playback speed | PARTIAL | Whatever the editor's player offers; the viewer adds no speed control. |
| Waveform visualisation | PLANNED | Roadmap 3.5.12, BUILD LATER, 0.6.0. |
| Subtitle support | NOT PLANNED | The viewer adds no captions beyond what the engine's player gives (`documentation/file-types/audio-video.md`, "Known limits"). No roadmap row. |
| Audio and video metadata | NOT PLANNED | ID3 tags are not read; no metadata view; the headless reader returns type and size only (`src/extract/extractors/binary.ts`). No roadmap row. |
| Codec and stream information | NOT PLANNED | Not shown; no roadmap row. |
| Frame navigation where supported | NOT PLANNED | Not present; no roadmap row. |

### 3D Viewer

| Vision feature | Status | Evidence |
|---|---|---|
| Interactive rotation and zoom, model inspection, mesh and geometry information, material and texture inspection, wireframe mode, lighting and rendering controls, model dimensions and statistics | NOT PLANNED | No 3D viewer in the code. `documentation/Overview.md` lists "3D models" as not built; `documentation/File-Types-Reference.md` section 5 says "No viewer". No roadmap row. |

### Archive Viewer

| Vision feature | Status | Evidence |
|---|---|---|
| Nested directory navigation | BUILT | Alphabetical tree with folders and files as buttons; nested archives open as a new level, up to 3 levels, with Back and a breadcrumb (`src/webview/zipView.js`; `test/archives.test.js`, `test/e2e/archives.e2e.mjs`). Expand all, collapse all and copy path are scheduled BUILD NOW (roadmap 3.6.3) but `documentation/file-types/archives.md` still lists them as "Not built" and the code was not checked for them. |
| File preview without extraction | BUILT | Text preview of the first 256 KB (cut to 50,000 characters) and image preview of PNG, JPEG, GIF, SVG, WebP up to 20 MB, entirely in memory (`src/webview/zipView.js`). Entries that are not text look like garbled text. |
| Archive metadata | PARTIAL | Name, size and date per entry; badges for symlink, unsafe path and duplicate name. No archive-level comment or format version. |
| Compression statistics | PARTIAL | Sum of declared sizes is checked as a zip-bomb guard (1,024 MB limit) but not displayed as statistics. Per-entry compressed size and ratio are not shown. |
| Selective extraction | BUILT | Checkboxes, Extract selected, Extract all, Save dialog for one file or a folder for several, path-safety checks on host and page, limits 5,000 entries, 64 MB per entry, 256 MB per request (`src/webview/archiveExtractUi.js`, `src/archiveExtract.ts`, `src/archivePaths.ts`; `test/archivePaths.test.ts`, `test/gapA.test.js`, `test/e2e/gap-a.e2e.mjs`). Extraction from inside a password-protected archive is not built. |
| Archive search | BUILT | Search box in the archive side panel (`#zip-search`; `documentation/file-types/archives.md`, "Search and extraction"; `test/gapA.test.js`). |

### Database Viewer (SQLite)

| Vision feature | Status | Evidence |
|---|---|---|
| SQLite database browsing | BUILT | Opened by sql.js (SQLite compiled to WebAssembly) in a worker; Data tab with paging 50/100/250, per-column sort, filter, cell detail panel, BLOB image preview up to 1 MB, JSON cell formatting (`src/webview/sqliteView.js`, `sqliteGrid.js`, `sqliteWorker.js`; `test/sqlite.test.js`, `test/e2e/sqlite.e2e.mjs`). Files up to 200 MB (whole file held in memory); larger files are NOT PLANNED (roadmap 3.7.8). |
| Table and view listing | BUILT | Object list of Tables, Views, Indexes with a name filter; row counts filled in the background up to 1,000,000 (`src/webview/sqliteView.js`). |
| Schema inspection | BUILT | Schema tab: stored definition, columns, foreign keys, indexes; Info tab: page size, pages, encoding, user version, application ID, journal mode, integrity check (`src/webview/sqliteInfo.js`; `test/sqliteInfo.test.js`, `test/e2e/sqlite-info.e2e.mjs`). |
| Row and column inspection | BUILT | Cell detail panel with Copy cell and Copy row; Ctrl+C and Ctrl+Shift+C; up to 200 columns shown (`src/webview/sqliteGrid.js`). |
| Read-only query interface | BUILT | SQL tab: one statement, read only (`SELECT`, `WITH`, `VALUES`, `EXPLAIN`, a list of read pragmas), `PRAGMA query_only = ON`, time limit 2 to 60 seconds with Cancel, 10,000 result rows, CSV export up to 100,000 rows (`test/sqlite.test.js`). Encrypted (SQLCipher) databases are not supported. Foreign-key click-through is PLANNED (roadmap 3.7.3, 0.4.1). |

### Binary and Hex Viewer

| Vision feature | Status | Evidence |
|---|---|---|
| Hexadecimal and ASCII columns | BUILT | Offset, byte columns, text column; 8, 16 or 32 bytes per row (`src/webview/hexView.js`; `test/hexView.test.js`, `test/e2e/hex.e2e.mjs`). |
| Offset navigation | BUILT | Go to offset (decimal or `0x`), Ctrl+G, links `#offset=0x1F40&length=16` (`src/webview/hexCore.js`; `test/hexCore.test.js`). |
| Byte selection | BUILT | Click, Shift+click, drag, Shift+movement, Ctrl+A; copy as hex, text, C array, Base64, Go, Java, JSON array, string literal, Intel HEX; 4 MB copy limit (`src/webview/hexExtra.js`; `test/hexExtra.test.js`). |
| Hex pattern search | BUILT | Search as hex bytes, UTF-8, ASCII, UTF-16 LE or BE; match case; previous or next; up to 1,000,000 matches; scanning in slices with progress (`test/hexCore.test.js`). Regex search is PLANNED (roadmap, hex upgrades, recommendation 6). |
| File header inspection | PARTIAL | A person reads the first bytes at offset 0 and uses the data inspector. No format-aware header decoding. |
| Large-file streaming | PARTIAL | The viewer draws only visible rows and scales scrolling, but the file is limited to 200 MB (and `maxFileSizeMB` for a non-streamed file). A page-by-page reader for larger files is PLANNED (roadmap 3.8.2, hex 0.6.0). |

### Other viewers built that the vision does not name

These exist and are not part of the vision's list in 3.2. See the "Also built" list above for the formats.

| Viewer | Status | Evidence |
|---|---|---|
| Columnar data viewer (Parquet, Arrow, Feather, Avro, JSON Lines) | BUILT | `src/webview/dataView.js`; windowed table, schema panel, row details tree, sort and filter up to 100,000 rows, export CSV or JSON up to 100,000 rows (`test/data.test.js`, `test/e2e/data.e2e.mjs`). |
| Font viewer | BUILT | `src/webview/fontView.js`; Specimen with size, weight and variable-font axis sliders, Glyphs, Characters, Details (`test/fontcore.test.js`). |
| draw.io diagram viewer | BUILT | `src/webview/drawioView.js`; pages, zoom 5 to 800 percent, search, SVG export; stencil shapes drawn as plain boxes, curved edges as straight lines (`test/drawio.test.js`, `test/e2e/drawio.e2e.mjs`). |
| Notebook viewer | BUILT | See section 3.1 K. |
| Preview page (fallback for every file) | BUILT | `src/webview/fallbackView.js`; never an error page; `test/e2e/formats.e2e.mjs`. |
| Review changes (compare against an earlier version) | BUILT | `src/review/`; `documentation/Review-Changes.md`; `test/review/`. Section 1 capability 7. |
| Hidden-content scan (comments, hidden sheets, invisible text, prompt-injection wording) | BUILT | `src/webview/hidden/`; `test/hidden/`. Not covered: media, fonts, columnar data, legacy `.doc` and `.ppt`. |
| Password-protected file support (PDF, Office 2007+, ODF 1.2, zip) | BUILT | `src/webview/cryptoCore.js`, `cryptoOffice.js`, `cryptoOdf.js`, `cryptoZip.js`; unlocked Office, ODF and zip documents are read only for good (`test/crypto*.test.js`, `test/e2e/passwords.e2e.mjs`). Not supported: 7z, RAR, legacy `.xls`, SQLCipher, Parquet encryption. |

The vision closes section 3 with "Each supported format should receive the most appropriate viewing experience rather than a generic text preview."

| Capability | Status | Evidence |
|---|---|---|
| Each supported format gets its most appropriate viewer, not a generic text preview | PARTIAL | True for the 107 registered patterns (14 dedicated viewers). Not true for the formats marked PARTIAL in section 3.1 as "preview only" or "hex only": those get a generic text preview or hex dump. The preview page is deliberately plain: no highlighting, no line numbers (`documentation/file-types/markdown-text-code.md`). |

---

## Differences found while writing this part

1. The pattern count differs between repository documents. `package.json` registers 107 patterns on the main editor (counted by script during this work). `documentation/File-Types-Reference.md` has 107 rows in its section 2 but its prose and some headers still say 86 and 95; `documentation/file-types/hex-and-other.md` says 74; `documentation/Master-Feature-Matrix.md` lists 95 patterns (its text says 74); `documentation/Roadmap-Decisions.md` says "74 extensions". This document uses 107.
2. `documentation/File-Types-Reference.md` section 5 (what is not supported) is older than the 2026-11-10 additions: it still says `.xlsm`, `.xltx`, `.dotx`, `.docm` are not registered, and `documentation/Overview.md` still lists "`.doc`, `.ppt`, `.xlsm`, `.dotx` and `.html`" as not registered. `package.json` now registers `.xlsm`, `.xltx`, `.xltm`, `.dotx`, `.dotm`, `.docm`, `.pptm`, `.ppsx`, `.potx`. This document follows `package.json`.
3. `documentation/file-types/documents.md` says the Word tab "has no zoom control"; its own 2026-11-10 addendum adds zoom, search, outline, comments and tracked changes (`src/webview/docxTools.js`). This document follows the addendum.
4. `documentation/file-types/archives.md` lists "expand all, collapse all, copy path" as not built, while `documentation/Roadmap-Decisions.md` row 3.6.3 schedules them BUILD NOW. They were not confirmed in the code; they are reported here as not built.
5. `documentation/Overview.md` says "Settings 7 and Commands 6" in its summary table; `documentation/File-Types-Reference.md` section 6.4 records `package.json` as having 25 settings and 12 commands (a later count in the same document says 29 settings and 13 commands). Not used further in this part.
6. The sentence "The contents do not look like a {type} file" has no test that names it (the string appears only in `src/webview/viewer.js` and `src/webview/i18n.js`), so the mismatch rows in section 2.3 are PARTIAL, not BUILT.

## Coverage summary

| Section | BUILT | PARTIAL | PLANNED | NOT PLANNED | Rows |
|---|---|---|---|---|---|
| 1 (1, 1.1, 1.2) | 12 | 9 | 0 | 3 | 24 |
| 2 (2 to 2.11) | 7 | 34 | 0 | 29 | 70 |
| 3.1 formats (A to K) | 45 | 72 | 4 | 7 | 128 |
| 3.2 viewers | 36 | 29 | 2 | 10 | 77 |
| Total | 100 | 144 | 6 | 49 | 299 |

Counts are rows of the tables above whose Status cell is exactly one of the four words, counted by script. Rows that name several capabilities or formats count once. The "Also built" list and the header block are not counted. Statuses rest on code and documents that were read and on test files that were confirmed to exist; the test suites were not run for this document.



# 4. Universal Developer File Inspector

**As built.** The product has no single "inspector" panel. The same ideas are spread over the hex view, the preview page that appears for files without a viewer, the image and font detail panels, and the hidden-content scan. File type is decided from content (signatures and a text test), not from the extension. The hex view is a complete read-only byte viewer with a data inspector. There is no hash tool, no entropy measure, no string extraction and no file-permission display.

## 4.1 File Identification & Detection

The viewer decides what a file is from its first bytes (`src/webview/formats.js`, `src/extract/detect.ts`). A file whose contents do not match its extension opens on the preview page with the message "The contents do not look like a {type} file. It may be damaged, or have the wrong extension." The preview page shows a type label and size. Text is told from binary by a 64 KB test: valid UTF-8 (or UTF-16 with a byte order mark), no NUL byte, fewer than 5 percent control characters.

| Capability | Status | Evidence |
|---|---|---|
| File Type Detection | BUILT | Content decides the viewer for PDF, Office, archives, images, fonts, databases, columnar data and media: `src/webview/formats.js`, `test/formats.test.js`, `documentation/File-Types-Reference.md`. |
| Magic Byte / File Signature Detection | BUILT | Named signatures: `SQLite format 3`, `PAR1`, `ARROW1`, `wOFF`, `ttcf`, gzip, 7z, rar, xz, zstd, cab, bzip2, tar at byte 257, zip: `documentation/file-types/databases.md`, `fonts.md`, `archives.md` (line 37), `columnar-data.md`. |
| MIME Type Identification | PARTIAL | A MIME type is set internally only for audio and video players (`audio/mp3`, `video/mp4` and so on) and for SVG (`image/svg+xml`). It is not shown to the user: `documentation/file-types/audio-video.md`. |
| Extension vs. Actual File Type Comparison | PARTIAL | A mismatch is detected and explained on the preview page, but there is no side-by-side "name says X, content says Y" report: `documentation/file-types/hex-and-other.md` (Reasons shown). |
| Unknown File Identification | PARTIAL | Unknown files get a type label, size, and a text or hex preview. No deeper identification: `documentation/file-types/hex-and-other.md` (The preview page), `src/extract/extractors/binary.ts`. |
| Binary vs. Text Detection | BUILT | 64 KB test described above: `documentation/file-types/markdown-text-code.md` (line 111), `src/webview/formats.js`. |
| Format Compatibility Detection | PARTIAL | Unsupported variants are named (for example Zip64 with a password, ORC, BigTIFF), and the viewer falls back to a preview. No general "can this tool open this file" check: `documentation/file-types/archives.md`, `columnar-data.md`, `documentation/Roadmap-Decisions.md` row 3.5.6. |
| File Format Validation | PARTIAL | Each viewer validates what it reads (tar header checksums, SQLite header, Avro snappy CRC) and reports a reason on failure. There is no standalone validator: `documentation/file-types/archives.md` (line 31), `columnar-data.md` (line 61). |
| Content-Type Inspection | NOT PLANNED | No roadmap document lists an HTTP-style content-type inspector. Content detection exists, but it is not presented as a content-type report. |

## 4.2 Metadata Inspector

| Capability | Status | Evidence |
|---|---|---|
| General File Metadata | PARTIAL | The preview page shows "Type" and "Size" only: `documentation/file-types/hex-and-other.md` (The preview page). |
| Creation and Modification Times | NOT PLANNED | No viewer shows file system dates. No roadmap document lists them. |
| File Size and Allocated Size | PARTIAL | File size is shown (preview page, image "Size in file", SQLite Info tab sizes in pages). Allocated size on disk is not shown. |
| Image EXIF Metadata | PARTIAL | JPEG only, a subset: camera, lens, date taken, exposure, aperture, ISO, focal length, pixel size, software. Other formats show dimensions. Headless extraction also reads EXIF and PNG text fields: `documentation/file-types/images.md` (The details panel), `src/webview/mediaView.js`, `src/webview/imageView.js`, `src/extract/extractors/image.ts`, `test/image.test.js`. |
| Document Properties | PARTIAL | PDF has a document properties dialog (`src/webview/pdfDocInfo.js`, roadmap row 3.1.12). The extractor lists Office and PDF properties for agents. No properties panel for Word, Excel or PowerPoint in the viewer. |
| Author and Creator Information | PARTIAL | PDF properties and the font Details tab (designer, manufacturer, copyright) show these. Not offered for other types: `documentation/file-types/fonts.md`, `src/webview/pdfDocInfo.js`. |
| Media Metadata | NOT PLANNED | The audio and video page states "no tags view (ID3 data is not read)". No roadmap row adds one: `documentation/file-types/audio-video.md`. |
| Audio and Video Codec Information | NOT PLANNED | The viewer hands the file to the editor's player and reads no codec data; headless extraction returns the type only: `documentation/file-types/audio-video.md`, `documentation/Master-Feature-Matrix.md`. |
| Font Metadata | BUILT | Details tab: family, style, full and PostScript names, version, designer, manufacturer, copyright, licence, outline type, glyph and character counts, units per em, ascender, descender, cap height. WOFF2 and TTC details are not read: `documentation/file-types/fonts.md`, `src/webview/fontCore.js`, `test/fontcore.test.js`. |
| Archive Metadata | PARTIAL | Entry names, sizes, and badges (symlink, unsafe path, duplicate name). No dates, permissions or comments: `documentation/file-types/archives.md` (lines 16 to 17). |
| Embedded Metadata Discovery | PARTIAL | The hidden-content scan reads EXIF, XMP and IPTC text, JPEG and GIF comments, PNG text chunks, GPS presence and data after the image end marker: `documentation/file-types/images.md` (line 54), `src/webview/hidden/imageScan.js`, `test/hiddenContent.test.ts`. |
| Metadata Export | NOT PLANNED | No metadata export exists and no roadmap row asks for one. |

## 4.3 Hex & Binary Inspector

The hex view is read only. It is opened by "Open as Hex", the "Open in hex view" button, or a link to a byte offset. Files up to 200 MB are supported.

| Capability | Status | Evidence |
|---|---|---|
| Hexadecimal Viewer | BUILT | Windowed grid of bytes, 8, 16 or 32 per row, scaled scrolling: `src/webview/hexView.js`, `src/webview/hexCore.js`, `test/hexView.test.js`, `test/hexCore.test.js`. |
| ASCII Representation | BUILT | Text column beside the bytes: `documentation/file-types/hex-and-other.md` (The grid). |
| Binary Representation | PARTIAL | The data inspector has a "Bits" row and a 16-bit binary row for the byte under the cursor. There is no binary-digit display of the whole grid: `documentation/file-types/hex-and-other.md` (data inspector, 2026-11-10 addition), `src/webview/hexExtra.js`, `test/hexExtra.test.js`. |
| Offset and Address Navigation | BUILT | Go to offset (decimal, `0x1F`, `1Fh`), Ctrl+G, arrow and page keys, Ctrl+Home and Ctrl+End, link form `#offset=0x1F40&length=16`: `documentation/file-types/hex-and-other.md`. |
| Byte Search and Selection | BUILT | Search by hex bytes, UTF-8, ASCII, UTF-16 LE or BE, case option, next and previous match, up to 1,000,000 matches; click, shift-click, drag and Ctrl+A selection: `documentation/file-types/hex-and-other.md`. Wildcard and regex search are PLANNED (roadmap row 3.8.6). |
| File Header and Footer Inspection | PARTIAL | Home and End jump to the start and end of the file, so first and last bytes can be read. There is no header or footer template: `documentation/file-types/hex-and-other.md` (Known limits). |
| Binary Structure Visualization | NOT PLANNED | The documents state "no structure templates". No roadmap row adds them. |
| Byte-Level Comparison | PARTIAL | Review changes lists changed byte ranges against an earlier version of the same file (64 MB scanned, 100,000 ranges), with a hex sample of both sides. A diff of two chosen files is PLANNED (roadmap row 3.8.3, 0.5.0): `src/review/binaryDiff.ts`, `documentation/Review-Changes.md`, `test/review/engines.test.ts`. |
| Binary Entropy Analysis | NOT PLANNED | No entropy measure in the code or documents, and no roadmap row. |
| Endianness Inspection | BUILT | The data inspector shows int8 to uint64, float32, float64 and more as little endian and big endian side by side, plus a Unix time row: `documentation/file-types/hex-and-other.md` (The data inspector), `test/hexExtra.test.js`. |
| String Extraction from Binary Files | NOT PLANNED | No "strings" feature exists. Hex search by text is the nearest tool. No roadmap row. |

## 4.4 Encoding & Text Inspector

Text files have no dedicated viewer by default. They open in the editor's own text editor and reach the viewer's preview page only through "Open With". Encoding tools exist in the CSV viewer and in the hidden-content scan.

| Capability | Status | Evidence |
|---|---|---|
| Character Encoding Detection | PARTIAL | Text is judged as UTF-8, or UTF-16 with a byte order mark. CSV and TSV have an automatic encoding choice plus a list of 14 encodings. Invalid UTF-8 is read as Windows-1252. No general detector for other text files: `documentation/file-types/markdown-text-code.md` (lines 55, 111), `documentation/Overview.md` (line 57). |
| UTF-8, UTF-16, UTF-32, ASCII | PARTIAL | UTF-8 and UTF-16 are handled; ASCII is a hex search mode; UTF-32 is not mentioned in the code documents. |
| BOM Detection | PARTIAL | The byte order mark is detected and written back unchanged on save. It is not displayed as a fact: `documentation/file-types/markdown-text-code.md` (line 55), `src/webview/formats.js`. |
| Line Ending Detection | PARTIAL | The dominant line ending (LF or CRLF) is detected and preserved on save. Not displayed; CR-only and mixed endings are not reported. |
| LF / CRLF / CR Inspection | PARTIAL | Same as above, LF and CRLF only. |
| Unicode Character Inspection | PARTIAL | The hex inspector decodes the UTF-8 character at the cursor, and the font viewer lists code points. There is no per-character inspector for text files. |
| Invisible Character Detection | BUILT | Hidden-content scan finds invisible and zero-width characters, Unicode tag characters, text direction controls, look-alike letters, and long runs of blank space: `src/webview/hidden/textScan.js`, `src/hiddenContent.ts`, `test/hiddenContent.test.ts`, `documentation/file-types/markdown-text-code.md` (line 132). |
| Null Byte Detection | PARTIAL | A NUL byte makes a file count as binary in the text test. It is not reported as a finding. |
| Encoding Conversion | PARTIAL | The CSV Format button re-reads a file in another encoding and shows it read only. The file is never rewritten in another encoding: `src/webview/csvDialect.js`, `documentation/Overview.md` (line 57). |
| Invalid Character Identification | PARTIAL | Invalid UTF-8 bytes are decoded as Windows-1252 rather than flagged. Invisible and direction characters are flagged by the scan. |

## 4.5 Integrity & Security Inspector

| Capability | Status | Evidence |
|---|---|---|
| MD5 Hash Generation | NOT PLANNED | No hash tool exists and no roadmap row asks for one. |
| SHA-1 Hash Generation | NOT PLANNED | Same. |
| SHA-256 Hash Generation | PARTIAL | SHA-256 is computed only inside Review changes for binary files over 16 MB, and only the first 8 bytes of the digest are shown: `src/review/binaryDiff.ts` (line 75), `documentation/Review-Changes.md`. Vendored libraries are pinned by SHA-256 in the build (`src/webview/libs/MANIFEST.json`), which is a build check, not a user feature. |
| SHA-512 Hash Generation | NOT PLANNED | No hash tool. |
| CRC32 Checksums | NOT PLANNED | No user-facing checksum. Archive and Avro readers verify CRCs internally (`documentation/file-types/columnar-data.md`, line 61). |
| File Integrity Verification | PARTIAL | Tar header checksums, Avro snappy CRC and SQLite `PRAGMA integrity_check` (Info tab button, at most 20 problems listed) are checked. There is no compare-to-known-hash feature: `documentation/file-types/archives.md` (line 31), `src/webview/sqliteInfo.js`, `test/sqliteInfo.test.js`. |
| Signature Verification where supported | NOT PLANNED | PDF signature verification is NOT BUILDING (roadmap row 3.1.18): a wrong green tick would mislead users. |
| Certificate Metadata Inspection | NOT PLANNED | No roadmap row. |
| File Permission Inspection | NOT PLANNED | No roadmap row. |
| Read-only and Hidden Attribute Inspection | NOT PLANNED | No file attribute display. (Hidden dot-entries inside archives are flagged by the archive scan, which is a different thing.) |
| Symlink Identification | PARTIAL | Archive entries that are symbolic links get a "symlink" badge and are skipped on extraction. File system symlinks are not identified: `documentation/file-types/archives.md` (line 17, line 75), `src/archivePaths.ts`. |
| Sensitive Information Detection | PARTIAL | The hidden-content scan flags instruction-like wording aimed at AI agents and hidden text. It does not look for secrets, keys or personal data. The scan is "a list of what was looked for, not proof that a file is safe": `documentation/Master-Feature-Matrix.md` (section 4), `src/webview/hidden/instructionPatterns.js`. |
| Potentially Dangerous File Identification | PARTIAL | Archive entries with unsafe paths (climbing out of the folder, absolute, reserved names) and nested archives are badged. Macro-enabled Office files open as data only and no macro runs. No general "dangerous file" verdict: `documentation/file-types/archives.md`, `documentation/Roadmap-Decisions.md` (rows 3.2.5 to 3.2.7), `test/archivePaths.test.ts`. |

---

# 5. Data & API Inspection Studio

**As built.** The product is strong on tabular data and databases (CSV and TSV, spreadsheets, Parquet, Arrow, Avro, JSON Lines, SQLite). It has no tree viewer for JSON, XML, YAML or TOML, and none of the API, HTTP or token tools. The roadmap refuses JSON, YAML and TOML tree viewers and the HAR viewer.

## 5.1 JSON / XML / YAML / TOML Studio

JSON, XML, YAML and TOML files open in the editor's own text editor by default. Through the preview page, valid JSON is printed with two-space indentation and shown as plain text. Roadmap rows 3.4.18 and 3.4.19 mark an XML tree viewer and JSON, YAML and TOML tree viewers as NOT BUILDING, because the text editor already handles them well and there is no demand evidence.

| Capability | Status | Evidence |
|---|---|---|
| Tree View and Structured View | PARTIAL | A nested-value tree exists for row details in JSON Lines and columnar data (limit 12 levels and 5,000 nodes in notebook output). There is no tree for a JSON, XML, YAML or TOML file: `documentation/Overview.md` (lines 45, 123), roadmap row 3.4.19. |
| Raw Text and Formatted View | PARTIAL | Valid JSON is pretty printed with two-space indentation on the preview page. Other formats are shown as stored: `documentation/file-types/markdown-text-code.md` (line 119). |
| Syntax Highlighting | NOT PLANNED | The preview page shows text "exactly as stored: no syntax highlighting". Highlighting exists for Markdown code blocks and notebooks only: `documentation/file-types/markdown-text-code.md` (line 118). |
| Automatic Formatting and Minification | PARTIAL | Pretty printing of valid JSON on the preview page only. No minify, and no formatting for XML, YAML or TOML. |
| Syntax Validation | PARTIAL | Invalid JSON is shown unformatted; no error list. |
| Schema Validation | NOT PLANNED | No roadmap row. |
| JSON Schema Support | NOT PLANNED | No roadmap row. |
| Path Navigation | NOT PLANNED | No tree, so no path bar. Row-level go-to exists for tables only (`#row=3&column=2`). |
| Key and Value Search | NOT PLANNED | Not provided for structured text. Search exists in tables, hex and archives. |
| Expand and Collapse Nodes | PARTIAL | The row detail tree in the data viewer can be expanded; there is no equivalent for JSON files. |
| JSONPath Querying | NOT PLANNED | No roadmap row. |
| XML XPath Inspection | NOT PLANNED | Roadmap row 3.4.18, NOT BUILDING. |
| Object and Array Statistics | NOT PLANNED | No roadmap row. |
| Structured Document Comparison | PARTIAL | Review changes compares JSON by key paths added, removed and changed (arrays by index, 200,000 nodes, depth 64) plus a line diff. XML and YAML get a line diff only: `src/review/jsonDiff.ts`, `documentation/Review-Changes.md`, `test/review/engines.test.ts`. |
| JSON, XML, YAML, and TOML Conversion | NOT PLANNED | No format-to-format conversion exists. Only spreadsheets convert (to CSV, TSV, XLSX, JSON). |

## 5.2 CSV / TSV / Tabular Data Studio

CSV and TSV share the spreadsheet grid (`src/webview/spreadsheetView.js`, `sheetGrid.js`). Files over 1 MiB open as a large text table. Parquet, Arrow, Feather, Avro and JSON Lines open in a separate windowed data viewer (`src/webview/dataView.js`) that reads only the rows on screen.

| Capability | Status | Evidence |
|---|---|---|
| Spreadsheet-Style Table Viewer | BUILT | `src/webview/sheetGrid.js`, `src/webview/dataView.js`, `test/sheetWindow.test.js`, `test/data.test.js`, `documentation/file-types/spreadsheets.md`. |
| Sorting and Filtering | BUILT | Sort and filter in spreadsheets; in the data viewer only up to 100,000 rows and 4,000,000 cells, larger files scroll and export but do not sort: `documentation/file-types/columnar-data.md` (lines 41, 45). |
| Column Search | PARTIAL | The data viewer has "Filter all N rows" for small tables and the sheet viewer has search. There is no search that targets one column by name. |
| Row and Column Navigation | BUILT | Grid keys, Ctrl+Home and Ctrl+End, link form `#row=3&column=2`: `documentation/Master-Feature-Matrix.md`. |
| Column Statistics | PARTIAL | The data profile shows, per column: type, values present, missing, distinct count and smallest and largest value. No mean, median, percentiles or histogram (roadmap row 3.7.12 lists them as planned work): `src/webview/dataProfile.js`, `src/webview/profileView.js`, `documentation/Overview.md` (line 125). |
| Null and Missing Value Detection | BUILT | Profile reports missing count and percent per column: `src/webview/dataProfile.js`, `test/sheetTools.test.js`. |
| Duplicate Row Detection | NOT PLANNED | Only per-column distinct counts exist. No row-level duplicate finder, and no roadmap row. |
| Data Type Inference | BUILT | Profile shows the inferred type of each column: `src/webview/dataProfile.js`. |
| Date and Number Recognition | PARTIAL | Type inference distinguishes numbers and dates in the profile. Per-column date interpretation (Unix, Excel serial and so on) is PLANNED for SQLite (row 3.7.4) and Parquet timestamps (row 3.7.17). |
| Statistical Summaries | PARTIAL | Smallest and largest only (see Column Statistics). |
| Data Profiling | BUILT | Profile button in the data viewer and in the sheet tools strip; reads at most 100,000 rows and 2 million cells, computed in the page, nothing leaves it: `documentation/file-types/spreadsheets.md` (section "gap-a"), `documentation/Overview.md` (line 125). |
| Sample and Full Dataset Views | PARTIAL | The viewers show a window of rows and an export range ("Rows 1-1000"); the profile states how many rows it used. There is no explicit sample toggle. |
| CSV and TSV Conversion | BUILT | "Save a copy as" writes CSV, TSV, XLSX or JSON through the Save dialog and never to the original: `src/webview/sheetIO.js`, `test/sheetIO.test.js`, `documentation/file-types/spreadsheets.md` (lines 40, 108 to 112). |
| CSV to JSON and JSON to CSV | PARTIAL | CSV to JSON works (a list of objects keyed by the first row). JSON to CSV does not: a `.json` file is not opened as a table. A `.jsonl` file opens as a read-only table, and columnar tables export CSV and JSON: `documentation/file-types/spreadsheets.md` (line 112), `src/webview/jsonlSource.js`. |
| Column Selection and Export | BUILT | Columnar data export of chosen rows and visible columns to CSV or JSON, 100,000 rows at a time: `documentation/file-types/columnar-data.md` (lines 23 to 24). |
| Large Dataset Virtualization | BUILT | Only visible rows are held in the page; Parquet reads only the row groups on screen; CSV over 1 MiB opens as a windowed text table: `src/webview/dataView.js`, `src/webview/dataSources.js`, `src/chunking.ts`, `test/data.test.js`. |

## 5.3 API & HTTP Inspector

Nothing in this subsection is built. HAR (HTTP Archive, a saved record of browser network traffic) is refused in roadmap row 3.4.19 because such files "invite sharing sensitive traffic logs". A `.http` REST client is refused in row 3.4.21 because it makes network requests, which breaks the offline promise. Reading a saved file would not break that promise, but no roadmap document schedules it.

| Capability | Status | Evidence |
|---|---|---|
| HAR Viewer | NOT PLANNED | Roadmap row 3.4.19, NOT BUILDING. |
| HTTP Request and Response Inspection | NOT PLANNED | No roadmap row. |
| Request Headers and Payloads | NOT PLANNED | No roadmap row. |
| Response Headers and Bodies | NOT PLANNED | No roadmap row. |
| Status Code Identification | NOT PLANNED | No roadmap row. |
| Request Timing and Performance | NOT PLANNED | No roadmap row. |
| Redirect Chain Inspection | NOT PLANNED | No roadmap row. |
| Cookies and Authentication Metadata | NOT PLANNED | No roadmap row. |
| API Collection Browser | NOT PLANNED | No roadmap row. |
| OpenAPI / Swagger Explorer | NOT PLANNED | No roadmap row. |
| GraphQL Schema Explorer | NOT PLANNED | No roadmap row. |
| GraphQL Query and Response Viewer | NOT PLANNED | No roadmap row. |
| SOAP and XML Response Viewer | NOT PLANNED | XML viewer refused, roadmap row 3.4.18. |
| Webhook Payload Inspector | NOT PLANNED | No roadmap row. |
| API Request Collection Comparison | NOT PLANNED | No roadmap row. |
| Request and Response Export | NOT PLANNED | No roadmap row; the `.http` client is refused (row 3.4.21). |

## 5.4 Authentication & Token Inspector

Nothing in this subsection is built. The vision spec requires masking and honest labelling of decoded tokens; that requirement has no code to apply to yet. No document in the repository mentions JWT, OAuth configuration, certificate chains or public-key inspection.

| Capability | Status | Evidence |
|---|---|---|
| JWT Decoder | NOT PLANNED | Not in any roadmap document. |
| JWT Header and Payload Inspection | NOT PLANNED | Not in any roadmap document. |
| Token Expiration and Claim Inspection | NOT PLANNED | Not in any roadmap document. |
| OAuth Configuration Inspection | NOT PLANNED | Not in any roadmap document. |
| API Key Configuration Inspection | NOT PLANNED | Not in any roadmap document. |
| Cookie Inspection | NOT PLANNED | Not in any roadmap document. |
| URL and Query Parameter Inspector | NOT PLANNED | Not in any roadmap document. (The product parses its own deep links, which is unrelated.) |
| Base64 and URL Encoding Tools | PARTIAL | The hex view's "Copy in this format" can produce Base64 from selected bytes. No decoder and no URL encoding tool: `documentation/file-types/hex-and-other.md` (2026-11-10 addition), `src/webview/hexExtra.js`. |
| Certificate Chain Inspection | NOT PLANNED | Not in any roadmap document. |
| Public-Key Metadata Inspection | NOT PLANNED | Not in any roadmap document. |

## 5.5 Database Inspector

SQLite files (`.db`, `.sqlite`, `.sqlite3`, `.db3`, `.s3db`, `.sl3`, plus `.gpkg` and `.sdb`) open in a viewer with Data, Schema, SQL and Info tabs. The database is opened by sql.js (SQLite compiled to WebAssembly) inside a worker that can be stopped, so a bad query cannot freeze the page. Only one read statement is allowed per run (SELECT, WITH, VALUES, EXPLAIN, or a read-only PRAGMA). Limits: 200 MB file, 120 seconds to open, 100,000 rows and 32 MB per export.

| Capability | Status | Evidence |
|---|---|---|
| SQLite Browser | BUILT | `src/webview/sqliteView.js`, `sqliteCore.js`, `sqliteGrid.js`, `sqliteWorker.js`, `test/sqlite.test.js`, `documentation/file-types/databases.md`. |
| DuckDB Browser | PLANNED | DuckDB-WASM as a SQL engine over Parquet and CSV is BUILD LATER, release 0.7.0 (roadmap row 3.7.10). Opening a `.duckdb` database file is not described. |
| Database File Identification | BUILT | The first 16 bytes must be `SQLite format 3` plus a zero byte, so a renamed database opens correctly and a non-database does not: `documentation/file-types/databases.md` (line 7). |
| Database Schema Explorer | BUILT | Schema tab: type, stored `CREATE` text, columns (name, type, not null, default, primary key), foreign keys, indexes: `documentation/file-types/databases.md` (line 39). |
| Table and View Listing | BUILT | Lists of Tables, Views and Indexes with row counts filled in the background: `documentation/file-types/databases.md` (line 16). |
| Row and Column Inspection | BUILT | Data tab grid with detail panel (text up to 20,000 characters, BLOB size and image type, JSON cells shown formatted): `documentation/file-types/databases.md` (line 37). |
| SQL Query Viewer and Formatter | PARTIAL | The SQL tab runs one read-only statement and shows the result (Ctrl+Enter). There is no SQL formatter: `src/webview/sqliteView.js`, `documentation/file-types/databases.md` (line 52). |
| Table Search and Filtering | BUILT | Object filter and table filter, sort by column: `documentation/Master-Feature-Matrix.md` (SQLite row). |
| Index and Foreign Key Inspection | PARTIAL | Foreign keys and indexes are listed per table on the Schema tab. Clicking a foreign key to jump to the referenced row is PLANNED (roadmap row 3.7.3, 0.4.1). |
| Database Size Analysis | PARTIAL | Info tab: page size, pages, size of all pages, unused pages. No per-table size breakdown: `src/webview/sqliteInfo.js`, `test/sqliteInfo.test.js`. |
| Export Tables to CSV / JSON | PARTIAL | CSV export of a table (with current filter and sort) or of a query result, 100,000 rows and 32 MB. JSON export is PLANNED (roadmap row 3.7.6, 0.5.0): `documentation/file-types/databases.md` (lines 31, 49, 64). |
| Read-Only Database Mode by Default | BUILT | Only read statements are allowed, so the file cannot change. Opt-in editing is PLANNED for 0.6.0 (roadmap row 3.7.1): `documentation/file-types/databases.md` (line 52). |

---

# 6. Developer Diagnostics & Observability Studio

**As built.** No part of this section has dedicated tooling. Log, report and trace files open in the editor's own text editor. The viewer's preview page can show a text file, and live refresh reloads a changed file, but nothing understands log severity, stack traces, test results, coverage or profiles. No document in the repository, including the competitor analysis and the roadmap decisions, plans any of these. They are reported below as NOT PLANNED because they are outside the scope the roadmap documents define, not because a decision against them was recorded (the one recorded refusal is the HAR viewer, row 3.4.19).

## 6.1 Log Explorer

| Capability | Status | Evidence |
|---|---|---|
| Structured Log Viewer | NOT PLANNED | No roadmap row. |
| Plain Text Log Viewer | PARTIAL | A `.log` file can be opened through the any-file editor and shown as a text preview (first 200 KB, "Show more" adds 200 KB). No log-aware features: `documentation/file-types/hex-and-other.md` (The preview page). |
| JSON Log Viewer | PARTIAL | A `.jsonl` or `.ndjson` file opens as a read-only table, one row per line, with a row detail tree. It does not know log fields such as level or timestamp: `src/webview/jsonlSource.js`, `documentation/Overview.md` (line 123). |
| Severity-Based Filtering | NOT PLANNED | No roadmap row. |
| Timestamp Recognition | NOT PLANNED | No roadmap row. |
| Log Highlighting | NOT PLANNED | The text preview has no highlighting (`documentation/file-types/markdown-text-code.md`, line 118). |
| Keyword and Regex Search | NOT PLANNED | No search in the text preview. (Hex and archive viewers have their own search.) |
| Live Log Refresh | PARTIAL | A changed file reloads and keeps the place (setting `autoRefresh`). It is a reload, not a follow-the-end tail: `src/liveRefresh.ts`, `src/documentWatcher.ts`, `documentation/Master-Feature-Matrix.md` (section 1). |
| Error and Warning Extraction | NOT PLANNED | No roadmap row. |
| Grouping by Timestamp or Severity | NOT PLANNED | No roadmap row. |
| Stack Trace Detection | NOT PLANNED | No roadmap row. |
| Multi-File Log Comparison | NOT PLANNED | No two-file comparison exists (see section 9). |
| Log Export | NOT PLANNED | No roadmap row. |

## 6.2 Stack Trace & Error Inspector

| Capability | Status | Evidence |
|---|---|---|
| Stack Trace Formatting | NOT PLANNED | No roadmap row. |
| Error and Exception Extraction | NOT PLANNED | No roadmap row. |
| File and Line Number Navigation | NOT PLANNED | No roadmap row. (The product's own `#L40` link form is for Markdown and text places, not stack frames.) |
| Error Grouping | NOT PLANNED | No roadmap row. |
| Nested Exception Inspection | NOT PLANNED | No roadmap row. |
| Source Map Awareness | NOT PLANNED | No roadmap row. |
| Stack Trace Copying | NOT PLANNED | No roadmap row. |
| Error Context Extraction | NOT PLANNED | No roadmap row. |
| Common Runtime Error Identification | NOT PLANNED | No roadmap row. |

## 6.3 Test Report Explorer

| Capability | Status | Evidence |
|---|---|---|
| JUnit XML Viewer | NOT PLANNED | An XML viewer is refused (roadmap row 3.4.18). |
| NUnit and xUnit Report Viewer | NOT PLANNED | No roadmap row. |
| Jest and Vitest Results | NOT PLANNED | No roadmap row. |
| Playwright Test Reports | NOT PLANNED | No roadmap row. |
| Cypress Reports | NOT PLANNED | No roadmap row. |
| Test Suite Hierarchy | NOT PLANNED | No roadmap row. |
| Passed / Failed / Skipped Statistics | NOT PLANNED | No roadmap row. |
| Failure Details | NOT PLANNED | No roadmap row. |
| Execution Duration | NOT PLANNED | No roadmap row. |
| Flaky Test Identification where historical data exists | NOT PLANNED | No roadmap row. |

## 6.4 Code Coverage & Profiling

| Capability | Status | Evidence |
|---|---|---|
| LCOV Viewer | NOT PLANNED | No roadmap row. |
| Cobertura Viewer | NOT PLANNED | No roadmap row. |
| Coverage Statistics | NOT PLANNED | No roadmap row. |
| Covered / Uncovered Line Information | NOT PLANNED | No roadmap row. |
| Function and Branch Coverage | NOT PLANNED | No roadmap row. |
| CPU Profile Inspection | NOT PLANNED | No roadmap row. |
| Heap Snapshot Metadata | NOT PLANNED | No roadmap row. |
| Memory Profile Inspection | NOT PLANNED | No roadmap row. |
| Performance Trace Timeline | NOT PLANNED | No roadmap row. |
| Profile Comparison | NOT PLANNED | No roadmap row. (`src/webview/profileView.js` is the data profile of table columns, unrelated to performance profiles.) |

## 6.5 Security & Diagnostic Reports

| Capability | Status | Evidence |
|---|---|---|
| SARIF Viewer | NOT PLANNED | No roadmap row. |
| Vulnerability Report Inspection | NOT PLANNED | No roadmap row. |
| Dependency Audit Report Viewer | NOT PLANNED | No roadmap row. |
| Static Analysis Report Explorer | NOT PLANNED | No roadmap row. |
| Linter Report Viewer | NOT PLANNED | No roadmap row. |
| Compiler Diagnostic Collection | NOT PLANNED | No roadmap row. |
| Build Failure Report Viewer | NOT PLANNED | No roadmap row. |
| Crash Report Metadata Inspection | NOT PLANNED | No roadmap row. |

## 6.6 Network & Protocol Diagnostics

| Capability | Status | Evidence |
|---|---|---|
| HAR Timeline | NOT PLANNED | Roadmap row 3.4.19, NOT BUILDING. |
| HTTP Trace Inspection | NOT PLANNED | No roadmap row. |
| DNS and Network Diagnostic Logs | NOT PLANNED | No roadmap row. |
| WebSocket Message Log Inspection | NOT PLANNED | No roadmap row. |
| Packet Capture Inspection where supported | NOT PLANNED | No roadmap row. |
| Request and Response Comparison | NOT PLANNED | No roadmap row. |
| Protocol Buffer Message Inspection when schemas are available | NOT PLANNED | No roadmap row. |

---

# 7. Archive, Package & Artifact Explorer

**As built.** A single archive viewer opens 21 extensions: `.zip`, `.jar`, `.war`, `.apk`, `.vsix`, `.whl`, `.nupkg`, `.xpi`, `.tar`, `.gz`, `.tgz`, `.7z`, `.rar`, `.cab`, `.xz`, `.txz`, `.bz2`, `.tbz2`, `.tbz`, `.zst`, `.tzst`. It lists entries, previews text and pictures without extracting, opens nested archives up to 3 levels, and extracts selected or all entries to disk with path-safety checks. It cannot create or edit archives and has no package or dependency intelligence. Source: `src/webview/zipView.js`, `archiveBackend.js`, `archiveCore.js`, `archiveExtractCore.js`, `archiveExtractUi.js`, `src/archiveExtract.ts`, `src/archivePaths.ts`.

## 7.1 Archive Management

Limits that apply: 5,000 entries; archives that declare more than 1,024 MB of content are refused as a likely decompression bomb (a tiny file that expands to a huge one); 64 MB per nested level; gzip results capped at 100 MB and zstd at 64 MB.

| Capability | Status | Evidence |
|---|---|---|
| Browse ZIP, TAR, 7Z, RAR, GZIP, BZIP2, XZ, and Zstandard where supported | BUILT | All eight listed: zip (JSZip), tar (own reader), gz, zst (fzstd), and 7z, rar, cab, xz, bz2 through libarchive in a worker. Single-file `.xz` and `.bz2` are PLANNED (roadmap row 3.6.10): `documentation/file-types/archives.md`, `src/webview/archiveBackend.js`, `src/webview/libs/libarchive-worker.js`, `test/archives.test.js`. |
| Nested Archive Exploration | BUILT | "Open as archive" button, up to 3 levels, 64 MB per level: `documentation/file-types/archives.md` (lines 22, 47). |
| Preview Files Without Extraction | BUILT | Text entries and PNG, JPEG, GIF, SVG and WebP entries up to 20 MB are previewed in the page: `documentation/file-types/archives.md` (line 20). |
| Selective File Extraction | BUILT | Checkboxes on rows, "Extract selected", unsafe names refused and listed as skipped: `src/webview/archiveExtractUi.js`, `src/webview/archiveExtractCore.js`, `src/archiveExtract.ts`, `test/archivePaths.test.ts`, `documentation/file-types/archives.md` (lines 69 to 80). |
| Full Archive Extraction | BUILT | "Extract all", 5,000 entries, 64 MB per entry, 256 MB per request. Merge-or-replace on conflicts is described in roadmap row 3.6.2 as part of the same package; extraction from inside a password-protected archive is not built: `documentation/file-types/archives.md` (lines 73 to 81). |
| Archive Creation | NOT PLANNED | "No archive creation or editing" (`documentation/file-types/archives.md`, line 67). Adding or deleting files in a zip is refused in roadmap row 3.6.7 because of corruption risk. |
| Archive Compression | NOT PLANNED | Same reason as creation. |
| Compression Level Selection | NOT PLANNED | Same reason as creation. |
| Archive Metadata | PARTIAL | Entry names, sizes and badges only (see section 4.2). |
| Compression Ratio Analysis | PARTIAL | A compression-ratio check is made in headless extraction as a bomb guard, and the declared-size total is checked before inflating. No ratio is displayed to the user: `documentation/file-types/archives.md` (lines 45, 64), `src/extract/extractors/archive.ts`. |
| Archive Content Search | PARTIAL | A search box filters entries by name. Searching inside file contents is not built: `documentation/file-types/archives.md` (line 73). |
| Archive Comparison | PARTIAL | Review changes compares entry lists (added, removed, size changed) of an archive against its previous version, Git HEAD or last saved copy. Two arbitrary archives cannot be compared: `src/review/listDiff.ts`, `documentation/Review-Changes.md`. |
| Archive Integrity Testing | PARTIAL | Tar header checksums are verified and damaged gzip or zstd streams produce an error. There is no "test archive" command: `documentation/file-types/archives.md` (lines 31, 33). |
| Archive Structure Inspection | BUILT | Alphabetical tree with folders, sizes and badges for symlinks, unsafe paths and duplicate names: `documentation/file-types/archives.md` (lines 16 to 17). |

## 7.2 Developer Package Explorer

Package formats that are zip files or tar files open in the archive viewer as ordinary archives. No package-specific view exists (no manifest panel, no signature check).

| Capability | Status | Evidence |
|---|---|---|
| JAR Explorer | PARTIAL | `.jar` opens as a zip archive. A JAR info line (Java version, Main-Class) is PLANNED (roadmap row 3.6.12, 0.4.1): `package.json` (customEditors patterns), `documentation/Master-Feature-Matrix.md` (ZIP-based packages row). |
| WAR and EAR Explorer | PARTIAL | `.war` opens as a zip. `.ear` registration is listed in the same package of work as other zip aliases (roadmap row 3.6.8) and `package.json` carries an `*.ear` pattern, but the family document `archives.md` lists 21 extensions and does not include it, so `.ear` is not evidenced as tested: `package.json`, `documentation/file-types/archives.md` (line 5). |
| APK and AAB Package Explorer | PARTIAL | `.apk` opens as a zip. `.aab` is not mentioned anywhere. |
| IPA Metadata and Package Inspection | PARTIAL | `.ipa` is registered as a zip alias in `package.json` (roadmap row 3.6.8). No metadata inspection (no plist reading). |
| NPM Package Tarball Explorer | PARTIAL | `.tgz` opens as a gzip-wrapped tar and lists its entries. `package.json` inside is read as text, with no package-aware view: `documentation/file-types/archives.md` (line 32). |
| Python Wheel and Source Distribution Explorer | PARTIAL | `.whl` opens as a zip; an sdist `.tar.gz` opens as gzip-wrapped tar. No metadata view. |
| Rust Crate Explorer | NOT PLANNED | `.crate` is not registered and no roadmap row names it. (A gzip-wrapped tar is recognised by content through the any-file editor, but no crate view exists.) |
| Ruby Gem Explorer | NOT PLANNED | `.gem` is not registered; no roadmap row. |
| NuGet Package Explorer | PARTIAL | `.nupkg` opens as a zip. No nuspec view. |
| VSIX Package Explorer | PARTIAL | `.vsix` opens as a zip. No manifest view. |
| DEB and RPM Package Inspection | NOT PLANNED | The documents list "no support for ISO, DMG, DEB, RPM" (`documentation/file-types/archives.md`, line 67). `.dmg` is NOT BUILDING (roadmap row 3.6.9, needs a native helper). |
| Container Image Archive Inspection where supported | NOT PLANNED | A `docker save` file is a tar and would list as plain entries, but there is no layer or manifest view and no roadmap row. |

## 7.3 Dependency & Package Intelligence

Nothing in this subsection is built. Manifests and lockfiles such as `package.json`, `Cargo.lock` or `go.sum` open in the editor's own text editor. No document in the repository plans a dependency tree, license inspection or inventory export. (`documentation/Dependency-Review.md` is the product's own review of the libraries it bundles, not a feature.)

| Capability | Status | Evidence |
|---|---|---|
| Package Manifest Inspection | NOT PLANNED | No roadmap row. |
| Package Lockfile Analysis | NOT PLANNED | No roadmap row. |
| Dependency Tree Visualization | NOT PLANNED | No roadmap row. |
| Direct and Transitive Dependency Identification | NOT PLANNED | No roadmap row. |
| Package Version Comparison | NOT PLANNED | No roadmap row. |
| Dependency Metadata Extraction | NOT PLANNED | No roadmap row. |
| License Information Inspection | NOT PLANNED | No roadmap row. |
| Package Size Analysis | NOT PLANNED | Archive entry sizes are visible, but no package-level analysis. |
| Package Integrity Checks | NOT PLANNED | No roadmap row. |
| Dependency Inventory Export | NOT PLANNED | No roadmap row. |
| Supported manifests and lockfiles list (21 file names from `package.json` to `packages.lock.json`) | NOT PLANNED | None of the 21 is parsed. |

---

# 8. Media, Design & Asset Studio

**As built.** Images, fonts and basic audio and video playback are built. Images open in one pane with zoom, pan, a details panel and (for JPEG) an EXIF subset. The font viewer is the most complete part of this section. Nothing exists for 3D models, sprite sheets, color palettes or media conversion, and the roadmap refuses image editing, ffmpeg-based video formats and native helpers.

## 8.1 Image & Graphics Studio

Twelve image extensions share one pane (`src/webview/imageView.js`, `rasterView.js`, `imgFormats.js`): PNG, JPEG, GIF, WebP, BMP, ICO, AVIF and SVG are drawn by the editor's web engine; TIFF, PSD and ICNS are decoded by the viewer first. `.cur` and `.apng` were added on 2026-11-10.

| Capability | Status | Evidence |
|---|---|---|
| Workspace Image Gallery | NOT PLANNED | A folder gallery with thumbnails is NOT BUILDING (roadmap rows 3.2.18 and the gallery note in 3.5.3). Next and previous image inside a folder is PLANNED for 0.4.1 (row 3.5.3). |
| Thumbnail Generation | NOT PLANNED | Tied to the folder gallery refused above. |
| Image Dimension Inspection | BUILT | "Size" shows width x height; the details panel repeats it; headless extraction reads dimensions for PNG, JPEG, GIF, WebP, BMP, TIFF, ICO and ISO-media: `documentation/file-types/images.md`, `src/extract/extractors/image.ts`, `test/image.test.js`. |
| Image Metadata Viewer | PARTIAL | Details panel: dimensions, size in file, and for JPEG the EXIF subset; PSD shows a read-only layer list with colour mode, bit depth and channels. PNG, WebP and GIF show dimensions only in the viewer (their text fields are read by the scan and by headless extraction): `documentation/file-types/images.md` (lines 37 to 45, 101), `src/webview/mediaView.js`. |
| EXIF Inspection | PARTIAL | JPEG only, a subset of tags. GPS location is flagged by the scan but not shown as coordinates: `documentation/file-types/images.md`, `documentation/Master-Feature-Matrix.md`. |
| Color Palette Extraction | NOT PLANNED | No roadmap row. |
| Pixel Color Picker | NOT PLANNED | No roadmap row. A pixel value readout is refused (row 3.5.7). |
| Transparency Inspector | NOT PLANNED | No roadmap row. |
| Image Comparison | PARTIAL | Review changes compares a picture with its earlier version pixel by pixel in the page (PNG, JPEG, GIF, WebP, BMP; skipped above 50 megapixels): `src/review/imageInfo.ts`, `src/webview/reviewCore.js`, `documentation/Review-Changes.md`. Two arbitrary images cannot be compared. |
| Side-by-Side Comparison | PARTIAL | Side by side, Swipe slider and Difference heat map views, again against an earlier version of the same file: `documentation/file-types/images.md` (line 55). |
| Image Format Conversion | NOT PLANNED | No export from the image pane. Row 3.5.4 refuses filters and annotation; conversion has no row. |
| Image Resizing | NOT PLANNED | Image editing is refused (row 3.5.4). |
| Image Compression | NOT PLANNED | Same. |
| Image Cropping and Rotation | PLANNED | Rotate and flip only, BUILD LATER at 0.5.0 (roadmap row 3.5.4). Cropping is refused. |
| SVG Visual and Source Inspection | PARTIAL | SVG is drawn as a picture with scripts and external fetches blocked. Source is read through "Open as Text"; the hidden-content scan reads SVG as XML. No side-by-side source and visual view: `documentation/file-types/images.md` (lines 75 to 79), `src/webview/hidden/markupScan.js`. |
| SVG Optimization | NOT PLANNED | Editing SVG is refused (row 3.4.16). |
| Sprite Sheet Preview | NOT PLANNED | No roadmap row. |
| Animated GIF and APNG Viewer | PARTIAL | `.gif`, `.webp` and `.apng` are drawn by the browser engine, so they animate if the engine animates them. There is no pause, frame step or frame list: `documentation/file-types/images.md` (lines 65, 121). |
| Image Contact Sheet Generation | NOT PLANNED | No roadmap row. |

## 8.2 Audio & Video Studio

Audio and video open in the editor's own player: `.mp3`, `.wav`, `.mp4`, `.mov`, `.webm`, plus `.ogg`, `.flac`, `.m4a`, `.aac`, `.aiff`, `.amr` added on 2026-11-10. Files are streamed from disk, so size is not limited by memory. Playback depends on the codecs of the editor's engine. Source: `src/webview/mediaView.js`, `documentation/file-types/audio-video.md`.

| Capability | Status | Evidence |
|---|---|---|
| Media Preview | BUILT | Player with the engine's controls, no autoplay, cleanup on close, preview page on failure: `src/webview/mediaView.js`, `documentation/file-types/audio-video.md`. |
| Audio Waveform Visualization | PLANNED | BUILD LATER, release 0.6.0 (roadmap row 3.5.12). The documents state "no waveform". |
| Video Timeline | NOT PLANNED | Only the engine's seek bar exists. No roadmap row. |
| Frame Navigation | NOT PLANNED | No roadmap row. |
| Subtitle Preview | NOT PLANNED | The documents state no captions beyond the engine's player. No roadmap row. |
| Audio and Video Metadata | NOT PLANNED | ID3 tags are not read. Headless extraction returns the type only. |
| Codec Information | NOT PLANNED | Not read. |
| Resolution and Bitrate Inspection | NOT PLANNED | Not read. |
| Media Duration and Stream Information | NOT PLANNED | The engine's player shows duration; the viewer reads no stream data. |
| Audio Format Conversion where supported | NOT PLANNED | Video formats needing ffmpeg and any native helper are refused (roadmap row 3.5.11). No conversion exists. |
| Video Frame Extraction | NOT PLANNED | No roadmap row. |

## 8.3 Font Studio

Five extensions (`.ttf`, `.otf`, `.woff`, `.woff2`, `.ttc`) open in a font viewer with four tabs: Specimen, Glyphs, Characters and Details. Font data is read defensively and the page allows no code from the font. Limit: 64 MB. Source: `src/webview/fontView.js`, `src/webview/fontCore.js`, `test/fontcore.test.js`, `documentation/file-types/fonts.md`. Roadmap row 3.5.13 records that the font viewer already exceeds the competitors reviewed.

| Capability | Status | Evidence |
|---|---|---|
| Font Preview | BUILT | Specimen tab drawn from the file itself: `documentation/file-types/fonts.md`. |
| Typography Sample Generator | PARTIAL | Specimen tab has editable sample text (default pangram, up to 5,000 characters), size slider (8 to 200) and weight slider (100 to 900). No preset sample sets or export. |
| Font Family and Style Inspection | BUILT | Details tab: family, style, full and PostScript names, version, outline type. |
| Glyph Viewer | BUILT | Glyphs tab: every glyph (up to 65,535) as vector outlines in a keyboard-navigable grid with a detail line. |
| Unicode Character Mapping | BUILT | Characters tab lists every mapped character (up to 200,000) with code points; for WOFF2 and TTC a Unicode block selector is used instead. |
| Font Metadata | BUILT | See section 4.2. WOFF2 and TTC details are not read. |
| Font Comparison | NOT PLANNED | Listed under known limits ("no font comparison"); roadmap row 3.5.13 records nothing to build. |
| Local Font Identification | NOT PLANNED | The viewer does not install fonts or read installed fonts. No roadmap row. |

## 8.4 3D & Game Asset Studio

Nothing in this subsection is built. No 3D model format (glTF, GLB, OBJ, FBX, STL), game asset format or texture atlas format is registered, and no roadmap document names one. The nearest existing features are the PSD layer list, the ICNS icon size picker and the TIFF page picker, which are not game-asset tools.

| Capability | Status | Evidence |
|---|---|---|
| Interactive 3D Model Viewer | NOT PLANNED | No roadmap row. |
| Mesh Inspection | NOT PLANNED | No roadmap row. |
| Geometry Statistics | NOT PLANNED | No roadmap row. |
| Material and Texture Preview | NOT PLANNED | No roadmap row. |
| Wireframe Visualization | NOT PLANNED | No roadmap row. |
| Model Dimension Inspection | NOT PLANNED | No roadmap row. |
| Model Comparison | NOT PLANNED | No roadmap row. |
| 3D Model Conversion where supported | NOT PLANNED | No roadmap row. |
| Game Asset Directory Explorer | NOT PLANNED | No roadmap row; the folder gallery was refused (row 3.2.18). |
| Texture and Sprite Sheet Inspection | NOT PLANNED | No roadmap row. |

---

# 9. File Comparison & Version Intelligence

**As built.** The product has one comparison system, called Review changes. It answers "what changed in the file I am looking at" by comparing the current content with a baseline: the previous version (before the last reload), the committed version in Git (HEAD, read through the editor's built-in Git extension), or the last saved version. Earlier versions are kept in memory only (default cap 50 MB, setting `ultimateViewer.review.maxBaselineMB`). The Changes button opens a panel with Accept, Revert to baseline (asks first, can be undone for the session), Copy as unified diff and Copy summary. Every comparison has size and time limits and says "Too large to compare" instead of hanging. The desktop version is needed for Word, PowerPoint, PDF, spreadsheet-package, archive and SQLite comparisons; the web build handles text, CSV, JSON, picture and byte comparisons.

Source: `src/review/` (compare.ts, lineDiff.ts, textDiff.ts, jsonDiff.ts, gridDiff.ts, gridParse.ts, unitDiff.ts, listDiff.ts, sqliteDiff.ts, binaryDiff.ts, imageInfo.ts, baselineStore.ts, gitBaseline.ts, extractBridge.ts, reviewController.ts, summary.ts), `src/webview/reviewCore.js`, `reviewView.js`, `documentation/Review-Changes.md`. Tests: `test/review/baselineStore.test.ts`, `compare.test.ts`, `engines.test.ts`, `lineDiff.test.ts`, `test/reviewCore.test.js`.

The one structural limit: two arbitrary files, or two folders, cannot be compared. The statuses below reflect that.

## 9.1 File Comparison

| Capability | Status | Evidence |
|---|---|---|
| Text File Comparison | PARTIAL | Line diff (Myers algorithm) for Markdown, text, code, YAML, XML, HTML, notebooks and draw.io, against a baseline of the same file; 200,000 lines per side, edit distance 2,000: `src/review/lineDiff.ts`, `textDiff.ts`, `test/review/lineDiff.test.ts`. |
| Side-by-Side Diff | PARTIAL | Side-by-side exists for pictures only. Text changes are shown as hunks with old and new text: `documentation/Review-Changes.md`, `documentation/file-types/images.md` (line 55). |
| Inline Diff | PARTIAL | Changed hunks and a unified diff (copyable) in the Changes panel. Markdown and text lines are not marked inside the document itself: `documentation/Review-Changes.md` (What is not covered). |
| Binary File Comparison | PARTIAL | Changed byte ranges (64 MB scanned, 100,000 ranges); above 16 MB, size and a SHA-256 prefix: `src/review/binaryDiff.ts`, `test/review/engines.test.ts`. |
| Byte-Level Diff | PARTIAL | Offset ranges with a hex sample of both sides, against a baseline. A two-file hex diff is PLANNED (roadmap row 3.8.3, 0.5.0). |
| Image Comparison | PARTIAL | Pixel difference with Side by side, Swipe and Difference views (see section 8.1). |
| PDF Comparison | PARTIAL | Text per page: changed, added and removed pages. Scanned PDFs without a text layer are not compared. A true side-by-side PDF diff is NOT BUILDING (roadmap row 3.1.21): `documentation/Review-Changes.md`. |
| Word Document Comparison | PARTIAL | Line diff of extracted paragraphs, including comments and tracked changes as the extractor writes them. Paragraph highlighting with synced scroll across two Git revisions is PLANNED (roadmap row 3.2.10, 0.5.0): `src/review/unitDiff.ts`, `src/review/extractBridge.ts`. |
| Spreadsheet Comparison | PARTIAL | Cell-level comparison per sheet, with sheets added and removed; changed cells are outlined on the sheet (200,000 rows, 2,000 columns, 20 million cells): `src/review/gridDiff.ts`, `gridParse.ts`. |
| JSON Structural Comparison | PARTIAL | Key paths added, removed and changed, arrays by index, plus a line diff: `src/review/jsonDiff.ts`. |
| XML Structural Comparison | PARTIAL | Line diff only. There is no element-level comparison. |
| YAML Comparison | PARTIAL | Line diff only. |
| CSV Dataset Comparison | PARTIAL | Cell-level comparison with row alignment, so an inserted row counts as one added row: `src/review/gridDiff.ts`, `documentation/Review-Changes.md`. |
| Archive Comparison | PARTIAL | Entry names and sizes: added, removed, size changed (ZIP, TAR, 7z, gzip): `src/review/listDiff.ts`. Other archive kinds compare as bytes. |
| Metadata Comparison | PARTIAL | Picture format and dimensions are compared from headers; SQLite schema statements and row counts are compared. No general metadata comparison: `src/review/imageInfo.ts`, `src/review/sqliteDiff.ts`. |

## 9.2 Folder & Workspace Comparison

Nothing in this subsection is built as a folder feature. Review changes works on the one open file. Archive entry lists are compared by name and size, which is the closest thing to a directory diff.

| Capability | Status | Evidence |
|---|---|---|
| Folder Structure Comparison | NOT PLANNED | No roadmap row. |
| Directory-Level Diff | NOT PLANNED | No roadmap row. |
| Missing File Identification | NOT PLANNED | No roadmap row. |
| Added and Removed File Detection | PARTIAL | Works only inside archives: entries added or removed between a baseline and the current archive (`src/review/listDiff.ts`). Not for folders on disk. |
| Modified File Detection | PARTIAL | Same: archive entries whose size changed. |
| File Size Comparison | PARTIAL | Sizes are compared per archive entry and, for binary files over 16 MB, per file (`src/review/binaryDiff.ts`). |
| File Hash Comparison | PARTIAL | A SHA-256 prefix of both sides is shown for binary files over 16 MB. No hash comparison of chosen files or folders. |
| Recursive Comparison | NOT PLANNED | No roadmap row. |
| Ignore Rules and Filters | NOT PLANNED | No roadmap row. |

## 9.3 Version Intelligence

Git integration is deliberate and small: the product asks the editor's Git extension only for the committed version of the open file, and gives up after 4 seconds. It never runs the `git` program. A Git history graph and quick sync are NOT BUILDING (roadmap row 3.4.22).

| Capability | Status | Evidence |
|---|---|---|
| Git-Aware File Comparison | BUILT | "Git HEAD" baseline for tracked files when the Git extension is present: `src/review/gitBaseline.ts`, `test/review/baselineStore.test.ts`, `documentation/Review-Changes.md` (Baselines). |
| Working Tree vs. Last Commit | BUILT | The open file against Git HEAD, in every comparison type listed in 9.1: `src/review/gitBaseline.ts`, `src/review/compare.ts`. |
| Branch-to-Branch File Comparison | NOT PLANNED | Only HEAD is available. Comparing two Git revisions is planned for Word files only (roadmap row 3.2.10, 0.5.0), not branches in general. |
| Historical File Inspection where Git integration is available | NOT PLANNED | Only the HEAD version is read; no history browser (history graph refused, row 3.4.22). |
| Document Version Comparison | PARTIAL | Previous version, Git HEAD and last saved baselines work for Word, PDF, PowerPoint and spreadsheets; a pair of Word revisions with paragraph highlighting is PLANNED (row 3.2.10). A version-history store like Local History is NOT BUILDING (row 3.3.23) because it keeps file content on disk. |
| Duplicate Version Identification | NOT PLANNED | No roadmap row. |
| Change Summaries | BUILT | A count chip on the Changes button ("Changed lines: 12", "Changed cells: 3", "Changed pages: 2, 5"), announced to screen readers, and a Copy summary action: `src/review/summary.ts`, `src/webview/reviewView.js`, `documentation/Review-Changes.md` (The panel). |

---

## Coverage summary for this part

Counts are rows in the capability tables of this part (sections 4.1 to 9.3). A row names one capability from the vision spec. The final row of 7.3 (the supported file names list) is counted as one row.

| Section | BUILT | PARTIAL | PLANNED | NOT PLANNED | Rows |
|---|---|---|---|---|---|
| 4.1 File Identification & Detection | 3 | 5 | 0 | 1 | 9 |
| 4.2 Metadata Inspector | 1 | 7 | 0 | 4 | 12 |
| 4.3 Hex & Binary Inspector | 5 | 3 | 0 | 3 | 11 |
| 4.4 Encoding & Text Inspector | 1 | 9 | 0 | 0 | 10 |
| 4.5 Integrity & Security Inspector | 0 | 5 | 0 | 8 | 13 |
| 5.1 JSON / XML / YAML / TOML Studio | 0 | 6 | 0 | 9 | 15 |
| 5.2 CSV / TSV / Tabular Data Studio | 9 | 6 | 0 | 1 | 16 |
| 5.3 API & HTTP Inspector | 0 | 0 | 0 | 16 | 16 |
| 5.4 Authentication & Token Inspector | 0 | 1 | 0 | 9 | 10 |
| 5.5 Database Inspector | 7 | 4 | 1 | 0 | 12 |
| 6.1 Log Explorer | 0 | 3 | 0 | 10 | 13 |
| 6.2 Stack Trace & Error Inspector | 0 | 0 | 0 | 9 | 9 |
| 6.3 Test Report Explorer | 0 | 0 | 0 | 10 | 10 |
| 6.4 Code Coverage & Profiling | 0 | 0 | 0 | 10 | 10 |
| 6.5 Security & Diagnostic Reports | 0 | 0 | 0 | 8 | 8 |
| 6.6 Network & Protocol Diagnostics | 0 | 0 | 0 | 7 | 7 |
| 7.1 Archive Management | 6 | 5 | 0 | 3 | 14 |
| 7.2 Developer Package Explorer | 0 | 8 | 0 | 4 | 12 |
| 7.3 Dependency & Package Intelligence | 0 | 0 | 0 | 11 | 11 |
| 8.1 Image & Graphics Studio | 1 | 6 | 1 | 11 | 19 |
| 8.2 Audio & Video Studio | 1 | 0 | 1 | 9 | 11 |
| 8.3 Font Studio | 5 | 1 | 0 | 2 | 8 |
| 8.4 3D & Game Asset Studio | 0 | 0 | 0 | 10 | 10 |
| 9.1 File Comparison | 0 | 15 | 0 | 0 | 15 |
| 9.2 Folder & Workspace Comparison | 0 | 4 | 0 | 5 | 9 |
| 9.3 Version Intelligence | 3 | 1 | 0 | 3 | 7 |
| **Total** | **42** | **89** | **3** | **163** | **297** |

Reading the totals: the product's real strength in sections 4 to 9 is the hex view, tabular and columnar data, the SQLite viewer, the archive viewer, the font viewer and the Review changes system. Sections 5.3, 5.4, 6 and 7.3 are absent, and 8.4 is absent. Comparison is limited to a file against its own earlier versions.

## Notes on judgement calls

- Rows where a feature exists only for one file type (for example EXIF for JPEG only) are PARTIAL, not BUILT.
- Review changes rows are PARTIAL where the vision spec means "compare two files", because the product compares one file with its baselines. Git HEAD comparison and change summaries are BUILT because they match the vision wording.
- The `.ear`, `.aar`, `.crx`, `.cbz`, `.kmz`, `.ipa`, `.appx` and `.msix` registrations are described in roadmap row 3.6.8 and found as patterns in `package.json`; the archive family document still says 21 extensions. Those extra patterns are recorded as registered but untested here.
- Section 7.1 "Browse ... where supported" is BUILT because each listed format has a documented reader (`documentation/file-types/archives.md`) and the archive viewer has a test file (`test/archives.test.js`); 7z cannot be read by AI agents and RAR and 7z cannot take passwords.


# 10. Universal File Conversion Studio

**As built.** There is no dedicated conversion module, no universal Convert command and no conversion engine. What exists is a small set of export actions that live inside individual viewers: the Markdown viewer exports HTML, PDF and Word; the spreadsheet viewer saves a copy as CSV, TSV, XLSX or JSON with a loss warning; the columnar data viewer and the SQLite viewer export CSV (columnar also JSON); the draw.io viewer exports SVG; the PDF viewer has page tools that write a new PDF; the archive viewer extracts files to disk; and Print hands a document to the system printer. Each export is chosen from the viewer's own toolbar and written through the Save dialog.

## 10.1 Document and Publishing Conversion

**As built.** Four Markdown targets and the PDF page tools exist. No Office, OpenDocument, EPUB, RTF, email or notebook conversion exists.

**Markdown**

| Capability | Status | Evidence |
|---|---|---|
| Markdown to DOCX | BUILT | `src/webview/mdExport.js`, `documentation/file-types/markdown-text-code.md` (Export menu, Word document) |
| Markdown to PDF | BUILT | `src/webview/mdPdf.js`; pages are pictures, so the text cannot be selected; limit 2,000 pages and 150 MB |
| Markdown to HTML | BUILT | `src/webview/mdExport.js`, `src/exportFile.ts` |
| Markdown to slides | PARTIAL | "Present as slides" shows a slide show inside the viewer (max 500 slides); no slide file is written. `documentation/file-types/markdown-text-code.md` (Slides), `src/webview/mdSlides.js` |
| Markdown to EPUB | NOT PLANNED | Not in the roadmap documents; outside the current scope |
| Markdown to ODT | NOT PLANNED | Not in the roadmap documents; outside the current scope |
| Markdown to RTF | NOT PLANNED | Not in the roadmap documents; outside the current scope |
| Markdown to Plain Text | NOT PLANNED | Markdown is already text; no export action exists |
| Markdown to AsciiDoc | NOT PLANNED | Not in the roadmap documents; outside the current scope |
| Markdown to reStructuredText | NOT PLANNED | Not in the roadmap documents; outside the current scope |

**Microsoft Office and OpenDocument**

| Capability | Status | Evidence |
|---|---|---|
| DOCX to PDF, HTML, Markdown, ODT, RTF, EPUB, TXT | NOT PLANNED | The Word viewer has no export (`documentation/Master-Feature-Matrix.md`, Word row: Export "None"). Printing is the only route to PDF; see 11.1 |
| DOC to DOCX, PDF, TXT, HTML | NOT PLANNED | Legacy `.doc` is not even registered or readable (`documentation/Master-Feature-Matrix.md`, section 4) |
| ODT to DOCX, PDF, HTML, TXT | NOT PLANNED | ODT is a basic text viewer with no export (Master-Feature-Matrix, "Text documents" row) |
| XLSX to CSV, TSV | BUILT | "Save a copy as"; `documentation/file-types/spreadsheets.md#convert`, `src/webview/sheetIO.js`; loss warning lists number formats, fonts, colours, borders, widths, merged cells and formulas |
| XLSX to JSON | BUILT | Same menu; list of objects keyed by the first row |
| XLSX to PDF, HTML | NOT PLANNED | Not offered; the copy menu offers CSV, TSV, XLSX and JSON only |
| XLS to XLSX, CSV | BUILT | Values only, with a warning that formatting and formulas are not kept (`spreadsheets.md#convert`) |
| XLS to PDF | NOT PLANNED | Not offered |
| ODS to XLSX, CSV | BUILT | Same as XLS, values only |
| ODS to PDF | NOT PLANNED | Not offered |
| PPTX to PDF, HTML, slide images | NOT PLANNED | PowerPoint viewer has Export "None" and no print (Master-Feature-Matrix, PowerPoint row) |
| PPT to PPTX and PDF | NOT PLANNED | Legacy `.ppt` is not registered (Master-Feature-Matrix, section 4) |
| ODP to PPTX and PDF | NOT PLANNED | ODP viewer has no export |

**PDF**

| Capability | Status | Evidence |
|---|---|---|
| PDF to PNG, JPEG, WEBP | NOT PLANNED | Pages are drawn on screen only; no image export. `documentation/file-types/documents.md` |
| PDF pages to separate images | NOT PLANNED | Same reason |
| PDF to extracted text | PARTIAL | Agent tools read PDF text per page, outline, annotations and form values for AI use; no "save as text file" action. `documentation/Extract-API.md`, `src/extract/` |
| PDF to Markdown | NOT PLANNED | Not in the roadmap documents; no structure recovery exists |
| PDF to HTML | NOT PLANNED | Not offered |
| PDF to DOCX | NOT PLANNED | Not offered |
| Images to PDF | NOT PLANNED | Image viewer has no export (Master-Feature-Matrix, Images rows) |
| Multiple PDFs to one PDF | BUILT | Page tool Merge: this document plus up to 19 chosen PDFs in a set order, written as a new file. `documentation/file-types/documents.md` (Page tools), `src/webview/pdfPagesCore.js`, `src/webview/pdfPagesUi.js` |

**Additional Documents**

| Capability | Status | Evidence |
|---|---|---|
| HTML to Markdown, DOCX, PDF, EPUB, TXT | NOT PLANNED | HTML has no viewer or export; it opens as a text preview page (`documentation/file-types/markdown-text-code.md`) |
| EPUB to PDF, HTML, Markdown, TXT | NOT PLANNED | EPUB viewer has no export |
| RTF to DOCX, PDF, HTML, TXT | NOT PLANNED | RTF viewer has no export |
| TXT to PDF, DOCX, HTML, Markdown | NOT PLANNED | No export for plain text |
| Email files to PDF, HTML, TXT | NOT PLANNED | EML viewer has no export |
| Jupyter Notebook to HTML, PDF, Markdown, Python | NOT PLANNED | Notebook viewer has Export "None"; cells are never run (`documentation/file-types/notebooks.md`) |

## 10.2 Structured Data Conversion

**As built.** The spreadsheet viewer converts among CSV, TSV, XLSX and JSON. The columnar viewer (Parquet, Arrow, Feather, Avro) exports CSV and JSON. The SQLite viewer exports a table or query result as CSV. There is no YAML, XML, TOML or NDJSON conversion, and no writing of Parquet.

| Capability | Status | Evidence |
|---|---|---|
| JSON to YAML | NOT PLANNED | No data-format converter exists; outside scope |
| JSON to XML | NOT PLANNED | Same |
| JSON to CSV | NOT PLANNED | JSON files open as a text preview; only a table in the sheet viewer converts. NDJSON/JSONL opens as a table (`documentation/Overview.md`, Data profile section) but has no export |
| JSON to TOML | NOT PLANNED | Same as above |
| JSON to NDJSON | NOT PLANNED | Same as above (listed twice in the vision) |
| YAML to JSON, XML, TOML | NOT PLANNED | Same |
| XML to JSON, YAML | NOT PLANNED | Same |
| TOML to JSON | NOT PLANNED | Same |
| CSV to JSON | BUILT | Save a copy as JSON. `documentation/file-types/spreadsheets.md#convert` |
| CSV to YAML, XML | NOT PLANNED | Not offered |
| CSV to TSV | BUILT | Save a copy as TSV, no loss, no warning |
| TSV to CSV | BUILT | Save a copy as CSV |
| TSV to JSON | BUILT | Save a copy as JSON |
| NDJSON to JSON | NOT PLANNED | Table view only, no export |
| CSV to Excel | BUILT | Save a copy as XLSX; large text tables convert up to 500,000 cells |
| Excel to CSV | BUILT | Save a copy as CSV |
| Excel to JSON | BUILT | Save a copy as JSON; only the sheet on screen is written |
| Parquet to CSV and JSON | BUILT | Export CSV and Export JSON for a chosen row range, at most 100,000 rows. `documentation/file-types/columnar-data.md` |
| CSV / JSON to Parquet | NOT PLANNED | Parquet is read only; no writer in the roadmap |
| SQLite table export to CSV | BUILT | Export CSV for a table or query result, at most 100,000 rows and 32 MB. `documentation/file-types/databases.md` |
| SQLite table export to JSON, SQL | PLANNED | Roadmap row 3.7.6 (table export with JSON or SQL output), BUILD LATER for 0.5.0. `documentation/Roadmap-Decisions.md` |
| SQL dump to structured formats | NOT PLANNED | `.sql` files open as text; no parser or converter |

## 10.3 Image and Graphics Conversion

**As built.** None of the image conversions exist. The image viewers display and print images and read metadata. The only graphic export is draw.io to SVG (see 10.5 and the matrix below). Roadmap row 3.5.4 plans rotate and flip only and refuses the rest of an image editor (`documentation/Roadmap-Decisions.md`).

| Capability | Status | Evidence |
|---|---|---|
| PNG to JPG, JPEG, WEBP, AVIF, TIFF, BMP | NOT PLANNED | No image export (Master-Feature-Matrix, Images rows: Export "None"); no image engine in the extension |
| JPG / JPEG to PNG, WEBP, AVIF, TIFF | NOT PLANNED | Same |
| WEBP to PNG, JPEG, AVIF | NOT PLANNED | Same |
| AVIF to PNG, JPEG, WEBP | NOT PLANNED | Same |
| GIF to PNG frames or video | NOT PLANNED | Same |
| SVG to PNG, JPG, WEBP, PDF | NOT PLANNED | SVG is viewed with scripts blocked; no export |
| PNG / JPG to PDF | NOT PLANNED | Same |
| TIFF to PNG, JPG, PDF | NOT PLANNED | TIFF is viewed only (`documentation/file-types/images.md`) |
| HEIC / HEIF to PNG, JPG, WEBP | NOT PLANNED | HEIC is not a registered type |
| BMP to PNG, JPG | NOT PLANNED | Viewed only |
| ICO to PNG | NOT PLANNED | Viewed only |
| Image sequences to GIF or video | NOT PLANNED | Not offered |
| RAW image formats to common formats | NOT PLANNED | RAW is not a registered type |

## 10.4 Audio and Video Conversion

**As built.** Audio and video files play in the editor and report type only (MP3, WAV, MP4, WebM, MOV, plus OGG, FLAC, M4A, AAC, AIFF, AMR). No conversion, extraction, compression or subtitle handling exists, and the extension bundles no codec engine. `documentation/file-types/audio-video.md`, `documentation/Master-Feature-Matrix.md`.

| Capability | Status | Evidence |
|---|---|---|
| MP3, WAV, FLAC, AAC, OGG to other audio formats | NOT PLANNED | Playback only; no codec engine and none planned in the roadmap |
| Audio format, bitrate and sample rate conversion | NOT PLANNED | Same |
| Audio extraction from video | NOT PLANNED | Same |
| MP4, MOV, MKV, AVI to other video formats | NOT PLANNED | Same; MKV and AVI are not registered types |
| Video format conversion, compression, resolution and bitrate change | NOT PLANNED | Same |
| Frame extraction, video to GIF | NOT PLANNED | Same |
| Subtitle extraction and conversion | NOT PLANNED | Same |

## 10.5 Developer and Code Conversion

**As built.** Source code, JSON, XML and YAML open in the normal text editor, which owns formatting. The extension's preview page prints valid JSON with two-space indentation but does not write it (`documentation/file-types/markdown-text-code.md`, preview page). Markdown to HTML is built (see 10.1). The hex viewer can copy selected bytes as Base64 and other code literals.

| Capability | Status | Evidence |
|---|---|---|
| JSON formatting and minification | PARTIAL | Preview page shows valid JSON pretty-printed; no minify and nothing saved. `documentation/file-types/markdown-text-code.md` |
| XML formatting and minification | NOT PLANNED | Left to the editor's own formatter |
| YAML formatting | NOT PLANNED | Same |
| SQL dialect formatting and conversion | NOT PLANNED | Same |
| TypeScript to JavaScript transpilation | NOT PLANNED | This is a compile step, not a file viewer task |
| JavaScript / TypeScript formatting | NOT PLANNED | Left to the editor |
| Markdown to HTML | BUILT | See 10.1 |
| HTML to Markdown | NOT PLANNED | Not offered |
| CSS preprocessing; SCSS to CSS; Less to CSS | NOT PLANNED | Compile step, outside scope |
| TypeScript declaration generation | NOT PLANNED | Compile step, outside scope |
| Jupyter Notebook conversion | NOT PLANNED | See 10.1 |
| Source and configuration format transformation | NOT PLANNED | No transformer exists |
| Line ending conversion | PARTIAL | CSV, TSV and Markdown keep the original line ending when saved; there is no command to change it. `documentation/Overview.md` (intro), `documentation/file-types/markdown-text-code.md` (Saving) |
| Character encoding conversion | PARTIAL | CSV Format control sets the encoding used to read the file; saving keeps the original bytes and does nothing in that state. Text files keep their byte order mark. `documentation/file-types/spreadsheets.md` (Format), `src/webview/csvDialect.js`, `src/encoding.ts` |

## 10.6 Archive and Package Conversion

**As built.** Archives can be listed, previewed and extracted to disk (ZIP, TAR, GZ and the ZIP-based packages for listing; extraction rules in `src/archiveExtract.ts` and `src/archivePaths.ts`). Nothing can be created, recompressed or converted. `documentation/file-types/archives.md` states "no archive creation or editing".

| Capability | Status | Evidence |
|---|---|---|
| TAR to ZIP; ZIP to TAR | NOT PLANNED | No archive writer in the extension or the roadmap |
| TAR.GZ creation | NOT PLANNED | Same |
| TAR.GZ extraction | BUILT | Extract selected and Extract all; safe-path rules, merge or replace on conflict, limits 5,000 entries, 64 MB per file, 256 MB total. `documentation/file-types/archives.md#extract`, `src/archiveExtract.ts`, `src/archivePaths.ts`, `src/webview/archiveExtractUi.js`; tests `test/archivePaths.test.ts`, `test/e2e/gap-a.e2e.mjs` |
| Supported archive recompression | NOT PLANNED | Same |
| Archive creation with configurable compression | NOT PLANNED | `archives.md` known limits |
| Archive extraction into selected destinations | BUILT | Save dialog for one file; a folder you pick for several |
| Package content extraction | PARTIAL | JAR, WAR, APK, VSIX, WHL, NUPKG and XPI open as ZIP and extract the same way; 7z, RAR, CAB, XZ, BZ2 and ZST are identified by signature and show a hex preview, with no entry extraction. Password-protected archives cannot be extracted. `documentation/Master-Feature-Matrix.md` rows ZIP-based packages, 7z, Other archives |
| Supported archive format conversion | NOT PLANNED | No writer |

## 10.7 Font and 3D Conversion

**As built.** Fonts (TTF, OTF, WOFF, WOFF2, TTC) are viewed with name table, container and table list. No font conversion exists. 3D formats are not registered types.

| Capability | Status | Evidence |
|---|---|---|
| TTF to WOFF / WOFF2 | NOT PLANNED | Viewer only (`documentation/file-types/fonts.md`) |
| OTF to TTF | NOT PLANNED | Same |
| TTF / OTF to web font formats | NOT PLANNED | Same |
| Font metadata extraction | BUILT | Name table, container and table list in the viewer and in agent extraction. `src/webview/fontCore.js`, `src/webview/fontView.js`, `documentation/file-types/fonts.md` |
| OBJ to GLTF / GLB / STL | NOT PLANNED | No 3D support in the extension |
| GLTF to GLB; GLB to GLTF | NOT PLANNED | Same |
| STL to OBJ; PLY to other 3D formats | NOT PLANNED | Same |
| 3D model optimization and compression | NOT PLANNED | Same |

## 10.8 Conversion Experience

**As built.** Conversions are started from each viewer's toolbar, one file at a time. Spreadsheets add a warning dialog before a lossy copy. Other items in this heading do not exist.

| Capability | Status | Evidence |
|---|---|---|
| Universal Convert command | NOT PLANNED | The extension has 12 commands, none is a convert command (`package.json` `contributes.commands`) |
| Right-click Convert action | NOT PLANNED | Explorer menu entries are Open With, Open as Hex and similar only (`package.json` menus) |
| Drag-and-drop conversion | NOT PLANNED | Not in the roadmap documents |
| Source and destination format selection | PARTIAL | Spreadsheet "Save a copy as" menu offers the other three formats and never the file's own. `documentation/file-types/spreadsheets.md` |
| Automatic compatible output recommendations | PARTIAL | Same menu offers only valid targets; there is no general recommender |
| Conversion presets | NOT PLANNED | Not in the roadmap documents |
| Batch, multi-file and folder-level conversion | NOT PLANNED | One file at a time; roadmap does not list batch work |
| Preserve folder structure | NOT PLANNED | No batch conversion; archive extraction keeps entry paths only inside its own output folder |
| Output location selection | BUILT | Every export opens the editor Save dialog, suggested next to the source. `src/exportFile.ts` |
| Output filename customization | BUILT | The user edits the name in the Save dialog; the host accepts only a bare name with the right extension. `src/messages.ts` (`isSafeExportName`) |
| Custom naming patterns | NOT PLANNED | Not offered |
| Conversion settings | PARTIAL | A few size limits only (for example the maximum file size setting); no per-conversion settings. `package.json` configuration |
| Compression and quality controls | NOT PLANNED | Not offered |
| Page range and sheet selection | PARTIAL | PDF extract takes a page list such as `1-3, 5, 8-`; spreadsheet copy writes the sheet on screen; columnar export takes a row range. `documentation/file-types/documents.md`, `columnar-data.md` |
| Image resolution and DPI settings | NOT PLANNED | No image conversion |
| Audio bitrate and sample rate options | NOT PLANNED | No audio conversion |
| Video resolution and codec selection | NOT PLANNED | No video conversion |
| Character encoding selection | PARTIAL | CSV Format control selects the reading encoding; see 10.5 |
| Metadata preservation options | NOT PLANNED | Not offered |
| Conversion queue | NOT PLANNED | One export at a time ("An export is already running") |
| Progress indicators | PARTIAL | Markdown export shows a status line and progress bar; other exports announce status text only. `documentation/file-types/markdown-text-code.md` |
| Cancellation | PARTIAL | Markdown PDF export has a Cancel button; Save dialogs can be cancelled everywhere |
| Retry | NOT PLANNED | Failures show a reason; the user runs the export again |
| Conversion history | NOT PLANNED | Not in the roadmap documents |
| Conversion error reporting | PARTIAL | Failures end in a named message ("Export failed" with a reason) and a log in the Ultimate Viewer log; no report file. `src/logger.ts` |
| Preview before saving | PARTIAL | Spreadsheet copy shows the list of losses before the Save dialog; no output preview |
| Overwrite warnings | PARTIAL | The editor Save dialog asks before replacing a file; saving over an XLSX asks with a modal when `confirmLossySave` is on. `spreadsheets.md` |
| Original file preservation | BUILT | Every export and "Save a copy as" writes a new file and leaves the original untouched. PDF page tools do the same. `documentation/file-types/documents.md` |
| Export logs and conversion reports | NOT PLANNED | Not in the roadmap documents |

## 10.9 Conversion Engine Architecture

**As built.** No registry, no pluggable handlers and no external engines. Each export is code inside its own viewer, running in the editor's webview (a sandboxed page) in the user's machine. PDF page tools use the pdf-lib library inside the page.

| Capability | Status | Evidence |
|---|---|---|
| Format-to-format compatibility registry | NOT PLANNED | Not in the roadmap documents. The closest item is the loss table in `documentation/file-types/spreadsheets.md#convert`, which covers spreadsheets only |
| Dedicated conversion handlers | PARTIAL | Separate code per export: `src/webview/mdExport.js`, `mdPdf.js`, `sheetIO.js`, `pdfPagesCore.js`, `drawioView.js`; no shared handler interface |
| Conversion capability detection | NOT PLANNED | Not built |
| Conversion quality profiles | NOT PLANNED | Not built |
| Format-specific validation | PARTIAL | The host checks export names and PDF headers (`src/messages.ts`: `isSafeExportName`, `hasPdfHeader`) and refuses oversize inputs with named messages |
| Automatic engine selection | NOT PLANNED | Only one engine per export exists |
| Optional external engine integration | NOT PLANNED | The extension calls no external tools; this keeps it offline |
| WASM-based processing | PARTIAL | The SQLite viewer and the PDF engine run as browser-side libraries in the page (`src/webview/sqliteWorker.js`, `src/webview/libs/`); used for viewing, not for general conversion |
| Optional system-installed tools (Pandoc, LibreOffice, FFmpeg) | NOT PLANNED | A competitor that needs them is flagged for hidden dependencies in `documentation/Competitor-Gap-Analysis.md`; this product avoids them |
| Optional remote conversion providers with consent | NOT PLANNED | The product makes no network requests by design (`documentation/Overview.md`) |
| Browser-compatible conversion paths | PARTIAL | All exports run in the page, and a web build exists, but the exports are not tested there (`documentation/Competitor-Gap-Analysis.md`, web build; `documentation/Overview.md`) |
| Conversion engine isolation | PARTIAL | Each viewer's page has its own script allow-list and Content Security Policy; the headless extraction core runs in worker threads (`src/extract/worker.ts`, `src/webview/scripts.json`). Not a dedicated conversion sandbox |
| Resource and file size limits | BUILT | Named limits on every export: 100,000 rows, 32 MB, 2,000 PDF pages, 150 MB, 500,000 cells, 5,000 archive entries. Examples in the sections above |

## 10.10 Conversion Matrix (all conversions named in the vision)

Source types as columns of status. "Target" lists what the vision names. A target not listed as BUILT or PARTIAL is NOT PLANNED unless PLANNED is shown.

| Group | Conversion | Status | Notes |
|---|---|---|---|
| Document | Markdown to DOCX | BUILT | Editable Word file |
| Document | Markdown to PDF | BUILT | Pages are pictures |
| Document | Markdown to HTML | BUILT | Single page |
| Document | Markdown to slides | PARTIAL | Slide show view only |
| Document | PDF merge (many PDFs to one) | BUILT | New file |
| Document | PDF delete, rotate, extract, reorder pages | BUILT | New file; rotate in the tool is saved, the toolbar rotate is a view setting |
| Document | XLSX, XLS, ODS to CSV, TSV | BUILT | Loss warning |
| Document | CSV, TSV to XLSX | BUILT | No loss |
| Document | Word, ODT, RTF, EPUB, PPTX, ODP, EML, notebook, HTML, TXT to anything | NOT PLANNED | No exporter |
| Document | PDF to image, text file, Markdown, HTML or DOCX | NOT PLANNED | Agent text reading exists (PARTIAL) but no file output |
| Structured data | CSV, TSV, XLSX to JSON | BUILT | List of objects |
| Structured data | Parquet, Arrow, Feather, Avro to CSV, JSON | BUILT | 100,000 rows per export |
| Structured data | SQLite table or query to CSV | BUILT | 100,000 rows, 32 MB |
| Structured data | SQLite to JSON, SQL | PLANNED | Roadmap 3.7.6, 0.5.0 |
| Structured data | JSON, YAML, XML, TOML, NDJSON among themselves | NOT PLANNED | No converter |
| Structured data | CSV, JSON to Parquet | NOT PLANNED | No writer |
| Image | draw.io page to SVG | BUILT | Sanitised SVG; `src/webview/drawioView.js`, `documentation/file-types/diagrams.md` |
| Image | Raster, SVG, TIFF, HEIC, RAW conversions | NOT PLANNED | No image engine |
| Image | Rotate and flip an image and save a copy | PLANNED | Roadmap 3.5.4, 0.5.0 (rotate and flip only) |
| Audio and video | All conversions | NOT PLANNED | Playback only |
| Developer and code | Markdown to HTML | BUILT | Same as document group |
| Developer and code | JSON pretty-print | PARTIAL | Shown, not saved |
| Developer and code | Transpile, compile, format, other code conversions | NOT PLANNED | Left to the editor and build tools |
| Archive | Extract ZIP, TAR, GZ to disk | BUILT | Safe-path rules |
| Archive | Create, recompress or convert archives | NOT PLANNED | No writer |
| Font and 3D | Font metadata reading | BUILT | Viewer |
| Font and 3D | Font conversion, all 3D conversions | NOT PLANNED | No engine |
| Other | Print any printable document to PDF | PARTIAL | Hands a document to the system print dialog; the PDF is made by the operating system's "print to PDF". `src/printFile.ts`, `src/printTemp.ts`, `documentation/Master-Feature-Matrix.md` (Print column) |

---

# 11. File Transformation and Productivity Studio

**As built.** There is no unified toolkit. Transformation features are scattered across viewers: PDF page tools, spreadsheet editing and copy-as, columnar and SQLite export, draw.io SVG export, archive extraction and hex-byte copy formats. No image operations, no batch file operations and no general file utilities exist. Destructive saves are guarded: spreadsheets ask before a lossy save, Word editing is opt-in, PDF page tools write a new file.

## 11.1 Document Operations

| Capability | Status | Evidence |
|---|---|---|
| PDF merge | BUILT | Page tool Merge, up to 20 PDFs. `documentation/file-types/documents.md`, `src/webview/pdfPagesCore.js`; roadmap 3.1.2 |
| PDF split | PARTIAL | Extract pages by list or range writes a selection as a new file, so a split is done one range at a time; there is no automatic multi-file split. Roadmap 3.1.1 lists "split by range" under the page tools (`documentation/Roadmap-Decisions.md`) |
| PDF compression | NOT PLANNED | Not in the roadmap documents |
| PDF page extraction | BUILT | Page list such as `1-3, 5, 8-`, written as a new file. Extract, delete and merge omit form fields, page links, non-web actions and bookmarks, and the dialog reports the counts |
| PDF page delete, rotate, reorder (vision lists extraction only) | BUILT | Reorder uses thumbnails with Alt plus arrow keys, no drag and drop. Password-protected PDFs and PDFs over 100 MB are refused. `documentation/file-types/documents.md` |
| PDF to image | NOT PLANNED | See 10.1 |
| Image to PDF | NOT PLANNED | See 10.1 |
| PDF text extraction | PARTIAL | Agent tools return PDF text per page; no save-as-text action. `documentation/Extract-API.md`, `documentation/Agent-Tools.md` |
| PDF metadata extraction | PARTIAL | Document properties dialog in the viewer; agent description returns page count and outline. `documentation/file-types/documents.md`, `src/webview/pdfDocInfo.js` |
| Supported Office-to-PDF conversion | NOT PLANNED | See 10.1; Print is the only route |
| Markdown to HTML / PDF | BUILT | See 10.1 |
| HTML to Markdown | NOT PLANNED | See 10.1 |
| Document content extraction | BUILT | Headless extraction reads PDF, Word, RTF, ODT, EPUB, email, Excel, ODS, CSV, PowerPoint, ODP, archives, SQLite, Parquet, Arrow, Avro, notebooks, draw.io, images (metadata), fonts and text for AI agents, through editor language model tools and an MCP server. `documentation/Extract-API.md`, `documentation/Agent-Tools.md`, `src/extract/`, `src/agent/`, `src/mcp/` |

## 11.2 Data Transformation

| Capability | Status | Evidence |
|---|---|---|
| JSON formatting and minification | PARTIAL | Pretty-print display only; see 10.5 |
| JSON to YAML; YAML to JSON; XML to JSON | NOT PLANNED | See 10.2 |
| CSV to JSON | BUILT | See 10.2 |
| JSON to CSV | NOT PLANNED | See 10.2 |
| CSV to TSV; TSV to CSV | BUILT | See 10.2 |
| XML formatting | NOT PLANNED | See 10.5 |
| SQL formatting | NOT PLANNED | See 10.5 |
| Base64 encode / decode | PARTIAL | Hex viewer copies selected bytes as Base64 (encode only; no decode). `documentation/file-types/hex-and-other.md`, `src/webview/hexExtra.js` |
| URL encode / decode | NOT PLANNED | Not in the roadmap documents |
| Text encoding conversion | PARTIAL | See 10.5 |
| Data normalization | PARTIAL | Spreadsheet find and replace, auto-fit and row and column edits are built (roadmap row W3-gap-d); no general normalization. `documentation/Roadmap-Decisions.md`, `src/webview/sheetTools.js` |
| Structured data extraction | BUILT | Spreadsheet, columnar and SQLite viewers show tables; the data profile reports type, present and missing counts, distinct values, minimum and maximum per column. `documentation/Overview.md` (Data profile), `src/webview/dataProfile.js`; agent extraction returns sheets, tables and sample rows |

## 11.3 Image Operations

**As built.** Images are viewed (pan, zoom) and printed. Metadata is shown, with a GPS flag. No resizing, compressing, cropping or conversion exists; rotate and flip are planned and the rest of an image editor is refused (roadmap 3.5.4).

| Capability | Status | Evidence |
|---|---|---|
| Image format conversion | NOT PLANNED | See 10.3 |
| Image resizing | NOT PLANNED | Not in the roadmap documents |
| Image compression | NOT PLANNED | Same |
| Batch image processing | NOT PLANNED | Same |
| Image rotation | PLANNED | Roadmap 3.5.4, 0.5.0 (rotate and flip, saved copy). `documentation/Roadmap-Decisions.md` |
| Image cropping | NOT PLANNED | Roadmap 3.5.4 refuses filters, grids and annotation because they turn the viewer into an image editor with no demand evidence |
| Image metadata removal | NOT PLANNED | Metadata is read only |
| Thumbnail generation | PARTIAL | PDF page thumbnails are shown in the viewer; no thumbnail files are written. `documentation/file-types/documents.md` |
| SVG optimization | NOT PLANNED | SVG is displayed, sanitised and not rewritten |
| Image-to-Base64 conversion | NOT PLANNED | Only the hex viewer's byte copy exists (see 11.2) |

## 11.4 Archive Operations

| Capability | Status | Evidence |
|---|---|---|
| Archive creation | NOT PLANNED | `documentation/file-types/archives.md` known limits: no creation or editing |
| Archive extraction | BUILT | See 10.6 |
| Archive recompression | NOT PLANNED | No writer |
| Selective extraction | BUILT | Checkbox on every row plus "Extract selected"; a search box filters rows by path. `src/webview/archiveExtractUi.js`, `src/webview/archiveExtractCore.js` |
| Nested archive extraction | NOT PLANNED | Headless extraction refuses nested archives; the viewer extracts the listed entries only. `documentation/file-types/archives.md` |
| Supported archive format conversion | NOT PLANNED | No writer |

## 11.5 General File Operations

**As built.** The extension is a viewer and does not manage files. The editor itself provides rename, copy and move. A review feature, "Changes", compares a file with its previous version, Git HEAD or the last saved version in memory, for each file type (`documentation/Review-Changes.md`).

| Capability | Status | Evidence |
|---|---|---|
| Batch rename | NOT PLANNED | File management belongs to the editor's Explorer |
| File extension changes | NOT PLANNED | Same |
| File copy and move | NOT PLANNED | Same |
| File content extraction | BUILT | See 11.1 (agent extraction) and archive extraction (11.4) |
| File encoding conversion | PARTIAL | See 10.5 |
| File hash generation | NOT PLANNED | Review compares size and hash internally for binary files (`src/review/binaryDiff.ts`) but no command shows or exports a hash |
| Batch metadata export | NOT PLANNED | Not in the roadmap documents |
| File splitting and joining | PARTIAL | PDF extract splits and PDF merge joins; no general splitting |
| Temporary file cleanup | NOT PLANNED | Print writes a temporary PDF (`src/printTemp.ts`); no cleanup tool for user files |

Destructive operations: the spreadsheet save over the original asks first and offers Save As Copy; Word editing is off by default; PDF page tools never touch the original; archive extraction offers Merge or Replace, and Replace sends the old folder to the trash. No general recovery feature exists beyond the editor's undo and "Changes" revert.

---

# 12. Workspace and Project File Intelligence

**As built.** Nothing in this section is built. The extension works on one open file at a time. It has no workspace scan, no index, no inventory and no relationship map. The one workspace-aware feature is the agent tools, which accept paths relative to the open workspace folder and refuse paths outside it unless the person confirms; they read a named document, they do not enumerate the workspace (`documentation/Agent-Tools.md`, `src/agent/pathPolicy.ts`). Review changes asks the editor's Git extension for the committed copy of the one open file (`src/review/gitBaseline.ts`). The Overview states which gaps exist; no roadmap row covers any of the items below.

## 12.1 Workspace Overview

| Capability | Status | Evidence |
|---|---|---|
| Project file inventory | NOT PLANNED | No workspace scanner. Outside the current scope of per-file viewing |
| File type distribution | NOT PLANNED | Same |
| Folder structure visualization | NOT PLANNED | The editor's Explorer is used |
| Workspace storage statistics | NOT PLANNED | Not built |
| Total file and folder counts | NOT PLANNED | Not built |
| File size distribution | NOT PLANNED | Not built |
| Largest files | NOT PLANNED | Not built |
| Recently modified files | NOT PLANNED | Not built; the extension watches the open file only (`src/documentWatcher.ts`, `src/liveRefresh.ts`) |
| Recently added files | NOT PLANNED | Not built |
| Project asset overview | NOT PLANNED | Not built |
| File activity timeline | NOT PLANNED | Not built |

## 12.2 Smart File Discovery

| Capability | Status | Evidence |
|---|---|---|
| Large file finder | NOT PLANNED | Not built. A per-file size limit exists (`ultimateViewer.maxFileSizeMB`, default 100) but it only refuses to open |
| Duplicate file finder | NOT PLANNED | Not built |
| Similar image finder | NOT PLANNED | Not built |
| Empty file detection | NOT PLANNED | Not built |
| Empty folder detection | NOT PLANNED | Not built |
| Unused asset discovery | NOT PLANNED | Not built |
| Orphaned file identification | NOT PLANNED | Not built |
| Potentially redundant file detection | NOT PLANNED | Not built |
| Temporary file identification | NOT PLANNED | Not built |
| Generated artifact identification | NOT PLANNED | Not built |
| Build output identification | NOT PLANNED | Not built |
| Old and stale file discovery | NOT PLANNED | Not built |

## 12.3 Git and Workspace Awareness

| Capability | Status | Evidence |
|---|---|---|
| `.gitignore` awareness | NOT PLANNED | Not built |
| Ignored file identification | NOT PLANNED | Not built |
| Untracked file discovery | NOT PLANNED | Not built |
| Modified file discovery | NOT PLANNED | Not built across the workspace; the editor's Source Control view does this |
| Git status indicators | NOT PLANNED | Not built; the editor provides them |
| Repository asset overview | NOT PLANNED | Not built |
| Large files in Git history | NOT PLANNED | Not built |
| Duplicate tracked files | NOT PLANNED | Not built |
| Generated file identification | NOT PLANNED | Not built |
| Git LFS metadata inspection | NOT PLANNED | Not built |
| Git version of the open file (related, not in the vision list) | BUILT | "Changes" can compare the open file with Git HEAD through the built-in Git extension, per file type, in memory. `documentation/Review-Changes.md`, `src/review/gitBaseline.ts` |

The vision's rule that ignored or untracked files are never treated as unnecessary is met by default: the extension never classifies or deletes files.

## 12.4 Project Configuration Intelligence

| Capability | Status | Evidence |
|---|---|---|
| Environment configuration overview | NOT PLANNED | Not built |
| Configuration file discovery | NOT PLANNED | Not built |
| Build configuration discovery | NOT PLANNED | Not built |
| Package manifest discovery | NOT PLANNED | Not built |
| Dependency file discovery | NOT PLANNED | Not built |
| Project documentation discovery | NOT PLANNED | Not built |
| API specification discovery | NOT PLANNED | Not built |
| Database file discovery | NOT PLANNED | Not built; SQLite files open in a viewer when the user opens them |
| Test and coverage artifact discovery | NOT PLANNED | Not built |
| Asset directory discovery | NOT PLANNED | Not built |

## 12.5 Project Relationship Mapping

| Capability | Status | Evidence |
|---|---|---|
| File relationship visualization | NOT PLANNED | Not built |
| Asset-to-source reference mapping | NOT PLANNED | Not built |
| Configuration dependency mapping | NOT PLANNED | Not built |
| Import and reference discovery | NOT PLANNED | Not built. Links between places exist (`#page=12`, `#entry=`) and a link scanner for text and terminal links (`src/linkScan.ts`, `src/linkTargets.ts`), but this opens a named place and does not build a map |
| Documentation-to-code relationship mapping | NOT PLANNED | Not built |
| Project asset dependency mapping | NOT PLANNED | Not built |
| Package and artifact relationships | NOT PLANNED | Not built |

---

# 13. Advanced File Search and Discovery

**As built.** Search exists inside the open file, in several viewers. It does not exist across the workspace. Details differ per viewer. There is no filename, extension, size or date search, no saved queries, no cross-file content search, no OCR and no semantic search or indexing. The nearest feature to AI search is that the extension gives AI agents a way to read one document by path (not to search). `documentation/Master-Feature-Matrix.md`, "Search / filter" column.

## 13.1 File Search

| Capability | Status | Evidence |
|---|---|---|
| Filename search | PARTIAL | Only inside an archive: a box filters entries by path text. No workspace filename search. `src/webview/archiveExtractUi.js`, `documentation/file-types/archives.md#extract` |
| Extension search | NOT PLANNED | Not built; the editor's file search is used |
| MIME type search | NOT PLANNED | Not built. A content-based type label exists per open file (`documentation/File-Types-Reference.md`) |
| File size filters | NOT PLANNED | Not built |
| Created and modified date filters | NOT PLANNED | Not built |
| Folder-based search | NOT PLANNED | Not built |
| Multi-criteria search | NOT PLANNED | Not built |
| Regex search | NOT PLANNED | No regular expression mode documented in any viewer's search |
| Case-sensitive search | NOT PLANNED | PDF search is case-insensitive by design (`documentation/file-types/documents.md`, Search); no case toggle documented |
| Saved search queries | NOT PLANNED | Not built |

## 13.2 Content Search

All searches below run inside the one file that is open.

| Capability | Status | Evidence |
|---|---|---|
| Full-text file search | NOT PLANNED | No search across files |
| Document content search | PARTIAL | In-document search exists for PDF (case-insensitive over the text layer, 5,000 matches, Ctrl+F). Word, PowerPoint, ODT, RTF, EPUB and notebooks: none documented. `documentation/file-types/documents.md`, `documentation/Master-Feature-Matrix.md` |
| PDF text search | BUILT | Search box with previous and next match, match count, highlights; tested. `src/webview/pdfView.js`, `documentation/file-types/documents.md` (Search) |
| Word document search | NOT PLANNED | Not documented for the Word viewer (Master-Feature-Matrix: "Not documented") |
| Spreadsheet cell search | BUILT | Search, sort and filter in the grid; find and replace added in 0.3.0. `documentation/file-types/spreadsheets.md`, `src/webview/sheetTools.js`, `src/webview/sheetGrid.js` |
| JSON key and value search | PARTIAL | JSONL/NDJSON opens as a table that can be filtered; plain JSON files open in the editor's own text search. `documentation/Overview.md` (Data profile) |
| XML element search | NOT PLANNED | Left to the editor's text search |
| Markdown content search | NOT PLANNED | Not documented for the rendered view; the source opens in the editor's own text editor with its search |
| Archive content search | PARTIAL | Searches entry paths in the file list, not the contents of entries. `documentation/file-types/archives.md#extract` |
| Log content search | NOT PLANNED | Not built beyond the editor's text search |
| OCR-based search for scanned documents | NOT PLANNED | No character recognition: `documentation/file-types/documents.md` known limits |
| Search inside other viewers (related, not named in the vision) | BUILT | Hex search by bytes, UTF-8, ASCII, UTF-16 with up to 1,000,000 matches; draw.io search in diagram; SQLite object and table filter; columnar filter. `documentation/file-types/hex-and-other.md`, `diagrams.md`, `databases.md`, `columnar-data.md` |

## 13.3 Semantic and Intelligent Search

**As built.** No semantic search, no embeddings, no index, and no natural-language search. The extension has Ask AI actions (Explain, Improve, Summarize, Translate, Ask) that send the selected text and file path to an AI chat only when the user clicks, plus read-only AI agent tools for reading one named document. Neither one searches. `documentation/Overview.md`, `documentation/AI-Agent-Integration.md`, `documentation/Agent-Tools.md`. The roadmap documents list no semantic search item. All external AI use in the product is opt-in, matching the vision's privacy rule.

| Capability | Status | Evidence |
|---|---|---|
| Natural language file search | NOT PLANNED | Not in the roadmap documents |
| Search by document meaning | NOT PLANNED | Same |
| Search by data content | NOT PLANNED | Same |
| Search by describing an image | NOT PLANNED | Same |
| Related file discovery | NOT PLANNED | Same |
| Similar document discovery | NOT PLANNED | Same |
| Semantic workspace indexing | NOT PLANNED | No index of any kind exists; nothing leaves the machine |
| Search result explanations | NOT PLANNED | No search results exist to explain |
| Optional, privacy-aware AI processing (the rule) | PARTIAL | AI features exist but are click-to-send and nothing is sent unprompted; agent tools are read-only, path-restricted and treat document text as untrusted data. `documentation/Agent-Tools.md`, `src/agent/pathPolicy.ts` |

---

## Coverage summary for this part

Counts are per capability row in sections 10 to 13. The 10.10 matrix repeats rows from 10.1 to 10.7 and is counted separately, not in the totals.

| Section | BUILT | PARTIAL | PLANNED | NOT PLANNED | Total |
|---|---|---|---|---|---|
| 10 | 25 | 21 | 1 | 104 | 151 |
| 11 | 11 | 10 | 1 | 28 | 50 |
| 12 | 1 | 0 | 0 | 50 | 51 |
| 13 | 3 | 5 | 0 | 23 | 31 |
| Total | 40 | 36 | 2 | 205 | 283 |
| 10.10 matrix (not in total) | 14 | 3 | 2 | 9 | 28 |


# 14. AI Agent Integration and Interoperability

As built, FileGrix follows the vision's core principle: it supplies deterministic file reading and the person's own agent supplies the reasoning. There is no FileGrix model, no account, no hosted service and no API key. The integration has four parts. (1) Ask AI sends a selection, with its file path and place, to a chosen agent or to the clipboard, only after a click. (2) Three read-only language model tools let the editor's own agent read documents. (3) A stdio MCP server (MCP is the Model Context Protocol, a standard way for agents to call tools) offers the same three tools to any MCP client. (4) A command copies a ready-made MCP configuration for eleven clients. The vision's long tool list (about 60 tools) is not built; three tools exist. Nothing here has been run against a real agent.

## 14.1 Supported AI Ecosystem

The registry `src/ai/targets.json` lists 23 entries (21 agents plus the Gemini CLI companion and "Copy as prompt"). Entries were read from each agent's published package or vendor documentation; none was run. Windsurf, Kiro and Trae have no known command or link, so they use the clipboard.

| Capability | Status | Evidence |
|---|---|---|
| GitHub Copilot: Ask AI route (`workbench.action.chat.open`) and the three language model tools | PARTIAL: tools registered and called in a real VS Code 1.145 test host; Copilot Chat itself was never run | `src/ai/targets.json`, `src/agent/vscode/registerTools.ts`, `test/integration/agentTools.ts` |
| Google Gemini in Antigravity: Ask AI route (`antigravity.addContext`) and MCP configuration snippet | PARTIAL: route read from the installed app; agent not run | `documentation/AI-Agent-Targets.md`, `src/agent/mcpConfig.ts` |
| Cursor: deeplink route (fills the chat, never auto-runs) and MCP snippet | PARTIAL: link taken from vendor documentation; not run | `src/ai/targets.json`, `documentation/Agent-Tools.md` |
| Windsurf: clipboard only; MCP snippet marked "not verified" | PARTIAL: clipboard path works; no agent route found | `documentation/Agent-Tools.md`, `src/ai/targets.json` |
| Kiro: clipboard only; MCP snippet verified in Kiro documentation | PARTIAL: configuration text only; not run | `documentation/Agent-Tools.md`, `src/agent/mcpConfig.ts` |
| Claude Code: Ask AI route (URI and `primaryEditor.open`, fill-only) and MCP command | PARTIAL: syntax checked in vendor documentation; not run | `documentation/AI-Agent-Integration.md` section 10, `src/agent/mcpConfig.ts` |
| Other MCP-compatible assistants (Cline, Roo Code, Continue, Claude Desktop, generic `mcpServers`) | PARTIAL: configuration text produced; Continue's `schema: v1` value is from memory; none run | `documentation/Agent-Tools.md` "Connecting clients" |
| Future AI IDEs and agents | BUILT: a new agent is added as data in `targets.json` or through the `ultimateViewer.ai.customTargets` setting, with no code change | `src/ai/targets.ts`, `test/aiTargets.test.ts` |
| Compatibility tested against actual integration APIs and protocol support | PARTIAL: a probe script downloads each agent package without running it and lists its commands; MCP protocol is tested with a hand-written client | `scripts/probe-agent-commands.mjs`, `test/agent/mcpServer.e2e.test.ts` |

## 14.2 Model Context Protocol (MCP) Integration

The MCP server is one self-contained file, `dist/mcp/server.js`, built by `node esbuild.js`. It speaks JSON-RPC 2.0 over stdio, has no runtime dependency, makes no network call and writes nothing to disk. Roots (the folders it may read) are required: `--root <folder>` or `ULTIMATE_VIEWER_MCP_ROOTS`; with none it exits with code 2. All three tools carry the annotations `readOnlyHint: true`, `destructiveHint: false`. It implements `initialize`, `ping`, `tools/list`, `tools/call` and cancellation. It does not offer resources, prompts, sampling or logging. A client that speaks only the 2026-07-28 MCP revision cannot connect, because the server is a legacy-handshake server.

The vision lists roughly 60 tool names. Three exist, and their names differ from the vision. The comparison below maps each vision group to what is real.

| Capability | Status | Evidence |
|---|---|---|
| MCP as the primary cross-agent standard | BUILT | `src/mcp/main.ts`, `src/mcp/protocol.ts`, `test/agent/mcpProtocol.test.ts` |
| Separately executable server on the same core engine | BUILT: runs with `node dist/mcp/server.js`, no editor needed; shares `src/extract` with the viewer's review feature. It ships only inside the extension package, not as its own package | `dist/mcp/server.js`, `src/mcp/main.ts`, `documentation/Agent-Tools.md` |
| `read_document` (vision name kept) | BUILT: text of a document, capped by `maxCharacters` (100 to 5,000,000, never above the setting), with a next-range hint when cut | `src/agent/toolSpecs.ts`, `test/agent/toolRunner.test.ts` |
| `describe_document` and `read_document_part` (real tools not in the vision list) | BUILT: structure only (pages, outline, sheets, slides, archive entries, tables, metadata); one piece by pages, sheet and range, slides, entry, table, rows or lines | `src/agent/toolSpecs.ts`, `documentation/Agent-Tools.md` |
| `identify_file`, `inspect_file`, `get_file_metadata` | PARTIAL: `describe_document` returns kind, size and metadata for the roughly 30 supported formats; no separate tool | `src/extract/detect.ts`, `documentation/Extract-API.md` |
| `identify_files` (batch) | NOT PLANNED: every tool takes one path; no roadmap entry | `src/agent/toolSpecs.ts` |
| `extract_file_text`, `extract_file_content` | PARTIAL: covered by `read_document` under another name | `src/agent/toolSpecs.ts` |
| `inspect_pdf`, `inspect_spreadsheet` | PARTIAL: page count and outline for PDF, sheet names with sizes and A1 ranges for spreadsheets, through `describe_document` and `read_document_part`; no statistics | `documentation/Extract-API.md` |
| `inspect_image`, `inspect_media`, `inspect_binary` | PARTIAL: images give metadata only, audio and video give type only, an unknown binary gives metadata and a 256-byte hex preview; no OCR | `documentation/Overview.md` section 11, `documentation/Master-Feature-Matrix.md` |
| `inspect_certificate` | NOT PLANNED: no roadmap entry, no code | none |
| `inspect_json`, `inspect_xml`, `inspect_yaml`, `inspect_csv` | PARTIAL: files are returned as text; CSV is parsed quote-aware with delimiter detection and a row window; no schema or path tool | `documentation/Master-Feature-Matrix.md` |
| `inspect_database` | PARTIAL: SQLite tables, schema and row counts are described; a table can be read by rows | `documentation/Extract-API.md` |
| `query_database` | NOT PLANNED for agents: the viewer has a one-statement read-only SQL box, but the MCP surface is deliberately read-only with no query language; no roadmap entry | `SECURITY.md`, `documentation/Agent-Tools.md` |
| `inspect_api_specification`, `inspect_har`, `decode_jwt` | NOT PLANNED: no roadmap entry | `documentation/Roadmap-Decisions.md` |
| `inspect_archive`, `list_archive_contents` | PARTIAL: zip, tar, tar.gz, gz entries are listed; 7z returns `unsupported` | `documentation/Extract-API.md`, `documentation/Master-Feature-Matrix.md` |
| `extract_archive_entry` | PARTIAL: `read_document_part` with `entry` returns one text entry; nothing is written to disk by the tools | `documentation/Agent-Tools.md` |
| `inspect_package`, `inspect_dependencies` | NOT PLANNED: jar, whl, vsix and similar open as archives only | `documentation/Master-Feature-Matrix.md` |
| `search_workspace_files`, `search_file_contents` | PLANNED: package W2-search, "search inside documents"; not built | `documentation/Roadmap-Decisions.md` (packages table) |
| `find_duplicate_files` | NOT PLANNED: no roadmap entry | none |
| `compare_files`, `compare_documents`, `compare_spreadsheets`, `compare_directories` | NOT PLANNED as agent tools. Comparison exists only inside the viewer as Review changes (see 21, P0) | `src/review/compare.ts`, `documentation/Review-Changes.md` |
| `convert_file`, `convert_multiple_files`, `format_file`, `compress_file`, `transform_structured_data` | NOT PLANNED as agent tools: the server is read-only by design | `documentation/Agent-Tools.md` "Security model" |
| `generate_file_hash` | NOT PLANNED: no roadmap entry | none |
| Workspace intelligence tools (`get_workspace_overview`, `analyze_workspace_files`, `find_large_files`, `find_unused_assets`, `get_project_file_inventory`, `get_file_relationships`) | NOT PLANNED: no roadmap entry | none |
| Registry tools (`lookup_format` and eight others) | NOT PLANNED: there is no format knowledge registry to query (see 19.1) | none |
| Tool names consistent between MCP and a future CLI | NOT PLANNED: no CLI product exists; the developer script `scripts/extract-cli.mjs` uses the same extraction core but its own flags | `scripts/extract-cli.mjs` |

## 14.3 MCP Resources

Not built. The server answers a resource request with "method not found". The tools themselves follow the vision's rule about context: a document is read in capped parts on demand instead of being loaded whole.

| Capability | Status | Evidence |
|---|---|---|
| Discoverable resources (format catalog, capabilities, metadata, contents, sheet info, schemas, archive trees, conversion info, inventories, reports, signatures) | NOT PLANNED: `documentation/Agent-Tools.md` states resources are not offered; no roadmap entry | `documentation/Agent-Tools.md` "Protocol" |
| Generated on demand, workspace-scoped, light on context | BUILT for the tools: caps on characters, a next-range hint, part reads, roots | `src/agent/limits.ts`, `src/agent/pathPolicy.ts` |

## 14.4 Reusable AI Prompts

MCP prompts are not offered. The nearest thing is the fixed task list in Ask AI: Explain, Improve, Summarize, Translate and Ask (free text). The selection is wrapped between untrusted-content markers and the task sits outside them.

| Capability | Status | Evidence |
|---|---|---|
| Explain This File, Summarize This Document | PARTIAL: available as Ask AI tasks on a selection, not as a whole-file template | `src/webview/aiContext.js`, `documentation/AI-Agent-Integration.md` section 4 |
| Analyze Spreadsheet, Investigate Log, Compare Documents, Analyze API Specification, Explain Database Schema, Inspect Archive, Review Configuration Files, Find Project Assets, Convert Documents, Prepare Context for Code Generation | NOT PLANNED: no prompt templates exist and no roadmap entry | none |

## 14.5 Native IDE AI Integrations

In VS Code the three tools are contributed in `package.json` under `languageModelTools` and registered with `vscode.lm.registerTool`. Registration is feature-detected, so VS Code 1.75 and the browser build skip it. Setting `ultimateViewer.agentTools.enabled` (default on) switches them. An optional provider (`ultimateViewer.agentTools.mcpAutoRegister`, default off) offers the MCP server to the editor's own agent through `registerMcpServerDefinitionProvider`.

| Capability | Status | Evidence |
|---|---|---|
| Extension-contributed language model tools | BUILT: three tools, schemas generated from one definition, registered in the real-editor test host | `package.json` (`contributes.languageModelTools`), `src/agent/vscode/registerTools.ts`, `test/integration/agentTools.ts` |
| Tool descriptions and parameter schemas | BUILT: strict JSON objects; unknown fields refused with a sentence | `src/agent/toolSpecs.ts`, `test/agent/toolSpecs.test.ts` |
| Context-aware tool availability | BUILT: `when` clause on the setting; a call while off says so; desktop only | `package.json`, `src/agent/vscode/lmApi.ts` |
| User-visible execution confirmation | PARTIAL: `prepareInvocation` returns "Allow reading <path>?" for paths outside the workspace; the text is asserted in tests, the real chat dialog was not exercised | `documentation/Agent-Tools.md` "What was not verified" |
| Agent-invokable FileGrix commands | PARTIAL: 13 commands exist and can be run with `executeCommand`; none is designed or documented for agents | `package.json` (`contributes.commands`) |
| MCP for Cursor, Antigravity, Kiro, Windsurf, Claude Code | PARTIAL: copy-paste configuration for each; Windsurf's format is unverified; none run | `src/agent/mcpConfig.ts`, `test/agent/mcpConfig.test.ts` |
| Additional native adapters | PARTIAL: the MCP definition provider is registered in the 1.145 test host; no agent launched the server through it, and the `ELECTRON_RUN_AS_NODE` launch path is untested | `src/agent/vscode/mcpRegistration.ts` |

## 14.6 AI Agent Setup Assistant

Two commands carry this: **Copy MCP Server Configuration** (pick a client, paste) and **Show Agent Tools Status** (writes to the output log: setting state, registered tools, whether `server.js` exists, MCP registration state, readable folders, effective limits). **Show AI Targets** lists detected Ask AI targets.

| Capability | Status | Evidence |
|---|---|---|
| Detect compatible AI integrations | BUILT: editor name, installed extension ids and registered command ids are checked; only detected targets are shown | `src/ai/detect.ts`, `test/aiTargets.test.ts` |
| One-click MCP setup | PARTIAL: copy to clipboard, plus optional auto-registration in editors with the provider API; nothing edits a client's own configuration file | `src/agent/vscode/commands.ts`, `src/agent/vscode/mcpRegistration.ts` |
| Generate platform-specific MCP configuration | BUILT: eleven client entries with absolute `server.js` path and workspace roots, no secret; checked against vendor documents, not against running clients | `src/agent/mcpConfig.ts`, `test/agent/mcpConfig.test.ts` |
| Validate MCP server connectivity | PARTIAL: the status command checks that `server.js` exists; it does not start or call it | `src/agent/vscode/commands.ts` |
| Display available tools | PARTIAL: listed in the status log | `src/agent/vscode/commands.ts` |
| Enable and disable tool groups | PARTIAL: one on/off switch for all tools; no groups | `package.json` (`ultimateViewer.agentTools.enabled`) |
| Workspace and global availability | PARTIAL: the settings follow the editor's user and workspace scopes; MCP roots come from the workspace folders | `package.json`, `documentation/Agent-Tools.md` |
| Project-specific AI instructions | NOT PLANNED: no roadmap entry | none |
| Agent configuration templates | PARTIAL: MCP snippets only | `src/agent/mcpConfig.ts` |
| Integration diagnostics | PARTIAL: the status log and a troubleshooting section | `documentation/Agent-Tools.md` "Troubleshooting" |
| Explain permissions and capabilities | PARTIAL: written in documentation and in the Ask AI first-send preview; no in-product permissions page | `documentation/Agent-Tools.md`, `documentation/AI-Agent-Integration.md` section 7 |

## 14.7 Agent Instructions and Skills

Not built. FileGrix writes no instruction file into a project.

| Capability | Status | Evidence |
|---|---|---|
| Templates for `AGENTS.md`, `CLAUDE.md`, `.github/copilot-instructions.md`, `.cursor/rules/`, Kiro steering, Antigravity instructions | NOT PLANNED: no roadmap entry | none |
| Never create or modify project instructions without approval | BUILT: nothing writes such files; the only writes are an export or print the person asks for, and `workbench.editorAssociations` after a confirmation | `documentation/Agent-Tools.md` "Security model", `src/typeOptOutCommand.ts` |

## 14.8 AI Agent Workflows

The vision's workflows are examples of what an agent does with the tools. Only the reading half exists, and none was run with a real agent.

| Capability | Status | Evidence |
|---|---|---|
| Document analysis (review 20 PDFs, summarize differences) | PARTIAL: an agent can describe and read each PDF in parts; there is no compare tool and no multi-file call | `documentation/Agent-Tools.md` |
| File conversion by agent | NOT PLANNED: conversion is not exposed to agents | `documentation/Agent-Tools.md` "Security model" |
| Log investigation | NOT PLANNED: no log parser or stack-trace tool; a log is read as text | `documentation/Roadmap-Decisions.md` |
| Data analysis (inspect a spreadsheet, extract ranges) | PARTIAL: sheet names, sizes and A1 range reads exist; no statistics or anomaly tool | `src/agent/toolSpecs.ts` |
| Workspace investigation (find large unused media) | NOT PLANNED: no workspace tools | none |

## 14.9 AI Privacy and Permission Controls

| Capability | Status | Evidence |
|---|---|---|
| No FileGrix AI account, model, subscription or API key | BUILT: none is needed or asked for | `documentation/AI-Agent-Integration.md`, `documentation/Marketing-Claims.md` claim 21 |
| No FileGrix cloud upload | BUILT by design: the webview policy allows only the extension's own files, `data:` and `blob:`; no network-capture run over all samples exists | `src/html.ts` (`connect-src`), `documentation/Marketing-Claims.md` claim 2 |
| Local MCP execution | BUILT | `src/mcp/main.ts` |
| Workspace-scoped access | BUILT: `resolveDocumentPath` refuses a path outside every root before touching the disk, follows no link out of a root, and requires a regular file; the file is opened with `O_NOFOLLOW` | `src/agent/pathPolicy.ts`, `test/agent/pathPolicy.test.ts` |
| Read-only by default | BUILT: no write tool exists | `documentation/Agent-Tools.md` |
| Explicit permission for modifications; confirmation for destructive operations | PLANNED: package W3-edits (safe agent edit commands, off by default, with backup and review); not built | `documentation/Roadmap-Decisions.md` (packages table), `documentation/Morning-Report.md` |
| Sensitive file protection; `.env`, private keys and credential files excluded from default extraction; secret masking and redaction | NOT PLANNED: no code and no roadmap entry. A `.env` file inside an allowed root is read like any text file. This is a gap against the vision | `src/agent/` (no match found), `src/extract/` |
| File size and context limits | BUILT: 100 MB default file cap (`maxFileSizeMB`), 400,000 character default cap, 30 second timeout, extractor limits for entries, rows, pages and compression ratio | `package.json`, `documentation/Overview.md` section 11 |
| Tool execution audit history | PARTIAL: the MCP server writes one metadata line per call to stderr (tool, ok, code, characters, milliseconds, never document text or paths); no history view | `documentation/Agent-Tools.md` "Lifecycle and exit codes" |
| Configurable AI tool permissions | PARTIAL: roots, the on/off switch, and the shared limit settings | `package.json` |
| No arbitrary code execution through tools | BUILT: read-only; the extractor starts no process and makes no network call (a test replaces network and process functions with throwing stubs) | `test/extract/`, `documentation/Overview.md` section 11 |
| Disclose that a selection goes to the agent's own provider | BUILT: first send shows exactly what goes to which agent; `confirmBeforeSend` setting; selection sent as untrusted data | `documentation/AI-Agent-Integration.md` sections 7 and 10, `package.json` |
| Hidden-content check on what an agent will read | BUILT as a scanner and a viewer panel; a pre-send warning inside Ask AI was designed in section 7a of the AI document and is not confirmed as wired | `src/hiddenContent.ts`, `src/webview/hidden/`, `documentation/AI-Agent-Integration.md` section 7a |

---

# 15. File Automation and Developer Utilities

As built, FileGrix is a viewer, not an automation tool. It works on one file in one tab. The only automation is live refresh when a file changes on disk. There are no batch operations, workflows, presets or developer utilities. The rest of the section is not in any roadmap document.

## 15.1 Command-Based Operations

| Capability | Status | Evidence |
|---|---|---|
| Inspect File | PARTIAL: the viewer is the inspection; PDF document properties, SQLite Info tab, hex data inspector, font name table | `src/webview/pdfDocInfo.js`, `src/webview/sqliteInfo.js`, `src/webview/hexExtra.js` |
| Preview File | BUILT: 107 registered patterns plus a second editor for any file | `package.json` (`contributes.customEditors`) |
| Extract Metadata | PARTIAL: per viewer, shown on screen; agents get metadata through `describe_document` | `src/webview/pdfDocInfo.js`, `src/extract/` |
| Calculate Hash | NOT PLANNED: no hash command; a SHA-256 prefix appears only in Review changes for binaries over 16 MB | `documentation/Review-Changes.md` |
| Validate File | NOT PLANNED: files are checked for safety while opening, not validated on request | none |
| Format Data | NOT PLANNED | none |
| Convert File | PARTIAL, one way and limited: Markdown to HTML, PDF and Word; spreadsheet "Save a copy as" CSV, TSV, XLSX, JSON; SQLite and columnar data to CSV or JSON; draw.io page to SVG | `documentation/Marketing-Claims.md` section 2, `src/exportFile.ts` |
| Compare Files | PARTIAL: Review changes compares an open file with its previous, Git HEAD or last-saved version; two arbitrary files cannot be compared | `src/review/compare.ts`, `test/review/compare.test.ts` |
| Compress Files | NOT PLANNED | none |
| Extract Archive | BUILT: search, selection, one file through a Save dialog or several into a named folder with Merge or Replace confirmation, path-safety rules | `src/archiveExtract.ts`, `src/webview/archiveExtractCore.js`, `test/e2e/archives.e2e.mjs` |
| Search File Contents | PARTIAL: search inside the open document in most viewers; across files is planned | `documentation/Master-Feature-Matrix.md`, `documentation/Roadmap-Decisions.md` (W2-search) |
| Generate Report | NOT PLANNED | none |
| Export Inspection Results | NOT PLANNED: tables export to CSV or JSON; inspection panels do not export | `documentation/Master-Feature-Matrix.md` |

## 15.2 Batch Processing

| Capability | Status | Evidence |
|---|---|---|
| Multi-file rename, conversion, image compression, metadata, hash, validation, document extraction, archive operations, bulk comparison | NOT PLANNED: the extension handles one file per tab; no roadmap entry for batch work | `src/viewerProvider.ts` (`supportsMultipleEditorsPerDocument: false`), `documentation/Roadmap-Decisions.md` |

## 15.3 Workflow Automation

| Capability | Status | Evidence |
|---|---|---|
| File watchers; automatic preview refresh | BUILT: one watcher per open panel, 300 ms debounce, two stat checks must agree; setting `autoRefresh` (`unlessEdited`, `always`, `off`); an unsaved edit is never replaced without asking | `src/documentWatcher.ts`, `src/liveRefresh.ts`, `test/liveRefresh.test.ts` |
| File-type-based actions, folder processing, automatic metadata extraction, processing rules, presets, batch workflows, exportable profiles | NOT PLANNED: no roadmap entry | none |

## 15.4 Developer Utilities

| Capability | Status | Evidence |
|---|---|---|
| Base64, URL, UUID, checksum, timestamp, color, regex, JSONPath, SQL formatter, text cleaner, Unicode inspector, MIME lookup, size converter, binary and decimal converter, Markdown table generator | NOT PLANNED: none exists. Two nearby features are not these tools: the hex view data inspector reads bytes as numbers and dates, and the hidden-content scan reports invisible Unicode characters | `src/webview/hexCore.js`, `src/webview/hidden/textScan.js` |

---

# 16. IDE Integration and Developer Experience

FileGrix registers as a VS Code custom editor (`ultimateViewer.preview`, 107 file patterns, plus `ultimateViewer.any` for any file). It adds an Explorer menu, an editor title button, 13 commands and 4 keybindings. It contributes no sidebar and no tree view. It declares support for untrusted workspaces and virtual workspaces.

## 16.1 Native IDE Integration

| Capability | Status | Evidence |
|---|---|---|
| Native custom editor tabs | BUILT: seven file types opened in the real editor test | `src/viewerProvider.ts`, `test/integration/suite.ts` |
| Explorer right-click menu, Open With | BUILT: **Open With** and **Open as Hex** in the Explorer menu | `package.json` (`contributes.menus`) |
| Open Preview command | PARTIAL: `openWith`, `openAsText`, `openAsHex` and `openAt` exist; there is no command named Preview | `package.json` (`contributes.commands`) |
| FileGrix sidebar; custom tree views | NOT PLANNED: no `views` contribution exists; no roadmap entry | `package.json` (`contributes` keys) |
| Command Palette integration | BUILT: 13 commands | `package.json` |
| Keyboard shortcuts | BUILT: Print (`Ctrl+P`), Refresh (`Ctrl+Alt+R`), Copy Link (`Ctrl+Alt+L`), Ask AI (`Alt+Shift+A`), active only in a viewer tab | `package.json` (`contributes.keybindings`) |
| Editor split view | NOT PLANNED: `supportsMultipleEditorsPerDocument` is false, so one file cannot be shown twice | `src/viewerProvider.ts` |
| Multi-file preview; multiple simultaneous viewer tabs | BUILT for different files, as ordinary editor tabs | `src/viewerProvider.ts` |
| Preview history, recent files, pinned files, quick navigation | NOT PLANNED: left to the editor's own features; no roadmap entry | none |
| Breadcrumb navigation | NOT PLANNED: PDF outline, Markdown table of contents and Word outline exist inside documents, not as editor breadcrumbs | `src/webview/mdToc.js`, `src/webview/docxTools.js` |

## 16.2 Smart File Handling

| Capability | Status | Evidence |
|---|---|---|
| Automatic file type recognition; automatic viewer selection | BUILT: content decides the viewer, not the name | `src/webview/formats.js` (`sniff`), `documentation/Master-Feature-Matrix.md` |
| Custom file associations | BUILT: **Choose File Types** writes `workbench.editorAssociations` only after a confirmation | `src/typeOptOutCommand.ts`, `src/typeOptOut.ts`, `test/typeOptOut.test.ts` |
| Configurable default viewer | PARTIAL: through the editor's own association; setting `openFromChatsAndAgents` controls takeover of files opened by chats | `package.json`, `src/takeover.ts` |
| Open With options | BUILT: viewer, text and hex | `package.json` |
| Fallback text and hex viewer | BUILT: unknown, empty or damaged files end on a preview page with a text, JSON or hex view and the reason | `src/webview/fallbackView.js`, `documentation/Overview.md` |
| Unsupported format identification | PARTIAL: a reason is shown; the format is not named unless it is one FileGrix knows | `src/webview/fallbackView.js` |
| Preview refresh; file change notifications | BUILT: banner "changed on disk", Refresh button, `Ctrl+Alt+R` | `src/liveRefresh.ts`, `src/documentWatcher.ts` |
| Large file warning | PARTIAL: files over `maxFileSizeMB` (default 100) are refused with a message naming the setting; no warning before that | `package.json`, `src/viewerProvider.ts` |
| Unsaved change detection | BUILT: the host owns the dirty state; refresh asks first; hot-exit backup | `src/pendingBytes.ts`, `src/saveCoordinator.ts` |

## 16.3 Customizable Interface

| Capability | Status | Evidence |
|---|---|---|
| Light and dark themes; automatic IDE theme synchronization | BUILT: colours follow the editor's variables; a contrast guard corrects weak pairs; 27 palettes tested | `documentation/Themes-Reference.md`, `test/theme.test.js` |
| High-contrast support | BUILT: High Contrast and High Contrast Light are among the tested palettes | `documentation/Themes-Reference.md` |
| Custom viewer themes | NOT PLANNED: viewers follow the editor theme; no separate theme setting | `documentation/Themes-Reference.md` |
| Configurable layouts, adjustable panels, resizable sections, compact and expanded modes | NOT PLANNED: no setting exists for these | `package.json` (`contributes.configuration`) |
| Fullscreen viewing | PARTIAL: PDF presentation mode and Markdown slide mode | `src/webview/pdfPresent.js`, `src/webview/mdSlides.js` |
| Font and typography settings | PARTIAL: `bengaliFont` and `pageAppearance` settings only | `package.json` |
| Accessibility-friendly navigation | PARTIAL: automated axe audit green; no human screen-reader or keyboard pass | `documentation/Overview.md` section 6, `documentation/Marketing-Claims.md` section 2 |

## 16.4 Productivity and Navigation

| Capability | Status | Evidence |
|---|---|---|
| Keyboard-first operation; command search; quick actions; context-aware commands | PARTIAL: Command Palette commands and `when` clauses on the viewer tab; viewers have their own keys (grid, slides, hex) | `package.json`, `documentation/Master-Feature-Matrix.md` |
| Copy filename, absolute path, relative path, URI, directory path | PARTIAL: **Copy Link to This Place** copies a path, a URI or both (`links.copyFormat`); the editor's own Explorer commands cover the rest | `src/copyLink.ts`, `package.json` |
| Reveal in native explorer; open in external application | PARTIAL: buttons on the preview page for unknown or failed files | `documentation/Overview.md` (universal fallback) |
| Open in terminal | NOT PLANNED | none |
| File metadata in status views | PARTIAL: file name, status text and change count in the viewer header; no status-bar item | `documentation/Master-Feature-Matrix.md` section 1 |

## 16.5 Workspace Management

| Capability | Status | Evidence |
|---|---|---|
| Workspace-level and user-level settings | BUILT: 29 settings; some are `resource` scoped, so a folder's own value applies | `package.json` |
| Configurable file associations | BUILT: see 16.2 | `src/typeOptOut.ts` |
| Per-project viewer preferences | PARTIAL: PDF view settings are read for the folder that holds the file | `src/pdfSettings.ts`, `test/pdfSettings.test.ts` |
| Multi-root workspace support | PARTIAL: agent tools take every local workspace folder as a root; the viewer itself works per file; not tested in a multi-root window | `src/agent/vscode/settings.ts` |
| Per-workspace ignore rules; workspace processing presets | NOT PLANNED | none |
| Viewer state restoration | BUILT: scroll, zoom, page, sheet and selection are saved through webview state and restored; undo history does not survive a rebuilt page | `src/webview/session.js`, `documentation/Architecture.md` "Session protocol" |

---

# 17. Remote, Cloud and Development Environment Compatibility

The source is `documentation/Editor-Compatibility.md` (written 2026-11-09), which lists 30 environments: **3 verified, 12 expected, 7 partial, 5 unknown, 3 not supported**. Verified means the extension was run there. Expected means it is a VS Code base with the same extension API and was not run. The package states `engines.vscode ^1.75.0`; a one-time notice shows below 1.85 (`src/compat.ts`). The extension is not published, so every install is from a VSIX file. In the tables below the document's own status word is kept in the Status cell.

The three verified environments: VS Code 1.145.2 on macOS Apple Silicon (14 real-editor tests pass), VS Code 1.75.0 on macOS Apple Silicon (same 14 pass; two old-browser bugs found and fixed), and Antigravity IDE 2.6.0 (used by hand by the owner before the latest security upgrades; not re-run).

## 17.1 IDE and Editor Targets

| Capability | Status | Evidence |
|---|---|---|
| Visual Studio Code | BUILT: VERIFIED on macOS Apple Silicon at 1.145.2 and 1.75.0; Windows, Linux, macOS Intel and Insiders are EXPECTED, not run | `documentation/Editor-Compatibility.md` rows 1 to 6, `test/integration/suite.ts` |
| VSCodium | PARTIAL: EXPECTED (Open VSX, follows VS Code), not run | `documentation/Editor-Compatibility.md` row 14 |
| Cursor | PARTIAL: EXPECTED, not run; base version not checked | `documentation/Editor-Compatibility.md` row 15 |
| Windsurf | PARTIAL: EXPECTED, not run | `documentation/Editor-Compatibility.md` row 16 |
| Kiro | PARTIAL: EXPECTED, not run | `documentation/Editor-Compatibility.md` row 18 |
| Antigravity | BUILT: VERIFIED (IDE 2.6.0, VS Code base 1.107.0 read from the app) by hand use; not an automated run | `documentation/Editor-Compatibility.md` row 17 and section 5.3 |
| GitHub Codespaces | PARTIAL: status PARTIAL; real extension host on Linux, not run | `documentation/Editor-Compatibility.md` row 9 |
| GitHub Web Editor (github.dev) and vscode.dev | PARTIAL: status PARTIAL; the web build runs in `@vscode/test-web` with headless Chromium for six file types, not on the real sites; agent tools and print file are off there | `documentation/Editor-Compatibility.md` rows 7, 8; `test/web/suite.ts` |
| Gitpod Classic (OpenVSCode Server), code-server | PARTIAL: EXPECTED, not run | `documentation/Editor-Compatibility.md` rows 22, 24 |
| Ona, Eclipse Che, Eclipse Theia, StackBlitz, CodeSandbox | NOT PLANNED: UNKNOWN; no evidence either way and no test scheduled | `documentation/Editor-Compatibility.md` rows 21, 23, 25, 29, 30 |
| Trae, Positron | PARTIAL: EXPECTED, not run (not in the vision list) | `documentation/Editor-Compatibility.md` rows 19, 20 |
| Remote SSH, WSL, Remote Tunnels, Dev Containers | PARTIAL: status PARTIAL; the extension host runs remote and viewers run locally by design; print falls back to a save dialog; not run in a real remote window | `documentation/Editor-Compatibility.md` rows 10 to 13 and section 4 |
| Remote file systems and virtual workspaces | PARTIAL: `virtualWorkspaces.supported: true` is declared; exercised only in the web build test | `package.json` (`capabilities`) |
| Multi-root remote workspaces | NOT PLANNED: no evidence and no test | none |
| Smoke tests in Cursor, Windsurf, Kiro, Antigravity and the browser sites | PLANNED: listed as open work and as a release gate | `documentation/Publishing-Plan.md` sections 5 and 8 |
| Traditional Microsoft Visual Studio | NOT PLANNED: NOT SUPPORTED; it is not a VS Code editor and needs a separate VSIX extension | `documentation/Editor-Compatibility.md` row 28 |
| Zed, JetBrains | NOT PLANNED: NOT SUPPORTED; not VS Code based (not in the vision) | `documentation/Editor-Compatibility.md` rows 26, 27 |

## 17.2 Cloud and Development Ecosystem Integrations

FileGrix makes no network call, so every feature that fetches remote content conflicts with its own rule (`documentation/Roadmap-Decisions.md`, "Items that conflict with our promises").

| Capability | Status | Evidence |
|---|---|---|
| Git repository awareness | PARTIAL: Review changes reads the committed version of the open file through the built-in Git extension, with a 4 second limit | `src/review/gitBaseline.ts`, `documentation/Review-Changes.md` |
| GitHub file discovery, Azure DevOps, build and pipeline artifacts, CI/CD reports, package registry artifacts, remote artifact download, cloud storage | NOT PLANNED: needs network access, which the no-network rule excludes; no roadmap entry | `documentation/Roadmap-Decisions.md`, `SECURITY.md` |

## 17.3 Runtime-Aware Architecture

| Capability | Status | Evidence |
|---|---|---|
| Local desktop extension host | BUILT | `dist/extension.js`, `test/integration/suite.ts` |
| Remote extension host | PARTIAL: designed and documented; not run | `documentation/Editor-Compatibility.md` section 4 |
| Browser-based extension host | PARTIAL: separate web entry `dist/web/extension.js`; tested in a test browser only | `package.json` (`browser`), `test/web/suite.ts` |
| Cloud workspace runtime | PARTIAL: expected to behave as remote host; not run | `documentation/Editor-Compatibility.md` row 9 |
| Show capability availability instead of failing silently | BUILT: feature detection of the language model and MCP APIs; the web build's tool commands say they are unavailable | `src/agent/vscode/lmApi.ts`, `src/compat.ts` |

---

# 18. File Security, Privacy and Reliability

Every file is treated as hostile input. The rules are in `SECURITY.md` and `documentation/Architecture.md`.

- The webview policy is built per file type with a per-load nonce. `connect-src` allows only the extension's own files, `data:` and `blob:`, so a rendered document cannot send data out.
- `unsafe-eval` is allowed only for spreadsheets (ExcelJS). PDFs run with eval and XFA turned off and `wasm-unsafe-eval` only.
- Markdown is sanitised with DOMPurify; diagram output and exported HTML are sanitised again. Archive entry names are inserted as text.
- SQLite opens read-only in a worker that can be ended, one read statement at a time.
- Passwords are used once, in memory, and never stored or logged.
- The extension makes no network call and has no telemetry. This is a design rule and a policy; no network-capture run over all samples exists.
- Every message from the webview is checked for shape and size.

**Tested numbers.** Unit tests: 3,234 passed, 1 skipped, in 119 files (run by this author on 2026-11-10 with `pnpm exec vitest run`). Browser end-to-end tests: 624 and real-editor tests: 75, as reported by the owner's session; this author did not re-run them, and `documentation/Overview.md` still records the older figures 566 and 66. Accessibility audit: 26 themes, 143 sample files plus open states, 4,602 pages (axe, WCAG 2.2 A and AA plus best practice); one finding, fixed, and a re-run limited to the affected files is clean (`documentation/Morning-Report.md`). Open problem: the real-editor suite failed in about 3 of 10 full runs in the 2026-11-09 report, cause not found (`documentation/Learnings.md`).

## 18.1 Security

| Capability | Status | Evidence |
|---|---|---|
| Safe file parsing | BUILT: hostile-file limits for size, time, entries, rows, nesting; tests for zip bombs, entity expansion, deep nesting, truncated and random files | `documentation/Overview.md` section 11, `test/extract/` |
| No automatic execution of opened files | BUILT: notebooks are drawn, never run; PDF JavaScript and XFA off; SVG scripts blocked | `SECURITY.md`, `documentation/Master-Feature-Matrix.md` |
| Archive path traversal protection | BUILT: names cleaned, `..` and absolute paths refused on extraction | `src/archivePaths.ts`, `test/archivePaths.test.ts` |
| ZIP bomb detection | BUILT: 1,000:1 ratio limit, 1 GiB declared size, 64 MiB per entry, 5,000 entries in the viewer, 10,000 in the extractor | `documentation/Overview.md` sections 9 and 11 |
| Malformed file handling | PARTIAL: ends on a preview page with a reason or a typed error; verified on the listed samples only, no random-byte fuzz run | `documentation/Marketing-Claims.md` claim 10 |
| File size and resource limits | BUILT: `maxFileSizeMB`, character cap, timeout, worker heap cap of 2 GiB | `package.json`, `documentation/Extract-API.md` |
| Safe HTML and SVG rendering | BUILT: DOMPurify, strict policy, scripts and event handlers removed | `SECURITY.md`, `src/html.ts` |
| Script and embedded content restrictions | BUILT: policy per file type, checked by tests | `src/html.ts`, `test/webview.test.js` |
| Certificate and key privacy protection; sensitive content masking | NOT PLANNED: no code and no roadmap entry | none |
| Secure temporary file handling | BUILT: print copy written with mode 600 in a random folder, at most 20 kept, removed on deactivate, never a recursive delete | `src/printFile.ts`, `src/printTemp.ts`, `test/printTemp.test.ts` |
| Safe extraction paths | BUILT: save dialog or a named folder with Merge or Replace confirmation | `src/archiveExtract.ts` |
| Explicit confirmation for destructive operations | BUILT: lossy Word and Excel save asks first; Revert in Review changes is a modal and writes only if the disk stamp is unchanged; overwrite guard on save | `src/review/reviewController.ts`, `package.json` (`confirmLossySave`) |

## 18.2 Privacy

| Capability | Status | Evidence |
|---|---|---|
| Local-first processing | BUILT by policy and webview rules; not proven with the network off | `src/html.ts`, `documentation/Marketing-Claims.md` claims 2 and 3 |
| No mandatory cloud account; no mandatory AI service | BUILT | `documentation/Marketing-Claims.md` claim 21 |
| Explicit AI data-sharing consent | BUILT: nothing is sent without a click; first send shows the exact text and target | `package.json` (`ai.confirmBeforeSend`), `documentation/AI-Agent-Integration.md` section 7 |
| Sensitive information redaction | NOT PLANNED: no code and no roadmap entry | none |
| Configurable telemetry | NOT PLANNED: deliberately excluded; there is no telemetry at all, so nothing to configure | `documentation/Roadmap-Decisions.md` "Our promises" |
| No unnecessary file content collection | BUILT: nothing is collected; review baselines stay in memory only | `documentation/Review-Changes.md` |
| Workspace privacy controls | PARTIAL: agent roots and the on/off switch; the hidden-content scan setting `hiddenContent.autoScan` | `package.json` |
| Configurable cache and index locations; cache and index cleanup | NOT PLANNED: no persistent cache or index exists; only the print copy is written and it is removed | `src/printTemp.ts` |

## 18.3 Performance

| Capability | Status | Evidence |
|---|---|---|
| Lazy loading | BUILT: heavy libraries (docx, Graphviz, TIFF, PSD, fonts, fflate) load on first use | `src/webview/scripts.json`, `documentation/Architecture.md` |
| On-demand parsing | BUILT: Parquet reads the footer then only needed row groups; the extractor reads parts | `documentation/Architecture.md` "Columnar data" |
| Large file streaming | BUILT: media always streams; PDFs and images above 32 MiB stream; other files arrive in 4 MiB chunks | `src/chunking.ts`, `test/chunking.test.ts` |
| Virtualized tables | BUILT: spreadsheet, SQLite and columnar grids draw only the visible window | `src/webview/sheetGrid.js`, `src/webview/sqliteGrid.js`, `test/sheetWindow.test.js` |
| Virtualized lists | PARTIAL: font glyph grid is windowed; other lists are not documented as such | `src/webview/fontCore.js` |
| Incremental rendering | BUILT: large CSV scanned in time-sliced steps (about 30 ms) | `src/webview/sheetText.js`, `test/sheetText.test.js` |
| Thumbnail caching; preview caching | NOT PLANNED: Explorer thumbnails are listed as not built; the only cache holds unsaved edits | `documentation/Overview.md` section 3 |
| Background and worker-based processing | BUILT: SQLite, TIFF and PSD, libarchive in page workers; extraction in Node worker threads | `src/extract/service.ts`, `src/webview/sqliteWorker.js` |
| Memory usage controls | BUILT: `maxFileSizeMB`, `review.maxBaselineMB` (50 default), worker heap cap | `package.json`, `src/review/baselineStore.ts` |
| Cancellation of long-running operations | BUILT: extraction calls are cancellable; the MCP server honours `notifications/cancelled`; a long SQLite query ends its worker | `src/extract/service.ts`, `test/agent/mcpServer.e2e.test.ts` |
| Progress indicators | PARTIAL: shown for export, sort and a few long operations, not everywhere | `src/webview/mdExportUi.js`, `documentation/Architecture.md` |
| Resource usage monitoring | NOT PLANNED | none |

## 18.4 Reliability

| Capability | Status | Evidence |
|---|---|---|
| Graceful unsupported format handling | BUILT: preview page with text or hex and the reason | `src/webview/fallbackView.js` |
| Corrupted file detection; parser error reporting | PARTIAL: typed error codes and plain sentences from the extractor; damaged PDF, Word and PNG samples verified; no fuzz corpus | `src/extract/errors.ts`, `documentation/Overview.md` |
| Crash recovery for viewer state | PARTIAL: state and unsaved edits are restored after a tab is rebuilt or the editor restarts (hot-exit backup); edits made in the last 500 ms before a hide can be lost, and undo history is not kept | `documentation/Architecture.md` "Data flow" |
| Safe file watching | BUILT: settle check, own saves never trigger a reload, overwrite guard | `src/liveRefresh.ts`, `test/liveRefresh.test.ts` |
| Automatic resource cleanup | BUILT: each viewer's `destroy()` releases object URLs, observers and workers | `src/webview/registry.js`, `documentation/Architecture.md` |
| Stable large file handling | PARTIAL: a 1,000,000-row CSV was measured once on a loaded machine, no clean repeat | `documentation/Marketing-Claims.md` section 2 |
| Version compatibility checks | BUILT: notice below VS Code 1.85; a build id detects a page and host from different builds | `src/compat.ts`, `src/buildId.ts`, `src/updateGuard.ts` |
| Comprehensive test coverage | BUILT: 3,234 unit tests run by this author; browser, real-editor and audit figures above | `test/`, `vitest.config.mjs` |
| Format handler isolation | BUILT: a viewer that throws falls back to the preview page; viewers register separately | `src/webview/registry.js`, `test/viewers.test.js` |

---

# 19. FileGrix Core Engine and Extensibility Architecture

As built, there is no single "FileGrix Core Engine" package. The extension has two halves that do not share parsing code. The **host half** runs in the editor's Node process (`src/*.ts`): it opens documents, reads and writes files, validates every message, builds the webview page and its policy, watches the disk, and runs Ask AI, agent tools and review. The **page half** runs in a sandboxed web page (`src/webview/`): the shell `viewer.js` works out what the file is and passes it to a viewer registered in `registry.js` (`UVRegistry`); each viewer is a plain script, so there is no bundler. The ordered script list is data in `src/webview/scripts.json`, and a build id hashes it so the host can detect a stale page. A separate **headless extraction core** (`src/extract/`, Node only, never in the web bundle) turns about 30 formats into text and structure; it runs in one or two worker threads through `ExtractService` with queueing, cancellation, a hard timeout and a heap cap. The agent tools, the MCP server, Review changes and the developer script `scripts/extract-cli.mjs` call that core. See `documentation/Architecture.md` and `documentation/Extract-API.md`.

## 19.1 Modular Format Handler System

| Capability | Status | Evidence |
|---|---|---|
| Central file format registry | PARTIAL: a viewer registry (`UVRegistry`) and an extractor registry exist; there is no registry of format knowledge (versions, specifications, signatures as records) | `src/webview/registry.js`, `src/extract/registry.ts` |
| Extension-based detection | BUILT: 107 patterns in `package.json`, rules in `src/formats.ts` and `src/takeoverRules.ts` | `package.json`, `test/formats.test.js` |
| Signature-based detection | BUILT: content sniffing in the page (`UVFormats.sniff`), a header check for SQLite, detection in the extractor | `src/webview/formats.js`, `src/extract/detect.ts` |
| MIME-based detection | NOT PLANNED: no MIME lookup; no roadmap entry | none |
| Format handler registration; viewer registration | BUILT: `UVRegistry.register({ id, extensions, kinds, render, destroy, ... })`; adding a format is a documented six-step recipe checked by a test | `documentation/Architecture.md` "Adding a format", `test/viewers.test.js` |
| Inspector registration | PARTIAL: hidden-content scanners are separate modules per type behind one entry point; no general inspector registry | `src/webview/hidden/index.js` |
| Transformer and conversion handler registration | NOT PLANNED: conversion is written per viewer; no registry for it | `src/webview/mdExportUi.js`, `src/webview/sheetTools.js` |
| Format capability metadata | PARTIAL: registry entries carry id, extensions, kinds and optional hooks; the capability table is a document, not machine data | `src/webview/registry.js`, `documentation/Master-Feature-Matrix.md` |
| Versioned handler interfaces | PARTIAL: the interface is documented at the top of `registry.js` and guarded by a skew check at run time; it carries no version number | `src/webview/registry.js`, `test/skewGuard.test.js` |
| Optional format modules | BUILT: libraries load on first use and are listed in `scripts.json` | `src/webview/scripts.json`, `src/scriptManifest.ts` |
| Consistent error handling | BUILT: a viewer throws to fall back to the preview page; the extractor returns typed codes (`unsupported`, `too-large`, `timeout`, `password-required`, `corrupt`) | `src/extract/errors.ts`, `documentation/Extract-API.md` |

## 19.2 Shared Core Services

| Capability | Status | Evidence |
|---|---|---|
| File type detection | BUILT | `src/webview/formats.js`, `src/extract/detect.ts` |
| File reading and writing | BUILT: host reads, chunks, saves with a stamp guard, backup for hot exit | `src/viewerProvider.ts`, `src/saveCoordinator.ts` |
| Metadata extraction; format validation | PARTIAL: metadata per format; no validation service | `src/extract/` |
| Content parsing; document processing; archive processing; structured data processing | BUILT: headless parsing of documents, archives, SQLite, Parquet, Arrow, Avro, notebooks and CSV | `src/extract/extractors/`, `test/extract/` |
| Image processing; audio and video processing | PARTIAL: image metadata only, audio and video type only; viewing is done by the browser | `documentation/Overview.md` section 11 |
| Hashing and integrity | PARTIAL: SHA-256 for Review changes on large binaries and for the vendored libraries' manifest; no service | `scripts/verify-libs.mjs`, `documentation/Review-Changes.md` |
| File comparison | PARTIAL: Review changes engines (line, JSON, cell, image, entry list, SQLite schema, bytes) | `src/review/`, `test/review/` |
| File transformation; file conversion | PARTIAL: one-way, per viewer, in the page | `src/webview/mdExport.js`, `src/webview/sheetIO.js` |
| Search and indexing | NOT PLANNED as an index; search per viewer exists and cross-document search is planned (W2-search) | `documentation/Roadmap-Decisions.md` |
| Format registry lookup | NOT PLANNED | none |
| Security and privacy controls | BUILT: path policy, limits, untrusted-content wrapper, message validation | `src/agent/pathPolicy.ts`, `src/extract/untrusted.ts`, `src/messages.ts` |

## 19.3 Capability Separation

PDF is the worked example. It is split into parts, though not along the vision's exact nine lines.

| Capability | Status | Evidence |
|---|---|---|
| PDF identification | BUILT | `src/webview/formats.js`, `src/extract/detect.ts` |
| PDF preview | BUILT | `src/webview/pdfView.js` |
| PDF metadata inspection | BUILT | `src/webview/pdfDocInfo.js`, `test/pdfDocInfo.test.js` |
| PDF text extraction | BUILT: per page, with outline, annotations and form values; no OCR | `src/extract/extractors/`, `test/extract/` |
| PDF validation | NOT PLANNED | none |
| PDF comparison | PARTIAL: text per page in Review changes | `src/review/compare.ts` |
| PDF conversion | NOT PLANNED: a PDF can be printed to a PDF app; there is no PDF to another format conversion | `documentation/Marketing-Claims.md` section 2 |
| PDF transformation | BUILT: page tools (delete, reorder, rotate, extract, merge, split by range) write a new PDF through Save; annotations are saved as an incremental update; not opened in Acrobat or Preview | `src/webview/pdfPagesCore.js`, `test/pdfPagesCore.test.js`, `documentation/Marketing-Claims.md` claims 12 and 13 |
| PDF creation | NOT PLANNED: Markdown export to PDF exists, but no creation from scratch | `src/webview/mdPdf.js` |
| The same separation for other formats | PARTIAL: spreadsheet, Word, SQLite and archives are split into model, tools and view files; not mapped to the vision's nine parts | `documentation/Architecture.md` |

## 19.4 Shared Product Architecture

| Capability | Status | Evidence |
|---|---|---|
| Extension UI, MCP, CLI and desktop calling the same core services | PARTIAL: the MCP server, language model tools, Review changes and the developer script share `src/extract`; the viewers use separate parsers in the page (pdf.js, ExcelJS and others), so parsing exists in two places for the same formats. No CLI or desktop product exists | `src/mcp/main.ts`, `src/review/extractBridge.ts`, `documentation/Architecture.md` |
| No duplicated parsing and conversion logic between products | PARTIAL: see above; the page and host share small modules such as `aiContext.js`, and `location.js` through type files | `src/webview/aiContext.d.ts`, `src/webview/location.d.ts` |

---

# 20. Future FileGrix Products and Interfaces

Only the extension is built. The MCP server is built but travels inside the extension package. The other products are not in any roadmap document.

## 20.1 FileGrix Extension

Package state: `ultimate-viewer-0.3.0.vsix`, 395 files, 8.21 MB, SHA-256 `a15a1c65...1af92` per `documentation/Morning-Report.md`; the file is present in the repository root. It is not pushed, tagged or published.

| Capability | Status | Evidence |
|---|---|---|
| IDE-native file viewing | BUILT | `package.json`, `documentation/Master-Feature-Matrix.md` |
| File identification | PARTIAL: the viewer is chosen by content; no identification report or format-details view | `src/webview/formats.js` |
| Developer inspection | PARTIAL: hex view with data inspector, SQLite Info, PDF properties, hidden-content scan; no HAR, certificate, log or stack-trace tools | `src/webview/hexView.js`, `src/webview/sqliteInfo.js` |
| Data and API Studio | PARTIAL: SQLite, Parquet, Arrow, Avro, JSON Lines, CSV with data profile; no API specification or HAR tools | `src/webview/dataView.js`, `src/webview/profileView.js` |
| Archive Explorer | BUILT | `src/webview/zipView.js`, `test/e2e/archives.e2e.mjs` |
| Media and Asset Studio | PARTIAL: image, audio, video, font and PSD, TIFF, ICNS viewing only | `src/webview/mediaView.js`, `src/webview/fontView.js`, `src/webview/rasterView.js` |
| File comparison | PARTIAL: Review changes only | `src/review/` |
| Conversion Studio | PARTIAL: see 15.1 | `src/exportFile.ts` |
| Workspace intelligence | NOT PLANNED | none |
| Advanced search | PARTIAL: in-document search; cross-document search planned | `documentation/Roadmap-Decisions.md` |
| Automation | PARTIAL: live refresh only | `src/documentWatcher.ts` |
| AI agent integration | PARTIAL: built, never run with a real agent | `documentation/Agent-Tools.md` |
| Distribution through Open VSX | PLANNED: the `musfiqurtuhin` listing exists with 2,424 downloads; the `haorgrix` namespace claim (#15319) and `musfiqurtuhin` claim (#15441) wait for administrators; nothing is published | `documentation/Open-VSX-Namespace-Claim.md`, `documentation/Publishing-Plan.md` |
| Distribution through the Microsoft Marketplace | PLANNED: publisher `haorgrix` still to be confirmed; Trusted Publishing from GitHub Actions planned | `documentation/Release-Runbook.md`, `brand.config.json` |

## 20.2 FileGrix CLI

There is no `filegrix` command. A developer script, `node scripts/extract-cli.mjs <file>`, prints one JSON document for the extraction core (options for pages, sheet and range, slides, entry, table, rows, lines) and exits 1 with a JSON error on failure. It needs a compiled build and is described as a developer and tool entry point.

| Capability | Status | Evidence |
|---|---|---|
| `filegrix inspect <file>` | PARTIAL: the developer script covers describe and read parts for document formats | `scripts/extract-cli.mjs`, `documentation/Extract-API.md` |
| `identify`, `lookup`, `search`, `registry list/show/stats`, `scan`, `convert`, `compare`, `extract`, `hash`, `export` | NOT PLANNED: no roadmap entry | none |
| Batch processing, scripting, pipeline and CI/CD integration, custom profiles | NOT PLANNED | none |
| JSON output; exit codes and error reporting | PARTIAL: the developer script only | `scripts/extract-cli.mjs` |

## 20.3 FileGrix MCP

| Capability | Status | Evidence |
|---|---|---|
| Usable without the IDE extension | PARTIAL: it is a standalone Node file that needs no editor, but it ships only inside the VSIX; no separate package or download | `dist/mcp/server.js`, `documentation/Agent-Tools.md` |
| Content extraction | BUILT: PDF, Word, RTF, ODT, EPUB, email, Excel, ODS, CSV, PowerPoint, ODP, archives, SQLite, Parquet, Arrow, Avro, notebooks, draw.io, images (metadata), fonts, text | `documentation/Extract-API.md` |
| File identification, file inspection, structured data inspection, archive exploration, database inspection | PARTIAL: through `describe_document` and `read_document_part` (see 14.2) | `src/agent/toolSpecs.ts` |
| File comparison, file conversion, workspace intelligence, format registry access | NOT PLANNED | none |
| Controlled file transformation | PLANNED: package W3-edits (off by default, with backup and review); not built | `documentation/Roadmap-Decisions.md` (packages table) |

## 20.4 FileGrix Desktop

| Capability | Status | Evidence |
|---|---|---|
| Standalone desktop application (file management, universal viewer, full-screen inspection, asset browser, search, conversion studio, workspace intelligence, local indexing, batch processing, workflows) | NOT PLANNED: no roadmap entry; no code outside the VS Code extension model | none |

## 20.5 FileGrix SDK and API

| Capability | Status | Evidence |
|---|---|---|
| Metadata and inspection APIs | PARTIAL: a documented Node API (`extract`, `describe`, `readPart`, `ExtractService`) inside the repository; not published as a package, and Node only | `documentation/Extract-API.md`, `src/extract/index.ts` |
| Embeddable viewers, reusable handlers, conversion APIs, format registry API, identification APIs, signature lookup, third-party and external integrations | NOT PLANNED: no roadmap entry; the viewers are scripts for the extension's own page | none |

---

# 21. Release Prioritization and Roadmap

The vision names four tiers, P0 to P3 (no P4). The repository's own plan is different. `documentation/Roadmap-Decisions.md` (written 2026-11-08) decides every one of 165 competitor feature gaps and 15 recommendations as BUILD NOW, BUILD LATER or NOT BUILDING. Its counts for the 165 gaps are 46 BUILD NOW, 73 BUILD LATER and 46 NOT BUILDING. Its release targets are planning dates the owner has not confirmed:

| Release | Meaning | Target |
|---|---|---|
| 0.3.x | The pre-release line (BUILD NOW items) | 2026-11-09 |
| 0.4.0 | First stable release, fixes only, after a one-week pre-release | 2026-11-22 |
| 0.4.1 | Small items that missed the overnight run | 2026-12-06 |
| 0.5.0 | Medium items and items needing design review | 2027-01-31 |
| 0.6.0 | Large items, each with its own test corpus | 2027-04-15 |
| 0.7.0 | Items needing a new engine, a licence review or reviewers | 2027-07-31 |

## P0: Core FileGrix Identity

| Capability | Status | Evidence |
|---|---|---|
| Universal File Viewer | BUILT: 107 patterns plus an any-file editor; 143 sample files render in VS Code 1.145.2, 1.75.0 and a test browser | `package.json`, `documentation/Overview.md` section 8 |
| File Format Detection | BUILT for the formats FileGrix opens; it is not a general identifier | `src/webview/formats.js` |
| Format Registry Foundation | PARTIAL: viewer and extractor registries; no format knowledge records | `src/webview/registry.js`, `src/extract/registry.ts` |
| Document Viewer | BUILT: PDF (annotate, forms, page tools), Word (view, opt-in edit), PowerPoint, ODT, RTF, EPUB, email | `documentation/Master-Feature-Matrix.md` |
| Spreadsheet Viewer | BUILT: XLSX edit with a lossy-save warning, XLS and ODS view, find and replace, conversion | `src/webview/spreadsheetView.js`, `test/sheetTools.test.js` |
| Markdown Viewer | BUILT: render, edit, export to HTML, PDF and Word, slides | `src/webview/markdownView.js`, `test/e2e/md-export.e2e.mjs` |
| JSON / XML / YAML Inspector | PARTIAL: opened as text or preview and scanned for hidden content; no tree or path inspector | `documentation/Master-Feature-Matrix.md` ("Any file" row) |
| CSV / TSV Explorer | BUILT: grid, large-file text table, encoding and dialect panel, data profile | `src/webview/csvDialect.js`, `src/webview/dataProfile.js` |
| Image Viewer | BUILT: web formats, TIFF, PSD, ICNS | `src/webview/imageView.js`, `src/webview/rasterView.js` |
| Audio and Video Viewer | BUILT: MP3, WAV, MP4, MOV, WebM streamed | `src/webview/mediaView.js` |
| Archive Explorer | BUILT: zip, tar, gz, 7z, RAR, CAB, zstd; passwords for zip only | `src/webview/zipView.js`, `src/webview/archiveBackend.js` |
| Hex and Binary Viewer | BUILT: windowed, search, data inspector, copy formats; editing planned for 0.6.0 | `src/webview/hexView.js`, `test/hexView.test.js` |
| File Metadata Inspector | PARTIAL: per format, no single inspector | `src/webview/pdfDocInfo.js` |
| Encoding Inspector | PARTIAL: CSV and TSV Format panel (UTF-8, UTF-16, Windows code pages, GBK, Big5, Shift_JIS, EUC); no general encoding report | `src/encoding.ts`, `src/webview/csvDialect.js` |
| File Hash Generator | NOT PLANNED: no roadmap entry | none |
| Basic File Comparison | PARTIAL: Review changes against previous, Git HEAD or last-saved version | `src/review/compare.ts` |
| Essential Conversion Studio | PARTIAL: see 15.1; one-way only | `src/exportFile.ts` |
| IDE Native Integration | BUILT | `src/viewerProvider.ts` |
| Command Palette and Context Menus | BUILT | `package.json` |
| Theme Synchronization | BUILT | `documentation/Themes-Reference.md` |
| Performance and Security Foundation | BUILT: see 18; fuzz corpus and network capture still missing | `SECURITY.md`, `test/` |

## P1: Developer Toolkit Expansion

| Capability | Status | Evidence |
|---|---|---|
| Advanced Document Operations | PARTIAL: PDF markup and page tools, Word outline, search, comments and tracked-change switches | `src/webview/pdfMarkup.js`, `src/webview/docxTools.js` |
| Spreadsheet Intelligence | PARTIAL: profile, find and replace, auto-fit, row and column edits; column filter menu planned for 0.5.0 | `documentation/Roadmap-Decisions.md` |
| API and HAR Inspector | NOT PLANNED: no roadmap entry; the `.http` client is refused because it makes network requests | `documentation/Roadmap-Decisions.md` (3.4.21) |
| SQLite Inspector | BUILT: read-only SQL, schema, Info and integrity check | `src/webview/sqliteView.js`, `test/sqlite.test.js` |
| DuckDB Inspector | PLANNED: DuckDB-WASM for Parquet and CSV, 0.7.0 | `documentation/Roadmap-Decisions.md` ("Largest items") |
| Log Explorer; Stack Trace Inspector | NOT PLANNED | none |
| Package Explorer | PARTIAL: jar, war, apk, vsix, whl, nupkg open as archives; no manifest or dependency view | `documentation/Master-Feature-Matrix.md` |
| Image and Asset Studio | PARTIAL: viewing only; HEIC needs an owner decision (LGPL decoder) | `documentation/Roadmap-Decisions.md` |
| Font Viewer | BUILT: glyph grid, character map, name table | `src/webview/fontView.js`, `test/fontcore.test.js` |
| 3D Model Viewer | PLANNED: listed as an optional later item | `documentation/Publishing-Plan.md` section 8 |
| Folder Comparison | NOT PLANNED | none |
| Advanced Search | PLANNED: W2-search (search inside documents across files) | `documentation/Roadmap-Decisions.md` |
| Workspace File Intelligence | NOT PLANNED | none |
| Batch File Conversion; Batch Processing | NOT PLANNED | none |
| Git-Aware File Comparison | BUILT for one file against Git HEAD, through the built-in Git extension; not folders or branches | `src/review/gitBaseline.ts`, `documentation/Review-Changes.md` |
| Test Report Viewer; Code Coverage Viewer | NOT PLANNED | none |
| Expanded Format Registry | NOT PLANNED | none |

## P2: Advanced Developer Intelligence

| Capability | Status | Evidence |
|---|---|---|
| Advanced Format Identification; Broader Registry Coverage | NOT PLANNED | none |
| AI Agent Integration | PARTIAL: built, no real agent run | `documentation/Agent-Tools.md` |
| Advanced MCP Tools | PARTIAL: three read-only tools; search, render capture and edits are planned | `documentation/Roadmap-Decisions.md` (W2-search, W3-render, W3-edits) |
| Agent Configuration Assistant | PARTIAL: configuration text for eleven clients; see 14.6 | `src/agent/mcpConfig.ts` |
| Native Copilot Tools | BUILT: three language model tools; Copilot Chat itself not run | `src/agent/vscode/registerTools.ts` |
| Advanced API Inspection; Advanced Package Intelligence; Project Relationship Mapping | NOT PLANNED | none |
| Database and Data Intelligence | PARTIAL: SQLite Info and integrity check, data profile; SQLite editing planned for 0.6.0 | `src/webview/sqliteInfo.js`, `documentation/Roadmap-Decisions.md` |
| Advanced Security Reports | PARTIAL: hidden-content scan (invisible characters, hidden sheets and slides, comments, annotations, embedded files, PDF JavaScript, archive traps) with a coverage list of what it cannot see | `src/webview/hidden/`, `test/hiddenContent.test.ts` |
| Advanced Binary Inspection | PARTIAL: hex data inspector; hex editing planned for 0.6.0 | `src/webview/hexExtra.js`, `documentation/Roadmap-Decisions.md` |
| Profiling and Trace Analysis; Advanced Network Inspection | NOT PLANNED | none |
| Workflow Automation | NOT PLANNED beyond live refresh | `src/documentWatcher.ts` |
| Specialized Format Support | PARTIAL: notebooks, draw.io, Parquet, Arrow, Avro, JSON Lines, fonts, PSD; legacy `.doc` and `.ppt` planned for 0.6.0 | `documentation/Roadmap-Decisions.md` |

## P3: Ecosystem Expansion

| Capability | Status | Evidence |
|---|---|---|
| Full Public Format Registry; 2,000+ Curated Records; Advanced Registry APIs; Community Contributions | NOT PLANNED: no registry exists; the only catalogue is `documentation/File-Types-Reference.md` | `documentation/File-Types-Reference.md` |
| Scientific and Engineering Formats; Advanced Geospatial; Additional CAD and Design Formats | NOT PLANNED: GeoPackage is only named in the SQLite Info tab | `documentation/Overview.md` |
| Advanced AI Agent Workflows | PLANNED: render capture for agents (W3-render) and safe agent edits (W3-edits); not built | `documentation/Roadmap-Decisions.md` |
| Third-Party Format Handlers | NOT PLANNED | none |
| FileGrix CLI | NOT PLANNED as a product; a developer script exists | `scripts/extract-cli.mjs` |
| Independent FileGrix MCP | PARTIAL: see 20.3 | `dist/mcp/server.js` |
| FileGrix SDK; FileGrix Desktop | NOT PLANNED | none |
| Expanded Cloud and Remote Integrations | NOT PLANNED: the network-free rule excludes most of it; remote-window testing is only a test task | `documentation/Roadmap-Decisions.md` |
| Traditional Visual Studio Integration | NOT PLANNED: NOT SUPPORTED, see 17.1 | `documentation/Editor-Compatibility.md` row 28 |

## Real roadmap decisions that the vision does not list

These are from `documentation/Roadmap-Decisions.md`. They are information, not scored capability rows.

| Item | Decision | Target |
|---|---|---|
| Legacy `.doc` and `.ppt` readers (pure code in a worker, with a fuzz corpus) | BUILD LATER | 0.6.0, 2027-04-15 |
| Chart and SmartArt fidelity in xlsx and pptx | BUILD LATER; needs a renderer and a licence review | 0.6.0 |
| SQLite editing and hex editing (opt-in, off by default) | BUILD LATER | 0.6.0 |
| Files above 200 MB in hex (page-by-page host reader) | BUILD LATER | hex 0.6.0 |
| 7z and RAR passwords | BUILD LATER; needs a licence review | 0.6.0 |
| HEIC and HEIF | BUILD LATER; the only decoder is LGPL, owner decision first | 0.5.0 after approval |
| Local PlantUML | BUILD LATER; a one-week spike, Mermaid only if none passes | 0.7.0 |
| DuckDB-WASM SQL over Parquet and CSV | BUILD LATER | 0.7.0 |
| Simplified Chinese and other languages | BUILD LATER; needs native reviewers | Chinese 0.6.0, others 0.7.0 |
| Paste image into a workspace path; JSON, Markdown and PSV sheet export; foreign-key click-through in SQLite | BUILD LATER | 0.4.1 to 0.5.0 |
| Network features, telemetry, licence checks, advertising, paid gating of basic features, native helpers, executing document code | NOT BUILDING (conflicts with the no-network, no-telemetry, hostile-file and free-core promises) | none |
| Wave 3 items not built at the time of the 2026-11-09 report: PDF page tools and view settings, Word parity, spreadsheet conversion, archive extraction, CSV dialect, render capture, safe agent edits, marketing text | The CHANGELOG and tests show archive extraction, CSV dialect, PDF page tools, Word reading tools and spreadsheet conversion built on 2026-11-10; render capture and safe agent edits are still not built | see 14.9 and 21 P3 |

## What is left before release

Nothing has been pushed, merged to main, tagged or published. Every publish step waits for the owner's explicit yes (`documentation/Release-Runbook.md`).

| Area | What is left | Source |
|---|---|---|
| Owner decisions | Licence MIT and copyright holder "HaorGrix" were decided 2026-11-09. Still open: confirm the final product name (brand file says FileGrix, runbook says Ultimate Viewer), a role mailbox for security and conduct contacts (the brand file still holds a personal address), a codeowner team, whether to ship a one-week pre-release first, and who reviews the Bengali strings | `documentation/Release-Runbook.md` section 1, `documentation/Morning-Report.md` |
| Accounts | Open VSX namespace claims #15319 (`haorgrix`) and #15441 (`musfiqurtuhin`) wait for administrators; the TXT record is live; confirm the `haorgrix` namespace in Open VSX settings and the publisher `haorgrix` on the Marketplace; move the repository from `MusfiqurTuhin/ultimate-viewer` into the HaorGrix organisation (the brand file still points at the personal repository); Marketplace Trusted Publishing; the three GitHub workflows do nothing until pushed | `documentation/Morning-Report.md`, `documentation/Publishing-Plan.md` section 6 |
| Screenshots and assets | The three README screenshots are older files and were not checked for the FileGrix name; about 15 hero screenshots, a theme comparison and short clips are to be captured from the real editor | `documentation/Marketing-Claims.md` claim 34, `documentation/Publishing-Plan.md` section 7 |
| Unverified items | No real agent run for any Ask AI target, language model tool or MCP client; real-editor suite fails in about 3 of 10 full runs; no smoke test in Cursor, Windsurf, Kiro; web build not run on vscode.dev or github.dev; no remote-window run; no Windows run; no human screen-reader pass; 738 Bengali strings unreviewed by a native speaker (label Bengali "beta" until then); no network capture over all samples; no fuzz corpus; saved PDF, Word and Excel files not opened in Acrobat, Word or LibreOffice; the full 4,602-page audit was not repeated after the last small changes; the 1,000,000-row timing has no clean repeat | `documentation/Morning-Report.md`, `documentation/Marketing-Claims.md` section 3, `documentation/Editor-Compatibility.md` |
| Gaps against this vision that are not on any roadmap | Sensitive-file exclusion and secret masking for agent reads; tool-call history; whole-file Ask AI prompts; project instruction templates | sections 14.7 and 14.9 above |

---

## Coverage summary for this part

Counts are of the rows in the "Capability | Status | Evidence" tables above (the roadmap-decision and what-is-left tables are not counted).

| Section | BUILT | PARTIAL | PLANNED | NOT PLANNED | Total |
|---|---|---|---|---|---|
| 14 | 21 | 33 | 2 | 20 | 76 |
| 15 | 3 | 5 | 0 | 9 | 17 |
| 16 | 16 | 13 | 0 | 8 | 37 |
| 17 | 4 | 14 | 1 | 5 | 24 |
| 18 | 28 | 7 | 0 | 6 | 41 |
| 19 | 14 | 13 | 0 | 7 | 34 |
| 20 | 3 | 14 | 3 | 6 | 26 |
| 21 | 18 | 18 | 4 | 19 | 59 |
| **Total** | **107** | **117** | **10** | **80** | **314** |

