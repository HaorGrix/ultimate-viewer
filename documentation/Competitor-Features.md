# Competitor feature inventory: index

Written 2026-11-08 for the owner. This is the master list of what 27 competing VS Code extensions do, taken from their own packages, source code and README files. The full per-extension inventories are in the folder [competitors/](competitors/) (27 files, about 6,900 lines). The comparison with Ultimate Viewer and the recommendations are in [Competitor-Gap-Analysis.md](Competitor-Gap-Analysis.md).

## How it was made
- Each package was downloaded without installing it (Open VSX or the Marketplace gallery), unzipped into its own folder, and read with plain text tools. For open-source ones the GitHub repository was also cloned. **No competitor code was run.**
- Each inventory has nine sections: identity, everything declared in `package.json` (commands, settings, keybindings, menus, file types), every file type, every user-visible feature, editing and saving, security and privacy, libraries, known limits and open issues, and anything unusual.
- Every fact is tagged "documented" (README or docs), "found in code" (read in the source or bundle), or "inferred" (a reasoned guess). Treat "inferred" as unconfirmed.
- Issue lists came from GitHub public pages and read-only API calls. Where the unauthenticated GitHub API was rate-limited, two agents used the existing `gh` login for read-only requests on public repositories.
- Data was collected on 2026-11-08. Versions and counts will change.

## What cannot be known from reading
Speed, rendering quality, crashes, memory use and how well each feature works were not measured. A hands-on comparison on our sample files would be needed for that. Closed-source extensions (Syncfusion, Data Wrangler, the Pro parts of cweijan) are only partly visible through minified code.

## The 27 extensions
| Extension | Group | Inventory | Lines | Commands | Settings | File types | UI features |
|---|---|---|---|---|---|---|---|
| cweijan.vscode-office | Office viewer, editor and more | [file](competitors/cweijan.vscode-office.md) | 676 | 10 (+3 in code) | 22 | 51 extensions, 7 editors | 154 |
| battlecook.omni-viewer | Multi-format viewer | [file](competitors/battlecook.omni-viewer.md) | 556 | 57 | 0 | 55 editors, 133 patterns | 92 |
| Muhammad-Ahmad.xlsx-viewer | Spreadsheet and Markdown editor | [file](competitors/Muhammad-Ahmad.xlsx-viewer.md) | 419 | 4 | 36 | xlsx, csv, tsv, md | 78 |
| MaxPowerEngine.officeviewer | Office viewer | [file](competitors/MaxPowerEngine.officeviewer.md) | 245 | 0 | 2 | docx, xlsx, pptx | 32 |
| SyncfusionInc.Document-Viewer-VSCode-Extensions | Office, PDF, text | [file](competitors/SyncfusionInc.Document-Viewer-VSCode-Extensions.md) | 171 | 1 (+3 in code) | 8 | 13 | 21 |
| ShahilKumar.docxreader | Word and ODT, Git diff | [file](competitors/ShahilKumar.docxreader.md) | 136 | 7 | 4 | 2 | 15 |
| Aafff623.vscode-office-viewer-plus | Office viewer | [file](competitors/Aafff623.vscode-office-viewer-plus.md) | 167 | 0 | 0 | 15 | 28 |
| albert-yu.ooxml-viewer-vscode | Office viewer | [file](competitors/albert-yu.ooxml-viewer-vscode.md) | 121 | 0 | 0 | 16 | 15 |
| PrasertKana.xlsx-docx-sidekick | Excel and Word | [file](competitors/PrasertKana.xlsx-docx-sidekick.md) | 203 | 21 | 5 | 9 | 38 |
| yuenm18.ooxml-viewer | OOXML structure viewer | [file](competitors/yuenm18.ooxml-viewer.md) | 157 | 5 (+1 in code) | 4 | 17 | 18 |
| LoNebula9.powerpoint-viewer | PowerPoint | [file](competitors/LoNebula9.powerpoint-viewer.md) | 120 | 1 | 2 | pptx | 12 |
| tomoki1207.pdf | PDF | [file](competitors/tomoki1207.pdf.md) | 260 | 0 | 5 | pdf | 73 (21 shortcuts) |
| mathematic.vscode-pdf | PDF | [file](competitors/mathematic.vscode-pdf.md) | 288 | 0 | 2 | pdf | 90 (15 shortcuts) |
| analytic-signal.preview-pdf | PDF | [file](competitors/analytic-signal.preview-pdf.md) | 208 | 0 | 0 | pdf | 55 (13 shortcuts) |
| ms-vscode.hexeditor | Hex | [file](competitors/ms-vscode.hexeditor.md) | 334 | 8 | 7 | any file | 99 |
| slevesque.vscode-hexdump | Hex | [file](competitors/slevesque.vscode-hexdump.md) | 253 | 19 (+1 in code) | 12 | any file | 48 |
| mechatroner.rainbow-csv | CSV | [file](competitors/mechatroner.rainbow-csv.md) | 411 | 24 | 21 | 6 languages | about 45 |
| janisdd.vscode-edit-csv | CSV editor | [file](competitors/janisdd.vscode-edit-csv.md) | 246 | 4 (+1 hidden) | 61 | csv, tsv, tab | about 55 |
| GrapeCity.gc-excelviewer | Excel and CSV | [file](competitors/GrapeCity.gc-excelviewer.md) | 213 | 4 | 12 | csv, tsv, tab, xlsx, xlsm | about 30 |
| dvirtz.parquet-viewer | Parquet | [file](competitors/dvirtz.parquet-viewer.md) | 136 | 0 | 9 | parquet | 9 |
| lucien-martijn.parquet-visualizer | Parquet, Avro, CSV | [file](competitors/lucien-martijn.parquet-visualizer.md) | 179 | 0 | 9 | parquet, parq, pq, csv, avro | about 35 |
| qwtel.sqlite-viewer | SQLite (free and PRO) | [file](competitors/qwtel.sqlite-viewer.md) | 179 | 5 | 7 | 6 selectors and gpkg | about 60 |
| ms-toolsai.datawrangler | Data cleaning | [file](competitors/ms-toolsai.datawrangler.md) | 517 | 20 | 16 | csv, tsv, parquet, xls, xlsx, jsonl | about 70 (35 operations) |
| RandomFractalsInc.vscode-data-preview | Data files | [file](competitors/RandomFractalsInc.vscode-data-preview.md) | 239 | 3 | 6 | about 30 extensions | about 35 |
| kleinicke.tiff-visualizer | Scientific images | [file](competitors/kleinicke.tiff-visualizer.md) | 233 | 35 (+2) | 16 | about 60 extensions | about 75 |
| bircni.compress-preview | Archives | [file](competitors/bircni.compress-preview.md) | 126 | 0 | 5 | 42 patterns | about 22 |
| Takeshi-Fuchi.zip-viewer-fuchi | Archives | [file](competitors/Takeshi-Fuchi.zip-viewer-fuchi.md) | 131 | 0 | 1 | 17 patterns | about 20 |

