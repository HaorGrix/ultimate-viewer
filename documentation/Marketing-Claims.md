# Marketing claims

Written 2026-11-10. Every public claim in `README.md` and `Store-Listing.md` is listed here with its evidence and status. Sources for the held-back list: section 7 of [Competitor-Gap-Analysis.md](Competitor-Gap-Analysis.md), [Editor-Compatibility.md](Editor-Compatibility.md) and [Master-Feature-Matrix.md](Master-Feature-Matrix.md).

Status words: **verified** means the evidence file says the behaviour was read in code and, where noted, run. **partly** means true as worded but a stronger version is not proven. **not verified** means no run or proof exists; the text uses softer wording or leaves it out. In this table "verified" is limited to what the evidence file itself says it checked. I checked each claim against `package.json` and the named file, but I did not run the extension while writing this.

## 1. Claims used

| # | Claim (as worded in README or listing) | Evidence file | Status |
|---|---|---|---|
| 1 | 107 registered file patterns for the main editor (plus an optional "any file" editor) | `package.json` (`contributes.customEditors`), counted by script on 2026-11-10; [File-Types-Reference.md](File-Types-Reference.md) | verified (count). Family counts in the README table are my grouping of those 107 and sum to 107 |
| 2 | FileGrix's own code makes no network calls and has no telemetry | [Overview.md](Overview.md), SECURITY.md, [Engineering-Standard.md](Engineering-Standard.md) | partly. Stated as a rule and by Content Security Policy design. No network-capture run over all samples exists (Gap Analysis section 7) |
| 3 | Runs on your computer / offline | same as 2 | partly. Not tested with the network switched off |
| 4 | Tested in real editor: VS Code 1.145.2 and VS Code 1.75.0 on macOS Apple Silicon | [Editor-Compatibility.md](Editor-Compatibility.md) 5.2 (14 tests passed each, 2026-11-08) | verified for those two builds; later tests were added since |
| 5 | Antigravity IDE 2.6.0 "used by hand by the author" | Editor-Compatibility.md 5.2 row 17 | partly. Before the latest security upgrades; not re-run |
| 6 | Cursor, Windsurf, Kiro, VSCodium, Trae, Positron, code-server "expected to work, not tested" | Editor-Compatibility.md 5.1 (status EXPECTED) | verified as an honest status; the base versions of the forks were not checked |
| 7 | vscode.dev and github.dev: partial | Editor-Compatibility.md 5.1 and 5.2 (web build run in `@vscode/test-web`, not on the real sites) | partly |
| 8 | Remote SSH, WSL, Dev Containers, Codespaces: partial; print falls back to a save dialog | Editor-Compatibility.md section 4 | not verified in a real remote window (the file says so) |
| 9 | Needs VS Code 1.75 or newer; notice below 1.85 | `package.json` `engines`, `src/compat.ts` (named in Editor-Compatibility.md) | verified |
| 10 | Viewer chosen from content; failed files show a preview, not an error page | [File-Types-Reference.md](File-Types-Reference.md) 4.14 | partly. Verified on the listed samples only; no random-byte fuzz (Gap Analysis section 7) |
| 11 | Password-protected PDF, Word, Excel, PowerPoint, OpenDocument and zip open read-only; 7-Zip and RAR passwords unsupported | CHANGELOG (password-protected files), Master-Feature-Matrix.md | verified in code; wording avoids "only viewer" |
| 12 | PDF annotations (highlight, underline, strikethrough, text, drawing, images, form fields) saved as an incremental update | CHANGELOG (PDF entries), README formats table | partly. Not opened in Acrobat or Preview (Gap Analysis section 7) |
| 13 | PDF page tools write a new PDF through Save; open file never changed | CHANGELOG (PDF view modes, markup and page tools) | verified in code and tests per the entry |
| 14 | Spreadsheet: find and replace, auto-fit, insert and delete, Save a copy as CSV, TSV, XLSX or JSON with a loss warning | CHANGELOG (spreadsheet tools) | verified per the entry |
| 15 | Excel save rebuilds the file and can lose charts, pivots and macros; asked first | Overview.md section 3, README | verified (this is a limit, stated openly) |
| 16 | Word editing off by default, opt-in | `package.json` `ultimateViewer.editWordDocuments` default false | verified |
| 17 | Markdown export to HTML, PDF and Word | CHANGELOG (Markdown long PDF), Master-Feature-Matrix.md | verified per the entry |
| 18 | Archives: browse, search, extract selected entries with path-safety rules | CHANGELOG (gap package A) | verified per the entry |
| 19 | SQLite, Parquet, Arrow and Avro viewers are read-only; export CSV or JSON where stated | Master-Feature-Matrix.md | verified per the matrix |
| 20 | Notebooks are drawn and never run | Master-Feature-Matrix.md | verified |
| 21 | FileGrix contains no AI model; Ask AI sends a selection to the agent you choose or the clipboard, only after a click | [AI-Agent-Integration.md](AI-Agent-Integration.md), File-Types-Reference.md 4.7 | verified by design |
| 22 | Ask AI routes exist for named agents (for example Claude Code, GitHub Copilot Chat, Kilo Code) | [AI-Agent-Targets.md](AI-Agent-Targets.md) | not verified end to end. Routes were read from each agent's published code, never run in an editor. The README says "built from each agent's published commands" and names no agent as supported |
| 23 | Editor language model tools and a stdio MCP server give agents read-only reading tools, limited to allowed folders, results marked untrusted | [Agent-Tools.md](Agent-Tools.md), CHANGELOG (agent tools) | partly. Unit, MCP end-to-end and a real-editor test exist per the entry; no named external agent has been run against it |
| 24 | Hidden-content check list of what it finds | File-Types-Reference.md 4.8 | verified in code; wording says it "says what it could not check" and does not promise completeness |
| 25 | Review changes: compares against previous, Git or saved version; accept or revert after confirmation; memory only | [Review-Changes.md](Review-Changes.md) | verified per the document |
| 26 | Hostile-file limits (size, time, nesting), Markdown sanitised, archive names as text | CHANGELOG 0.3.0 Security section, SECURITY.md | verified per the entry. Never worded as "safe" |
| 27 | Colours follow the editor theme; contrast guard corrects weak pairs toward WCAG AA | [Themes-Reference.md](Themes-Reference.md) (27 palettes tested) | verified for the tested themes. No WCAG conformance claim is made |
| 28 | Print makes a PDF and opens it in your PDF app | CHANGELOG (print), README | verified per the entry |
| 29 | Links to a place (`report.pdf#page=12` and others) | CHANGELOG (links to a place) | verified per the entry |
| 30 | Choose File Types writes `workbench.editorAssociations` only after a confirmation | CHANGELOG (gap package c) | verified per the entry |
| 31 | "Formerly Ultimate Viewer"; id, settings and commands unchanged | `brand.config.json` (`extensionId` ultimate-viewer), `package.json` | verified |
| 32 | MIT licence, copyright HaorGrix | `brand.config.json`, `LICENSE` | verified |
| 33 | Publishers: `haorgrix` on the VS Code Marketplace, `musfiqurtuhin` on Open VSX | `brand.config.json`; [Open-VSX-Namespace-Claim.md](Open-VSX-Namespace-Claim.md) | verified as the plan. Not published yet; namespace ownership claim not filed |
| 34 | Screenshots in the README (`images/*.png`) | `images/` folder | not verified. They are the three older files; I did not check whether they show the old name. Replace them with the captures in Store-Listing.md |

