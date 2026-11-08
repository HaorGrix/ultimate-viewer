# Ultimate Viewer: market research

Written 2026-11-08 for the owner. Numbers come from the VS Code Marketplace and Open VSX public APIs and the GitHub API on that date. Anything not checked is marked "not verified". Install counts change daily: re-check before using one in marketing.

## 1. Why it exists
Editors built on VS Code show PDF, Word, spreadsheets, slides, archives and databases as unreadable bytes, so people switch to other apps. The usual remedy is several single-purpose extensions with different quality, looks and security. Files from clients and email can be hostile, and locked or damaged files often show a blank page. Ultimate Viewer is one offline, themed, safe viewer for about 50 file types, with password prompts, read-only handling of unlocked files, clear messages for damaged files, print and PDF export, English and Bengali. It makes no network requests and has no telemetry.

For HaorGrix it also serves the team and its agents, who read client deliverables and data in the same window where they work.

## 2. Competitors

### Multi-format viewers
| Extension | Marketplace installs | Open VSX downloads | Last update | Licence |
|---|---|---|---|---|
| cweijan.vscode-office (Office, PDF, images, PSD, archives) | 1.63M, rating 4.3 (102) | 2.38M | 2026-10-26 | MIT |
| battlecook.omni-viewer | 4,399 | 191,142 | 2026-11-01 | MIT |
| Syncfusion Document Viewer | 71,053, rating 4.3 (18) | not on Open VSX | 2026-07-13 | proprietary, terms not verified |
| Muhammad-Ahmad.xlsx-viewer | 148,993 | 513,918 | 2026-11-07 | MIT (Open VSX) |
| ShahilKumar.docxreader | 426,687 | not on Open VSX | 2026-08-16 | not verified |
| MaxPowerEngine.officeviewer | 251 | not on Open VSX | 2026-08-13 | MIT (listing) |
| Aafff623.vscode-office-viewer-plus | 81 | not on Open VSX | 2026-09-21 | MIT |
| albert-yu.ooxml-viewer-vscode | 21 | not on Open VSX | 2026-09-14 | MIT |

### Single-format leaders
- PDF: tomoki1207.pdf 14.4M installs (last Marketplace update 2025-01-11, Open VSX 2022-12-23, no clear licence); mathematic.vscode-pdf 2.9M (updated 2026-11-07, Apache-2.0 on Open VSX).
- CSV: Rainbow CSV 25.0M; Edit CSV 2.5M. Excel: GrapeCity Excel Viewer 6.8M, rating 3.35.
- Hex: Microsoft Hex Editor 7.5M, rating 3.5. SQLite: qwtel.sqlite-viewer 3.75M, rating 3.9 (2.6 on Open VSX).
- Parquet: dvirtz.parquet-viewer 448K, rating 3.5. Data Wrangler (Microsoft) 2.4M, not on Open VSX.
- Archives: only tiny extensions (about 1,000 and 600 installs). No dominant archive viewer.

## 3. Price
Every extension found is free to install, but at least two have paid tiers inside the extension, which the Marketplace price field does not show. **cweijan.vscode-office has a "Pro" licence ($28 lifetime, bought on office-viewer.app and activated with a key)**, and qwtel.sqlite-viewer has free and PRO features (both found by reading their code, see [Competitor-Features.md](Competitor-Features.md)). Takeshi-Fuchi.zip-viewer-fuchi has an advertising slot in its webview. An earlier version of this note said all competitors were free; that was wrong for the incumbent. Syncfusion's extension is free; the company sells commercial component libraries and a free community licence for small users (not confirmed on the extension's own page). Paid viewers exist only outside VS Code (Windows and Mac tools such as Seer Pro and Zipeg, prices not verified).

Neither VS Code Marketplace nor Open VSX sells extensions for you, so the paid tiers above run through the authors' own sites and licence keys. Microsoft added paid extensions in 2016 for Visual Studio, not VS Code. Authors who charge publish free and sell licence keys on their own site. Open VSX's paid "Managed Registry" (launched April 2026, customers AWS, Google and Cursor) is for registry operators, not for authors.

## 4. How the main competitors are maintained (GitHub, 2026-11-08)
| Project | Maintainers | Activity | Automated checks |
|---|---|---|---|
| cweijan/vscode-office | one person (1,319 commits), 18 contributors | latest 4.2.2 on 2026-10-15; 63 open issues, median age about 674 days, 43 without a comment; fixed issues close in a median of 10 days | one build-only workflow, old actions, no releases or tags, no security policy or templates |
| battlecook/vscode-omni-viewer | one person plus one occasional | active, 1 open issue | release workflows |
| microsoft/vscode-hexeditor | team, 37 contributors | active | pull-request checks |
| dvirtz/vscode-parquet-viewer | one person plus bots | active | tests, automatic releases, dependency updates |
| tomoki1207/vscode-pdfviewer | one person | last change 2024-03-23, 106 open issues | none |
| qwtel/sqlite-viewer-vscode | one person | last change 2026-09-24 | none |

cweijan's package includes Microsoft's telemetry library and declares events (view opened, file type, language) sent to an Azure endpoint. Whether it is on by default was not verified. It has about ten interface languages and no Bengali.

## 5. Why people publish these (inference, not statements)
Scratching their own itch; reputation and career; promoting a paid product (Syncfusion; GrapeCity/MESCIUS from general knowledge, not verified); learning how people use the product (telemetry); platform reasons (Microsoft); occasional donations (not verified); and bad actors, as the January 2026 Koi Security report on hijacked extension names shows.

## 6. Where Ultimate Viewer stands
Strengths: breadth (about 50 types including 7z, RAR, Parquet, Arrow, Avro, fonts, notebooks and hex), password prompts and read-only handling, hostile-file limits, no network or telemetry, tested on 26 themes and real editors, print and PDF export, Bengali. No competitor listing mentioned password prompts, read-only decrypted files, hostile-file limits or Bengali, but that is an absence in listing text. Check cweijan's and Omni Viewer's READMEs and source before saying "only".

Weaknesses: new listing with no reviews; less depth than single-format leaders (Excel editing, SQLite, Parquet); not yet tested in Cursor, Windsurf and Kiro; Bengali unreviewed.

Opportunities: Open VSX (the registry Antigravity, Cursor, Windsurf and Kiro use) where most office viewers are absent and cweijan has more downloads than on the Marketplace; stale incumbents (the popular PDF viewer, no update for two years); low-rated leaders (3.35 to 3.9); weak process at the biggest competitor (no releases, slow issues, telemetry).

Threats: a free MIT incumbent with 1.6M installs; free copying of any MIT code; extension-name squatting on Open VSX.

## 7. Positioning
One safe, themed, offline viewer for the files your editor cannot open. Sell trust and breadth, not price. Say "no telemetry, no network" only with the test that proves it. Do not claim to be the best Excel editor.

## 8. Not verified
cweijan, Omni Viewer and Syncfusion detailed format lists and password behaviour; their licences where marked; whether cweijan's telemetry is on by default; any non-VS-Code prices; donation and sponsor links.