UI-feature counts are each agent's own tally of bullets and table rows, so compare them roughly, not exactly.

## Facts that matter most (each is detailed in the file named)
**Money and licences**
- cweijan.vscode-office has a paid "Pro" licence: $28 lifetime, bought on `office-viewer.app` and activated with a key. The Marketplace price field still says Free. So there is at least one paid add-on in this space, on top of a free MIT core. (cweijan.vscode-office.md, sections 1 and 6)
- qwtel.sqlite-viewer has free and PRO features. (qwtel.sqlite-viewer.md)
- Takeshi-Fuchi.zip-viewer-fuchi says MIT in `package.json` and "proprietary" in its README, and its webview has an advertising slot. (Takeshi-Fuchi.zip-viewer-fuchi.md)
- Syncfusion's extension is proprietary freeware.

**Privacy and network**
- cweijan sends more telemetry than its README and `telemetry.json` declare, checks its licence by calling `api.office-viewer.app` with the key in the web address, and sends PlantUML diagrams over plain HTTP. (cweijan.vscode-office.md, section 6)
- Omni Viewer has a live "share" feature (encrypted five-minute links) although its README calls it planned. (battlecook.omni-viewer.md)
- Muhammad-Ahmad.xlsx-viewer posts system details from a feedback form to a Google Form and loads a stylesheet from a CDN. (Muhammad-Ahmad.xlsx-viewer.md)
- Microsoft's Hex Editor is the only one besides cweijan that is confirmed to send telemetry (one `fileOpen` event with the file size). (ms-vscode.hexeditor.md)

**Security of the viewers**
- The older PDF viewers bundle old PDF engines: analytic-signal.preview-pdf has pdf.js 2.5.207 and no content security policy, which exposes it to CVE-2024-4367 (a crafted PDF running JavaScript); tomoki1207.pdf ships pdf.js 2.10.377 although its changelog says 3.1.81. mathematic.vscode-pdf uses pdf.js 6.5.438 with a strict policy. (the three PDF files)
- Many have no content security policy: Omni Viewer (27 of 40 pages), cweijan's Markdown views, Syncfusion, LoNebula9, analytic-signal. officeviewer (Fast Office Viewer) is the strictest but has no toolbar, search or zoom. (the files named)
- Syncfusion's package is 279 MB, bundles a .NET program for three operating systems and starts it through a shell string for Word, Excel and CSV files, although its FAQ says there is no server-side processing. (SyncfusionInc.Document-Viewer-VSCode-Extensions.md)
- cweijan deletes the whole VS Code `WebStorage` folder on the first run after a migration. (cweijan.vscode-office.md, section 9)

**Data quality of competitor claims**
- Several README files disagree with the shipped code (Omni Viewer's share feature, tomoki1207's pdf.js version, yuenm18's limit default, dvirtz's default backend, Aafff623's "English UI"). The inventories record both.

## Known gaps in this inventory
- No hands-on testing of any competitor.
- Open VSX has none of the seven smaller office viewers.
- Dependency licences are mostly inferred because packages rarely ship licence files.
- Details each file lists under its own "could not determine" heading (for example, Data Wrangler telemetry event names, the zip viewer's zip-slip protection, the full cweijan Pro gating).