## 2. Claims that must NOT be made

Until the stated condition is met, none of these may appear in the README, a store listing, a post or a reply.

| Claim | Why not |
|---|---|
| "The only secure viewer", "the only one with a strict CSP", "the only viewer that opens password-protected files" | Five competitors use a strict nonce policy; the password claim holds only against 27 inventories. Say what we do, without "only". |
| "The only", "the first", "the best", "the fastest", "the lightest" in any form | No comparison was run. Size is 5.6 MB per Gap Analysis; state a size, never a comparison. |
| "Works in 30 editors" or any editor count | 30 is the number of environments listed; 3 are verified, 12 expected, 7 partial, 5 unknown, 3 not supported. List the tested ones. |
| "Works in Cursor, Windsurf, Kiro, VSCodium, code-server, Codespaces, Theia" (stated as fact) | Expected, not tested. |
| "No issues", "bug-free", "zero known issues", "production ready for everyone" | The Overview and the audits list open items. |
| "Safe to open any file", "malware-proof", "cannot be exploited" | pdf.js and other libraries have had real flaws. No fuzz corpus result exists. Say "tested against N samples" only after that run. |
| "Convert vice versa", "convert between any formats", "two-way conversion" | Conversion is one way and limited: Markdown to HTML, PDF and Word; spreadsheet Save a copy as CSV, TSV, XLSX, JSON; SQLite and columnar data to CSV or JSON; draw.io page to SVG. No Word to Markdown, PDF to Word or similar. |
| "Lossless editing", "100 percent round trip" | Excel save is lossy and asks first. |
| "Compatible with Word, Excel, Acrobat" (edited files) | Saved files were not opened in Acrobat, Preview, Word or LibreOffice and compared. |
| "Supports Claude Code / Copilot / Cursor / Codex / any agent" before a real run | AI-Agent-Targets.md: nothing was executed in an editor. Say "sends to the agent you choose or the clipboard" and name an agent as supported only after a recorded real run with that agent. |
| "AI-powered", "built-in AI", "our AI", "AI assistant" (as if the extension holds a model) | It contains no model. It hands a selection to your agent and gives agents reading tools. |
| "Works offline" as a tested fact, "makes no network requests" as a proven fact | Not tested with a network capture or with the network off. Use "makes no network calls by design" and keep the test on the list. |
| "WCAG 2.2 AA compliant", "fully accessible" | No human screen-reader or keyboard pass exists. |
| "Supports Bengali", "full Bengali interface" | Bengali text is machine-written and not reviewed by a native reader. (Not mentioned in the README on purpose.) |
| "Handles million-row files", "opens a 1,000,000-row CSV in two seconds" | Measured once on a loaded machine; no unloaded repeat. |
| "Opens any file and never shows an error" | Verified only on listed samples. |
| "Free forever", "no ads ever" | Licence is MIT today, but no such promise has been decided or published. |
| "7z and RAR with passwords" | Not supported. |
| "Supports every Office feature", "full Word editor", "full PDF editor" | Word editing is basic and opt-in; PDF editing is annotations, forms and page tools. |
| Statements about competitors ("X sends your documents to servers") | Quote only dated facts from Competitor-Gap-Analysis.md section 5, never in a listing. |
| Install-count or rating comparisons across stores | Different audiences. |
| Counts of users, downloads or tests in marketing copy | They change; the README may say 2,424 users only as history if Open VSX shows it on the day. Unverified. |

## 3. Unverified items to close before the listing goes live

- Unverified: the three README screenshots show the FileGrix name (not checked).
- Unverified: Marketplace publisher `haorgrix` is owned by the account that will publish (Open-VSX-Namespace-Claim.md says the public lookup was inconclusive).
- Unverified: network capture over all samples with remote image tags in Markdown.
- Unverified: at least one real run per Ask AI target before any agent is named as supported.
