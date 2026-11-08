# Ultimate Viewer: roadmap decisions

Written 2026-11-08 for the owner. This records one decision for every one of the 165 feature gaps in section 3 of [Competitor-Gap-Analysis.md](Competitor-Gap-Analysis.md) and for each of the 15 recommendations in its section 6. Terms are defined in [Glossary.md](Glossary.md). Competitor codes (CWJ, MA, RCSV and so on) are the aliases in the key at the top of the gap analysis. Nothing here was run or installed: the evidence is the one in the gap analysis, which is static reading of competitor packages and repositories, so demand figures are indicative.

## The three decisions

- **BUILD NOW** means it is in the current overnight release (the 0.3.x pre-release line), assigned to the work package named in the Package column. A feature is adopted by default when it fits our promises and has demand evidence or is cheap and expected.
- **BUILD LATER** means it deserves adoption but waits, for the reason in the Why column. The Package column then gives the earliest sensible release. Waiting for capacity is stated as capacity; waiting for a dependency, a licence review or an owner decision is stated as that.
- **NOT BUILDING** means we refuse it, with the reason. Refusals fall into four groups: it breaks a promise (network call, telemetry, native helper, executing document code, paid gating, advertising); it is unsafe for hostile files; there is no demand evidence for the cost; or there is nothing to build.

Our promises, used as the test for every row: offline and no network call from our code, no telemetry, every file is hostile input, strict content security policy per file type, keyboard and screen reader access, English and Bengali text, free core.

## Release plan used for dates

These are planning targets for the owner to confirm, not commitments.

| Release | Meaning | Target |
|---|---|---|
| 0.3.x | The overnight pre-release line (BUILD NOW) | 2026-11-09 |
| 0.4.0 | First stable release, after the one-week pre-release in [Publishing-Plan.md](Publishing-Plan.md); only fixes found during the pre-release | 2026-11-22 |
| 0.4.1 | Small items that missed the overnight run | 2026-12-06 |
| 0.5.0 | Medium items and items that need a design review | 2027-01-31 |
| 0.6.0 | Large items, each with its own test corpus | 2027-04-15 |
| 0.7.0 | Items that need a new engine, a licence review or reviewers | 2027-07-31 |

## Summary

Counts of decisions for the 165 section 3 rows, by area (the same areas as the gap analysis). The section 6 recommendations are counted separately in their own table: 13 BUILD NOW (6 of those are first parts only), 2 BUILD LATER, 0 NOT BUILDING.

Overall for section 3: 46 BUILD NOW, 73 BUILD LATER, 46 NOT BUILDING.

| Area | BUILD NOW | BUILD LATER | NOT BUILDING | Rows |
|---|---|---|---|---|
| 3.1 PDF | 11 | 5 | 5 | 21 |
| 3.2 Word, PowerPoint and Office text | 6 | 7 | 5 | 18 |
| 3.3 Spreadsheets and CSV | 10 | 17 | 5 | 32 |
| 3.4 Markdown, text formats and diagrams | 2 | 11 | 11 | 24 |
| 3.5 Images, fonts, audio, video | 2 | 5 | 6 | 13 |
| 3.6 Archives | 4 | 6 | 4 | 14 |
| 3.7 Databases, columnar data and notebooks | 6 | 8 | 6 | 20 |
| 3.8 Hex | 2 | 9 | 1 | 12 |
| 3.9 Cross-cutting and platform | 3 | 5 | 3 | 11 |
| **Total, section 3** | **46** | **73** | **46** | **165** |

## Work packages used in the Package column

| Package | Scope |
|---|---|
| W3-gap-a | Archive extraction (safe paths, merge or replace, search, zip aliases), CSV dialect and encoding, JSONL table, `.parq` and `.pq`, data profile |
| W3-gap-b | PDF view settings, presentation mode, hand tool, document properties, underline and strikethrough, page tools (delete, reorder, rotate, extract, merge, split by range) |
| W3-gap-c | Word viewer parity (outline, search, zoom, comments, tracked changes), slide navigation, extra Office registrations, hex Copy As and wider inspector, SQLite quality of life, audio, `.cur`, `.apng`, `.mmd` registrations, per-type opt-out and first-run clarity |
| W3-gap-d | Spreadsheet conversion (CSV, TSV, XLSX), find and replace, auto-fit, insert and delete rows and columns, Edit in VS Code button |
| W1-ask-ai, W1-cite | Ask AI on a selection; click-to-open citations and `#page=` deep links |
| "done: live refresh" | Shipped on 2026-11-08, no package needed |

Packages W1-hidden, W1-extract, W2-lmtools, W2-search, W2-review, W2-bengali, W2-release, W3-render, W3-edits and W3-market come from [AI-Agent-Integration.md](AI-Agent-Integration.md), [Overnight-Plan.md](Overnight-Plan.md) and [Publishing-Plan.md](Publishing-Plan.md) and are not rows of the gap analysis. They are listed after the tables.

## Section 3: decisions by area

### 3.1 PDF

| # | Feature | Competitors that have it | Decision | Package or release | Why |
|---|---|---|---|---|---|
| 3.1.1 | Delete, reorder, rotate, extract pages and save | CWJ Pro (UI-100), OMNI (U55, U56) | BUILD NOW | W3-gap-b | OMNI (191k downloads) and CWJ Pro (2.38M installs, paid) show that people want page tools. pdf-lib is MIT licensed, runs inside the page and needs no native helper; the result is written as a new file so the original bytes stay intact. |
| 3.1.2 | Merge PDFs | CWJ Pro (UI-100), OMNI (U57) | BUILD NOW | W3-gap-b | Merge is the most requested page operation in the competitor set and uses the same page-copy code as the row above, so shipping one without the other would waste the engine. |
| 3.1.3 | Split by range or each page | CWJ Pro (UI-100) | BUILD NOW | W3-gap-b | Splitting is extract by page range, which the same code already does. CWJ charges for it, ours is free and offline. |
| 3.1.4 | Watermark and page numbers | CWJ Pro (UI-100) | NOT BUILDING | - | Paid-only in CWJ, no issue or install evidence of demand, and it pushes the viewer toward being a PDF editor, which we avoid. Revisit only if users ask. |
| 3.1.5 | Export pages as PNG or JPG | CWJ Pro (UI-099) | BUILD LATER | 0.4.1 | pdf.js already draws pages to a canvas, so the cost is a save dialog, but it competes for review time with the page tools. Paid-only in CWJ, so demand is plausible but unmeasured. |
| 3.1.6 | Drawn signature pad | OMNI (U50); MPDF has it hidden (F13 gated) | BUILD LATER | 0.5.0 | No demand evidence beyond OMNI, and a drawn signature can look legally binding. It waits until we can label it clearly as a drawn signature and not a digital one. |
| 3.1.7 | Underline and strikethrough markup | OMNI (U52) | BUILD NOW | W3-gap-b | Small effort on the same incremental-update path as our highlight tool, so there is no new risk, and it is the natural next markup after highlight. |
| 3.1.8 | Annotation list panel with change colour, delete, copy text | OMNI (U53, U54) | BUILD LATER | 0.4.1 | Useful for review work, but no issue numbers or install evidence ask for it. It needs a panel design and keyboard and screen reader testing, so it waits behind the page tools. |
| 3.1.9 | Spread modes (odd, even, none) and scroll modes (horizontal, wrapped, page) | TPDF (F23 to F29), MPDF (F27 to F33), CWJ (UI-095), APDF | BUILD NOW | W3-gap-b | TPDF has 14.4M installs and its issues #177, #187, #79, #75 and #84 are all about view settings that did not work. pdf.js supports these modes, so the work is wiring and testing. |
| 3.1.10 | Presentation (full-screen) mode | all five pdf.js viewers (CWJ UI-092, MPDF F19, TPDF F16, APDF F9) | BUILD NOW | W3-gap-b | All four pdf.js viewers in the set have it and the work is small. We already have a slide mode for Markdown, so the pattern exists. |
| 3.1.11 | Hand tool and text-select tool toggles | CWJ UI-095, MPDF F25, F26, TPDF F21, F22 | BUILD NOW | W3-gap-b | Expected by PDF users and cheap. Part of the same toolbar work as view settings. |
| 3.1.12 | Document properties dialog (title, author, producer, page size) | CWJ UI-096, MPDF F57, TPDF F45 | BUILD NOW | W3-gap-b | Small effort, and metadata (producer, creator, dates) helps a reader judge a suspicious file, which fits our hostile-file stance. |
| 3.1.13 | Attachments and Layers sidebar tabs | CWJ UI-093, MPDF F40, F41, TPDF F33, F34 | BUILD LATER | 0.4.1 | Listing attachments is cheap but saving one needs the same path-safety care as archive extraction, so it follows that work. No demand evidence in the inventories. |
| 3.1.14 | Default zoom, sidebar, scroll and spread settings (per folder) | MPDF (2 settings, resource scope), TPDF (5 settings) | BUILD NOW | W3-gap-b | Same evidence as the view-modes row: five TPDF issues are about these settings. VS Code settings with resource scope make per-folder defaults simple. |
| 3.1.15 | Deep links `file.pdf#page=3` and links to other local PDFs | MPDF F85, F86; TPDF 0.1.6 | BUILD NOW | W1-cite | Our own `file.pdf#page=3` form is the core of citation links for agents (TPDF issues #217, #166, #129 ask for it). Links to other local PDFs wait: they need a rule that keeps them inside the PDF's folder (MPDF fixed a hole there in #55), shipped in 0.4.1. |
| 3.1.16 | Reload on file change keeping page and zoom | MPDF F84, TPDF F67, CWJ | BUILD NOW | done: live refresh | Already shipped on 2026-11-08 (live refresh keeps PDF page and zoom). TPDF issues #162, #151 and #135 show how much users care. |
| 3.1.17 | Match diacritics find option | MPDF F53, TPDF F41 | BUILD LATER | 0.5.0 | Small, but no demand evidence beyond two competitors having it. It waits for the search work so find options are changed once. |
| 3.1.18 | Signature verification | MPDF F36 (gated off) | NOT BUILDING | - | Needs certificate handling and trust stores outside our scope, and a wrong green tick would mislead users. MPDF itself leaves it switched off. |
| 3.1.19 | Run PDF JavaScript and XFA forms | MPDF F72, F73 (QuickJS sandbox), TPDF F62 | NOT BUILDING | - | Running document code is the attack path our no-eval policy exists to block (the CVE-2024-4367 class). Refusing it is a security feature, not a gap. |
| 3.1.20 | AI alt text, comments (hidden in pdf.js build) | MPDF F14, F61 (gated off) | NOT BUILDING | - | Hidden and switched off in the pdf.js build that has it. No users asked, and the AI part would need a network service. |
| 3.1.21 | Side-by-side PDF diff | none have it; TPDF issue #70 asks | NOT BUILDING | - | No competitor has it. One TPDF issue (#70) asks. Large effort for one request; revisit if Ask AI and review usage shows a need. |

### 3.2 Word, PowerPoint and Office text

| # | Feature | Competitors that have it | Decision | Package or release | Why |
|---|---|---|---|---|---|
| 3.2.1 | Word outline, in-document search, zoom, page thumbnails | PLUS (items 10, 11, 13), PK (items 31), SHAH (items 4, 6) | BUILD NOW | W3-gap-c | SHAH has 426,586 installs and its own inventory calls outline, search and zoom user expectations for a Word viewer. Page thumbnails of a flowing document are not meaningful, so only outline, search and zoom ship now; thumbnails are not planned. |
| 3.2.2 | Show comments and tracked changes in view | PLUS (item 12), CWJ (comments sidebar UI-057) | BUILD NOW | W3-gap-c | docx-preview already has options for both and we already protect these parts in edit mode. It also supports reviewers who need to see what changed. |
| 3.2.3 | Legacy `.doc` view | OMNI (native parser then LibreOffice), SYNC (native helper), PK (text only) | BUILD LATER | 0.6.0 | OMNI (191k) and SYNC open it and PK shows text-only is a known limit. A safe reader must be pure code in a worker, so it is a large piece of work. Not LibreOffice or a native helper, which run outside the sandbox. |
| 3.2.4 | Legacy `.ppt` view | OMNI (U42) | BUILD LATER | 0.6.0 | Same reasoning as legacy .doc and built after it, because the binary container code is shared. Only OMNI has it, so demand is lower. |
| 3.2.5 | Word templates and macro types: `.dotx`, `.dotm`, `.docm` | PK, OOX, CWJ (`.dotx`), SYNC | BUILD NOW | W3-gap-c | Same zip structure as .docx, so registration is the work. Macro files open as data only and no macro is ever run. |
| 3.2.6 | `.xlsm`, `.xltx`, `.xltm` | CWJ, GC, OOX, SYNC (`.xltx`) | BUILD NOW | W3-gap-c | GC (6.85M installs) lists .xlsm. Registration only, data only, never run macros. |
| 3.2.7 | `.pptm`, `.ppsx`, `.potx` | CWJ (`.pptm`), OOX | BUILD NOW | W3-gap-c | Registration only on a format we already read. Macro-enabled files open as data only. |
| 3.2.8 | Full WYSIWYG Word editing (lists, headers, tables, page setup) | CWJ (UI-056, UI-059), SYNC | NOT BUILDING | - | Our byte-preserving design is the value; every competitor with full editing risks rewriting files. Small, safe edits are extended step by step instead. |
| 3.2.9 | Word comments editing | CWJ (comment dialogs, inferred) | NOT BUILDING | - | No demand evidence and large effort. Comment display is in the viewer rows; editing them invites the file-rewrite risk above. |
| 3.2.10 | Compare two git revisions of a Word file with paragraph highlighting and synced scroll | SHAH (1.4.0; issues #9, #10, #11) | BUILD LATER | 0.5.0 | Three SHAH issues (#9, #10, #11) drove it and it suits contracts and reports. We use VS Code's git extension API, not a shell-run git as SHAH does, which depends on W2-review being merged. |
| 3.2.11 | Charts and SmartArt in PowerPoint | MPE (ECharts, SmartArt), OOX | BUILD LATER | 0.6.0 | The largest visual gap in slides. Needs a licence and bundle-size review of any chart renderer first (ECharts is heavy; OOX's renderer is described as written by AI agents). |
| 3.2.12 | Slide thumbnails sidebar | CWJ (UI-103) | BUILD LATER | 0.4.1 | Needs one rendered thumbnail per slide, which has a performance cost on big decks, so it follows the basic navigation work. Only CWJ has it, no demand numbers. |
| 3.2.13 | Slide jump, keyboard navigation, zoom | CWJ (UI-105), OMNI (U40, U41), PPT | BUILD NOW | W3-gap-c | Basic slide navigation (jump, keyboard, zoom) is small and expected. First step is to check what UV already does and fill the gap. |
| 3.2.14 | EMF and WMF pictures in slides | PLUS (item 21), OOX | BUILD LATER | 0.6.0 | Needs a vector image converter to draw safely in the page. Shipped with the chart and SmartArt work because both are slide fidelity. |
| 3.2.15 | Speaker notes | none | NOT BUILDING | - | No competitor has it and no demand evidence. Notes are still covered by the hidden-content inspector (W1-hidden), which lists them as content a person may not see. |
| 3.2.16 | Marp slide files (`.marp.md`) | PLUS (item 22) | NOT BUILDING | - | PLUS has 81 installs. We already have a slide mode for Markdown, so the gain is too small. |
| 3.2.17 | Open in desktop Word, Excel, PowerPoint button | PK (item 36) | BUILD LATER | 0.4.1 | PK has 794 installs, so demand is small, but it helps people who must finish in Word. Done with vscode.env.openExternal, not a shell string. |
| 3.2.18 | Folder gallery with thumbnails for Excel and Word files | PK (items 34, 35) | NOT BUILDING | - | Pleasant but PK has 794 installs and no one asked in issues. The effort would be better spent on fidelity. |

### 3.3 Spreadsheets and CSV

| # | Feature | Competitors that have it | Decision | Package or release | Why |
|---|---|---|---|---|---|
| 3.3.1 | Delimiter picker and autodetect list (comma, semicolon, tab, pipe, custom) | ECSV (read and write options), RCSV (autodetect), GC (regex), MA, DP | BUILD NOW | W3-gap-a | The CSV audience is the largest in the set (RCSV 25M, GC 6.85M, ECSV 2.55M) and issues RCSV #154, GC #3 and #25 and ECSV #244 are about delimiters. Small effort, direct trust benefit. |
| 3.3.2 | Header row toggle, skip lines, comment prefix | ECSV, RCSV, GC, MA | BUILD NOW | W3-gap-a | RCSV #104 and #225 and the ECSV settings show the demand. Small effort and paired with the delimiter work. |
| 3.3.3 | Legacy encodings (GBK, Shift_JIS) | CWJ (UTF-8 or GBK), PLUS (Shift_JIS banner), ECSV (encoding list) | BUILD NOW | W3-gap-a | RCSV #127 (9 comments), GC #24 and about a third of MA's issue titles come from East Asian users. TextDecoder supports GBK and Shift_JIS, so this is the cheapest broad market win. |
| 3.3.4 | CSV lint (field count, quoting) as a warning banner | RCSV (CSVLint) | BUILD LATER | 0.4.1 | RCSV has 25M installs but lint is an extra layer. It must warn and never rewrite, so it follows the dialect work. |
| 3.3.5 | Copy as Markdown table, copy for Excel | RCSV (UI list) | BUILD NOW | W3-gap-a | Cheap, expected, and we already have copy. RCSV's audience (25M) uses it. |
| 3.3.6 | Quote and line-ending control on save (quote all, EOL, final newline, preview of exact output) | ECSV (write options, preview tab) | BUILD LATER | 0.5.0 | ECSV #163, #124 and #117 show fidelity pain, but we already keep encoding and line endings. Explicit controls need a preview of exact output, so medium effort. |
| 3.3.7 | Column header menu with value checklist filter | PK (item 23), GC, MA | BUILD LATER | 0.5.0 | Filters help data users but need a stable table model first, which the data profile and conversion work establish. |
| 3.3.8 | Freeze first N rows and columns (not just header row) | PK, CWJ, ECSV | BUILD LATER | 0.4.1 | Small effort and PK, CWJ and ECSV have it. Waits only because the overnight packages are full. |
| 3.3.9 | Drag column and row reorder, hide and unhide | ECSV, SQL | NOT BUILDING | - | Reordering columns in the grid but not in the file confuses users, and ECSV #73 shows an undo bug after moves. No safe way to match the file. |
| 3.3.10 | Drag-fill series (numbers, months, dates) | ECSV (dragToAutoFill) | BUILD LATER | 0.6.0 | ECSV has it but demand evidence is absent, and it needs a mutation model that matches the saved file. |
| 3.3.11 | Transpose, trim whitespace tools | ECSV (Tools menu) | BUILD LATER | 0.5.0 | Small tools, ECSV has them. They write changes, so they wait for the sheet editing work to settle. |
| 3.3.12 | Excel-like column letters, line numbers from source | ECSV, GC (`lineNumbers`) | BUILD LATER | 0.4.1 | Small and cheap, but no demand evidence. Waits for a package slot. |
| 3.3.13 | Add, rename, duplicate, delete sheets | CWJ (UI-037) | BUILD LATER | 0.5.0 | GC #9 asks. Needs the xlsx save-fidelity work first, because sheet changes touch the lossy save path. |
| 3.3.14 | Find and replace across sheets | CWJ (UI-042) | BUILD NOW | W3-gap-d | ECSV #81 asks and spreadsheet users expect it. Works on the values we already hold and does not touch the file format. |
| 3.3.15 | Number format dropdown, text colour, fills, borders, merge, format painter | CWJ (UI-008 to UI-021), MA (U23 to U33) | BUILD LATER | 0.6.0 | CWJ (2.38M) and MA (514k) have toolbars, but our xlsx save is lossy and asks first. A format toolbar makes the loss more visible, so the save path is fixed first. |
| 3.3.16 | Data validation controls (dropdown, checkbox, rating, date) | MA (U53), CWJ (UI-033) | BUILD LATER | 0.6.0 | MA and CWJ have it; medium effort and no demand numbers. Same save-path dependency as formatting. |
| 3.3.17 | Sheet protection honoured | CWJ (UI-040) | BUILD LATER | 0.5.0 | Small, but it needs the xlsx parts parser to read protection flags honestly. Follows sheet editing. |
| 3.3.18 | Auto-fit columns | CWJ (UI-030), PK, ECSV | BUILD NOW | W3-gap-d | Small effort and PK, CWJ and ECSV all have it. Part of the sheet editing package. |
| 3.3.19 | Ctrl plus wheel zoom for the grid | CWJ (UI-041), OOX | BUILD LATER | 0.4.1 | Small effort but no demand numbers; the keyboard and focus behaviour needs care so it waits a slot. |
| 3.3.20 | Insert and delete rows and columns, paste values only, paste format only | CWJ (UI-036), MA (U51), ECSV | BUILD NOW | W3-gap-d | Insert and delete rows and columns are the basic sheet edits and reuse our selection commands. Paste values only and paste format only wait for 0.5.0. |
| 3.3.21 | Convert between CSV, TSV and XLSX | MA (U17, U61), CWJ (UI-044) | BUILD NOW | W3-gap-d | GC #8 asks for exactly this and MA ships it. We already parse and write all three formats. |
| 3.3.22 | Save `.xls` and `.ods` in place | CWJ (UI-045), SYNC | BUILD LATER | 0.6.0 | Only CWJ and SYNC do it and formatting is lost, so it needs the same prompt and the save-fidelity work first. |
| 3.3.23 | Version history with preview and restore | MA (U16, U58) | NOT BUILDING | - | VS Code Local History covers text files. MA keeps up to 35 million characters of file content in global storage, which is a privacy cost we will not copy. |
| 3.3.24 | Data profile: type, completeness, uniqueness, histogram per column | PK (items 11, 12), DW (summary panel) | BUILD NOW | W3-gap-a | DW (2.41M installs) and PK's whole pitch; DW #473 and #23 ask for column metadata. It is computed in a worker and no data leaves the page. |
| 3.3.25 | Record view (one row as fields), tail 10 rows, column colours, focus cell, thousands separators | PK (items 6, 7, 9, 12) | BUILD LATER | 0.5.0 | Record view is useful (PK has it) but PK has 794 installs. Column colours and focus cell are not planned. |
| 3.3.26 | Export active sheet to JSON array, Markdown, PSV | PK (item 10) | BUILD LATER | 0.5.0 | Small, only PK has it, and it follows conversion so exports share one code path. |
| 3.3.27 | SQL-like query over a CSV (RBQL) | RCSV | NOT BUILDING | - | RBQL runs user-written JavaScript or a Python process, which breaks our rule against executing code. DuckDB-WASM (see 3.7) is the safe route if users ask. |
| 3.3.28 | Open CSV at the cursor row of the text editor, selection sync with text cursors | ECSV (settings, "Selection to file cursors") | NOT BUILDING | - | Selection sync with the text editor is fragile, has no demand numbers and does not serve a read-first viewer. |
| 3.3.29 | Spreadsheet-style "Edit in VS Code" button back to the text editor | CWJ (UI-005), MA (U4) | BUILD NOW | W3-gap-d | Small and expected by users who land in the grid. We already have Open as Text; this surfaces it in the toolbar. |
| 3.3.30 | Pivot tables read and write | CWJ (UI-039) | NOT BUILDING | - | Large effort, no demand evidence, and writing pivot tables risks corrupting workbooks. Refused. |
| 3.3.31 | Excel charts and images drawn | OOX (charts, sparklines, images), CWJ (images) | BUILD LATER | 0.6.0 | OOX and CWJ show it is possible. Shares the renderer decision with PowerPoint charts, so it ships with them. |
| 3.3.32 | Conditional formatting drawn | OOX | BUILD LATER | 0.6.0 | OOX has it. Medium effort and no demand numbers, so it follows charts. |

### 3.4 Markdown, text formats and diagrams

| # | Feature | Competitors that have it | Decision | Package or release | Why |
|---|---|---|---|---|---|
| 3.4.1 | WYSIWYG Markdown editing | CWJ (Vditor fork), MA (turndown round trip), SYNC | NOT BUILDING | - | Every competitor that does this rewrites files silently: CWJ #596 and #646, MA #23 and #27 are round-trip corruption. Our edit mode keeps encoding and line endings. |
| 3.4.2 | Paste image from clipboard into a configurable workspace path | CWJ (UI-083) | BUILD LATER | 0.5.0 | CWJ issues #394, #309, #262, #256, #246 and #308 show strong demand. It needs a host file write with path rules, so it must be opt-in and reviewed, which does not fit overnight. |
| 3.4.3 | Obsidian callouts, wiki links, footnotes, abbreviations, sub and superscript, mark, emoji | CWJ (UI-082), MA (markdown-it plugins) | BUILD LATER | 0.4.1 | Small each, but we first need to check which ones we already have (nv). No demand numbers. |
| 3.4.4 | Interactive task-list checkboxes | MA (2.0.5) | BUILD LATER | 0.4.1 | Small, MA has it, and no issue numbers ask. Needs a safe write back to the source line. |
| 3.4.5 | Line numbers in code blocks | MA (`md.showLineNumbers`) | BUILD LATER | 0.4.1 | CWJ #643 asks and it is small. It waits only because the overnight packages are full. |
| 3.4.6 | Text size buttons for Markdown | MA (U67) | BUILD LATER | 0.4.1 | MA #26 asks and it is small. Waits for a package slot. |
| 3.4.7 | Split edit with synced scroll, preview left or right | MA (U62) | BUILD LATER | 0.5.0 | MA has it, medium effort, and the Overview already names an edit mode, so first verify what is there. |
| 3.4.8 | Formatting toolbar and shortcuts in edit mode | MA (U64 to U66), CWJ (UI-066, UI-086) | BUILD LATER | 0.5.0 | MA and CWJ have it. Medium effort and no demand numbers. |
| 3.4.9 | Real text PDF export of Markdown | CWJ (needs Chromium, fails #648, #603, #503) | BUILD LATER | 0.6.0 | CWJ issues #648, #603, #497, #341 and #260 show real demand, since our PDF export draws pictures and text is not selectable. It needs a text-drawing PDF writer we do not have. |
| 3.4.10 | PlantUML rendering | OMNI (own serverless renderer), CWJ (sends source over http) | BUILD LATER | 0.7.0 | Needs a local renderer only, never a remote server. Plan in the largest items section. |
| 3.4.11 | Standalone `.mmd` and `.mermaid` files | OMNI, PLUS | BUILD NOW | W3-gap-c | OMNI and PLUS prove demand. Registration only, since we already render Mermaid. |
| 3.4.12 | LaTeX `.tex` viewer | OMNI | NOT BUILDING | - | Only OMNI has it and a safe TeX renderer is a large piece. No demand evidence. |
| 3.4.13 | Markmap mind map | CWJ (UI-077) | NOT BUILDING | - | CWJ only, no demand evidence. Not a viewer's job. |
| 3.4.14 | Text-to-speech | CWJ (free since 4.2.3, Edge online voices) | BUILD LATER | 0.6.0 | CWJ has it, but only with the browser's local speech engine. Their version sends text to a Microsoft endpoint, which we refuse. |
| 3.4.15 | AI polish, send selection to AI agents | CWJ (UI-073 to UI-075) | BUILD NOW | W1-ask-ai | We build the send-selection half as Ask AI: nothing is sent without a click and our code makes no network call. The AI polish half with API keys and sent text is refused. |
| 3.4.16 | SVG code editor with preview, export PNG | CWJ (UI-116, UI-118) | NOT BUILDING | - | We render SVG safely; editing it is a text-editor job. No demand evidence. |
| 3.4.17 | HTML file preview in a sandbox | OMNI (sandboxed iframe, Source tab), PLUS (static, scripts blocked), CWJ (scripts on) | BUILD LATER | 0.5.0 | OMNI and PLUS prove demand. It must use scripts off, our strict CSP and a sandboxed frame. CWJ's scripts-on version is the wrong model. |
| 3.4.18 | XML tree viewer (XXE-safe) | OMNI (16 extensions) | NOT BUILDING | - | VS Code's text editor handles XML well and OMNI's tree has no demand evidence. |
| 3.4.19 | JSON, YAML, TOML tree viewers, HAR viewer | OMNI | NOT BUILDING | - | Same reason as XML. HAR files also invite sharing sensitive traffic logs. |
| 3.4.20 | JSONL line editing | OMNI (U72) | NOT BUILDING | - | A read-only JSONL table is built (3.7). Editing lines needs a write path with no demand evidence. |
| 3.4.21 | `.http` REST client | CWJ (UI-134 to UI-137) | NOT BUILDING | - | Makes network requests by design, which breaks our no-network promise. |
| 3.4.22 | Git history graph and quick sync | CWJ (UI-138 to UI-148) | NOT BUILDING | - | Out of scope and it executes git. The git extension API is used only where the compare feature needs it. |
| 3.4.23 | Java `.class` decompiler | CWJ (UI-124 area) | NOT BUILDING | - | Runs java on untrusted files, which breaks hostile-file safety. |
| 3.4.24 | XMind mind maps | CWJ (UI-123) | NOT BUILDING | - | No demand evidence, medium effort and out of scope. |

### 3.5 Images, fonts, audio, video

| # | Feature | Competitors that have it | Decision | Package or release | Why |
|---|---|---|---|---|---|
| 3.5.1 | HEIC and HEIF | CWJ (heic2any) | BUILD LATER | 0.5.0 | CWJ has it via heic2any, but the only decoder we know is LGPL. We will not bundle it without the owner's approval, so it waits for that decision. |
| 3.5.2 | Per-layer PSD rendering and single-layer view | OMNI (U70), CWJ (UI-121), TIF (composed layers) | BUILD LATER | 0.5.0 | ag-psd is already vendored and can draw layers. The work is blend modes and testing, not new code; OMNI, CWJ and TIF all show it. |
| 3.5.3 | Folder gallery: next and previous image, wheel to switch | CWJ (UI-112, UI-113) | BUILD LATER | 0.4.1 | Small and CWJ has it. No demand numbers, so it follows the packages that have evidence. |
| 3.5.4 | Rotate, flip, grid overlay, filters, annotations, save edited copy | OMNI (U64 to U67) | BUILD LATER | 0.5.0 | Rotate and flip only, later. Filters, grids and annotation are refused: they turn the viewer into an image editor with no demand evidence. |
| 3.5.5 | `.cur`, `.apng` | CWJ | BUILD NOW | W3-gap-c | Registration only on formats the browser already draws. |
| 3.5.6 | BigTIFF, Zstd, LZMA, LERC, JPEG 2000 in TIFF, GeoTIFF coordinates | TIF | NOT BUILDING | - | TIF has 3,400 installs, so demand is small. Our reader already shows a clear message for these cases. |
| 3.5.7 | Histogram, pixel value readout, measurement tools, channel compositing | TIF (docs) | NOT BUILDING | - | Scientific niche served by TIF's 3,400 installs; large effort. |
| 3.5.8 | EXR, HDR, PFM, TGA, PNM, JPEG XL, FITS, DICOM, NetCDF | TIF | NOT BUILDING | - | Scientific audience only, TIF 3,400 installs, and each format is a decoder to maintain and test against hostile files. |
| 3.5.9 | Open image from URL | TIF | NOT BUILDING | - | Network access, which breaks our promise. |
| 3.5.10 | Audio extensions `.ogg`, `.flac`, `.m4a`, `.aac`, `.aiff`, `.amr` | OMNI | BUILD NOW | W3-gap-c | OMNI (191k) has it. Registration only; playback depends on the editor's browser engine, as for video. |
| 3.5.11 | Video extensions `.mkv`, `.avi`, `.wmv`, `.flv`, `.mts` | OMNI (some via ffmpeg) | NOT BUILDING | - | OMNI shells out to ffmpeg, and the browser engine will not play most of these. We refuse the native helper. |
| 3.5.12 | Audio waveform and spectrogram, loop region, save region | OMNI (U69) | BUILD LATER | 0.6.0 | OMNI has it. Medium effort and no demand numbers. |
| 3.5.13 | Font features we lack | none; UV already exceeds CWJ and OMNI | NOT BUILDING | - | No gap: our font viewer already exceeds CWJ and OMNI. Nothing to build. |

### 3.6 Archives

| # | Feature | Competitors that have it | Decision | Package or release | Why |
|---|---|---|---|---|---|
| 3.6.1 | Extract one file, a selection, a folder or everything, with a save dialog | CWJ (UI-125, UI-130), CMP, ZFU | BUILD NOW | W3-gap-a | CWJ, CMP and ZFU all ship it, so users expect it. The safety work is half done because we already detect unsafe paths and cap sizes; names with `..` or absolute paths are refused (CWJ fixed a Zip Slip bug in 4.1.5). |
| 3.6.2 | Merge or replace on extract-all conflicts | CMP (0.7.0) | BUILD NOW | W3-gap-a | Part of extraction. CMP has merge or replace and without it extract-all is unsafe for existing folders. |
| 3.6.3 | Search box, expand all, collapse all, copy path | CMP | BUILD NOW | W3-gap-a | Small and CMP has it. Fits the same toolbar as extraction. |
| 3.6.4 | Resizable columns, keyboard navigation, multi-select checkboxes | CMP, ZFU | BUILD LATER | 0.4.1 | Small, CMP and ZFU have it, but it needs accessibility testing and we first need the toolbar from extraction. |
| 3.6.5 | Open any entry in its matching viewer (PDF, Word, Excel, PowerPoint, Markdown) | ZFU (limits: Excel 500 rows, PDF 100 pages) | BUILD LATER | 0.5.0 | ZFU has it with limits (500 rows, 100 pages) and 572 installs. We can route entries through our own viewers once extraction is safe. |
| 3.6.6 | Passwords for 7z and RAR | CWJ (UI-127), ZFU (7z) | BUILD LATER | 0.6.0 | CWJ and ZFU have it, but our libarchive cannot decrypt. We need a licence-clean decrypting library tested against hostile archives first. |
| 3.6.7 | Add and delete files inside a zip | CWJ (UI-125, UI-126) | NOT BUILDING | - | A viewer that rewrites archives takes on corruption risk with no demand evidence. |
| 3.6.8 | Extra zip-based extensions: `.ear`, `.aar`, `.crx`, `.cbz`, `.kmz`, `.ipa`, `.appx`, `.msix` | CMP (42 patterns), CWJ (`.crx`) | BUILD NOW | W3-gap-a | CMP has 42 patterns. Registration only for zip aliases. |
| 3.6.9 | `.dmg` | OMNI (uses system 7z) | NOT BUILDING | - | OMNI uses system 7z. Needs a native helper. |
| 3.6.10 | Single-file `.xz`, `.bz2`, `.lzma` | CMP | BUILD LATER | 0.5.0 | CMP has it. Our libarchive build has no raw single-file reader, so a separate decompressor needs a licence check. |
| 3.6.11 | `.tar.Z`, `.tar.lz`, `.tar.lzma` | ZFU | NOT BUILDING | - | Rare formats and ZFU only; no demand evidence. |
| 3.6.12 | JAR info (Java version, Main-Class) | CWJ (UI-128) | BUILD LATER | 0.4.1 | Small and CWJ has it. Reads the manifest only. |
| 3.6.13 | Filename encoding switch for zip | CWJ (UI-129) | BUILD LATER | 0.4.1 | Pairs with the GBK and Shift_JIS decoding but is a separate switch in the archive viewer. |
| 3.6.14 | Partial list after a time limit with Retry | CMP | NOT BUILDING | - | We cap at 30 seconds and stop. A partial list with Retry adds a state with no demand evidence. |

### 3.7 Databases, columnar data and notebooks

| # | Feature | Competitors that have it | Decision | Package or release | Why |
|---|---|---|---|---|---|
| 3.7.1 | SQLite editing (cells, rows, schema, undo, save) | SQL (paid PRO) | BUILD LATER | 0.6.0 | SQL has 3.75M installs and keeps editing behind a paid tier. It needs transactions, a backup and a clear unsaved state, so it must be opt-in and off by default. |
| 3.7.2 | SQLite database info panel (page size, encoding, user version, journal mode, integrity check) | SQL (Pragma panel, read side) | BUILD NOW | W3-gap-c | Our SQL tab already allows read-only PRAGMA, so a panel is small and gives users free what SQL limits. |
| 3.7.3 | Foreign key click-through, back and forward navigation | SQL | BUILD LATER | 0.4.1 | SQL has it, medium effort and no demand numbers. Follows the quality-of-life batch. |
| 3.7.4 | Per-column date interpretation (Unix s, ms, us, Julian, Excel serial, FILETIME) with UTC or local toggle | SQL (section 9) | BUILD LATER | 0.5.0 | Valuable for forensic and app-data work, and SQL has it, but each interpretation needs tests. No demand numbers. |
| 3.7.5 | JSON pretty view in the cell detail panel, formatted markdown | SQL (#81 asks) | BUILD NOW | W3-gap-c | SQL #81 asks, and it is small. |
| 3.7.6 | Table export with options and JSON or SQL output | SQL (paid), PQV (CSV, Excel, JSON, ndJSON, Parquet) | BUILD LATER | 0.5.0 | Our CSV export is capped at 100,000 rows. Export formats need careful limits so it follows conversion. |
| 3.7.7 | Read the write-ahead log (`-wal`) | not stated by any | BUILD LATER | 0.6.0 | Our docs state that an uncheckpointed WAL shows only the main file. Reading WAL frames safely is a large task. |
| 3.7.8 | Databases above 200 MB | SQL (paid), SHEX n/a | NOT BUILDING | - | Needs a different engine and our worker holds the file three times. SQL #57 shows the pain, but the safe fix is out of scope. |
| 3.7.9 | `.gpkg` GeoPackage, `.sdb` | SQL (`.gpkg` language, `.sdb` selector) | BUILD NOW | W3-gap-c | Registration only; header sniffing already opens them. |
| 3.7.10 | DuckDB SQL over Parquet and CSV, export to five formats | PQV | BUILD LATER | 0.7.0 | DuckDB-WASM in the worker sandbox with external access off is the safe route, but it is large and needs a bundle-size and licence review. PQV has 76.9k downloads and 35 open issues. |
| 3.7.11 | `.jsonl` and `.ndjson` read-only table | DW, DP, OMNI | BUILD NOW | W3-gap-a | DW has 2.41M installs. Reuses the CSV and Parquet grid, read-only. |
| 3.7.12 | Column statistics and distribution (mean, median, percentiles, missing, duplicates) | DW, PK, DP | BUILD NOW | W3-gap-a | DW #473 and #23 ask for it. Computed in a worker; shared with the data profile in 3.3. |
| 3.7.13 | Pivot and Group By with charts | DP (Perspective) | NOT BUILDING | - | DP is unmaintained, with no evidence of fresh demand, and the effort is large. |
| 3.7.14 | Data cleaning steps with generated pandas code, Copilot prompts | DW | NOT BUILDING | - | Needs a Python kernel and runs user code, which breaks our promise. |
| 3.7.15 | Jupyter variable viewer, output renderer | DW | NOT BUILDING | - | Requires a running kernel. Refused. |
| 3.7.16 | `.parq`, `.pq` extensions | PQV, DP | BUILD NOW | W3-gap-a | Registration only. |
| 3.7.17 | Date and time format setting for Parquet timestamps, UTC or local | PQV | BUILD LATER | 0.5.0 | PQV #121, #219 and #256 show demand. Small, waits for the data profile to settle the formatting layer. |
| 3.7.18 | Parquet write | CWJ (hyparquet-writer) | NOT BUILDING | - | We are a viewer, and no one asked. |
| 3.7.19 | S3 remote files | PQV (partial, #255) | NOT BUILDING | - | Network and credentials. PQV #56 and #255 show the trouble. |
| 3.7.20 | Preview head or tail of a huge text file | RCSV (Explorer menu) | BUILD LATER | 0.5.0 | RCSV has it. Small, but needs a streaming read so a huge file is not loaded. |

### 3.8 Hex

| # | Feature | Competitors that have it | Decision | Package or release | Why |
|---|---|---|---|---|---|
| 3.8.1 | Edit bytes: replace, insert, delete, undo, save, hot-exit backup | MHEX (E1 to E18), SHEX (overwrite only) | BUILD LATER | 0.6.0 | MHEX has 7.5M installs and #71 and #50 ask for it, but MHEX itself still has corruption on non-file schemes (#585). Write paths need heavy testing, so it ships opt-in later. |
| 3.8.2 | Files above 200 MB | MHEX (random access in 128 KB pages for local files) | BUILD LATER | 0.6.0 | Needs a page-by-page host reader instead of holding the whole file. That is a large architecture change. |
| 3.8.3 | Hex diff of two files | MHEX (experimental) | BUILD LATER | 0.5.0 | MHEX #607, #577 and #526 and SHEX #44 ask. Medium effort and builds on the wider reader. |
| 3.8.4 | More Copy As formats: Base64, Go, Java, JSON, string literal, Intel HEX | MHEX (9), SHEX (9 incl. Intel HEX) | BUILD NOW | W3-gap-c | MHEX added Copy As after request #498. Small and pure code. |
| 3.8.5 | Wider data inspector: uint24, float16, bfloat16, ULEB128 and SLEB128, GUID, ASCII, octal, binary, UTF-16, GB18030, BIG5, Shift-JIS, ISO-2022-KR | MHEX (26 rows) | BUILD NOW | W3-gap-c | MHEX #518, #536, #178 and #409 ask for more rows. Pure arithmetic and TextDecoder. |
| 3.8.6 | Wildcard `??` and regex search, select all matches, replace | MHEX (S1 to S13) | BUILD LATER | 0.5.0 | MHEX #179, #177 and #116 ask. Medium effort; needs worker-based search for big files. |
| 3.8.7 | Select between offsets | MHEX (N2) | BUILD LATER | 0.4.1 | Small and MHEX has it. |
| 3.8.8 | Group size 2, 4, 8 nibbles; 1 to 32 bytes per row | SHEX (`nibbles`), MHEX (1 to 32) | BUILD LATER | 0.4.1 | Small. MHEX #44 and #377 ask. |
| 3.8.9 | Choose text column encoding | SHEX (any iconv encoding) | BUILD LATER | 0.4.1 | Small. MHEX #186 asks. |
| 3.8.10 | Show or hide decoded text column | MHEX (F6) | BUILD LATER | 0.4.1 | Small, with no demand numbers. |
| 3.8.11 | Debugger memory as live hex | MHEX | NOT BUILDING | - | Needs a debugger integration. No demand evidence for our users. |
| 3.8.12 | Status bar offset and selection | MHEX (B1 to B3), SHEX | BUILD LATER | 0.4.1 | Small and several competitors have it. |

### 3.9 Cross-cutting and platform

| # | Feature | Competitors that have it | Decision | Package or release | Why |
|---|---|---|---|---|---|
| 3.9.1 | Simplified Chinese interface | MA, CWJ, SYNC | BUILD LATER | 0.6.0 | MA, GC and CWJ show Chinese-speaking users, so it ranks first. Machine text needs a native reviewer, as Bengali still does. |
| 3.9.2 | More interface languages (Spanish, French, German, Japanese, Korean, Portuguese, Russian) | CWJ (10), DW (15), MHEX (15), SQL (7), SYNC (33) | BUILD LATER | 0.7.0 | CWJ, DW, MHEX, SQL and SYNC have these sets. Each language needs a native reviewer. |
| 3.9.3 | Right-to-left interface toggle | MA | BUILD LATER | 0.6.0 | MA #20 asks. Medium effort and needs layout testing across 26 themes. |
| 3.9.4 | Viewer theme override separate from the editor | MA (cycle), PK (Okabe-Ito palettes), CWJ, SHAH (setting) | BUILD LATER | 0.5.0 | SHAH #25 and #27 and TPDF #117 and #72 show it matters. Our automatic contrast correction already covers the unreadable case. |
| 3.9.5 | Per-type enable switches | SYNC (`enableWord`, `enablePdf`, ...) | BUILD NOW | W3-gap-c | We claim default priority on 74 extensions. OMNI #4 shows users getting confused, so give a clear way out. Use a documented command, not silent writes. |
| 3.9.6 | Walkthrough or first-run guide | DW | BUILD NOW | W3-gap-c | Pairs with the opt-out and the Open as Text path. Small and shows what the viewer does. |
| 3.9.7 | Refresh and reload from disk button | OMNI (U85), MA (U2) | BUILD NOW | done: live refresh | Already shipped as a refresh button, command and shortcut on 2026-11-08. |
| 3.9.8 | Status bar items | MHEX, SHEX, TIF, RCSV | BUILD LATER | 0.4.1 | Several competitors have it. Small, and no demand numbers. |
| 3.9.9 | Encrypted share links | OMNI (Share, 5-minute expiry, AES-256-GCM) | NOT BUILDING | - | Network feature, and OMNI's privacy text was stale while the feature was live. |
| 3.9.10 | Feedback form posting to a Google Form | MA (U76) | NOT BUILDING | - | Sends system details to a Google Form, which breaks our no-telemetry promise. |
| 3.9.11 | Per-type settings volume (ECSV has 61) | ECSV | NOT BUILDING | - | Not a feature. We add settings only where users asked. |

## Section 6: the 15 recommendations

Decision "BUILD NOW (first part)" means the first part ships in the overnight release and the rest is scheduled in the section 3 rows named in the Why column. Counts: 13 BUILD NOW (of which 6 are first parts only), 2 BUILD LATER, 0 NOT BUILDING.

| # | Recommendation | Decision | Package or release | Why |
|---|---|---|---|---|
| 1 | Archive extraction with safe paths | BUILD NOW | W3-gap-a | Three of five archive viewers ship it and our unsafe-path detection is half the work. Registration of eight zip aliases and a search box are included. |
| 2 | CSV dialect and encoding controls | BUILD NOW | W3-gap-a | Largest audience in the set (RCSV 25M, GC 6.85M, ECSV 2.55M), open issues ask for exactly this, and effort is small. |
| 3 | PDF view settings and navigation modes | BUILD NOW | W3-gap-b | TPDF has 14.4M installs and five of its top issues are settings that did not work. Reload on change is already shipped; deep links are in W1-cite. |
| 4 | Word viewer parity | BUILD NOW | W3-gap-c | SHAH's 426k installs show these are the baseline. Slide navigation rides with it. |
| 5 | PDF page tools and more markup | BUILD NOW | W3-gap-b | Paid in CWJ, in OMNI free. Underline and strikethrough first, then delete, reorder, extract and merge with pdf-lib (MIT). Drawn signatures wait for 0.5.0. |
| 6 | Hex viewer upgrades | BUILD NOW (first part) | W3-gap-c | Copy As and the wider inspector now (MHEX 7.5M installs). Regex search, grouping, diff, editing and big-file reading are later (0.4.1 to 0.6.0). |
| 7 | SQLite quality of life | BUILD NOW (first part) | W3-gap-c | Info panel, JSON view and .gpkg now. Foreign-key click-through, date interpretation, export and WAL reader are later (0.4.1 to 0.6.0). |
| 8 | JSONL table view and data profile | BUILD NOW | W3-gap-a | DW has 2.41M installs and its issues ask for column metadata. Read-only and computed in a worker. |
| 9 | Spreadsheet conversion and sheet-level editing | BUILD NOW (first part) | W3-gap-d | Conversion, find and replace, auto-fit, row and column edits and the Edit in VS Code button now. Sheet add, rename and delete wait for 0.5.0 behind the save-fidelity work. |
| 10 | Office format breadth | BUILD NOW (first part) | W3-gap-c | Registration of .xlsm .xltx .pptm .ppsx .potx and Word types now. Legacy .doc and .ppt readers are 0.6.0, pure code only. |
| 11 | Chart and picture fidelity in xlsx and pptx | BUILD LATER | 0.6.0 | Large, needs a bundle-size and licence review of a renderer first, as the gap analysis itself says. |
| 12 | Localisation | BUILD LATER | 0.6.0 | Simplified Chinese 0.6.0, other languages 0.7.0. Each needs a native reviewer. |
| 13 | Safe HTML preview, .mmd files, local PlantUML | BUILD NOW (first part) | W3-gap-c | Standalone Mermaid files now. Safe HTML 0.5.0 (scripts off), local PlantUML 0.7.0. |
| 14 | Audio and image breadth | BUILD NOW (first part) | W3-gap-c | Audio extensions, .cur and .apng now (registration). PSD layers, folder gallery and waveform are 0.4.1 to 0.6.0. |
| 15 | First-run clarity and per-type opt-out | BUILD NOW | W3-gap-c | We claim 74 extensions and OMNI #4 and MA #3, #4, #8 show confusion. Documented command, not silent writes. |

## Packages that are not gap analysis rows

All of these are BUILD NOW in the overnight release. They answer demand in the AI-agent plan and the publishing plan rather than a competitor gap, and are recorded here so no package is left without a stated reason.

| Package | Why we build it now |
|---|---|
| W1-hidden | Hidden-content inspector. Our own AI-agent plan (section 7) says a document can hide instructions for an agent. No competitor has it, and it is a direct trust benefit that supports Ask AI. |
| W1-extract | Headless extractors in Node. Agents cannot read PDF, Word or Excel inside the editor today. Needed by the language model tools and search, so it is the foundation for them. |
| W2-lmtools | Language model tools and an MCP server over the extractors. Gives agents a safe offline reader; our code makes no network call. |
| W2-search | Search inside documents. Needs the extractors and citation links; expected by users of every viewer in the set. |
| W2-review | Before-and-after review of agent changes. Live refresh shows a change, review lets a person accept it. It also supports the Word compare idea (3.2.10). |
| W2-bengali | Noto Serif Bengali default font. Bengali is a stated promise and an advantage no competitor listing mentions; the font removes poor rendering. Reviewer sign-off is still needed. |
| W2-release | Brand tooling, two-registry build, CI workflows (not enabled), SBOM, security files. Required by the release gates in Publishing-Plan.md. |
| W3-render | Rendered page capture for agents. Lets an agent see a page, not only extracted text, so layout problems are visible. Uses the existing print pipeline. |
| W3-edits | Safe agent edit commands, off by default, with backup and review. Agents already edit files; the risk is unreviewed edits, so this builds the guard rails. |
| W3-market | README, listing text, screenshots from the real editor and an honest claims list. Needed so marketing does not make the claims held back in section 7 of the gap analysis. |

## Items that conflict with our promises

These are competitor behaviours we deliberately do not copy. Every item is quoted from the gap analysis section 5 (so it is the inventories' reading, with their own "inferred" labels, and was not tested by us).

| Behaviour | Who does it | Evidence | Our rule |
|---|---|---|---|
| Licence check calls to the publisher's server | CWJ Pro activates against `api.office-viewer.app` with the key in a GET query; SQL contacts `vscode.sqliteviewer.app` | gap analysis 5.1 | No network call from our code; free core |
| Telemetry on by default | CWJ (Azure Application Insights, events undeclared in the README), SQL, DW (plus an experimentation service), MHEX (one event per file open, with file size), PQV (clicks and searches) | 5.1 | No telemetry at all |
| Remote rendering or loading | CWJ sends PlantUML source over plain http, loads Mermaid from jsDelivr in exports and sends Read Aloud text to a Microsoft endpoint; MA loads a KaTeX stylesheet from Cloudflare | 5.1 | Everything local; no remote fonts, styles or scripts |
| Advertising slots | ZFU has an "AD" label and text selling the space | 5.1 | No advertising, ever |
| Paid gating of basic features | CWJ Pro locks page tools and others; SQL locks editing and the 200 MB cap | 5.1, 3.1, 3.7 | Free core; paid value is a separate add-on |
| Feedback forms sending system details | MA posts to a Google Form | 5.1 | No outbound feedback; use the issue tracker |
| Missing content security policy | CWJ, APDF, PPT, SHAH, SYNC, PQT; OMNI on 27 of 40 templates | 5.2 | Strict CSP per file type, checked by a script |
| Loose policy (`unsafe-inline`, `unsafe-eval`, any host) | MA, ECSV, GC, TPDF, CMP, TIF, OOX | 5.2 | No `unsafe-eval`; nonce-based inline scripts only |
| Broad file access | CWJ adds the filesystem root to allowed folders; PPT reads the system temp folder | 5.2 | Folders limited to what a file needs |
| Shell-executed or native helpers | SYNC (bundled .NET with a quoted command string), ZFU (7-Zip binaries, `chmod 755`), PPT (LibreOffice and Poppler), OMNI (7z, tar, ffmpeg, soffice), SHAH (git), CWJ (git, java, Chromium, PowerShell) | 5.4 | No native helper; WASM or pure code in a worker; the git extension API only where needed |
| Native parsers in the extension host | PQT, PQV (Arrow C++, native DuckDB) | 5.4 | Parsers run in a worker or page sandbox |
| Executing user or document code | RCSV (RBQL runs JavaScript or Python), DW (Python kernel), PDF JavaScript in MPDF and TPDF | 5.4, 3.1, 3.3, 3.7 | No code from files or users |
| Silent file rewriting or settings writes | CWJ #596 (Markdown rewritten on open), MA and SYNC (write `workbench.editorAssociations`), CWJ (hijacks Ctrl+V, deletes the WebStorage folder), OMNI (rewrites on every edit with no dirty marker) | 5.5 | Ask first; byte-preserving; no silent writes to other extensions' state |
| Private history stores of file content | MA keeps up to 35 million characters of file content in global storage | 3.3 | Use VS Code Local History |
| Stale engines with known flaws | APDF (pdf.js 2.5.207), TPDF (2.10.377), CWJ (3.1), ZFU (3.11) are older than the fixed 4.2.67 | 5.3 | Keep pdf.js current; we ship 6.5.438 |
| Network features | OMNI share links (AES-256-GCM, 5 minute expiry), `.http` REST client in CWJ, S3 files in PQV, open image from URL in TIF | 3.4, 3.5, 3.7, 3.9 | No network |
| Unsafe execution on untrusted files | CWJ runs `java` to decompile `.class` files | 3.4 | Refused |
| Misleading claims | SYNC says pure JavaScript but runs a native program; OMNI privacy text said share was disabled while it was live; TPDF changelog says one pdf.js version, the package ships another | 5.6 | Claims only with a named test (gap analysis section 7) |

## Largest items and honest effort

These are the big ones the overnight run may not finish. They are not in the overnight packages (except where noted). Dates are planning targets.

| Item | Why it is large | Plan | Recommended date |
|---|---|---|---|
| Legacy `.doc` reader (3.2.3) | Word 97 to 2003 files are a binary container with a piece table. A safe reader must be pure code in a worker, with size and entry limits and a fuzz corpus. OMNI and SYNC avoid the problem with outside programs, which we refuse. | Phase 1: text, paragraphs and tables. Phase 2: basic character formatting. Test with a corpus of real and malformed files. | 0.6.0, 2027-04-15 |
| Legacy `.ppt` reader (3.2.4) | Same binary container plus a record tree of slides and shapes. Only OMNI has it, so demand is lower. | Text and slide order first, then shapes. Built after `.doc`, which shares the container code. | 0.6.0, 2027-04-15 |
| Chart and SmartArt fidelity in xlsx and pptx (3.2.11, 3.3.31, 3.3.32) | Needs a renderer. ECharts is heavy for the bundle and OOX's renderer is described by its own repository as written by AI agents, so trust and licence must be reviewed first. | Spike: measure bundle size and test candidate renderers against a chart corpus. Then ship bar, line and pie first, SmartArt later. Chart text must be exposed to screen readers. | 0.6.0, 2027-04-15 |
| Local PlantUML (3.4.10) | PlantUML is a Java program. A local renderer needs either a WASM or JavaScript port or a bundled runtime, and the licence of each edition and port is not verified here. A native Java helper is refused. | One-week spike to find a licence-clean in-page renderer; if none passes, keep Mermaid only and say so. | 0.7.0, 2027-07-31 |
| Simplified Chinese and other languages (3.9.1, 3.9.2) | Machine-written text must be checked by a native reviewer, as Bengali still is. We have no reviewer yet. | Produce the string files and a review sheet like `Bengali-Review.csv`; label each language beta until a reviewer signs off. | Chinese 0.6.0, others 0.7.0 |
| PDF page tools (3.1.1 to 3.1.3), if W3-gap-b is short of time | Reorder needs a thumbnail view with keyboard operation and accessible names. | The overnight package ships delete, rotate, extract and merge first; reorder follows in 0.4.1 if not finished. | 0.3.x or 0.4.1 |
| SQLite editing and hex editing (3.7.1, 3.8.1) | Write paths need transactions, backups, a clear unsaved state and tests for failure; MHEX #585 shows the data-loss risk. | Opt-in and off by default, like Word editing. | 0.6.0, 2027-04-15 |
| HEIC and HEIF (3.5.1) | The only decoder we know is LGPL. | Owner decision first. | After approval, 0.5.0 |
| 7z and RAR passwords (3.6.6) | Our libarchive cannot decrypt, and the alternative libraries have unrecorded licences. | Licence review, then test against hostile archives. | 0.6.0, 2027-04-15 |
| DuckDB-WASM SQL over Parquet and CSV (3.7.10) | Large bundle, needs a sandbox configuration with external file access off. | Spike on bundle size and memory in the worker. | 0.7.0, 2027-07-31 |
| Files above 200 MB in hex and SQLite (3.8.2, 3.7.8) | Needs a page-by-page host reader instead of holding the whole file. | Hex first (random access in pages); SQLite is refused until the engine changes. | Hex 0.6.0 |

## Adopted from the NewCo glossary

[Glossary.md](Glossary.md) was started from the NewCo glossary and states that origin. We adopted three ideas.

1. **The shared language rule.** Each term has one definition and the glossary wins where everyday meaning is ambiguous. Why: this project has several people and several AI agents writing at once, and ambiguous words are the most common source of drift between the documents, code comments, interface text and the store listing. The evidence is in our own gap analysis, where the Overview states the registered extension count as 39, 50, 45 and 74 in different places.
2. **The add-before-use rule.** If a term is missing, add it to the glossary before using it elsewhere. Why: it makes the glossary a gate, not an afterthought, and it forces a definition at the moment a new idea appears. All new terms in this document (for example BUILD NOW) follow it.
3. **Deliberately avoided terms.** A short list of words that carry the wrong promise, such as "secure", "supports all files", "AI-powered", "lossless" and "free" without a scope. Why: it stops claims growing louder than the evidence. It matches section 7 of the gap analysis, which holds back claims we cannot yet verify, and it protects us from the habits of competitors in section 5.6.

The glossary also stays consistent with this roadmap: "BUILD NOW", "BUILD LATER" and "NOT BUILDING" are added to it in the same commit as this document.
