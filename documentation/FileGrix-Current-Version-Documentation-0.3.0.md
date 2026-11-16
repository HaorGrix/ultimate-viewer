# FileGrix: Ultimate Document Viewer, Editor & Converter for PDF, Word, Excel, CSV, Markdown & 70+ File Types: Current Version Documentation (0.3.0)

**Product name:** FileGrix (formerly Ultimate Viewer)
**Version described:** 0.3.0
**Product category:** Document viewer, editor and converter that runs as an extension inside VS Code and editors built on it
**Distribution packages:** One package for the Visual Studio Marketplace and one for the Open VSX Registry (section 2)
**Primary audience:** Software developers and AI-assisted developers
**Basis of this document:** The repository `Tooling/ultimate-viewer`, read on 2026-11-10 (`package.json`, `brand.config.json`, `README.md`, the files in `documentation/` and `documentation/file-types/`, and the built packages in `release-out/`). Every number below was counted from those files. Anything that could not be confirmed is marked "not verified".

**How to read this document.** It describes version 0.3.0 as it is today, in 21 sections: what the product is, how to install it, where it runs, which file types it opens and what each viewer offers (sections 1 to 5); what you can do with files (editing, export and conversion, passwords, search, data tools, archives, AI and agent features: sections 6 to 12); and the facts that make it dependable (themes and accessibility, security and privacy, limits, settings and commands, architecture, testing, known limits, the release summary, support and licence: sections 13 to 21). Where a feature has a limit, the limit is stated as a fact of this version. Statements were checked against the repository; items that could not be checked are listed in the separate verification notes.

**Terms used in this document.**

- **Extension.** A program that adds features to an editor such as VS Code.
- **Custom editor.** A tab that an extension draws itself instead of showing a file as plain text. Every FileGrix viewer is a custom editor.
- **Webview.** A small web page that runs inside an editor tab. The viewers are webviews. A webview cannot reach the network in FileGrix because the page policy allows only the extension's own files plus `data:` and `blob:` addresses.
- **Host.** The part of the extension that runs in the editor itself and does what a webview cannot: read and write files, show dialogs, use the clipboard, open links.
- **VSIX.** The file format of an editor extension package. Every VS Code based editor can install one from disk.
- **Registry.** An online store that an editor installs extensions from. This document names two: the Visual Studio Marketplace (VS Code) and the Open VSX Registry (most other VS Code based editors).
- **Load limit.** The setting `ultimateViewer.maxFileSizeMB` (default 100, range 1 to 1024). A file that is sent to the viewer as bytes and is larger than this is not loaded. Files that are streamed (read from disk by address, not copied through the host) are not subject to it.
- **Hostile file.** FileGrix treats every file it opens as if it were built to harm the viewer. Each viewer therefore has size, time and nesting limits, no file ever runs code, and a failure ends in a message, not a crash.
- **Byte-preserving save.** A save that leaves every part of the original file you did not change identical, byte for byte.
- **Lossy save.** A save that rebuilds the file from what the viewer holds, so some features of the original can be lost.
- **MCP (Model Context Protocol).** A standard way for an AI agent to call tools provided by another program. FileGrix includes an MCP server that lets an agent read documents.

---

## Contents

1. Product Overview
2. Installation and Requirements
3. Supported Editors and Environments
4. Supported File Types
5. The Viewers
6. Editing
7. Export, Conversion and Print
8. Passwords and Protected Files
9. Search, Navigation and Links
10. Data and Database Tools
11. Archives
12. AI and Agent Features
13. Themes, Accessibility and Languages
14. Security, Privacy and Reliability
15. Performance and Limits
16. Settings, Commands and Shortcuts
17. Architecture
18. Testing and Quality Evidence
19. Known Limits of This Version
20. Version 0.3.0 Release Summary
21. Support, Licence and Credits

---
# 1. Product Overview

## 1.1 What FileGrix is

FileGrix opens documents, data files and media files in an editor tab. It registers 107 file patterns (extensions) with VS Code and editors built on it, and a second editor that can open any other file. When you double-click a registered file in the Explorer it opens in a FileGrix tab instead of as unreadable text or not at all.

The viewer is chosen from the content of the file (its first bytes, and for text its first 64 KB), not only its name. A PNG saved as `photo.jpg` opens as a PNG. When a file cannot be shown, FileGrix shows a preview page with the reason, a text or hex preview, and buttons to open the file as text, as bytes, in another application or in its folder. It does not end on an error page.

From a viewer you can search a document, edit some file types, export or convert some of them, print them, hand a selection to the AI agent you already use, review what an agent changed in an open file, and check a file for hidden content. FileGrix runs on your computer.

FileGrix was called Ultimate Viewer before this version. The extension id inside the editor is still `ultimate-viewer`, and its settings and commands still start with `ultimateViewer.`, so existing settings keep working.

## 1.2 Who it is for

FileGrix is for software developers and AI-assisted developers: people who keep PDF, Word, Excel, CSV, Markdown, archives, databases and data files next to their code, and who work with an AI coding agent that cannot read those formats as plain text. FileGrix gives the developer a viewer for each of them inside the editor, and gives the agent read-only tools to read them as text.

Limits: FileGrix is a VS Code extension. It does not run in editors that use a different extension system (section 3).

## 1.3 Core capabilities in version 0.3.0

| Capability | What it does in 0.3.0 | Limits |
|---|---|---|
| Open | 107 registered file patterns open in a FileGrix tab. A second editor ("any file") is offered under **Open With...** for every other file. The viewer is chosen from the content. A hex view shows the bytes of any file. | Files above the load limit (default 100 MB) are not loaded unless they are streamed. Audio, video, and PDF and image files above 32 MB are streamed. |
| Search | Text search in PDF, Word, spreadsheets, draw.io diagrams and the hex view. Filters in SQLite, columnar data and archives. | Search is not offered in the rendered Markdown view, notebooks, fonts, presentations and the text document viewers. PDF search stops at 5,000 matches. A scanned PDF with no text layer finds nothing, because FileGrix does no character recognition. |
| Edit | PDF annotations and form fields, Excel (`.xlsx`) workbooks, CSV and TSV, Markdown, and Word documents when the setting `ultimateViewer.editWordDocuments` is turned on. | All other file types are read-only. Saving an Excel file rebuilds the workbook, so charts, pivot tables, macros and some conditional formats can be lost; FileGrix asks before it overwrites. Word editing is basic and off by default. |
| Export and convert | Markdown to HTML, PDF and Word. A spreadsheet saved as a copy in CSV, TSV, XLSX or JSON. SQLite tables and query results to CSV. Columnar and JSON Lines rows to CSV or JSON. A draw.io page to SVG. PDF page tools write a new PDF. Archive entries extracted to disk. | Conversion is one way and only as listed. Every export is written through the editor's Save dialog. |
| Print | A Print button, `Ctrl+P` / `Cmd+P` and the **Print** command. FileGrix draws a print-ready PDF and opens it in your PDF application, where the system print dialog exists. | The editor does not let a webview open the system print dialog, so printing goes through a PDF copy. Remote windows and the browser editor show a Save dialog instead. A print stops after 250 pages. PowerPoint, archives, databases, columnar data, fonts, diagrams, notebooks, audio and video cannot be printed. |
| Passwords | Password-protected PDF, Word, Excel, PowerPoint, OpenDocument and zip files ask for the password. Office, OpenDocument and zip files then open read-only so that saving cannot remove the protection. | 7-Zip and RAR passwords, legacy `.xls` passwords, SQLCipher databases and encrypted Parquet files are not supported. |
| Ask AI bridge | Select text in a viewer and a bar offers Explain, Improve, Summarize, Translate and Ask. FileGrix builds a prompt that carries the file and the place in it and hands it to the agent target you choose, or puts it on the clipboard. | FileGrix contains no AI model. Nothing is sent until you click. The routes to named agents were written from each agent's published commands and have not been run end to end in a real editor; the clipboard route works with any agent. |
| Review of changes | A **Changes** button compares an open file with its previous version, the Git version or the last saved version, and lets you accept the change or revert after a confirmation. | Earlier versions are kept in memory only, up to 50 MB by default (`ultimateViewer.review.maxBaselineMB`). |
| Reading tools and MCP server for agents | Three editor language model tools (`describe`, `read`, `read part`) and a stdio MCP server (`dist/mcp/server.js`) let an agent read PDF, Office, archive, database, data and other files as text and structure, in pieces. | Read-only. Limited to the folders you allow; other paths need your confirmation. Every result is marked as untrusted data. Desktop editors only. |
| Hidden-content check | A **Hidden** button lists what a reader cannot see but an AI agent would read: hidden or white text, comments, tracked changes, speaker notes, hidden sheets and slides, invisible characters, and wording aimed at AI agents. It says what it could not check and can save a Markdown report. | The check is a list of what was looked for, not proof that a file is safe. It does not cover every file type (section 5.0). |
| Links to a place | `report.pdf#page=12`, `sales.xlsx#Sheet1!B7` and similar links open a file at an exact place. **Open File at a Place...** and **Copy Link to This Place** are commands. | Pictures, fonts, audio, video, columnar data and diagrams have no places. |
| Live refresh | When an open file changes on disk, for example because an agent rewrote it, the viewer reloads and keeps your place. | A password-opened file asks for its password again after a reload. |
| Languages and themes | The interface is in English. Colours follow the editor theme, and a contrast guard corrects colour pairs that are too weak. | Any language other than Bengali shows English. A human review with a screen reader has not been done. |

## 1.4 What FileGrix does not contain

- **No AI model.** FileGrix does not generate, summarise or translate text itself. It hands your selection to an agent you already use. The agent you choose may use the network; FileGrix itself does not.
- **No network calls from its own code.** The webview policy lets a page load only the extension's own files, `data:` and `blob:` addresses. The host opens `https`, `http` and `mailto` links only when you click them. Limits: this is how the pages are built; a network capture over all sample files has not been run.
- **No telemetry.** FileGrix sends no usage data.
- **No native programs.** The package contains no `.node`, `.exe`, `.dll`, `.dylib` or `.so` file (counted in both 0.3.0 packages). It contains 5 WebAssembly files, which run inside the editor's JavaScript engine.
- **No runtime npm dependencies.** `package.json` has no `dependencies` field; the browser libraries are bundled and pinned by SHA-256 in `src/webview/libs/MANIFEST.json`.
- **No code from files.** No macro, script, notebook cell or PDF script is run.

## 1.5 Identifiers and package facts

| Item | Value |
|---|---|
| Product name | FileGrix |
| Former name | Ultimate Viewer |
| Store display name | FileGrix: PDF, Word, Excel Viewer, Editor & Converter |
| Extension id (`name` in `package.json`) | `ultimate-viewer` |
| Marketplace identifier | `haorgrix.ultimate-viewer` (publisher `haorgrix`) |
| Open VSX identifier | `musfiqurtuhin.ultimate-viewer` (publisher `musfiqurtuhin`) |
| Version | 0.3.0. Both packages carry the pre-release flag. |
| Licence | MIT |
| Copyright | 2026 HaorGrix |
| Author, homepage | HaorGrix, https://haorgrix.com/ |
| Repository | https://github.com/MusfiqurTuhin/ultimate-viewer |
| Issue tracker | https://github.com/MusfiqurTuhin/ultimate-viewer/issues |
| Minimum editor | VS Code 1.75.0 (`engines.vscode` is `^1.75.0`). Editors older than 1.85.0 show a one-time notice that newer is better. |
| Categories | Visualization, Other |
| Keywords | 30 (for example pdf viewer, docx viewer, csv editor, markdown to pdf, epub reader, sqlite viewer, parquet viewer, jupyter, mcp, ai agent, bengali, accessible) |
| Entry points | `dist/extension.js` (desktop) and `dist/web/extension.js` (browser editors) |
| Activation | After the editor finishes starting (`onStartupFinished`) and when an open link arrives (`onUri`) |
| Workspace support | Untrusted (Restricted Mode) workspaces: supported. Virtual workspaces: supported. |
| Interface languages | English |
| What the package contributes | 2 custom editors, 13 commands, 4 keyboard shortcuts, 29 settings, 3 language model tools, 1 MCP server definition provider, 1 walkthrough of 3 steps |
| Package files | Marketplace package `ultimate-viewer-0.3.0-marketplace.vsix` (8,918,840 bytes, 423 entries). Open VSX package `ultimate-viewer-0.3.0-openvsx.vsix` (8,918,832 bytes, 423 entries). Also `SHA256SUMS` and a software bill of materials `ultimate-viewer-0.3.0-sbom.cdx.json`. The files are in `release-out/`. |
| Package contents | JavaScript, CSS, JSON, fonts and PDF character maps, and 5 WebAssembly files. No native code. The same package runs on Windows, macOS and Linux on x64 and Arm64. |
| Build tooling | pnpm 9.15.9, esbuild, TypeScript |
| Bundled libraries (browser side) | pdf.js, ExcelJS (hardened build), SheetJS, docx-preview, pdf-lib, marked, DOMPurify, highlight.js, KaTeX, Mermaid, Graphviz (WebAssembly), JSZip, libarchive (WebAssembly), fzstd, sql.js (SQLite as WebAssembly), hyparquet, apache-arrow, utif2, ag-psd, opentype.js, fflate. The full list with versions is `THIRD-PARTY-NOTICES.md`. |

The two packages differ only in the publisher id and the build flags; the Marketplace package is for Microsoft VS Code and the Open VSX package is for editors that install from Open VSX.

Limits: the repository documents written before this document (Overview, Store Listing, Release Notes draft) record version 0.3.0 as not published to either registry when they were written. Whether a registry lists 0.3.0 at the time you read this was not verified.

## 1.6 Commands and keyboard shortcuts

All commands appear in the Command Palette under the category "FileGrix".

| Command | Title | Where else it appears |
|---|---|---|
| `ultimateViewer.openWith` | Open With FileGrix | Explorer right-click menu |
| `ultimateViewer.openAsText` | Open as Text | Command Palette; a button on the preview page |
| `ultimateViewer.openAsHex` | Open as Hex | Explorer right-click menu |
| `ultimateViewer.print` | Print | `Ctrl+P` / `Cmd+P` while a viewer is the active editor |
| `ultimateViewer.refresh` | Refresh | Button in the editor title bar; `Ctrl+Alt+R` / `Cmd+Alt+R` |
| `ultimateViewer.askAi` | Ask AI About Selection | `Alt+Shift+A` |
| `ultimateViewer.showAiTargets` | Show AI Targets | Lists the agents found in this editor and why each is or is not available |
| `ultimateViewer.showLog` | Show Log | Opens the output channel |
| `ultimateViewer.chooseFileTypes` | Choose File Types | Walkthrough step; first-run message |
| `ultimateViewer.copyMcpConfig` | Copy MCP Server Configuration | |
| `ultimateViewer.showAgentToolsStatus` | Show Agent Tools Status | Writes the state of the agent tools to the log |
| `ultimateViewer.openAt` | Open File at a Place... | Asks for a path, then a place such as `page=12`, `Sheet1!B7`, `L40`, `slide=3`, `heading=Roadmap`, `offset=0x1F40` |
| `ultimateViewer.copyLink` | Copy Link to This Place | `Ctrl+Alt+L` / `Cmd+Alt+L` |

The four shortcuts apply only when one of the FileGrix viewers is the active editor.

Limits: on Windows, some keyboard layouts treat `Ctrl+Alt` as AltGr, so `Ctrl+Alt+R` and `Ctrl+Alt+L` can type a character instead; use the command.

## 1.7 Settings

The package contributes 29 settings.

| Setting | Default | What it does |
|---|---|---|
| `ultimateViewer.maxFileSizeMB` | 100 (1 to 1024) | The load limit |
| `ultimateViewer.allowEditing` | true | Allow editing and saving spreadsheets, Markdown and PDF annotations. Off gives a read-only viewer. |
| `ultimateViewer.confirmLossySave` | true | Ask before overwriting an Excel file |
| `ultimateViewer.editWordDocuments` | false | Allow editing Word documents |
| `ultimateViewer.openFromChatsAndAgents` | true | Open files in the viewer even when a chat panel or agent opens them as plain text. Your own editor associations are always respected. |
| `ultimateViewer.pageAppearance` | original | `original` keeps white PDF and Word pages; `match-theme` recolours them in a dark theme |
| `ultimateViewer.pdf.defaultZoom` | actual | Starting PDF zoom: `actual`, `fitWidth`, `fitPage`, `75`, `125`, `150`, `200` |
| `ultimateViewer.pdf.defaultSidebar` | none | `none`, `thumbnails`, `outline` |
| `ultimateViewer.pdf.scrollMode` | vertical | `vertical`, `horizontal`, `wrapped`, `page` |
| `ultimateViewer.pdf.spreadMode` | none | `none`, `odd`, `even` |
| `ultimateViewer.contentFont` | notoSerif | `notoSerif` uses the bundled Noto Serif Bengali; `editor` uses the editor's fonts |
| `ultimateViewer.autoRefresh` | unlessEdited | What an open viewer does when its file changes on disk: `always`, `unlessEdited`, `off` |
| `ultimateViewer.extract.maxCharacters` | 400000 (1000 to 5000000) | Most characters returned to an agent in one call |
| `ultimateViewer.extract.timeoutSeconds` | 30 (1 to 300) | Seconds one extraction may run |
| `ultimateViewer.extract.includeComments` | true | Include comments and tracked changes in extracted text, marked as such |
| `ultimateViewer.ai.enabled` | true | Show the Ask AI bar on a selection |
| `ultimateViewer.ai.defaultTarget` | empty | The target used last (set automatically) |
| `ultimateViewer.ai.confirmBeforeSend` | true | Show exactly what is sent, and to which target, the first time in a session |
| `ultimateViewer.ai.maxChars` | 20000 (500 to 200000) | Most characters of a selection that are sent |
| `ultimateViewer.ai.customTargets` | empty | Your own targets: `{ id, label, command, args }` with `{prompt}`, `{text}`, `{path}`, `{relativePath}`, `{location}`, `{task}` in `args` |
| `ultimateViewer.ai.allowAutoRun` | false | Allow routes that make an agent start working at once. Off: the prompt is only filled into the agent's input. |
| `ultimateViewer.ai.conversation` | current | `current` continues the conversation that is already open (Claude Code): the prompt is copied and that conversation is brought forward for one paste. `new` starts a new conversation each time. |
| `ultimateViewer.links.enabled` | true | Act on links to a place in a file |
| `ultimateViewer.links.copyFormat` | path | `path`, `uri` or `both` |
| `ultimateViewer.hiddenContent.autoScan` | badge | After a file opens: `badge` (show a count), `banner` (count and a banner when something suspicious is found), `off` |
| `ultimateViewer.agentTools.enabled` | true | Editor language model tools for reading documents |
| `ultimateViewer.agentTools.mcpAutoRegister` | false | Offer the MCP server to the editor's own agent |
| `ultimateViewer.review.enabled` | true | Show the Changes button and keep earlier versions in memory |
| `ultimateViewer.review.maxBaselineMB` | 50 (1 to 2048) | Memory for earlier versions of all open files |
| `ultimateViewer.review.autoShowChip` | true | Show a count on the Changes button after a live reload |

---

# 2. Installation and Requirements

## 2.1 Requirements

| Requirement | Detail |
|---|---|
| Editor | VS Code 1.75.0 or newer, or an editor built on such a version. Section 3 lists what was run and what was not. |
| Operating system | Windows, macOS or Linux, x64 or Arm64. The package has no native code. Limits: only macOS on Apple Silicon was run (section 3). |
| Network | Not needed to use FileGrix. You need access to a registry only to install from it. |
| Node.js | Not needed to use the viewers. The MCP server (`dist/mcp/server.js`) is run with Node.js when you configure it by hand; with `ultimateViewer.agentTools.mcpAutoRegister` on, the editor starts it with its own runtime. |
| Other software | None. A PDF application is needed only to print (FileGrix hands the print copy to it). |
| Extra features that need a newer editor | The language model tools and the MCP registration are feature-detected: an editor that lacks those programming interfaces skips them and the viewers still work. |

## 2.2 Install from a registry

1. **Microsoft VS Code (Visual Studio Marketplace).** Open the Extensions view, search for FileGrix, and press Install. From a terminal: `code --install-extension haorgrix.ultimate-viewer`. VS Code Insiders uses `code-insiders`.
2. **Editors that use the Open VSX Registry** (VSCodium, Cursor, Windsurf, Kiro, Antigravity IDE, Positron, code-server and others): open the Extensions view, search for FileGrix, and press Install. From a terminal, the editor's own command followed by `--install-extension musfiqurtuhin.ultimate-viewer`.
3. Use the package built for the registry: the `-marketplace.vsix` build carries the publisher `haorgrix`, and the `-openvsx.vsix` build carries the publisher `musfiqurtuhin`. The project's packaging notes record that the Marketplace terms allow only Microsoft's own products to use it, so editors other than Microsoft VS Code use Open VSX.

Limits: the command-line names of editors other than VS Code (`codium`, `cursor`, `windsurf`, `kiro` and so on) were not checked. Whether each registry lists version 0.3.0 was not verified (section 1.5).

## 2.3 Install from a VSIX file

1. Take the file for your editor from `release-out/`: `ultimate-viewer-0.3.0-marketplace.vsix` for Microsoft VS Code, `ultimate-viewer-0.3.0-openvsx.vsix` for other editors.
2. Optional check: put the file and `SHA256SUMS` in one folder and run `shasum -a 256 -c SHA256SUMS` (macOS, Linux). A line ending in `OK` for your file means it matches. On Windows PowerShell, `Get-FileHash .\<file>.vsix -Algorithm SHA256` prints the value to compare with the line in `SHA256SUMS`. The SHA-256 values of the two packages were recomputed for this document and match `SHA256SUMS`.
3. In the editor, run **Extensions: Install from VSIX...** from the Command Palette, or open the Extensions view menu (the three dots) and choose **Install from VSIX...**, then pick the file.
4. From a terminal: `code --install-extension ultimate-viewer-0.3.0-marketplace.vsix`. Add `--force` to replace an installed version.

Limits: the `Get-FileHash` route was not run. In a remote window, **Install from VSIX...** installs the extension on the remote side. The browser editors (vscode.dev, github.dev) install from the Marketplace; local VSIX install there was not run.

## 2.4 First run

- FileGrix activates after the editor has started. Nothing needs configuring.
- The first time it activates in an installation it shows a one-time message saying that it now opens PDF, Office, image, audio, archive, database and many other files, and that you can keep the normal editor for any kind of file. The message has two buttons: **Choose File Types** and **Open the Guide**. It never writes a setting by itself.
- The **Get started with FileGrix** walkthrough has three steps:
  1. **What it opens.** FileGrix is the default editor for 107 kinds of file. Every file is read on your computer, nothing is sent anywhere, and no macro or script in a file is run. Open any supported file from the Explorer to see it.
  2. **Open a file as text.** Use **Open as Text** or **Open as Hex** on any file, and **Open With...** to pick any editor for one file.
  3. **Choose which file types it opens.** A link runs **Choose File Types**.
- Open a file from the Explorer to see a viewer. Open **Show Log** to read the output channel; warnings and errors from the viewer pages are forwarded to it (500 characters each) and secrets are never logged.

Limits: the first-run message and a few other strings still use the earlier name "Ultimate Viewer" (the first-run message, the any-file editor entry under Open With, and the output channel name).

## 2.5 Choosing which file types FileGrix opens

FileGrix is registered with priority `default` for its 107 patterns, so it opens those files when you double-click them. Two ways keep the normal editor for a kind of file.

**The Choose File Types command.**

1. Run **FileGrix: Choose File Types** from the Command Palette.
2. A checklist shows 13 families. Tick the families that should open in the normal VS Code editor instead of FileGrix. A family you opted out earlier is shown ticked.

   | Family | Extensions |
   |---|---|
   | PDF | `.pdf` |
   | Word and OpenDocument text | `.docx` `.dotx` `.dotm` `.docm` `.odt` `.rtf` |
   | Spreadsheets and CSV | `.xlsx` `.xlsm` `.xltx` `.xltm` `.xls` `.ods` `.csv` `.tsv` |
   | Presentations | `.pptx` `.pptm` `.ppsx` `.potx` `.odp` |
   | Markdown and Mermaid | `.md` `.markdown` `.mmd` `.mermaid` |
   | E-books and email | `.epub` `.eml` |
   | Images | `.png` `.apng` `.jpg` `.jpeg` `.gif` `.webp` `.bmp` `.svg` `.ico` `.cur` `.avif` `.tif` `.tiff` `.psd` `.icns` |
   | Audio and video | `.mp3` `.wav` `.ogg` `.flac` `.m4a` `.aac` `.aiff` `.amr` `.mp4` `.mov` `.webm` |
   | Archives | the 29 archive and package extensions of section 4.8 |
   | SQLite databases | `.db` `.sqlite` `.sqlite3` `.db3` `.s3db` `.sl3` `.gpkg` `.sdb` |
   | Columnar and line data | `.parquet` `.parq` `.pq` `.arrow` `.feather` `.arrows` `.avro` `.jsonl` `.ndjson` |
   | Fonts | `.ttf` `.otf` `.woff` `.woff2` `.ttc` |
   | Diagrams and notebooks | `.drawio` `.dio` `.drawio.xml` `.ipynb` |

3. FileGrix shows a modal that names the exact patterns it changes (for example `*.pdf`) and says "This changes workbench.editorAssociations in your user settings." Press **Change Settings** to confirm; any other answer writes nothing.
4. It writes an entry `"*.<extension>": "default"` for each pattern, to the user settings. Entries that are not FileGrix's are kept. A pattern you had already sent to another editor is left alone. If it cannot write, it shows "Could not change the settings: {reason}".
5. Run the command again to turn a family back on. It removes only entries whose value is `default` for extensions FileGrix registers.

Limits: files that are already open keep their current editor until you reopen them. The family count and lists above come from `src/typeOptOut.ts`.

**Editor associations by hand.** `workbench.editorAssociations` is the editor's own setting. Your own entries always win over FileGrix, including over the take-over of files opened by chat panels and agents.

**Files opened as plain text by chat panels and agents.** With `ultimateViewer.openFromChatsAndAgents` on (default), a file with a registered extension that a chat panel or agent opens as a plain text tab is handed to the viewer in the same tab. The command **Open as Text** is respected for about ten seconds. Only the schemes `file`, `vscode-remote`, `vscode-vfs`, `vscode-test-web` and `vscode-userdata` are taken over.

## 2.6 Opening a file with FileGrix

| Way | Steps | Notes |
|---|---|---|
| Default | Double-click a file with a registered extension in the Explorer. | Opens in the viewer chosen from the file's content. |
| Open With FileGrix | Right-click a file in the Explorer and choose **Open With FileGrix**. | Asks the editor to open the file with the main FileGrix editor whatever its extension. Limits: for a file outside the 107 patterns, the editor accepting this was not run. |
| Open With... | Right-click, **Open With...**, then pick the FileGrix editor. The any-file editor is listed there as "Ultimate Viewer (any file)". | The any-file editor is offered for every file and is never chosen automatically. The viewer that matches the file's content is used, or the preview page. |
| A link | `vscode://haorgrix.ultimate-viewer/open?file=docs/report.pdf&page=12`, a `#` fragment such as `report.pdf#page=12`, or a clickable reference in Markdown, text, logs and the terminal. | A link to a file outside the workspace asks first. |
| Open File at a Place... | Run the command, enter a path, then a place. | |
| Chat panels and agents | A file an agent opens as plain text is handed to the viewer. | `ultimateViewer.openFromChatsAndAgents`. |

## 2.7 Opening a file as text or as hex

- **As text.** Run **Open as Text** from the Command Palette on the active file, or press **Open as Text** on the preview page. The normal text editor opens the file, and FileGrix does not take it back for about ten seconds.
- **As hex.** Right-click the file in the Explorer and choose **Open as Hex**, or run **Open as Hex** from the Command Palette, or press **Open in hex view** on the preview page, or follow a link to a byte offset such as `file.bin#offset=0x1F40`. The file keeps its own extension; hex is a way of looking at it, not a conversion. **Normal view** in the hex toolbar returns to the viewer that matches the file.
- Limits: the hex view opens files up to 200 MB. The Explorer right-click menu holds **Open With FileGrix** and **Open as Hex**; **Open as Text** is in the Command Palette and on the preview page.

---

# 3. Supported Editors and Environments

**Status words.** Each environment has one status.

| Status | Meaning |
|---|---|
| Verified | The extension was run there. The row says what was run. |
| Expected to work | The editor is VS Code based and implements the same extension programming interfaces, so it is expected to work. It was not run. |
| Partial | It works, but some features are reduced. The row lists exactly which. |
| Unknown | No evidence either way. |
| Not supported | The product is not VS Code based and cannot load a VS Code extension. |

**What "verified" covers.** The real-editor test suite (`test/integration/`) proves that the extension activates, opens seven file types in the custom editor, applies settings, takes over chat and agent opens, reloads on a disk change and reverts. It does not prove every viewer on every operating system. 179 browser tests of the viewer pages (in Chrome, outside any editor) prove the viewer code, not the editor around it.

| # | Environment | Registry | Status | What was run, or the reduced features |
|---|---|---|---|---|
| 1 | VS Code stable 1.145.2, macOS Apple Silicon | Marketplace | Verified | The real-editor suite: 14 tests passed (activation, 7 formats in the custom editor, settings defaults, chat and agent take-over, Reopen With). Tests added to the suite after that count were not recorded as passing on the final code. |
| 2 | VS Code 1.75.0 (the minimum), macOS Apple Silicon | Marketplace | Verified | The same 14 tests passed on Electron 19.1.9 (Chromium 102.0.5005.194). The run found and fixed two old-browser faults. |
| 3 | VS Code stable, Windows (x64, Arm64) | Marketplace | Expected to work | Not run. |
| 4 | VS Code stable, Linux (x64, Arm64) | Marketplace | Expected to work | Not run. Printing needs a desktop session and a default PDF application. |
| 5 | VS Code stable, macOS Intel | Marketplace | Expected to work | Not run. |
| 6 | VS Code Insiders | Marketplace | Expected to work | Not run. |
| 7 | vscode.dev | Marketplace | Partial | The web build ran in `@vscode/test-web` with headless Chromium (spreadsheet, Markdown, zip, PDF, PowerPoint and JPEG rendered); the real site was not run. Reduced: no language model tools, no MCP server and no MCP registration ("Agent tools need the desktop editor"); print asks where to save a PDF; live refresh may not fire on virtual file systems (not tested); the Git baseline for Changes may be absent; the clipboard may ask for permission (not tested). |
| 8 | github.dev | Marketplace | Partial | Same as vscode.dev. |
| 9 | GitHub Codespaces | Marketplace | Partial | Not run. The extension host is a Linux container with Node.js, so the desktop code path applies; in a browser tab the browser-editor notes apply to the viewer pages. Print falls back to a Save dialog because a remote window cannot open an application on your computer. |
| 10 | Remote SSH | Marketplace | Partial | Not run in a real remote window. Viewer pages run on your computer; reading and saving files, links and the Git baseline run on the remote host. Print falls back to a Save dialog. The MCP server runs on the remote machine, so an agent running on your computer cannot reach it unless it also runs remotely. |
| 11 | WSL | Marketplace | Partial | Same as Remote SSH. |
| 12 | Dev Containers | Marketplace | Partial | Same as Remote SSH. |
| 13 | Remote Tunnels | Marketplace | Partial | Same as Remote SSH. |
| 14 | VSCodium | Open VSX | Expected to work | Not run. |
| 15 | Cursor | Open VSX | Expected to work | Not run. Base VS Code version not checked. |
| 16 | Windsurf | Open VSX | Expected to work | Not run. Base version not checked. The MCP configuration path for Windsurf is not verified. |
| 17 | Antigravity IDE 2.6.0 (VS Code 1.107.0 base, read from the installed app) | Open VSX (read from the app) | Verified | Installed and used by hand by the author, which is where the "Failed to load file" fault was found and fixed. Not re-run on the final code; what the author saw beyond that fault was not recorded. |
| 18 | Kiro | Open VSX | Expected to work | Not run. Base version not checked. |
| 19 | Trae | Not confirmed | Expected to work | Not run. Which registry it uses by default was not confirmed; Install from VSIX works where its store lacks FileGrix. |
| 20 | Positron | Open VSX | Expected to work | Not run. |
| 21 | Eclipse Theia | Open VSX | Unknown | It implements the extension API itself and in part. Support for custom editors, webview messaging and the language model API was not checked. |
| 22 | Gitpod Classic (OpenVSCode Server) | Open VSX | Expected to work | Not run. |
| 23 | Ona (Gitpod's successor) | Not checked | Unknown | Not researched. |
| 24 | code-server | Open VSX | Expected to work | Not run. Viewer pages run in your browser and the extension host runs on the server, as in Codespaces. |
| 25 | Eclipse Che | Open VSX | Unknown | Che-Code (VS Code) or Theia depending on setup; not researched. |
| 26 | Zed | Own | Not supported | Not VS Code based. |
| 27 | JetBrains IDEs | JetBrains Marketplace | Not supported | Not VS Code based. |
| 28 | Visual Studio | Visual Studio Marketplace | Not supported | Not VS Code based. |
| 29 | StackBlitz | Not checked | Unknown | No documented way to install a VS Code extension was found. |
| 30 | CodeSandbox | Not checked | Unknown | No documented way to install a VS Code extension was found. |

Count by status (30 environments): Verified 3, Expected to work 12, Partial 7, Unknown 5, Not supported 3.

**Features that depend on the editor version.** The language model tools (`vscode.lm`) and the MCP server definition provider are feature-detected. An editor or fork that does not have them skips them. In VS Code 1.75.0 the language model tools are skipped. Forks that ship their own MCP settings use **Copy MCP Server Configuration**, which holds a snippet per client. The Git extension interface is optional; without it the Git version is not offered as a baseline in Changes.

**Operating systems.** The package has no native code and one package serves all of them. Only macOS on Apple Silicon was run. On Windows the print copy is written to the temporary folder with mode `0o600` (Windows ignores Unix modes); Windows drive letters and backslashes in the `file=` value of an open link were not tested on Windows.

**Browsers for the web build.** Chromium (Chrome, Edge) is the only one run. Firefox and Safari were not run.

**Agent extensions that work alongside.** Claude Code, GitHub Copilot Chat, Kilo Code, Cline, Roo Code, Continue, Codex, Amazon Q and Gemini Code Assist are Ask AI targets or MCP clients. Their status is "expected to work": the way each takes text was read in the agent's published code, and the integration test uses a stand-in agent extension. No real agent was driven by Ask AI and nothing was sent to one.

---

# 4. Supported File Types

FileGrix registers 107 file patterns with its main editor (`ultimateViewer.preview`, titled "FileGrix Document Viewer"). The count was taken from `package.json` (`contributes.customEditors[0].selector`) by script: 107 patterns, no duplicates, and every pattern appears in exactly one table below (12 tables, 107 rows). A second editor, `ultimateViewer.any`, has the pattern `*` (section 4.13).

**Columns.**

- **Viewer.** Which of the viewers of section 5 draws the file.
- **View or edit.** "View" means read-only. "Edit" means the viewer can write the file back. Editing needs `ultimateViewer.allowEditing` (on by default). The only editable types are `.pdf` (annotations and form fields), `.xlsx`, `.csv`, `.tsv`, `.md`, `.markdown`, and `.docx` when `ultimateViewer.editWordDocuments` is on.
- **Password support.** Whether the viewer can open a password-protected file of this type. "Opens read-only" means that after the right password the document is read-only for good: editing buttons are hidden and Save is refused, because saving would remove the protection.
- **Print.** Whether the Print button is offered.
- **Export or conversion.** What the viewer can write out. Every export goes through the editor's Save dialog, because a webview cannot write files.
- **Size limit.** The limit that applies. "Load limit" is `ultimateViewer.maxFileSizeMB` (default 100 MB). "Streamed" means the file is read from disk by address and is not limited by the load limit.

**Notes that apply to the tables.**

- The viewer is chosen from content, so the same viewer also opens a renamed file of the same kind when it is opened with **Open With**.
- For 7-Zip, RAR, legacy `.xls`, SQLite and Parquet the "No" in the password column is a stated behaviour: the viewer reports that the file is encrypted or protected and does not open its contents.
- Print limits: 250 pages; scale 3 up to 30 pages, 2.5 up to 100 pages, then 2; spreadsheets 20,000 rows and 60 columns; plain text 2,000,000 characters.
- `.mmd` and `.mermaid` use the Markdown viewer's print; their export is not documented separately.
- Macro-enabled and template Office files (`.dotm`, `.docm`, `.xlsm`, `.xltm`, `.pptm`) are read-only and no macro is run.
- Archive extraction applies to the archive viewer in general; the entries, size and time limits are in section 5.8.

**Count by family.**

| Table | Family | Extensions |
|---|---|---|
| 4.1 | PDF | 1 |
| 4.2 | Word, text documents, e-books and email | 8 |
| 4.3 | Spreadsheets and CSV | 8 |
| 4.4 | Presentations | 5 |
| 4.5 | Markdown and Mermaid | 4 |
| 4.6 | Images | 15 |
| 4.7 | Audio and video | 11 |
| 4.8 | Archives and packages | 29 |
| 4.9 | Databases | 8 |
| 4.10 | Columnar and line data | 9 |
| 4.11 | Fonts | 5 |
| 4.12 | Diagrams and notebooks | 4 |
| | Total | 107 |

### 4.1 PDF

| Extension | Viewer | View or edit | Password support | Print | Export or conversion | Size limit |
|---|---|---|---|---|---|---|
| `.pdf` | PDF viewer | Edit: annotations and form fields; page tools write a new file | Yes (asks for the password) | Yes | Page tools save a new PDF (delete, rotate, extract, merge, reorder) | Load limit; streamed above 32 MB (then not editable); editing up to 100 MB |

### 4.2 Word, text documents, e-books and email

| Extension | Viewer | View or edit | Password support | Print | Export or conversion | Size limit |
|---|---|---|---|---|---|---|
| `.docx` | Word viewer | View; edit only if editWordDocuments is on | Yes (Office encryption; opens read-only) | Yes | None | Load limit; 200 MB editable |
| `.dotx` | Word viewer | View | Yes (Office encryption; opens read-only) | Yes | None | Load limit |
| `.dotm` | Word viewer | View | Yes (Office encryption; opens read-only) | Yes | None | Load limit |
| `.docm` | Word viewer | View | Yes (Office encryption; opens read-only) | Yes | None | Load limit |
| `.odt` | Text document viewer | View | Yes (ODF 1.2 AES; opens read-only) | Yes | None | Load limit; 200 MB parser input |
| `.rtf` | Text document viewer | View | No | Yes | None | Load limit; 200 MB parser input |
| `.epub` | Text document viewer | View | No | Yes | None | Load limit; 5,000 chapters, 100 MB text |
| `.eml` | Email viewer | View | No | Yes | None | Load limit; 5,000 parts |

### 4.3 Spreadsheets and CSV

| Extension | Viewer | View or edit | Password support | Print | Export or conversion | Size limit |
|---|---|---|---|---|---|---|
| `.xlsx` | Spreadsheet viewer | Edit (lossy save, asks first) | Yes (Office encryption; opens read-only) | Yes | Save a copy as CSV, TSV, XLSX or JSON | Load limit; 512 MB inflated |
| `.xls` | Spreadsheet viewer | View | No (shown on the preview page) | Yes | Save a copy as CSV, TSV, XLSX or JSON | Load limit |
| `.csv` | Spreadsheet viewer | Edit (saved as text) | No | Yes | Save a copy as CSV, TSV, XLSX or JSON | Load limit; 1,048,576 rows, 16,384 columns |
| `.tsv` | Spreadsheet viewer | Edit (saved as text) | No | Yes | Save a copy as CSV, TSV, XLSX or JSON | Load limit; 1,048,576 rows, 16,384 columns |
| `.ods` | Spreadsheet viewer | View | Yes (ODF 1.2 AES; opens read-only) | Yes | Save a copy as CSV, TSV, XLSX or JSON | Load limit; 256 sheets |
| `.xlsm` | Spreadsheet viewer | View | Yes (Office encryption; opens read-only) | Yes | Save a copy as CSV, TSV, XLSX or JSON | Load limit; 512 MB inflated |
| `.xltx` | Spreadsheet viewer | View | Yes (Office encryption; opens read-only) | Yes | Save a copy as CSV, TSV, XLSX or JSON | Load limit; 512 MB inflated |
| `.xltm` | Spreadsheet viewer | View | Yes (Office encryption; opens read-only) | Yes | Save a copy as CSV, TSV, XLSX or JSON | Load limit; 512 MB inflated |

### 4.4 Presentations

| Extension | Viewer | View or edit | Password support | Print | Export or conversion | Size limit |
|---|---|---|---|---|---|---|
| `.pptx` | PowerPoint viewer | View | Yes (Office encryption; opens read-only) | No | None | Load limit |
| `.pptm` | PowerPoint viewer | View | Yes (Office encryption; opens read-only) | No | None | Load limit |
| `.ppsx` | PowerPoint viewer | View | Yes (Office encryption; opens read-only) | No | None | Load limit |
| `.potx` | PowerPoint viewer | View | Yes (Office encryption; opens read-only) | No | None | Load limit |
| `.odp` | Text document viewer (slides as text) | View | Yes (ODF 1.2 AES; opens read-only) | Yes | None | Load limit; 5,000 slides |

### 4.5 Markdown and Mermaid

| Extension | Viewer | View or edit | Password support | Print | Export or conversion | Size limit |
|---|---|---|---|---|---|---|
| `.md` | Markdown viewer | Edit (saved as text) | No | Yes | HTML, PDF, Word (.docx); slide show | Load limit |
| `.markdown` | Markdown viewer | Edit (saved as text) | No | Yes | HTML, PDF, Word (.docx); slide show | Load limit |
| `.mmd` | Markdown viewer | View | No | Yes (Markdown viewer) | None documented | Load limit |
| `.mermaid` | Markdown viewer | View | No | Yes (Markdown viewer) | None documented | Load limit |

### 4.6 Images

| Extension | Viewer | View or edit | Password support | Print | Export or conversion | Size limit |
|---|---|---|---|---|---|---|
| `.png` | Image viewer | View | No | Yes | None | Streamed above 32 MB; below that, load limit |
| `.jpg` | Image viewer | View | No | Yes | None | Streamed above 32 MB; below that, load limit |
| `.jpeg` | Image viewer | View | No | Yes | None | Streamed above 32 MB; below that, load limit |
| `.gif` | Image viewer | View | No | Yes | None | Streamed above 32 MB; below that, load limit |
| `.webp` | Image viewer | View | No | Yes | None | Streamed above 32 MB; below that, load limit |
| `.bmp` | Image viewer | View | No | Yes | None | Streamed above 32 MB; below that, load limit |
| `.svg` | Image viewer | View | No | Yes | None | Streamed above 32 MB; below that, load limit |
| `.ico` | Image viewer | View | No | Yes | None | Streamed above 32 MB; below that, load limit |
| `.avif` | Image viewer | View | No | Yes | None | Streamed above 32 MB; below that, load limit |
| `.tif` | Image viewer | View | No | Yes | None | Load limit; 256 MB, 100 megapixels |
| `.tiff` | Image viewer | View | No | Yes | None | Load limit; 256 MB, 100 megapixels |
| `.psd` | Image viewer | View | No | Yes | None | Load limit; 256 MB, 50 megapixels |
| `.icns` | Image viewer | View | No | Yes | None | Load limit; 64 MB |
| `.cur` | Image viewer | View | No | Yes | None | Streamed above 32 MB; below that, load limit |
| `.apng` | Image viewer | View | No | Yes | None | Streamed above 32 MB; below that, load limit |

### 4.7 Audio and video

| Extension | Viewer | View or edit | Password support | Print | Export or conversion | Size limit |
|---|---|---|---|---|---|---|
| `.mp3` | Media player | View | No | No | None | Streamed, no load limit |
| `.wav` | Media player | View | No | No | None | Streamed, no load limit |
| `.mp4` | Media player | View | No | No | None | Streamed, no load limit |
| `.mov` | Media player | View | No | No | None | Streamed, no load limit |
| `.webm` | Media player | View | No | No | None | Streamed, no load limit |
| `.ogg` | Media player | View | No | No | None | Streamed, no load limit |
| `.flac` | Media player | View | No | No | None | Streamed, no load limit |
| `.m4a` | Media player | View | No | No | None | Streamed, no load limit |
| `.aac` | Media player | View | No | No | None | Streamed, no load limit |
| `.aiff` | Media player | View | No | No | None | Streamed, no load limit |
| `.amr` | Media player | View | No | No | None | Streamed, no load limit |

### 4.8 Archives and packages

| Extension | Viewer | View or edit | Password support | Print | Export or conversion | Size limit |
|---|---|---|---|---|---|---|
| `.zip` | Archive viewer | View | Yes (ZipCrypto, WinZip AES; read-only; not zip64) | No | Extract selected or all entries to disk | Load limit; entries previewed up to 256 KB text, 20 MB image |
| `.tar` | Archive viewer | View | No | No | Extract selected or all entries to disk | Load limit; entries previewed up to 256 KB text, 20 MB image |
| `.gz` | Archive viewer | View | No | No | Extract selected or all entries to disk | Load limit; 100 MB unpacked |
| `.tgz` | Archive viewer | View | No | No | Extract selected or all entries to disk | Load limit; 100 MB unpacked |
| `.7z` | Archive viewer | View | No (reported as encrypted) | No | Extract selected or all entries to disk | Load limit; 200 MB input, 5,000 entries, 1 GB declared |
| `.rar` | Archive viewer | View | No (reported as encrypted) | No | Extract selected or all entries to disk | Load limit; 200 MB input, 5,000 entries, 1 GB declared |
| `.cab` | Archive viewer | View | No | No | Extract selected or all entries to disk | Load limit; 200 MB input, 5,000 entries, 1 GB declared |
| `.xz` | Archive viewer | View | No | No | Extract selected or all entries to disk | Load limit; 200 MB input, 5,000 entries, 1 GB declared |
| `.txz` | Archive viewer | View | No | No | Extract selected or all entries to disk | Load limit; 200 MB input, 5,000 entries, 1 GB declared |
| `.bz2` | Archive viewer | View | No | No | Extract selected or all entries to disk | Load limit; 200 MB input, 5,000 entries, 1 GB declared |
| `.tbz2` | Archive viewer | View | No | No | Extract selected or all entries to disk | Load limit; 200 MB input, 5,000 entries, 1 GB declared |
| `.tbz` | Archive viewer | View | No | No | Extract selected or all entries to disk | Load limit; 200 MB input, 5,000 entries, 1 GB declared |
| `.zst` | Archive viewer | View | No | No | Extract selected or all entries to disk | Load limit; 64 MB unpacked |
| `.tzst` | Archive viewer | View | No | No | Extract selected or all entries to disk | Load limit; 64 MB unpacked |
| `.jar` | Archive viewer | View | Yes (ZipCrypto, WinZip AES; read-only; not zip64) | No | Extract selected or all entries to disk | Load limit; entries previewed up to 256 KB text, 20 MB image |
| `.war` | Archive viewer | View | Yes (ZipCrypto, WinZip AES; read-only; not zip64) | No | Extract selected or all entries to disk | Load limit; entries previewed up to 256 KB text, 20 MB image |
| `.apk` | Archive viewer | View | Yes (ZipCrypto, WinZip AES; read-only; not zip64) | No | Extract selected or all entries to disk | Load limit; entries previewed up to 256 KB text, 20 MB image |
| `.vsix` | Archive viewer | View | Yes (ZipCrypto, WinZip AES; read-only; not zip64) | No | Extract selected or all entries to disk | Load limit; entries previewed up to 256 KB text, 20 MB image |
| `.whl` | Archive viewer | View | Yes (ZipCrypto, WinZip AES; read-only; not zip64) | No | Extract selected or all entries to disk | Load limit; entries previewed up to 256 KB text, 20 MB image |
| `.nupkg` | Archive viewer | View | Yes (ZipCrypto, WinZip AES; read-only; not zip64) | No | Extract selected or all entries to disk | Load limit; entries previewed up to 256 KB text, 20 MB image |
| `.xpi` | Archive viewer | View | Yes (ZipCrypto, WinZip AES; read-only; not zip64) | No | Extract selected or all entries to disk | Load limit; entries previewed up to 256 KB text, 20 MB image |
| `.ear` | Archive viewer | View | Yes (ZipCrypto, WinZip AES; read-only; not zip64) | No | Extract selected or all entries to disk | Load limit; entries previewed up to 256 KB text, 20 MB image; extraction up to 5,000 entries, 64 MB each, 256 MB in all |
| `.aar` | Archive viewer | View | Yes (ZipCrypto, WinZip AES; read-only; not zip64) | No | Extract selected or all entries to disk | Load limit; entries previewed up to 256 KB text, 20 MB image; extraction up to 5,000 entries, 64 MB each, 256 MB in all |
| `.crx` | Archive viewer | View | Yes (ZipCrypto, WinZip AES; read-only; not zip64) | No | Extract selected or all entries to disk | Load limit; entries previewed up to 256 KB text, 20 MB image; extraction up to 5,000 entries, 64 MB each, 256 MB in all |
| `.cbz` | Archive viewer | View | Yes (ZipCrypto, WinZip AES; read-only; not zip64) | No | Extract selected or all entries to disk | Load limit; entries previewed up to 256 KB text, 20 MB image; extraction up to 5,000 entries, 64 MB each, 256 MB in all |
| `.kmz` | Archive viewer | View | Yes (ZipCrypto, WinZip AES; read-only; not zip64) | No | Extract selected or all entries to disk | Load limit; entries previewed up to 256 KB text, 20 MB image; extraction up to 5,000 entries, 64 MB each, 256 MB in all |
| `.ipa` | Archive viewer | View | Yes (ZipCrypto, WinZip AES; read-only; not zip64) | No | Extract selected or all entries to disk | Load limit; entries previewed up to 256 KB text, 20 MB image; extraction up to 5,000 entries, 64 MB each, 256 MB in all |
| `.appx` | Archive viewer | View | Yes (ZipCrypto, WinZip AES; read-only; not zip64) | No | Extract selected or all entries to disk | Load limit; entries previewed up to 256 KB text, 20 MB image; extraction up to 5,000 entries, 64 MB each, 256 MB in all |
| `.msix` | Archive viewer | View | Yes (ZipCrypto, WinZip AES; read-only; not zip64) | No | Extract selected or all entries to disk | Load limit; entries previewed up to 256 KB text, 20 MB image; extraction up to 5,000 entries, 64 MB each, 256 MB in all |

### 4.9 Databases

| Extension | Viewer | View or edit | Password support | Print | Export or conversion | Size limit |
|---|---|---|---|---|---|---|
| `.db` | SQLite viewer | View | No (SQLCipher not supported) | No | CSV (table or SQL result) | Load limit; 200 MB |
| `.sqlite` | SQLite viewer | View | No (SQLCipher not supported) | No | CSV (table or SQL result) | Load limit; 200 MB |
| `.sqlite3` | SQLite viewer | View | No (SQLCipher not supported) | No | CSV (table or SQL result) | Load limit; 200 MB |
| `.db3` | SQLite viewer | View | No (SQLCipher not supported) | No | CSV (table or SQL result) | Load limit; 200 MB |
| `.s3db` | SQLite viewer | View | No (SQLCipher not supported) | No | CSV (table or SQL result) | Load limit; 200 MB |
| `.sl3` | SQLite viewer | View | No (SQLCipher not supported) | No | CSV (table or SQL result) | Load limit; 200 MB |
| `.gpkg` | SQLite viewer | View | No (SQLCipher not supported) | No | CSV (table or SQL result) | Load limit; 200 MB |
| `.sdb` | SQLite viewer | View | No (SQLCipher not supported) | No | CSV (table or SQL result) | Load limit; 200 MB |

### 4.10 Columnar and line data

| Extension | Viewer | View or edit | Password support | Print | Export or conversion | Size limit |
|---|---|---|---|---|---|---|
| `.parquet` | Data viewer | View | No (encrypted Parquet not supported) | No | CSV, JSON (chosen rows) | Load limit; footer 16 MB, page 64 MB |
| `.parq` | Data viewer | View | No (encrypted Parquet not supported) | No | CSV, JSON (chosen rows) | Load limit; footer 16 MB, page 64 MB |
| `.pq` | Data viewer | View | No (encrypted Parquet not supported) | No | CSV, JSON (chosen rows) | Load limit; footer 16 MB, page 64 MB |
| `.arrow` | Data viewer | View | No | No | CSV, JSON (chosen rows) | Load limit; footer 16 MB, page 64 MB |
| `.feather` | Data viewer | View | No | No | CSV, JSON (chosen rows) | Load limit; footer 16 MB, page 64 MB |
| `.arrows` | Data viewer | View | No | No | CSV, JSON (chosen rows) | Load limit; footer 16 MB, page 64 MB |
| `.avro` | Data viewer | View | No | No | CSV, JSON (chosen rows) | Load limit; footer 16 MB, page 64 MB |
| `.jsonl` | Data viewer | View | No | No | CSV, JSON (chosen rows) | Load limit; 256 MB, 1,000,000 rows, 500 columns, 4M characters per line |
| `.ndjson` | Data viewer | View | No | No | CSV, JSON (chosen rows) | Load limit; 256 MB, 1,000,000 rows, 500 columns, 4M characters per line |

### 4.11 Fonts

| Extension | Viewer | View or edit | Password support | Print | Export or conversion | Size limit |
|---|---|---|---|---|---|---|
| `.ttf` | Font viewer | View | No | No | None | Load limit; 64 MB |
| `.otf` | Font viewer | View | No | No | None | Load limit; 64 MB |
| `.woff` | Font viewer | View | No | No | None | Load limit; 64 MB |
| `.woff2` | Font viewer | View | No | No | None | Load limit; 64 MB |
| `.ttc` | Font viewer | View | No | No | None | Load limit; 64 MB |

### 4.12 Diagrams and notebooks

| Extension | Viewer | View or edit | Password support | Print | Export or conversion | Size limit |
|---|---|---|---|---|---|---|
| `.drawio` | draw.io viewer | View | No | No | SVG (current page) | Load limit; 20 MB, 20,000 cells per page |
| `.dio` | draw.io viewer | View | No | No | SVG (current page) | Load limit; 20 MB, 20,000 cells per page |
| `.drawio.xml` | draw.io viewer | View | No | No | SVG (current page) | Load limit; 20 MB, 20,000 cells per page |
| `.ipynb` | Notebook viewer | View | No | No | None | Load limit; 50 MB, 5,000 cells |

## 4.13 The any-file editor

Besides the main editor, FileGrix registers a second custom editor `ultimateViewer.any`, shown as "Ultimate Viewer (any file)", with the pattern `*` and priority `option`. "Option" means VS Code never chooses it by itself: it appears under **Open With...** for every file, and **Open as Hex** uses it. The same page, scripts and rules serve both editors. A file that reaches the any-file editor is shown by the viewer its content selects, or by the preview page.

## 4.14 Files without a registered viewer and the preview page

The preview page is what a file lands on when it has no viewer, when its viewer fails, when its content does not match its name, when it is locked and cannot be unlocked, and when the host could not load it. It is never titled as an error. Its parts and buttons are in section 5.14. The reasons it shows:

| Situation | Message |
|---|---|
| No viewer for the type | "There is no dedicated viewer for this kind of file, so here is a preview." |
| The viewer failed | "This file could not be opened as {type}: {reason} Here is a preview instead." |
| The content does not match a registered extension and is binary | "The contents do not look like a {type} file. It may be damaged, or have the wrong extension. Here is a preview instead." |
| Password-protected file the viewer cannot open (for example a legacy `.xls`) | "This file is password-protected. Ultimate Viewer cannot open it. Open it with the app that made it, or save an unprotected copy to view it here." |
| A database extension without the SQLite header | "This file with a database extension does not start with the SQLite header. It may be encrypted (for example with SQLCipher), a different kind of database, or damaged." |
| The host could not load the file (over the load limit, unreadable) | The reason, with the type "Binary file" and no preview. |

What happens to common file kinds that have no registered extension, when you open them with **Open With**:

| File | What FileGrix shows |
|---|---|
| Plain text, JSON, YAML, XML, logs, source code | The text preview, without highlighting. JSON is pretty-printed once the whole file is shown. These files open in the normal text editor by default. |
| HTML (`.html`, `.htm`) | The source on the preview page, typed "HTML document". No page is drawn and no script runs. |
| Legacy Word `.doc` and PowerPoint `.ppt` | Type "Legacy Office file (.doc, .xls or .ppt)" and a hex preview. They are not read. |
| Excel binary `.xlsb`, Pages, Numbers, Keynote | These are zip packages. By reading the code (not run), they open in the archive viewer. |
| HEIC and HEIF photos | Type "Binary file" and a hex preview. AVIF is a registered image type. |
| RAW camera files, JPEG 2000, DjVu, MOBI, CHM, 3D models, CAD, disk images, `.deb`, `.rpm`, `.iso`, `.dmg` | Binary: hex preview. Text-based 3D or CAD files show on the text preview. |
| `.mkv` | Recognised as WebM by its signature and given to the player; whether it plays depends on the editor's browser engine. |
| `.avi` | Classed as binary: hex preview. |
| Single `.xz` and `.bz2` files that are not tar archives | Refused with a message; `.tar.xz` and `.tar.bz2` open. |

Limits: the behaviours for `.xlsb`, Pages, Numbers and Keynote are read from the code and were not run.

---

# 5. The Viewers

## 5.0 Shared header and behaviours

Every viewer has a header with the file name, a small icon badge chosen from the extension, and a toolbar. A button appears only when it applies.

| Control | When it shows | What it does |
|---|---|---|
| Changes | When review of changes is on (`ultimateViewer.review.enabled`); first in the toolbar | Opens the Review changes dialog. A count chip appears after a live reload. |
| Copy link | When the viewer can say where you are: PDF, Word, PowerPoint, Markdown, spreadsheets, SQLite, archives, hex view and the text preview | Copies a link to this place (`Ctrl+Alt+L`). |
| Refresh | When the file is on disk | Reloads the file (`Ctrl+Alt+R`). |
| Edit | Word and Markdown, when editable | Switches between viewing and editing. The label becomes "Preview" while editing. |
| Save | Spreadsheets, Word and Markdown, when editable | Saves through the editor, so the unsaved-changes marker, backups and Save As stay in step. |
| Theme | PDF and Word | "Match theme colours" or "Original colours". |
| Export | Markdown | A menu: HTML, PDF, Word. |
| Slides | Markdown | "Present as slides". |
| Print | Types that can print | Print (`Ctrl+P`). |
| Hidden | After the file is drawn | Opens the hidden-content panel; a count badge shows the worst severity. |

The header also holds a polite status line ("Updated 14:03:21" after a live reload), a disk banner, a navigation status and the hidden-content banner.

**Live refresh.** The host watches the open file. When it changes, the page receives the new content and keeps your place (page, sheet and cell, line, scroll). `ultimateViewer.autoRefresh` chooses: `always` reloads at once even with unsaved edits (they are lost); `unlessEdited` (default) reloads a clean page and shows a banner "This file changed on disk." with **Reload from disk** and **Keep my version** when you have edits; `off` never reloads on its own. The Refresh button always reloads. A burst of events is merged: the check starts 300 ms after the last event, two readings 150 ms apart must agree, at least 1 second passes between two reloads. Refreshing with unsaved edits asks "Discard your unsaved changes to {file} and reload it from disk?". Saving over a file that changed on disk asks "{file} changed on disk after you opened it. Overwrite it with your version?". A tab that is hidden is dropped to save memory and rebuilt on return, with page, zoom, sheet, cell and scroll restored.

**Themes and appearance.** Colours come from the editor's theme variables. A contrast guard measures important colour pairs and, only when one falls below the WCAG limit, moves the foreground toward black or white until it passes; it re-runs when the theme changes. The accessibility audit uses 27 colour palettes (26 real themes plus one deliberately unreadable stress case). PDF and Word pages are white by default; `ultimateViewer.pageAppearance` and the Theme button choose whether a dark theme recolours them.

**Languages.** English and Bengali. Any editor display language starting with `bn` selects Bengali; every other language shows English. The page holds 946 Bengali strings. Bengali text is drawn in the bundled Noto Serif Bengali unless `ultimateViewer.contentFont` is `editor`. Limits: the Bengali text has not been reviewed by a native reader.

**Accessibility.** Buttons are real buttons with names; toolbars, tab lists, grids, menus and dialogs carry roles; status texts are live regions that do not take focus; focus is visible; targets are at least 24 pixels; layouts work from 320 pixels wide; animation respects the reduced-motion preference. Limits: no human screen-reader pass has been done.

**Ask AI.** Select text and a bar appears next to it with **Explain**, **Improve**, **Summarize**, **Translate** and **Ask**, and a "Send to" target menu. **Ask** opens a one-line box (at most 2,000 characters). The bar never takes focus from the document and closes on Escape or when the selection is cleared. The keyboard command **Ask AI About Selection** (`Alt+Shift+A`) can send one cell, one byte or a picture's size where a mouse selection would not show the bar. The text goes with the file path and the place, between the markers `<<< untrusted document text >>>` and `<<< end >>>`; runs of three or more angle brackets in the text are broken so they cannot close the marker. The first send in a session shows exactly what is sent and to which target (`ultimateViewer.ai.confirmBeforeSend`). The excerpt is cut at `ultimateViewer.ai.maxChars`. Limits: not available in fonts, audio and video; images send only the picture's size.

**Links to a place.** A location is a place in a file. The grammar is strict and case-sensitive; anything unknown, repeated, mixed or out of range is rejected.

| Kind | Examples |
|---|---|
| PDF page | `#page=12`, `#page=12&search=revenue`, `#page=3&rect=0.1,0.2,0.5,0.3` |
| Spreadsheet | `#Sheet1!B7`, `#'My Sheet'!B7:D9`, `#sheet=Sales&cell=B7` |
| Text, code, Markdown line | `#L40`, `#L40-52`, `#L40C5`, `#line=40&column=5&endLine=52` |
| Markdown or Word heading | `#heading=Roadmap` |
| Slide | `#slide=3` |
| Hex offset | `#offset=0x1F40&length=16` |
| CSV row and column | `#row=3&column=2` |
| Archive entry | `#entry=src/a.txt` |
| SQLite table and row | `#table=orders&row=10` |
| Word paragraph | `#paragraph=5` |

Links work as the part after `#` of a file address, as the `vscode://haorgrix.ultimate-viewer/open?file=...` address, as clickable references in Markdown, text and log files and in the terminal (up to 4,000 characters per line scanned), and through **Open File at a Place...**. **Copy Link to This Place** copies the current place as a short path link, a full `vscode://` link, or both (`ultimateViewer.links.copyFormat`). A link to a file outside the workspace asks first. `ultimateViewer.links.enabled` switches all of it off.

**Hidden-content check.** A hidden carrier is a place where text a person cannot see can sit: a comment, a hidden sheet, white text, an invisible character. The scan runs on your computer with no network.

- The **Hidden** button shows a count badge coloured by the worst severity (suspicious, warning, information). `ultimateViewer.hiddenContent.autoScan`: `badge` (default), `banner`, `off`.
- It scans on its own files up to 32 MB. A larger file shows "This file is larger than 32 MB, so it was not scanned automatically. Press Scan this file to scan it." Streamed files are not scanned.
- The panel groups findings by severity and category. Each finding has **More about this**, **Go to** and **Copy**. Buttons: **Copy report as Markdown**, **Save report**, **Scan again**, **Cancel scan**. The panel says "This is a list of what was looked for, not proof that a file is safe." and lists what each scanner checked and did not check. At most 500 findings are kept.
- Size caps: PDF 96 MB, other binary files 128 MB, text 32 MB.
- Covered: plain text and code, Markdown, HTML, SVG and XML (also `.drawio.xml`), Word (docx, dotx, docm, dotm), Excel (xlsx and relatives, ODS, legacy XLS), PowerPoint, PDF, archives (entry names only), images (JPEG, PNG, GIF, WebP metadata), SQLite (header-level facts). Not scanned: other binary files, legacy `.doc` and `.ppt`, audio and video, fonts, columnar data.

**Review changes.** The **Changes** button opens a dialog with a "Compare with" choice: **Previous version** (the content shown before the last reload), **Git HEAD** (from the editor's Git extension; marked "(not available)" outside a repository or for an untracked file) and **Last saved** (the content when the file was opened, last saved or last accepted). Actions: **Accept**, **Revert to baseline** (a modal asks for confirmation; the replaced content is kept in memory so **Undo revert** works), **Copy as unified diff** (for text-like types), **Copy summary** and **Clear highlights**. Lists show at most 200 items per group and 40 groups.

| File family | Compared as | Headline |
|---|---|---|
| Text, code, YAML, XML, HTML, Markdown, draw.io, notebooks | Lines | Changed lines |
| JSON, JSONC, JSONL | Key paths, plus lines | Changed keys |
| CSV, TSV | Cells | Changed cells |
| XLSX, XLS, ODS | Cells per sheet (up to 200,000 rows) | Changed cells, sheets |
| Word, RTF, ODT, EPUB, EML | Paragraphs of the extracted text | Changed paragraphs |
| PDF | Text per page | Changed pages |
| PPTX, ODP | Text per slide | Changed slides |
| ZIP, TAR, GZ, 7Z | Entry names and sizes | Changed entries |
| SQLite | Schema and per-table row counts | Schema changes, changed tables |
| PNG, JPEG, GIF, WebP, BMP | Pixels, in the page (side by side, swipe, difference views; up to 24 MB and 50 million pixels) | Changed pixels |
| Everything else | Bytes (up to 16 MB each), otherwise size and a hash | Changed byte ranges |

Limits: a comparison that is too big says "Too large to compare. Limit: N unit."; identical files say "No changes against this version."

**Password prompts.** A dialog titled "This {app} is password-protected" has a password field, **Open** and **Cancel**, Escape to cancel, and a status area for "Enter a password." and "The password is incorrect. Try again." The password is used only to open the file, is never stored or logged, and the field is cleared. Supported: PDF (by the PDF engine), Word, Excel and PowerPoint 2007 and later (Agile and Standard encryption), OpenDocument 1.2 with AES, ZIP (ZipCrypto and WinZip AES). Opened Office, OpenDocument and zip documents show "Opened with a password. Read-only: saving would remove the protection." Limits: up to 1,000,000 hash rounds, 200 MB, 5,000 entries; not supported: 7-Zip and RAR, zip64 with a password, ODF 1.0 and 1.1 Blowfish, the ODF Argon2id variant, legacy `.xls`, SQLCipher, encrypted Parquet.

**Print.** The Print button makes a print-ready PDF in the page, hands it to the host, and the host opens a temporary copy (created with owner-only rights and removed when the extension stops) in the operating system's PDF application. In a remote window, the browser editor, or when no application opens, a Save dialog is shown instead. Messages include "Preparing the print copy...", "Drawing page N of M...", "Opened {name} in your PDF app. Print it from there." and "Printing stopped after N pages." Print is available for PDF, Markdown, spreadsheets, Word, RTF, ODT, ODP, EPUB, EML, all image types and the text preview.

**Update banner.** If the extension's files change on disk while a window is running, open pages show "Ultimate Viewer was updated on disk. Reload the window to finish updating." with a **Reload** button.

**Headless extraction.** The text of most registered types can be read without a window by the agent tools and a command line script (`scripts/extract-cli.mjs`). Settings: `extract.maxCharacters`, `extract.timeoutSeconds`, `extract.includeComments`. Limits: images and scanned pages are not read as text; there is no character recognition; legacy `.doc` is refused.

## 5.1 PDF

**Opens.** `.pdf`. A file counts as PDF when `%PDF-` appears in the first 1,024 bytes. A PDF with no readable object in its first 512 KB is refused with "It has no readable pages." The engine is pdf.js.

**Layout.** Pages scroll one under the other with real, selectable text laid over each page. Pages are drawn only when they come within about 900 pixels of the visible area. The pages area is labelled "PDF pages" and updated to "Page N of total" as you scroll.

**Toolbar.**

| Control | What it does |
|---|---|
| Show outline | Shows or hides the PDF's bookmarks. Hidden when the PDF has no outline. Nested up to seven levels. |
| Show or hide page thumbnails | A column of small page pictures; each is a button "Page N"; drawn when scrolled into view. |
| Previous page, Next page | Scroll smoothly to the neighbouring page. |
| Page number box and "/ N" | Type a number and press Enter or leave the box to go to that page. |
| Zoom Out, zoom label, Zoom In | Steps of 50, 75, 100, 125, 150, 200, 300 and 400 percent requested; real limits are 20 and 320 percent. 100 percent is 1.25 times the page's natural size. |
| Fit | Fits the first page's width to the window. |
| Rotate page | Turns all pages 90 degrees clockwise per click. A view setting; never saved into the file. |
| Search in document, Previous match, Next match, status | See Search. |
| Theme | "Match theme colours" or "Original colours". |

**View and page tools toolbar.**

- **Scroll modes.** Vertical, horizontal, wrapped (pages fill a row, then wrap) and single page. **Spreads:** odd (pairs 1-2, 3-4) and even (page 1 alone, then 2-3, 4-5). Previous and Next step by spread. Defaults come from `ultimateViewer.pdf.*` and can be set per folder.
- **Hand tool and text selection tool.** The hand tool drags to scroll and switches text selection off.
- **Presentation mode.** One page fitted to the window with a control bar; arrow keys, Page Up, Page Down, Space, Home, End; Escape leaves.
- **Document properties.** Title, author, subject, keywords, creator, producer, dates, PDF version, page count, page size, file size and features, as plain text (500 characters at most each).
- **Underline and strikethrough.** Select text, then press **Underline** or **Strike through**. Each is written as a real annotation (Underline or StrikeOut) and covered by undo and redo.
- **Page tools.** Delete, rotate, extract (a page list such as `1-3, 5, 8-`), merge (this document plus up to 19 chosen PDFs in an order you set) and reorder (thumbnails; arrow keys move focus, Alt plus an arrow key moves a page; no drag and drop). The result goes to the Save dialog as a new file; the open file is never changed. Delete, extract and merge copy only the kept pages and leave out form fields, links to other pages, non-web actions and bookmarks; the dialog reports the counts.

**Annotation toolbar** (named "Annotate"; shown only when the PDF is editable).

| Control | What it does |
|---|---|
| Highlight text | Highlight mode on or off. With text selected, it highlights the selection at once when pressed from the keyboard. |
| Add text | Text mode: click the page, or press Enter on it, to add a text box. |
| Draw | Drawing mode: drag on the page. |
| Add image | File picker for PNG, JPEG, WebP or GIF up to 10 MB; drag the image into place. |
| Delete selected annotation | Deletes the selected annotation. |
| Undo annotation, Redo annotation | Step through annotation edits. |
| Highlight colours | Yellow #FFFF98, Green #53FFBC, Blue #80EBFF, Pink #FFCBE6, Red #FF6F7B. Each keeps black text at a contrast of 7:1 or better. |
| Status | A polite live region for every message. |

Each annotation also has pdf.js controls (colour, remove, eight resize handles). **Form fields** (text boxes, check boxes, lists) can be filled when the PDF is editable; otherwise they are shown disabled.

**Keys.**

| Key | What it does |
|---|---|
| `Ctrl+F` / `Cmd+F` | Focus the search box and select its text |
| `Ctrl+=` or `Ctrl++`, `Ctrl+-` (Cmd on Mac) | Zoom in, zoom out one step |
| Enter in the search box | Run the search; with the same text, go to the next match. `Shift+Enter` goes to the previous. |
| `F3`, `Shift+F3` | Next, previous match, even outside the search box |
| Escape in the search box | Clear the search and move focus to the pages |
| `Ctrl+Z`, `Ctrl+Y` | Undo and redo annotation edits through the editor's own commands |
| `Ctrl+P` | Print |

**Search.** Case-insensitive, whole-document, over the text layer. It is not incremental: press Enter to start. Matches are painted on the text layer (current match in a stronger colour). Status: "Match 3 of 12" or "No matches". Limits: stops after 5,000 matches without saying so; a scanned PDF with no text layer finds nothing.

**Editing and saving.** Editable when `allowEditing` is on, the file was sent as bytes (not streamed) and it is no larger than the smaller of 100 MB and the load limit. Saving (`Ctrl+S` or Save As; PDF has no Save button in the header) appends an incremental update, so every original byte stays untouched. Before writing, the page compares the result with the original in 4 MB steps and refuses a result that does not start with every original byte: "The saved PDF did not keep the original file intact, so nothing was written." There is no lossy-save warning. Underline and strikethrough cannot be saved into a password-protected PDF.

**Print, links, Ask AI.** Print hands the PDF itself (with annotations if editable) to your PDF application. Links: `#page=12`, `&search=word`, `&rect=x,y,w,h`; a missing page says "Could not find page N. The document has M pages." Ask AI sends the selected text with the page number. Page and zoom are remembered when the tab is hidden.

**Password.** Dialog "This PDF is password-protected". Cancelling ends on the preview page with "This PDF is password-protected and no password was entered."

**Hidden-content scan.** Annotations and their text, embedded files, JavaScript, launch, URI, remote and submit actions, XFA forms, layers switched off, document information and XMP metadata, form field values and tooltips, text drawn invisibly, in white, under 2 points, outside the page or on a hidden layer, and data after the end of the file. Not covered: text covered by an image or shape, contents of embedded files, and everything in an encrypted PDF.

**Limits.**

| Limit | Value |
|---|---|
| Load limit for bytes | `maxFileSizeMB`; a PDF above 32 MB is streamed and cannot be annotated |
| Edit limit | Smaller of 100 MB and the load limit; otherwise "Editing is off: this PDF is larger than N MB." |
| Engine start time | 20 seconds ("The PDF engine did not start. Reopen the file, or check the Ultimate Viewer log.") |
| Search matches | 5,000 |
| Hidden-content scan | 96 MB; streamed files are not scanned |
| Page tools | Refused for password-protected PDFs and PDFs over 100 MB or streamed |
| Safety | PDF scripts never run (scripting off, `isEvalSupported` false, XFA off). Links open outside the editor only for `https`, `http` and `mailto`. |

No signing, no character recognition, and rotation is not saved.

## 5.2 Word and text documents

### Word (`.docx`, `.dotx`, `.dotm`, `.docm`)

**Opens.** A zip containing `word/document.xml` is a Word file, whatever its name. Pages are drawn by the docx-preview library with formatting, tables, images, headers and footers. The page is scaled down (never up) to fit the window width. If the library cannot draw the file, the plain paragraphs are shown with the note "Showing the text only: the full layout could not be drawn." Invalid XML that Word accepts is repaired in memory. Macros are never run.

**Reading bar.**

| Control | What it does |
|---|---|
| Outline | Lists the headings (paragraphs whose Word style is a heading or title); press one to scroll to it. |
| Search in document | Finds text in the drawn paragraphs. Enter and Shift+Enter move between matches, **Match case** switches case sensitivity, `Ctrl+F` focuses the box. Matches are marked with the CSS Custom Highlight API. |
| Zoom out, zoom in, reset | 50, 75, 100, 125, 150, 200 and 300 percent; `Ctrl` or `Cmd` with plus, minus or 0. |
| Show comments, Show tracked changes | Redraw the page with comments or tracked changes. Off by default; refused while editing. |
| Theme | Match theme colours or original colours. |

**Editing** (opt-in with `ultimateViewer.editWordDocuments`, plus `allowEditing`). `.dotx`, `.dotm` and `.docm` are always read-only. When both settings are on, an **Edit** button appears in the header; it becomes **Preview** while editing.

| Control | What it does |
|---|---|
| Undo, Redo | Step through edits (`Ctrl+Z`, `Ctrl+Y`, `Ctrl+Shift+Z`) |
| Font Family | Arial, Inter, Roboto, Times New Roman, Courier New, Georgia, Verdana |
| Font Size | Small, Normal, Large, Huge (8, 11, 16, 24 points) |
| Bold, Italic, Underline, Strikethrough | Toggle the formatting of the selection (`Ctrl+B`, `Ctrl+I`, `Ctrl+U`) |
| Text Color | Colour of the selected text |
| Align Left, Center, Right, Justify | Paragraph alignment |
| Highlight Color, Bullet List, Numbered List | Disabled, with an explanation that the change could not be saved without changing the document |
| Save | Same as `Ctrl+S` |

The original package is kept. Saving replaces only `word/document.xml` inside the original zip; every other part keeps its exact bytes, and a save with no edits writes the original bytes. Parts shown with a striped edge are read-only and stay unchanged: fields, tracked changes, comments, footnotes, content controls, equations, text boxes, hyperlinks, headers and footers. Edits are written to the model about 800 ms after typing stops. Before writing, the edited XML is parsed; if it is not valid the save fails with "The edited document is not valid, so nothing was written."

**Links and Ask AI.** `#paragraph=5` and `#heading=Roadmap`. Ask AI sends selected text with the paragraph number and heading path. Print draws each page (landscape stays landscape).

**Hidden-content scan.** Hidden runs, tiny text, text coloured like its background, tracked changes, comments, headers and footers, remote templates, fields that run programs, and macros by name. Not covered: text covered by a shape, theme tints.

**Limits.**

| Limit | Value |
|---|---|
| Load limit | `maxFileSizeMB` |
| Editable file | 200 MB (zip reader input), 5,000 zip entries, 50 MB for `document.xml`, 200 levels of nesting, 100,000 paragraphs |
| Hidden-content scan | 128 MB |

No spell check, no comment editing, no picture editing.

### OpenDocument text (`.odt`), Rich Text Format (`.rtf`), EPUB (`.epub`)

| Type | What you see | Limits |
|---|---|---|
| `.odt` | Plain paragraphs in reading order in the document pane. Formatting, tables, images, headers and footnotes are not drawn; tracked changes, form controls and comments are skipped. | XML member 50 MB, 5,000 entries, 200 levels, input 200 MB. ODF 1.2 AES password files open read-only. |
| `.rtf` | Plain paragraphs of the body text. Font tables, colour tables, style sheets, pictures and list tables are skipped. Code page 1252 and Unicode escapes are decoded. | Nesting deeper than 200 levels stops the read. |
| `.epub` | The title (or "Untitled"), the author and each chapter in reading order as a section with a heading. Chapter HTML is cleaned (scripts, styles, forms and frames removed; links keep only `http`, `https`, `mailto`, `#`). Images, audio and video become their alternative text in brackets. | At most 5,000 chapters, 100 MB of text in all, 50 MB per chapter. The table of contents is not used. |

All three are read-only with the global header only. Print draws the paragraphs as a flowing document; Ask AI sends selected text with a paragraph number and heading path; there are no places to link to; Review changes compares paragraphs. An empty result shows "This document has no text."

### Email (`.eml`)

A text file is recognised as email from its first lines (a header name such as From, To, Subject, Date, MIME-Version, Message-ID, Received or Return-Path), so a message saved as `.txt` can also open here. The page shows, in order: the **subject** as a heading (or "(no subject)"), a header list (From, To, Cc, Date, each only when present, encoded words decoded), the **body** as preformatted plain text (the text part when both exist; HTML turned into text when it is the only part; quoted-printable and Base64 decoded) and an **Attachments** list of "name (type, size B)".

Limits: read-only; parts 5,000, nesting 10 levels, a header value 20,000 characters, file 200 MB. Attachment contents are never opened or saved. No remote or inline images, no reply or forward, no signature verification.

## 5.3 Spreadsheets and CSV

**Opens.** Eight extensions share one viewer: `.xlsx`, `.xls`, `.ods`, `.csv`, `.tsv`, `.xlsm`, `.xltx`, `.xltm`. The content decides for workbooks (a zip with `xl/workbook.xml`). CSV and TSV are told apart by name.

**The grid.** Only the cells on screen exist as page elements, so a sheet with a million rows opens as fast as a small one. Rows are 24 pixels and columns 100 pixels unless the file says otherwise. The grid has the role "grid", label "Spreadsheet grid". A cell shows at most 32,768 characters. The spreadsheet has no Edit button: it is editable as soon as it opens when the type and settings allow. A **formula bar** shows the active cell name and content; Enter writes the value to the active cell.

**Toolbar** (the editing groups are hidden in read-only mode; sort, filter, auto-fit, find, Save a copy as and search remain).

| Control | What it does |
|---|---|
| Undo, Redo | Up to 50 steps |
| Font Family, Font Size | Arial, Inter, Roboto, Segoe UI, Times New Roman, Courier New, Georgia, Verdana; sizes 8 to 24 |
| Bold, Italic, Underline, Strikethrough | Toggle for the selected cells (`Ctrl` or `Cmd` with B, I, U) |
| Text Color, Fill Color | Font colour and solid fill |
| Align Left, Center, Right; Text Wrap | Alignment and wrapping |
| Merge Cells | Merges or unmerges the selected range; refused while a sort or filter is active |
| Insert row above or below, Delete selected row | Delete removes every selected row as one undo step |
| Insert column left or right, Delete selected column | Row and column changes drop any active sort and filter |
| Sort ascending, Sort descending | Sorts the view by the active cell's column; the file is not changed |
| Freeze header row | Keeps row 1 in view while scrolling |
| Filter this column | Shows only rows whose cell in the active column contains the typed text; the status bar shows "N of M rows shown" |
| Clear filters | Clears sort and filter |
| Auto-fit column width | Fits the selected columns (up to 256) to the longest text in the first 5,000 rows; double-clicking a column header edge fits one |
| Find and replace | Opens the panel (`Ctrl+F`, `Ctrl+H`) |
| Save a copy as | A menu: CSV, TSV, XLSX, JSON, never the file's own format |
| Edit in VS Code | CSV and TSV only: opens the text editor |
| Search data in sheet... | Search box |
| Profile | Data profile panel |
| Format | CSV and TSV only: encoding, separator, quote and header row |

**Status bar.** The selected range ("Selected: B2:D9"), and when more than one cell is selected: Count, Sum, Avg, Min, Max (rounded to 3 decimals; Sum, Avg, Min and Max only when at least one selected cell is a number). Selections over 20,000 cells show "Calculating..." and are counted in slices. Sheet tabs appear when there is more than one sheet.

**Keys.**

| Key | What it does |
|---|---|
| Arrow keys | Move the active cell; with `Shift` extend the selection |
| `Ctrl`+Arrow | Jump to the edge of a block of data |
| Home, End | First, last column of the row |
| `Ctrl+Home`, `Ctrl+End` | First cell, last cell of the data |
| Page Up, Page Down | One screen |
| `Ctrl+A` | Select every cell |
| Tab, `Shift+Tab` | Next, previous cell |
| Enter | Start editing the active cell; while editing, Enter saves and moves down, Escape cancels |
| Delete, Backspace | Clear the selected cells |
| Double-click | Start editing the cell |
| `Ctrl+C`, `Ctrl+X`, `Ctrl+V` | Copy, cut, paste tab-separated text (cells with tabs, quotes or line breaks are quoted); paste is refused in read-only mode |
| `Ctrl+Z`, `Ctrl+Y` | Undo, redo through the editor's Edit commands |
| Drag, `Shift`+click | Select a range; the grid scrolls on its own at the edge |
| Click a column letter or row number | Select the whole column or row |
| Drag a header edge | Resize (columns not below 40 pixels, rows not below 18) |

Typing does not start an edit; use Enter or double-click.

**Search.** Case-insensitive, as part of a cell's text, in every cell of the current sheet as you type. Matching cells are highlighted. Enter moves to the next match and wraps; `Shift+Enter` the previous. Status: "Match 2 of 14 (14 matches)", "No matches", "200000+ matches", "Searching... N%". Limits: 200,000 matches; sheets over 20,000 rows search in slices.

**Find and replace.** A panel with **Find**, **Replace with**, **Match case**, **Entire cell**, a "Look in" list (This sheet or All sheets, shown when the workbook has more than one sheet) and the buttons **Previous**, **Next**, **Replace**, **Replace all**, **Close**. Replace all is one undo step. Matching is literal text. A formula cell can be found but is never replaced. More than 250,000 changed cells are refused. With a sort or filter active it asks you to clear them first. Read-only files can be searched but not replaced.

**Save a copy as.** Writes the sheet on screen as a new file through the Save dialog; the original is unchanged. When the conversion loses something, a dialog "Save a copy as {format}?" lists it.

| From | To | What is lost |
|---|---|---|
| XLSX | CSV, TSV, JSON | Number and date formats, fonts, colours, borders, column widths, merged cells; formulas are written as their last calculated values; only the current sheet is written |
| XLS, ODS | XLSX, CSV, TSV, JSON | Formatting and formulas (these files are read as values only) |
| CSV, TSV | XLSX, TSV or CSV, JSON | Nothing, so no dialog |

JSON is a list of objects whose keys are the first row. Limits: a text table over 1 MiB converts to CSV or TSV at any size and to XLSX or JSON up to 500,000 cells.

**Cell values and editing rules.** A plain decimal number is stored as a number; "007", "0x10" and "1e3" stay text. Text starting with `=` is stored as a formula. The viewer does not calculate formulas: a formula cell shows the result stored in the file, or `=FORMULA` text when there is none. Dates are shown as ISO text. Leaving an edited cell unchanged does not mark the file as changed.

**By type.**

| Type | Read how | Edit and save |
|---|---|---|
| `.xlsx` | ExcelJS (hardened build); SheetJS shows values only if ExcelJS cannot read it. All sheets, cell formatting, borders, merged cells, column widths and row heights. | Editable. Saving rewrites the workbook (lossy); with `confirmLossySave` on, a modal asks "Save over the original XLSX file?..." with **Save** and **Save As Copy**. |
| `.xls` | SheetJS; values only, no formatting | Read-only |
| `.ods` | Values of each table (256 sheets at most); no formatting | Read-only |
| `.xlsm`, `.xltx`, `.xltm` | Same grid as `.xlsx`; the macro part is never read or run | Read-only |
| `.csv`, `.tsv` | Text: UTF-8, UTF-16 when a byte order mark says so, Windows-1252 when not valid UTF-8; first sheet "Sheet1" | Editable. Saved as text with the original encoding mark and line ending. No lossy warning. |

**CSV and TSV details.** Files up to 1 MiB load as a one-sheet workbook with the full toolbar. Files over 1 MiB open as a "text table": only a row index is built (one 32-bit offset per row), formatting and row or column changes are off, and saving writes every untouched row byte for byte. The **Format** panel sets encoding (including GBK, Shift_JIS, Big5, EUC), separator (automatic detection looks at the first 30 lines among comma, semicolon, tab and pipe), quote and header row; any non-default choice shows the file read-only and leaves the file on disk unchanged. The **Profile** panel reads the first 100,000 rows and reports, per column, type, values present, missing (count and percent), distinct values (lower bound `>= 5,000` past the cap), smallest and largest; it uses 2,000,000 cells and 500 columns at most.

**Links, print, Ask AI.** `#Sheet1!B7`, `#'My Sheet'!B7:D9`, `#sheet=Sales&cell=B7`; `#row=3&column=2` for CSV and TSV. Print draws the sheet as on screen (current sort and filter) with column letters and row numbers, landscape above 8 columns. Ask AI sends the selected cells as tab-separated text with the sheet name and A1 range.

**Limits.**

| Limit | Value |
|---|---|
| Load limit | `maxFileSizeMB` |
| Inflated size of an xlsx package | 512 MB |
| Rows and columns of CSV and TSV | 1,048,576 rows (a longer file shows the first 1,048,576 and is read-only) and 16,384 columns |
| Cells per command (copy, cut, paste, delete, format) | 250,000 |
| Print | 20,000 rows and 60 columns |
| Snapshots for row, column and merge undo | 64 MB |

## 5.4 Presentations

**Opens.** `.pptx`, `.pptm`, `.ppsx`, `.potx` (a zip with `ppt/presentation.xml`) and `.odp`. All are read-only. Macros are never run.

**PowerPoint viewer.** Every slide is a scaled card, one under the other, in a region labelled "Slides"; each card is a group labelled "Slide N of total".

| Control | What it does |
|---|---|
| Previous slide, Next slide | Move between slides |
| Slide number box | Enter jumps; a number past the end stops at the last slide |
| Zoom out, reset, zoom in | 50 to 200 percent of the 960 pixel base width |
| Keys | PageDown, PageUp move one slide; Home, End go to the first and last; `Ctrl` or `Cmd` with plus, minus or 0 change the zoom |

What is drawn: text shapes at their position with fill, alignment, anchoring and size (18 pt default, 32 pt for titles), font colours from the slide, layout and theme (lifted to 4.5:1 contrast when hard to read); PNG, JPEG, GIF, WebP, SVG and BMP pictures with their alternative text; tables with spans and fills; grouped shapes; solid and theme-colour backgrounds; a collapsed **Speaker notes** block under a slide that has notes. Anything else (charts, SmartArt, embedded objects) is a box "Unsupported content: {name}"; a slide that cannot be drawn is a card "Slide {n} could not be displayed". File text is inserted as text, never as HTML.

**OpenDocument presentation (`.odp`).** One card per slide with the slide title as a heading and the slide's paragraphs. Only text: no shapes, pictures, backgrounds or speaker notes. At most 5,000 slides.

**Other behaviour.** Links: `#slide=3` (PowerPoint only; "Could not find slide N. The deck has M slides."). Ask AI sends selected text with its slide number. Review changes compares text per slide. Password-protected decks ask for the password (Office encryption; ODF 1.2 AES for `.odp`) and open read-only. Print is not available for PowerPoint types; `.odp` prints as a flowing document.

**Limits.** Load limit and a 200 MB parser input cap. The viewer has no slide-count cap; the headless reader stops at 1,000 slides. No slide show mode for PowerPoint files (only Markdown has Slides), no transitions or animations, no editing. Hidden-content scan covers hidden slides, speaker notes, hidden and off-slide shapes, white, same-colour and tiny text, alternative text, comments, layouts and masters, click actions that launch programs, embedded objects, macros, external links and document properties; not text covered by another shape, gradient or picture backgrounds, text inside charts and images, animations that hide text, or macro code.

## 5.5 Markdown

**Opens.** `.md`, `.markdown`, and `.mmd` and `.mermaid` (a standalone Mermaid file is wrapped in one `mermaid` block and drawn read-only). A text file with a Markdown extension is treated as Markdown whatever its content.

**Rendered view.** Rendering is done by the marked library with GitHub-style rules; every piece of HTML then passes through DOMPurify.

| Feature | Behaviour |
|---|---|
| Headings | GitHub-style ids; in-page `#heading` links scroll to the heading |
| Table of contents | A collapsible "Table of contents" beside the text, shown when the document has more than one heading; the heading in view is marked current |
| Front matter | A leading `---` block of simple `key: value` lines shows as a collapsed "Front matter" table; it is parsed, never evaluated |
| Code highlighting | highlight.js; token colours are corrected to a 4.5:1 contrast with the code background |
| Maths | KaTeX: inline `$x^2$`, display `$$ ... $$`, fenced `math` blocks |
| Mermaid diagrams | Fenced `mermaid` blocks drawn with security level "strict" in the editor's colours; a failing diagram shows its source and "Diagram could not be drawn: {reason}" |
| Graphviz diagrams | Fenced `dot`, `graphviz`, `gv` blocks, laid out by a WebAssembly build of Graphviz; a DOT source above 64 KB is refused |
| PlantUML | Kept as code with a note, because PlantUML needs Java or a server |
| Images | Only `data:image/...` pictures are drawn; every other image becomes a placeholder "Image not shown" with the alternative text and path, because nothing is fetched |
| Links | `http` and `https` links open in the browser after the host checks them; `#` links scroll; relative file links and other kinds do nothing |
| Raw HTML | Cleaned: `style`, `form`, `input`, `button`, `textarea`, `select`, `iframe`, `object`, `embed` tags and `style` attributes are removed |

**Edit mode.** **Edit** switches to a plain text box labelled "Markdown editor"; **Preview** returns. The edit toolbar: Undo, Redo, Bold (`**`), Italic (`*`), Strikethrough (`~~`), Inline Code, Heading 1 to 3, Insert Link, Insert Blockquote, Bullet List, Numbered List, Insert Table. Keys: `Ctrl+Z`, `Ctrl+Y`. Saving writes the text as typed and restores the original byte order mark and dominant line ending; invalid UTF-8 is read as Windows-1252.

**Export menu.** HTML page (`.html`), PDF document (`.pdf`), Word document (`.docx`), built from the current text including unsaved edits. One export runs at a time. A progress bar reports each step, and the Save dialog opens next to the source file.

| Export | Result |
|---|---|
| HTML | A standalone file with no scripts and no remote resources, light by default and dark when the reader's system asks for it. Embeds the Bengali font when the text has Bengali. Title and author from the front matter or the file name. |
| PDF | Built one page at a time. Pages are pictures (text cannot be selected). A4, or Letter for en-US, en-CA, en-PH, es-MX, es-US, fil and tl. Margins 14 mm top and bottom, 12 mm sides. A **Cancel** button is shown. |
| Word | Real Word structures: headings, lists up to 8 levels, tables with alignment, code with a grey fill in Consolas, images up to 600 pixels wide. |

Limits: Word 60,000 elements, 40 MB of images, a code block of 20,000 lines; Mermaid and Graphviz diagrams become PNG pictures of at most 4,096 pixels on a side; PDF 2,000 pages, 150 MB of page images, 250,000 elements.

**Slides.** **Slides** splits the document at horizontal rules and at level 1 and 2 headings (not inside code fences or maths). Speaker notes (a "Note:" line or an HTML comment starting "notes:") are removed and never shown. At most 500 slides. The slide show is a full-window modal labelled "Slide show" with **Previous slide**, **Next slide**, **Full screen (F)**, **Close slide show (Escape)**, "Slide N of total" and a progress bar. Keys: Right, Down, Page Down, Space, Enter go forward; Left, Up, Page Up, Backspace go back; Home, End; F; Escape; Tab stays inside the dialog. Content scales to fit, never below 55 percent.

**Other behaviour.** Print draws the rendered document (250 pages at most). Links: `#L40`, `#L40-52`, `#line=40`, `#heading=Roadmap` (in edit mode a line is selected; in the preview the block is scrolled to the top and outlined for about two seconds). Ask AI: heading path in the preview, start and end line in the editor. Review changes: lines. Hidden-content scan: HTML comments, hidden elements and styles in embedded HTML, white or same-colour text, link text against link target, `data:` and `javascript:` addresses, image alternative text, collapsed blocks, unused link definitions, front matter, invisible and direction characters, instruction-like wording; not colours from style sheets or classes, or text hidden by scripts.

**Limits.** Load limit and no separate Markdown size cap. Local images are not shown. No live preview next to the editor. No find box in the rendered view. The check boxes of task lists are not drawn (derived from the removed `input` tag; the render was not run).

## 5.6 Images

**Opens.** Fifteen extensions: `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.bmp`, `.ico`, `.avif`, `.svg`, `.apng`, `.cur` are drawn by the editor's web engine; `.tif`, `.tiff`, `.psd`, `.icns` are decoded by the viewer first and drawn in the same pane. The first bytes decide the kind, not the name.

**Pane controls.**

| Control | What it does |
|---|---|
| Zoom Out, zoom label, Zoom In | Divide or multiply by 1.25; range 5 to 3,200 percent |
| Fit | "Fit to window"; a small picture is never enlarged past 100 percent; the start view |
| 1:1 | Actual size, 100 percent, centred |
| Size | The picture's size in pixels |
| Details | "Show photo details" panel |

| Key or gesture | What it does |
|---|---|
| Arrow keys | Pan by 40 pixels |
| `+` or `=`, `-`, `0` | Zoom in, zoom out, fit |
| `Ctrl` or `Cmd` + wheel | Zoom by 10 percent a step |
| Drag | Pan (mouse or finger) |

When each picture pixel covers two or more screen pixels the picture is drawn without smoothing, so pixel art stays sharp. The zoom is remembered when the tab is hidden.

**Details panel.** Format, dimensions, and for JPEG the EXIF block: camera, lens, date taken, exposure, aperture, ISO, focal length, pixel size and software ("No photo details in this file" when none).

**Per type.**

| Type | Behaviour | Limits |
|---|---|---|
| PNG, JPEG, GIF, WebP, BMP | Standard image element; how an animated GIF or WebP plays is decided by the editor's web engine (not verified); no pause button | Streamed above 32 MB |
| ICO, CUR | The engine draws the icon or cursor; no picker for sizes inside the file | CUR is accepted when the name ends in `.cur` and the header says type 2 |
| APNG | A PNG found by its signature; an animation plays if the engine supports it | |
| AVIF | Drawn if the engine can; otherwise "The browser could not draw this image." | HEIC and HEIF are not treated as AVIF |
| SVG | Drawn as a picture from a blob of type `image/svg+xml`, so scripts, event handlers and external fetches never run | |
| TIFF | Decoded off the page thread in a worker (utif2) and drawn as PNG. A **Page** picker appears when the file has more than one page; the Details panel adds per-page tags. | 256 MB; 100 megapixels per page; 2,000 pages; 60 seconds decode time |
| PSD | The merged (flattened) image the file stores; layers are listed read-only in Details with colour mode, bit depth and channels. A PSD saved without a merged image says "This file has no merged image. Save it again in Photoshop with Maximize Compatibility on." | 256 MB; 50 megapixels; 60 seconds |
| ICNS | An **Icon size** picker lists every icon, largest first; entries that cannot be shown are marked with the reason | 64 MB; 256 chunks |

**Other behaviour.** Images above 32 MB are streamed and not limited by `maxFileSizeMB`. Print draws one page, scaled to fit A4, never enlarged beyond its own size; a decoded TIFF, PSD or ICNS is scaled to at most 4,096 pixels on a side. Ask AI sends the picture's size and no pixels. No places to link to. Review changes compares PNG, JPEG, GIF, WebP and BMP pixel by pixel (SVG as text lines). Hidden-content scan covers metadata text fields, comments, PNG text chunks, GPS presence and data after the end marker for PNG, JPEG, GIF and WebP; not text drawn into pixels, steganography, or metadata of TIFF, HEIC, AVIF, BMP and ICO.

## 5.7 Audio and video

**Opens.** Audio: `.mp3`, `.wav`, `.ogg`, `.flac`, `.m4a`, `.aac`, `.aiff`, `.amr`. Video: `.mp4`, `.mov`, `.webm`. The content decides (MP3 by an `ID3` tag or frame sync; WAV by `RIFF`/`WAVE`; MP4 and MOV by the `ftyp` box; WebM by the EBML signature, which `.mkv` shares).

**What you see.** The editor's own audio or video player with its built-in controls, in a container. Playback never starts by itself. An audio file also shows a large music-note badge above the player. FileGrix adds no buttons or keys of its own.

**Streaming.** Audio and video are always streamed from disk by address, so they are not limited by `maxFileSizeMB` and a large file does not pass through memory. On a virtual file system streaming is not possible: the bytes are sent and the load limit applies. When the viewer is replaced, playback is paused and the source released.

**Limits.** Whether a file plays depends on the codecs of the editor's web engine; if it cannot play the file the preview page opens with "The player could not play this file." FileGrix converts nothing. No playlist, no speed control or captions beyond what the engine's player gives, no waveform, no tag view. Print, Ask AI, links and Copy link are not available. Streamed files are not scanned for hidden content. Review changes compares bytes up to 16 MB, otherwise size and a hash.

## 5.8 Archives and packages

**Opens.** Twenty-nine extensions in one viewer: ZIP and zip-based packages `.zip`, `.jar`, `.war`, `.apk`, `.vsix`, `.whl`, `.nupkg`, `.xpi`, `.ear`, `.aar`, `.crx`, `.cbz`, `.kmz`, `.ipa`, `.appx`, `.msix`; `.tar`; `.gz`, `.tgz`; `.zst`, `.tzst`; and `.7z`, `.rar`, `.cab`, `.xz`, `.txz`, `.bz2`, `.tbz2`, `.tbz`. The kind is decided by content (signatures). An archive is a file that holds other files. FileGrix lists and previews entries; nothing is run, and symbolic links are shown but never followed.

**Panels and controls.**

| Control | What it does |
|---|---|
| Back | Goes up one level after opening an archive inside an archive |
| Breadcrumb | The chain of archive names, joined with " > " |
| Status line and Cancel | "Reading the archive..." with a percent for zstd and gzip; **Cancel** while a 7z, RAR, CAB, XZ or BZ2 file opens |
| Notice | "This archive is encrypted. Passwords are not supported in this version." |
| File tree | Alphabetical list; folders are labels, each file is a button; shows name, size and date; the selected row is marked current |
| Badges | "symlink", "unsafe path" (climbs out of its folder or starts at the root), "duplicate name" (only the first can be opened) |
| Preview pane | A selected file shows here |
| Text preview | The first 256 KB of the entry as UTF-8, cut to 50,000 characters, followed by "--- PREVIEW TRUNCATED ---" |
| Image preview | PNG, JPEG, GIF, SVG and WebP entries up to 20 MB are drawn as pictures |
| Open as archive | Opens a nested archive as a new level |
| Search box | Filters entries (`#zip-search`) |
| Checkboxes, **Extract selected**, **Extract all**, **Cancel** | Extraction to disk (below) |

Keys: Tab to the tree, Enter or Space on a file button. There are no shortcuts of the viewer's own.

**Formats.**

| Format | How it is read |
|---|---|
| ZIP family | JSZip |
| TAR | The viewer's own reader (long names, header checksums checked) |
| GZ, TGZ | Built-in gzip; if the result is a tar its entries are listed, otherwise the inflated file opens as the file it is |
| ZST, TZST | fzstd; same rule |
| 7Z, RAR, CAB, XZ/TXZ, BZ2/TBZ2/TBZ | libarchive 3.7.2 compiled to WebAssembly, in a worker that can be ended at any time |

**Extraction.** Extract selected, Extract all or the highlighted row: one file asks with a Save dialog; several files ask for a folder and write into `<folder>/<archive name>/`; if that folder exists and has content, a modal asks **Merge** or **Replace** (the old folder is moved to the trash first), and Cancel writes nothing. Folders, symbolic links, special files, repeated names and unsafe names (empty, absolute, containing `..`, control or direction characters, characters Windows forbids, reserved device names, names ending in a dot or space) are not written and are listed as skipped. The result reports the count written, the count skipped and the first 20 reasons.

**Passwords.** ZIP: ZipCrypto and WinZip AES (128, 192, 256 bit); opens read-only. 7Z and RAR: not supported; an archive with readable names lists its entries with the notice above and reading an entry fails with "This item could not be read. The archive may be encrypted (passwords are not supported) or damaged."

**Limits.**

| Limit | Value |
|---|---|
| Archive file | 200 MB for the libarchive formats and the viewer's parsers, plus `maxFileSizeMB` |
| Entries | 5,000 for tar, the libarchive formats and archives opened inside another archive |
| Sum of declared sizes | 1,024 MB for the libarchive formats and nested archives (zip bomb guard, checked before inflating) |
| Inflated size | gzip 100 MB; zstd 64 MB |
| One entry read for preview | 32 MB for libarchive formats; 256 KB text; 20 MB images |
| Nested archive | 64 MB per level, 3 levels |
| Open and read time (libarchive formats) | 30 seconds each |
| Entry name | 1,024 characters; control and direction characters made visible |
| Extraction | 5,000 entries, 64 MB per entry, 256 MB per request, 30 seconds per entry read |

Single `.xz` and `.bz2` files that are not tar archives are refused with a message; zip64 archives with a password are refused. No search inside entries, no archive creation or editing, no ISO, DMG, DEB or RPM. Print and export are not offered. Links: `#entry=src/a.txt`. Ask AI sends selected preview text with the entry name. Hidden-content scan covers entry names only (hidden dot entries, paths that climb out of the folder, links, nested archives, very long names, control and invisible characters, duplicate names, encrypted entries); not entry contents.

## 5.9 Databases (SQLite)

**Opens.** `.db`, `.sqlite`, `.sqlite3`, `.db3`, `.s3db`, `.sl3`, `.gpkg`, `.sdb`. The first 16 bytes must be `SQLite format 3` followed by a zero byte, so a renamed database also opens. GeoPackage spatial tables appear as ordinary tables (geometry columns as BLOB). The database is opened with sql.js (SQLite as WebAssembly) inside a worker that can be ended at any time, with `PRAGMA query_only = ON`. Nothing can be written and nothing is saved.

**Object list.** A filter box ("Objects"), then lists of **Tables**, **Views** and **Indexes** (internal `sqlite_` tables are hidden). Row counts of the first 200 tables are filled in the background and stop at 1,000,000 ("1,000,000+"). At most 1,000 objects are shown and 5,000 are read.

**Tabs** (Left, Right, Home, End move between them).

| Tab | Contents |
|---|---|
| Data | A **Filter** box (all columns, up to 100 columns, applied 350 ms after typing or on Enter); **Previous page**, **Next page** and "Rows 1 to 100 of 12,345"; **Rows per page** 50, 100 (default) or 250; **Export CSV** (the table with the current filter and sort, at most 100,000 rows and 32 MB); a grid named "Table rows" where a click on a column title sorts (ascending, descending, none; at most 200 columns shown). A click on a cell opens a panel with the full value (up to 20,000 characters), **Copy cell**, **Copy row**, **Close**. A text cell holding complete JSON is shown formatted with a toggle for the raw text. A BLOB shows its size and type; PNG, JPEG, GIF, WebP or BMP BLOBs up to 1 MB are drawn; every BLOB gets a hex preview of its first 256 bytes. |
| Schema | For the selected object: type, definition (the `CREATE` text, up to 100,000 characters), Columns (name, type, not null, default, primary key), Foreign keys and Indexes |
| SQL | A statement box; **Run** (`Ctrl+Enter` / `Cmd+Enter`); **Cancel** while running; **Time limit** 2, 10 (default), 30 or 60 seconds; **Export CSV** of the result (at most 100,000 rows); the message "N rows in M ms" |
| Info | Page size, pages, size of all pages, unused pages, text encoding, user version, application ID, schema version, journal mode, and a **Run integrity check** button |

**Grid keys.** Arrows, Home, End, `Ctrl+Home`, `Ctrl+End`, Page Up, Page Down; Enter opens a cell; Space or Enter on a header sorts; `Ctrl+C` copies the cell; `Ctrl+Shift+C` copies the row.

**SQL rules.** One statement at a time, and it must read: `SELECT`, `WITH`, `VALUES`, `EXPLAIN` of those, or a PRAGMA that only reads (for example table_info, index_list, foreign_key_list, integrity_check, page_count). A PRAGMA with `=` is always refused. Writes (INSERT, UPDATE, DELETE, ATTACH, DROP, CREATE, ALTER, VACUUM, transactions, LOAD_EXTENSION) are refused with "This viewer is read-only. {word} is not allowed."

**Other behaviour.** Links: `#table=orders` and `#table=orders&row=10`. Ask AI sends selected cells with the table name and row range. Review changes compares the schema and per-table row counts. Hidden-content scan covers header-level facts only (application_id, user_version, internal tables, views and triggers in the schema list, the write-ahead logging flag); table contents are not scanned and a `-wal` file is not read.

**Limits.**

| Limit | Value |
|---|---|
| Database file | 200 MB (the whole file is held in memory), and `maxFileSizeMB` |
| Opening time | 120 seconds |
| Count of one table | 5 seconds, capped at 1,000,000 |
| Result rows shown | 10,000; a 16 million character result cap |
| Export | 100,000 rows, 32 MB |
| Statement length | 100,000 characters |

No editing, no multi-statement scripts, no SQLCipher databases, no `-wal` merging, no ER diagram. Print is not available.

## 5.10 Columnar and line data (Parquet, Arrow, Feather, Avro, JSON Lines)

**Opens.** `.parquet`, `.parq`, `.pq`, `.arrow`, `.feather`, `.arrows`, `.avro`, `.jsonl`, `.ndjson`. Content decides: `PAR1` (or `PARE` for encrypted) is Parquet; `ARROW1` is Arrow IPC (also Feather v2); `Obj` plus byte 1 is Avro; an Arrow stream is found by four `FF` bytes and the `.arrows` extension. The viewer is read-only; nothing is saved.

**The table.** Only the rows near the window are read, so a file of hundreds of millions of rows costs the same memory as one of ten. Rows are 26 pixels and columns 170 pixels. Cells show at most 160 characters; null shows "null". The first column is the row number, then the first 64 columns ("Showing the first 64 of N columns. Use Columns to choose others.").

**Toolbar** (label "Data table toolbar").

| Control | What it does |
|---|---|
| Summary | "{rows} rows, {cols} columns" |
| Schema | A side panel "Schema and file details": file facts, a column table (cut at 5,000 entries), key-value metadata (200 entries), row groups (Parquet) or record batches (Arrow), first 200 listed |
| Columns | A menu "Visible columns" with a checkbox per column, **Show all** and **First 64** |
| Go to row | A number box and **Go** |
| Rows to export | One row (`7`) or a range (`1-1000`, `1:1000`) |
| Export CSV, Export JSON | Save the chosen rows (all visible columns); at most 100,000 rows |
| Copy row | Copies the active row as JSON |
| Filter all rows | A search box, shown only for small tables |
| Profile | Panel of type, values present, missing, distinct, smallest and largest per shown column (100,000 rows, 2,000,000 cells, 5,000 distinct values per column, 500 columns) |

**Grid keys.** Arrow keys; Page Up, Page Down; Home, End; `Ctrl+Home`, `Ctrl+End`; Enter or double-click opens the row details; Escape closes them; `Ctrl+C` copies the active cell's value; a click on a column title sorts (small tables only).

**Sorting and filtering** need every row in memory, so they exist only up to 100,000 rows and 4,000,000 cells; larger files say so.

**Row details panel.** A tree of the row: lists, maps and structs open with arrows; up to 500 items per level and 24 levels deep; each value has a **Copy** button; strings are cut at 2,000 characters with **Show all** (cut at 1,048,576 characters); **Copy row**; **Close**.

**Formats.**

| Format | Reader and support |
|---|---|
| Parquet | hyparquet. Compression: uncompressed, SNAPPY, GZIP, BROTLI, ZSTD, LZ4, LZ4_RAW. Encrypted files are refused. |
| Arrow, Feather v2, Arrow stream | apache-arrow. A file cut short shows only the complete blocks. |
| Avro | The viewer's own reader. Codecs null, deflate, snappy. Any other codec is refused with a message. |
| JSON Lines | One row per non-blank line; columns are top-level keys in first-seen order; a line that is not an object goes in a `value` column; a line that is not valid JSON is skipped and counted (the Schema panel lists the first 20); numbers are doubles. |

**Limits.**

| Limit | Value |
|---|---|
| File size | `maxFileSizeMB`; these extensions are not streamed |
| Parquet footer | 16 MB |
| One decompressed Parquet page or Avro block | 64 MB, checked before inflating |
| Schema | 50,000 elements, 32 levels, 20,000 columns |
| Row groups, batches, blocks | 2,000,000; 1,000,000; 4,000,000 |
| Rows a file may claim | 10 billion |
| Cells decoded for one row group | 12,000,000 |
| JSON Lines | 256 MB, 1,000,000 rows, 500 columns, 4,000,000 characters per line |
| Export | 100,000 rows |

A file that cannot be shown opens a panel "This file cannot be shown" with a summary line (for example that the file is cut short, internally inconsistent, passes a safety limit, is encrypted or uses an unsupported compression) and "The file was not changed." Print, links and the hidden-content scan are not available. Ask AI sends selected text with the row range. Review changes compares bytes. Read-only; nested data is shown as text and in the details tree; no charts, no SQL, no joins.

## 5.11 Fonts

**Opens.** `.ttf`, `.otf`, `.woff`, `.woff2`, `.ttc`. Content decides (`wOFF`, `wOF2`, `ttcf`, `OTTO`, `true` or `00 01 00 00`; at least 12 bytes). A renamed font opens too.

**Tabs** (a tab list "Font views"; Left, Right, Home, End).

| Tab | Contents |
|---|---|
| Specimen | A text box (default "The quick brown fox jumps over the lazy dog. 0123456789", at most 5,000 characters), a slider "Size in pixels" (8 to 200, default 48), a slider "Weight" (100 to 900; replaced by the font's own weight axis when it has one) and one slider per variable-font axis (up to 16) |
| Glyphs | A grid of every glyph (up to 65,535) drawn as vector outlines; a listbox with arrow, Page Up, Page Down, Home and End keys; a detail line with glyph index, name, Unicode code points (up to 8) and advance width |
| Characters | Every character the font maps (up to 200,000) as a listbox. For WOFF2 and TTC (no character map) a "Unicode block" select with named blocks. |
| Details | Names (family, style, full name, PostScript name, version, designer, manufacturer, copyright, trademark, licence, licence address, description), outline type (CFF or TrueType), glyph and character counts, units per em, ascender, descender, line gap, cap height, x-height, weight class, variable axes, scripts, and "OpenType features" with readable names. The first row is always "File size". |

The browser draws the specimen from a blob of the file. opentype.js, loaded on first use, reads names and outlines for TTF, OTF and WOFF. For WOFF2 and TTC the viewer shows the container header (Format, Version, Outlines, Tables, "Size when unpacked") and a character map drawn by the browser; names, licence, scripts and features cannot be read from those containers.

**Limits.** 64 MB (and `maxFileSizeMB`); 65,535 glyphs claimed. Every read of font data is guarded because the file is hostile input; a broken table gives empty details, not a crash. Read-only, no toolbar. Print, Ask AI, links and the hidden-content scan are not available. No font comparison, installation or export.

## 5.12 Diagrams and notebooks

### draw.io (`.drawio`, `.dio`, `.drawio.xml`)

**Opens.** A text file with `<mxfile` or `<mxGraphModel` in its first 4,096 bytes is a draw.io diagram, whatever its name. Diagrams are drawn by FileGrix's own offline renderer; no draw.io code and no network are used. A packed page is inflated by fflate.

**Toolbar** ("Diagram controls").

| Control | What it does |
|---|---|
| Page tabs | One tab per page (up to 100) |
| Zoom Out, zoom label, Zoom In | Divide or multiply by 1.25; range 5 to 800 percent |
| Fit | Fit to window; never enlarges beyond 100 percent |
| 1:1 | Actual size |
| Search in diagram... | Searches the text of shapes and connector labels of the current page as you type |
| Previous match, Next match, count | Enter and `Shift+Enter` in the box also move; the match is outlined and centred |
| Export SVG | Saves the current page as SVG through the Save dialog |
| Approximations | A collapsible list of what was drawn less exactly |

**Drawing area.** Arrow keys pan by 40 pixels; `+`, `-` zoom; `0` fits; `Ctrl` or `Cmd` + wheel zooms by 10 percent; drag pans.

**Drawn:** rectangles, rounded boxes, ellipses, rhombus, triangles, cylinders, clouds, notes, actors, swimlanes, hexagons, parallelograms, trapezoids, process, step, document and folder shapes, cards, text, lines and embedded images; fills, strokes, dashes, opacity, rotation, rounded corners, font style, alignment, hidden cells, and edges with arrowheads and labels. **Approximated** (listed in the viewer): stencil shapes are plain boxes, elbow routing is approximated, curved edges are straight, gradients are flat, shadows are not drawn, images not embedded as data are not drawn, some arrowheads are drawn as the classic arrow.

**Limits.** File 20 MB; one packed page inflated 32 MB; 20,000 cells per page; 100 pages; labels 5,000 characters and 200 lines; nesting 50 levels. The SVG is cleaned by DOMPurify. Files that declare a DTD or entities are refused. Read-only. Print and links are not available. Ask AI works on selected text. Hidden-content scan: `.drawio` and `.dio` as plain text; `.drawio.xml` as XML. No editing, layers panel, links between pages or animations.

### Jupyter notebooks (`.ipynb`)

**Opens.** A JSON file with a `cells` list. Notebooks are drawn and **never run**: no code executes, no kernel starts, no widget or script in an output runs. Older notebooks (nbformat 3) are read.

**Controls** ("Notebook controls").

| Control | What it does |
|---|---|
| Outline | Lists the headings of all Markdown cells; each is a button that scrolls to its cell |
| Collapse all outputs, Expand all outputs | Close or open the output of every code cell |
| Summary | "N cells, M code, python, nbformat 4" |
| Notice | "Only the first 5000 cells are shown; N more are not drawn.", "This notebook has no cells." |
| Hide output / Show output | One toggle per code cell with output |

Each cell is a list item labelled "Markdown cell N", "Code cell N" or "Raw cell N". The notebook is drawn in slices of about 40 ms. Markdown cells use the same safe renderer as `.md` files (without Mermaid and Graphviz). Code cells are highlighted with highlight.js using the notebook's language.

**Outputs.** The richest safe form is chosen in the order HTML, SVG, PNG, JPEG, GIF, Markdown, LaTeX, JSON, plain text. Text and tracebacks show ANSI colours as styled text (first 20,000 characters, **Show all** adds the rest to 2,000,000). HTML is sanitised (scripts, styles, forms, frames, media and more removed). SVG is sanitised. PNG, JPEG and GIF are checked by signature and size. JSON is a tree (5,000 entries, 12 levels). Interactive output (JavaScript, widgets) shows "Interactive output (JavaScript or a widget) is not run in this viewer."

**Limits.** File 50 MB; 5,000 cells; 500 outputs per cell; images 10 MB each, 64 MB per notebook, 64 million pixels; HTML and SVG outputs 2 MB; JSON output 1,000,000 characters. Read-only. Print, links and per-cell copy are not available. Ask AI sends selected text with the cell number and type. No search inside the notebook. The viewer redraws on a theme change.

## 5.13 The hex view

**Opens.** Any file, read-only. It is never chosen by extension or content. It opens through **Open as Hex**, the **Open in hex view** button, a link to a byte offset, or a remembered choice for the tab. Only the visible rows are in the page, and scrolling is scaled so a file of hundreds of megabytes stays reachable.

**Toolbar** ("Hex view controls").

| Control | What it does |
|---|---|
| Go to offset | A box ("0x1F or 31") and **Go**; decimal or `0x` hex |
| Search for | Hex bytes, Text (UTF-8), Text (ASCII), Text (UTF-16 LE), Text (UTF-16 BE) |
| Search | Starts 250 ms after you stop typing, or on Enter |
| Match case | For the text modes |
| Previous match, Next match | `Shift+Enter` also goes back; status "Match 3 of 20", "Scanning 40%, 12 found" |
| Bytes per row | 8, 16 (default) or 32 |
| Copy as hex, Copy as text, Copy as C array | Copy the selection |
| Format list and Copy in this format | Base64, Go byte slice, Java byte array, JSON array, String literal, Intel HEX |
| Normal view | Returns to the viewer that matches the file |

**The grid.** A grid named "File bytes" with a header row (Offset, byte columns, Text). A status line reads "Offset 0x0000001F, N selected, value 0xNN".

| Key or gesture | What it does |
|---|---|
| Arrow keys | Move the cursor one byte or one row |
| Page Up, Page Down | One screen |
| Home, End | Start and end of the row; with `Ctrl` or `Cmd`, start and end of the file |
| `Shift` + movement | Extend the selection |
| Click, `Shift`+click, drag | Select one byte, extend, or select a range |
| `Ctrl+A` | Select the whole file |
| `Ctrl+C` | Copy the selection as hex |
| `Ctrl+G`, `Ctrl+F` | Focus the go to offset box, the search box |
| `F3`, `Shift+F3` | Next, previous match |

**Data inspector.** A table "Type / Little endian / Big endian" for the byte at the cursor: int8, uint8, Bits, UTF-8 character, int16, uint16, int24, uint24, int32, uint32, int64, uint64, float16, bfloat16, float32, float64, ULEB128, SLEB128, GUID (Windows byte order), ASCII, octal, 16-bit binary, UTF-16, GB18030, Big5, Shift-JIS, ISO-2022-KR, and Unix time (UTC) for dates between 1970 and 2200.

**Limits.** 200 MB (and `maxFileSizeMB` for a non-streamed file); copy 4 MB; 1,000,000 search matches. Links: `#offset=0x1F40` and `#offset=0x1F40&length=16`; a link to an offset opens the hex view by itself. Ask AI sends the selected bytes as hex and ASCII with their offsets. Review changes compares bytes ("Changed byte ranges"). Print and export are not available. No byte editing, no structure templates, no diff of two files.

## 5.14 The preview page

**Parts.**

| Part | What it has |
|---|---|
| Title | The file name |
| Message | The reason (section 4.14) |
| Facts | "Type" (for example Text file, JSON data, HTML document, SVG image, Email message, Binary file) and "Size" |
| Preview | A monospaced "Text preview" for text, a "Hex preview" for everything else, or nothing when there is no content |
| Show more | Text: +200 KB each press. Hex: the first 4,096 bytes, then +16,384 bytes each press. |
| Open as Text | The normal text editor |
| Open in hex view | The hex view; hidden when the file has no content here |
| Open with another app | The operating system's default application |
| Show in folder | Reveals the file in the Explorer, Finder or file manager |

The action group is labelled "Open this file another way". A file is judged text when its first 64 KB decode as UTF-8 (or UTF-16 with a byte order mark), contain no NUL byte (UTF-8) and have fewer than 5 percent control characters.

**Text preview.** The first 200 KB are shown exactly as stored: no syntax highlighting, no line numbers, no wrapping control. When the whole file is shown and is valid JSON, it is printed with two-space indentation. Print draws the text in blocks of 60 lines up to 2,000,000 characters. Links: `#L40`, `#L40-52`, `#L40C5` select the lines in the preview. Ask AI sends selected text with its line range. The hidden-content scan treats plain text and code with the character scan (invisible and zero-width characters, Unicode tag characters, text direction controls, look-alike letters, long runs of blank space, instruction-like wording) and HTML, SVG and XML with the markup scan. Text above 32 MB is scanned only in part.

**Limits.** The load limit applies: a larger file does not load, and the page says "{name} is {size} MB, above the {limit} MB limit. Raise \"ultimateViewer.maxFileSizeMB\" to open it." Files that stream (images, audio, video, PDF) stream instead. When the host cannot load a file the page keeps the sentence "Here is a preview instead." although no preview is shown. For some viewers that have no type label in the code (spreadsheets read as `xls`, CSV, TSV, Markdown, SQLite, fonts, TIFF, PSD, ICNS, draw.io, notebooks, Parquet, Arrow, Avro and the hex view) the reason reads "This file could not be opened as Unknown file: ...".


# 6. Editing

## 6.1 What can be edited and saved

Seven file extensions can be written back to disk by FileGrix. Every other type is read-only.

| File type | Extensions | Edit tools | Saved how | Switch |
|---|---|---|---|---|
| PDF | `.pdf` | Highlight, underline, strikethrough, text box, drawing, image, form filling | Incremental update: new data is appended, original bytes stay | `allowEditing` |
| Excel workbook | `.xlsx` | Cell editing, formatting, rows, columns, merge, find and replace, auto-fit | The workbook is rewritten from what the viewer holds (lossy) | `allowEditing` |
| CSV and TSV | `.csv`, `.tsv` | Cell editing, rows, columns, find and replace, auto-fit (formatting only in small files) | Written back as text | `allowEditing` |
| Markdown | `.md`, `.markdown` | Source editor with a formatting toolbar | Text written as typed | `allowEditing` |
| Word | `.docx` | Paragraph text and basic character and paragraph formatting | Only `word/document.xml` is replaced inside the original package | `allowEditing` and `editWordDocuments` |

**Settings that control editing**

| Setting | Default | Effect |
|---|---|---|
| `ultimateViewer.allowEditing` | on | Off makes every viewer read-only. |
| `ultimateViewer.editWordDocuments` | off | Word editing is opt-in. With it off, no Edit button is shown for `.docx`. |
| `ultimateViewer.confirmLossySave` | on | Asks before saving over an original `.xlsx` file. |
| `ultimateViewer.maxFileSizeMB` | 100 | Largest file that is loaded. |

Saving uses the editor's own commands: Ctrl+S (Cmd+S on a Mac) and Save As. Edits mark the tab as changed, and the editor's hot exit keeps unsaved edits in a backup. A PDF has no Save button in the header; use Ctrl+S or Save As.

**Types that are read-only in 0.3.0.** `.xls`, `.ods`, `.xlsm`, `.xltx`, `.xltm` (spreadsheets other than `.xlsx`, `.csv`, `.tsv`), PowerPoint and OpenDocument presentations, OpenDocument text, RTF, EPUB, email, `.dotx`, `.dotm`, `.docm`, archives, SQLite, Parquet, Arrow, Avro, JSON Lines, notebooks, draw.io, images, fonts, audio, video, hex view and the preview page.

**Changed on disk before you save.** If a file changed on disk after FileGrix loaded it, a save asks "Overwrite it with your version?" before it writes. The same check applies when no refresh happened.

**Files opened with a password.** Word, Excel, PowerPoint, OpenDocument and zip files opened with a password are read-only for good (section 8).

Limits: files above `maxFileSizeMB` are not loaded. A PDF is editable only when it is no larger than the smaller of 100 MB and `maxFileSizeMB`, and only when it was loaded as bytes. A PDF above 32 MB is streamed from disk and cannot be annotated.

## 6.2 PDF annotations and forms

A PDF is the only document type with a built-in annotation bar. The bar is named "Annotate" and appears only when the PDF is editable.

| Tool | What it does |
|---|---|
| Highlight text | Turns highlight mode on or off. Select text to highlight it. Five colours: yellow, green, blue, pink, red. |
| Underline, Strike through | Select text, then press the button. Each is written as a real Underline or StrikeOut annotation. Available in the view and page tools bar. |
| Add text | Click the page, or press Enter on it, to add a text box. |
| Draw | Drag on the page to draw. |
| Add image | Opens a file picker for a PNG, JPEG, WebP or GIF image of up to 10 MB. Drag the image into place. |
| Delete selected annotation | Removes the selected annotation. |
| Undo annotation, Redo annotation | Step through annotation edits. |

**Form fields.** Existing form fields (text boxes, check boxes, lists) can be filled when the PDF is editable. When the PDF is not editable the fields are shown but disabled.

**Fidelity rule for PDF.** Saving asks the PDF engine (pdf.js) for an incremental update. The new data is appended and every original byte stays untouched. Before writing, the page compares the result with the original in 4 MB steps and refuses a result that does not start with every original byte. The refusal message is "The saved PDF did not keep the original file intact, so nothing was written." Because nothing is lost, PDF has no lossy-save warning.

**Undo and redo.** The annotation bar has undo and redo buttons. Ctrl+Z and Ctrl+Y (Cmd on a Mac) also work outside text fields, through the editor's own Edit commands.

Limits:
- Underline and strikethrough cannot be saved into a password-protected PDF. The save is refused with "Underline and strikethrough cannot be saved into a password-protected PDF, so nothing was written."
- Underline and strikethrough annotations are not editable after saving, only through other PDF tools.
- Page rotation (the Rotate page button) is a view setting and is never saved into the file.
- FileGrix does not sign PDFs.
- A PDF over the edit limit opens read-only with "Editing is off: this PDF is larger than N MB." A streamed PDF shows "Editing is off for this PDF because it is streamed from disk."
- The hand tool switches text selection off; use the text selection tool before underlining.

## 6.3 Spreadsheets

`.xlsx`, `.csv` and `.tsv` are editable as soon as they open. The grid, toolbar and keyboard are shared by `.xlsx`, `.xls`, `.ods`, `.csv` and `.tsv`; the last three sorts of file (`.xls`, `.ods`, and large text tables for formatting) have fewer tools.

**Editing cells.** Press Enter or double-click to edit a cell. Enter in the editor saves the edit and moves down; Escape cancels. Delete or Backspace clears the selected cells. Copy, cut and paste use tab-separated text (up to 250,000 cells at once). The formula bar shows the active cell name and its content; Enter in it writes the value to the cell.

**Value rules.**
- A plain decimal number is stored as a number. "007", "0x10" and "1e3" stay text.
- Text starting with `=` is stored as a formula.
- A date cell stays a date when the new text is still an ISO date.
- A link cell keeps its link.
- Editing a cell and leaving it unchanged does not mark the file as changed.

**Formulas.** FileGrix does not calculate formulas. A formula cell shows the result stored in the file. A formula with no stored result, such as one you typed, shows its text as `=FORMULA`. Find and replace never changes a formula cell.

**Spreadsheet tools**

| Tool | Behaviour |
|---|---|
| Find and replace (Ctrl+F or Ctrl+H) | Fields Find and Replace with; options Match case and Entire cell; Look in This sheet or All sheets (shown when the workbook has more than one sheet); buttons Previous, Next, Replace, Replace all, Close. Matching is literal text, not patterns. Replace all is one undo step. A text cell stays text after a replace. A formula cell can be found but is never replaced. Status lines include "N cells changed." and "N formula cells were left alone." |
| Search data in sheet | A search box that highlights matches in the current sheet as you type. It keeps up to 200,000 matches. Separate from find and replace. |
| Auto-fit column width | Fits the selected columns (up to 256) to the longest text in the first 5,000 rows. Double-click a column header edge to fit one column. Width is between 40 and 600 pixels. In `.xlsx` the width is saved. In CSV and TSV it lasts for the session. Works in read-only mode. |
| Insert row above or below, delete row | Delete removes every selected row as one undo step. Rows are removed one at a time because the Excel library mis-shifts a multi-row removal. |
| Insert column left or right, delete column | Delete removes every selected column. |
| Merge cells | Merges the selected range, or unmerges it when exactly that range is merged. |
| Formatting | Font family (8 fonts), font size (8 to 24), bold, italic, underline, strikethrough, text colour, fill colour, left, centre and right alignment, text wrap. Ctrl+B, Ctrl+I and Ctrl+U work. Formatting applies to every cell in the selection. |
| Sort, filter, freeze | Sort ascending or descending by the active column, filter a column by typed text, freeze the header row, clear filters. These change the view only, not the file. |
| Undo, Redo | Up to 50 steps. Ctrl+Z and Ctrl+Y. |
| Status bar | Count, Sum, Avg, Min, Max for the selection (rounded to 3 decimals). Selections above 20,000 cells are counted in short slices. |

**Undo storage.** A cell edit is stored as a small before and after record. Inserting or deleting rows and columns and merging keep a snapshot of the whole workbook, limited to 64 MB of snapshots.

**Saving rules by type**

| Type | How saving works |
|---|---|
| `.xlsx` | The workbook is written again from what the viewer holds. This is lossy (6.4). |
| `.csv` (up to 1 MiB) | Loaded as a one-sheet workbook. Saved as quoted text. The file's line ending (LF or CRLF) and byte order mark are kept. |
| `.csv` (over 1 MiB) | Opened as a "text table". Only a row index is built. Saving writes every untouched row byte for byte and quotes only the rows you edited. Formatting and row or column changes are off ("Large file: formatting and row or column changes are off."). |
| `.tsv` | Same as CSV, with tabs. |

A CSV or TSV is read as UTF-8, or UTF-16 when a byte order mark says so, and as Windows-1252 when the bytes are not valid UTF-8.

**Edit in VS Code.** For CSV and TSV, a button opens the file in the normal text editor. It first says "If you changed the grid, save it first: the text editor shows the file on disk."

Limits:
- Rows: 1,048,576. Columns: 16,384. A file with more rows shows the first 1,048,576 rows and is read-only ("Only the first 1048576 rows are shown. The file is read-only.").
- A cell shows at most 32,768 characters.
- Copy, cut, paste, delete and format commands accept up to 250,000 cells ("Too many cells selected. Select fewer than 250000.").
- Find and replace refuses more than 250,000 changed cells, and refuses to run while a sort or filter is active ("Clear the sort and filter before using find and replace."). Merge and row or column changes are refused or drop the active sort and filter.
- A `.csv` file whose content is really a spreadsheet package with more than one sheet cannot be saved as text. The save is refused and says to rename it to `.xlsx`.
- An `.xlsx` package that would inflate past 512 MB is refused.
- Opening a file with a non-default CSV format choice (section 10.6) is read-only; the file on disk is not rewritten.
- Dates are shown as ISO text.

## 6.4 The lossy XLSX save and its confirmation

Saving an `.xlsx` writes the workbook again from what the viewer holds. Charts, pivot tables, macros and some conditional formats can be lost.

Every time you save over the original `.xlsx` file, and `ultimateViewer.confirmLossySave` is on (the default), a modal dialog asks:

> Save over the original XLSX file? Workbooks are rewritten by the viewer. Charts, pivot tables, macros and some conditional formats can be lost.

The buttons are **Save** and **Save As Copy**. Save As Copy opens the editor's Save As dialog. A second save without edits reuses the same bytes. With `confirmLossySave` off, the dialog is not shown.

Limits: the confirmation applies to `.xlsx` only. `.xlsx` is read with ExcelJS; if ExcelJS cannot read a workbook, SheetJS reads the values and the sheet shows values only. Saved `.xlsx` files have not been opened in Excel or LibreOffice for a comparison.

## 6.5 Markdown

A Markdown file has two views: the rendered view and a source editor (a plain text box labelled "Markdown editor"). The **Edit / Preview** button in the header switches between them. On the way back the preview is drawn again from the typed text.

**Edit toolbar.** Shown only in edit mode. It wraps the selection or inserts at the caret.

| Button | Inserts |
|---|---|
| Undo, Redo | Steps through text history. A snapshot is taken 800 ms after typing stops and around each toolbar action. |
| Bold | `**selection**` |
| Italic | `*selection*` |
| Strikethrough | `~~selection~~` |
| Inline Code | `` `selection` `` |
| Heading 1, 2, 3 | `# `, `## `, `### ` before the selection |
| Insert Link | `[selection](url)` |
| Insert Blockquote | `> ` |
| Bullet List, Numbered List | `- `, `1. ` |
| Insert Table | A two-column template table |

**Saving.** The text is written back as typed. The original byte order mark (UTF-8 or UTF-16) and the dominant line ending (LF or CRLF) are restored. Nothing is rebuilt from the preview, so there is no lossy warning. Invalid UTF-8 is read as Windows-1252.

Limits: edit mode is not remembered when the tab is hidden. There is no live preview next to the editor. Local images in a Markdown file are not shown (section 7.2).

## 6.6 Word as an opt-in setting

Word editing is off by default. Turn on `ultimateViewer.editWordDocuments` (and keep `allowEditing` on) and an **Edit** button appears for `.docx`. Pressing it switches to **Preview** and shows the editing toolbar.

**Editing toolbar.** Undo, Redo, font family (7 fonts), font size (Small, Normal, Large, Huge, written as 8, 11, 16 and 24 points), bold, italic, underline, strikethrough, text colour, align left, centre, right and justify. Ctrl+B, Ctrl+I, Ctrl+U work. Undo and redo also work with Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z. Highlight colour, bullet list and numbered list buttons are shown disabled with the explanation "Not available for Word files yet: it could not be saved without changing the document."

**Fidelity rule for Word.** The file is never rebuilt from what is drawn. The original package is kept. An edit in the page is mapped back to its paragraph and only that paragraph's text is changed. Saving replaces only `word/document.xml` inside the original zip; every other part keeps its exact bytes. A save with no edits writes the original bytes unchanged. Before writing, the edited XML is parsed; if it is not valid the save fails with "The edited document is not valid, so nothing was written."

Edits are written to the model about 800 ms after typing stops.

**Read-only parts.** These stay unchanged and are shown with a striped edge: fields, tracked changes, comments, footnotes, content controls, equations, text boxes, hyperlinks, headers and footers.

Limits:
- Document part (`word/document.xml`) up to 50 MB, 100,000 paragraphs, nesting up to 200 levels, zip input up to 200 MB with at most 5,000 entries. Beyond these, Edit explains why it is unavailable and the document is still shown.
- Editing is refused while the reading bar shows comments or tracked changes.
- Drag and drop inside the page is blocked while editing. A paste is split into lines.
- Spell check, comment editing, list formatting, highlight and image editing are not available.
- `.dotx`, `.dotm` and `.docm` are always read-only. Macros are never run.
- Word editing is basic. Saved `.docx` files have not been opened in Word or LibreOffice for a comparison.

## 6.7 PDF markup tools (summary)

| Tool | Where | Saved as |
|---|---|---|
| Highlight | Annotate bar | An annotation appended by the incremental update |
| Underline | View and page tools bar | An Underline annotation with an appearance stream |
| Strikethrough | View and page tools bar | A StrikeOut annotation with an appearance stream |
| Text box | Annotate bar | An annotation appended by the incremental update |
| Drawing | Annotate bar | An annotation appended by the incremental update |
| Image | Annotate bar | An annotation appended by the incremental update |

Each annotation object also carries the PDF engine's own controls: change colour, resize handles (eight), and remove. Alert text is announced for each new object ("Highlight added", "Text box added", "Drawing added", "Image added").

---

# 7. Export, Conversion and Print

FileGrix never downloads files by itself. A webview cannot write to disk, so every export is sent to the host, which shows the editor's Save dialog next to the source file. The file name must be a bare name (no folders) with the extension that matches the format. After the dialog, the status line says "Saved {name}" or "Export cancelled." The original file is never changed by an export.

## 7.1 Export and conversion table

| Source type | Target | Where in the UI | Limits |
|---|---|---|---|
| Markdown | HTML page (`.html`) | Export menu in the header | One standalone file, no scripts, no remote resources (policy `default-src 'none'; img-src data:`). Images inline as data addresses, maths as MathML. Front matter is left out of the body; its `title` and `author` become the document title and author. |
| Markdown | PDF document (`.pdf`) | Export menu | Pages are pictures, so text in the PDF cannot be selected. A4, or Letter for en-US, en-CA, en-PH, es-MX, es-US, fil and tl. At most 2,000 pages, 150 MB of page images, 250,000 elements. A Cancel button stops before the next page. |
| Markdown | Word document (`.docx`) | Export menu | Real Word structures. At most 60,000 elements, 40 MB of images, 20,000 lines in one code block. Diagrams become pictures. In-page `#links` are plain text and maths stays TeX source. |
| Markdown | Slides | Slides button | An in-window slide show, not a file. See 7.2. |
| Spreadsheet (`.xlsx`, `.xls`, `.ods`, `.csv`, `.tsv`) | CSV, TSV, XLSX, JSON (never the file's own format) | Save a copy as menu in the toolbar | A warning dialog lists what is lost (7.3). Works in read-only mode. |
| Parquet, Arrow, Feather, Avro, JSON Lines | CSV, JSON | Export CSV and Export JSON in the data table toolbar | Chosen rows (one row or a range such as `1-1000`), visible columns only, at most 100,000 rows per export. |
| SQLite table | CSV | Export CSV on the Data tab | Current filter and sort. At most 100,000 rows and 32 MB. |
| SQLite query result | CSV | Export CSV on the SQL tab | At most 100,000 rows. |
| draw.io diagram | SVG | Export SVG in the diagram toolbar | The current page only, named after the file and the page name. |
| PDF | New PDF | Page tools (delete, rotate, extract, merge, reorder) | Output goes to the Save dialog as a new file. See 7.4. |
| Hidden-content report | Markdown (`.md`) | Save report in the Hidden panel | Named `<name>-hidden-content.md`. Also Copy report as Markdown. |
| Archive entries | Files on disk | Extract selected, Extract all | Not a conversion; see section 11. |
| Review changes | Unified diff or summary text | Copy as unified diff, Copy summary | Clipboard only. |
| Any viewer with Print | Print-ready PDF | Print button, Ctrl+P or Cmd+P, command **FileGrix: Print** | See 7.5. |

Types without any export: PowerPoint and OpenDocument presentations, notebooks, fonts, images, audio, video, email, hex view and the preview page. The hex view copies selected bytes as text in several forms (Base64, Go byte slice, Java byte array, JSON array, string literal, Intel HEX); these go to the clipboard, not to a file.

## 7.2 Markdown export, diagrams and slides

**Export menu.** The Export button is a keyboard-operable menu (Arrow keys, Home, End, Escape) with three items: HTML page, PDF document, Word document. Export works from the edit view too, using the unsaved text. One export runs at a time ("An export is already running."). A status region with a progress bar reports each step.

**PDF layout.** Headings stay with the block after them. Code, tables, table rows, images and diagrams are kept whole when they fit a page. A table, list or code block longer than a page is split between rows, items or lines, and table headers repeat. Margins are 14 mm top and bottom and 12 mm at the sides. The raster scale and JPEG quality fall with page count to keep the output inside the size cap (scale 2 up to 60 pages, 1.5 to 300, 1.25 to 800, 1 above).

**Word layout.** Heading styles, bold, italic, strike, links, nested bullet and numbered lists (up to 8 levels, each numbered list restarts at its own number), tables with header rows and column alignment, code blocks in Consolas with shading, block quotes with a bar, rules, pictures. Diagrams are drawn again in a light palette so a dark theme does not put dark boxes on a white page.

**Diagrams in Markdown.**
- Mermaid blocks (fenced `mermaid`) are drawn with security level "strict". A diagram that fails shows its source and "Diagram could not be drawn: {reason}".
- Graphviz blocks (fenced `dot`, `graphviz` or `gv`) are laid out by a WebAssembly build of Graphviz and drawn as SVG. DOT source over 64 KB is refused.
- PlantUML blocks (`plantuml`, `puml`) are not drawn. The source stays as code with a notice, because PlantUML needs Java or a server and FileGrix never uses the network.
- A standalone `.mmd` or `.mermaid` file is drawn by the Markdown viewer, read-only.

**Slides.** The **Slides** button opens a full-window slide show. Slides split at horizontal rules (`---`, `***`, `___`) and at level 1 and 2 headings, ignoring those inside code fences and maths blocks. Speaker notes (a line starting `Note:` and `<!-- notes: ... -->` comments) are removed and never shown. Keys: Right, Down, Page Down, Space, Enter for next; Left, Up, Page Up, Backspace for previous; Home and End; F for full screen; Escape to close. The view announces "Slide N of total" and prints one slide per page.

Limits: at most 500 slides ("Only the first N slides are shown."). Content scales down to fit but not below 55 percent. Local images are not shown in Markdown or its exports (only `data:image/` pictures are drawn). Beyond an export cap the export stops with a message naming the limit and suggesting HTML or Word. The Bengali strings for these features need native review.

## 7.3 Spreadsheets: Save a copy as

The **Save a copy as** menu writes the sheet on screen as a new file through the Save dialog. The suggested file name is the original name with the new extension, plus `-SheetName` when the workbook has several sheets and the target is not XLSX. The original is unchanged.

When the conversion loses something, a dialog named "Save a copy as {format}?" lists what is lost and offers **Choose a file name** and **Cancel** (Escape also cancels).

| From | To | What is lost (shown before saving) |
|---|---|---|
| XLSX | CSV, TSV, JSON | Number and date formats, fonts, colours, borders, column widths and merged cells. "N formulas are written as their last calculated values." when there are formulas. "Only the sheet {name} is written. The other {count} sheets are left out." when there are several sheets. |
| XLS, ODS | XLSX, CSV, TSV, JSON | "This viewer reads only the values of {format} files, so the {target} copy holds values without formatting or formulas." plus the sheet note for CSV, TSV and JSON. |
| CSV, TSV | XLSX, TSV or CSV, JSON | Nothing, so no dialog; the Save dialog opens straight away. |

**JSON shape.** A list of objects whose keys are the first row. A blank header becomes "Column C" (by column letter); a repeat becomes "name (2)". In a workbook, numbers and true or false stay typed, a date is ISO text, a formula gives its result and an empty cell is `null`. In a CSV or TSV, only plain decimal numbers become numbers ("007" and "1e3" stay text) and an empty field is `null`.

**Encoding.** CSV and TSV copies of a delimited source keep its encoding, byte order mark and line ending. Copies of a workbook are UTF-8, with a byte order mark only if the text has non-ASCII letters. An XLSX made from a CSV or TSV holds numbers as numbers and everything else as text, never as a formula.

Limits: a text table over 1 MiB converts to CSV or TSV at any size, and to XLSX or JSON up to 500,000 cells ("This file has too many cells to convert to {format} here. Convert it to CSV or TSV instead.").

## 7.4 PDF page tools

Page tools are in the view and page tools bar. Each produces a new PDF through the Save dialog; the open file is never changed and replacing a file is always asked.

| Tool | Behaviour |
|---|---|
| Delete pages | Copies only the kept pages. Deleted pages are not in the new file. |
| Rotate pages | Turns chosen pages. This is saved in the new file (different from the view-only Rotate page button). |
| Extract pages | Takes a page list such as `1-3, 5, 8-`. |
| Merge | This document plus up to 19 chosen PDFs, in an order you set. |
| Reorder | A thumbnail grid. Arrow keys move focus; Alt plus an arrow key moves the page. There is no drag and drop. |

Unsaved annotations in the open document are included. Delete, extract and merge copy only the kept pages and leave out form fields, links to other pages, non-web actions and bookmarks; the dialog reports the counts.

Limits: 100 MB per PDF, 200 MB for a merge, 5,000 pages per document, 20 documents in a merge, 300 pages for reorder. Password-protected PDFs and PDFs streamed from disk are refused with a message. Parsing a very large file runs on the page thread and can pause the viewer briefly; there is no time limit, only the size and page limits.

## 7.5 Print

The **Print** button, Ctrl+P (Cmd+P on a Mac while a viewer tab is active) and the command **FileGrix: Print** print these types: PDF, Markdown, Word (`.docx`), other documents (RTF, OpenDocument text, EPUB, email), spreadsheets (the sheet on screen, in its current sort and filter), images (PNG, JPEG, GIF, WebP, BMP, ICO, AVIF, SVG, TIFF, PSD, ICNS) and the text and code preview.

**How it works.** The editor does not let a webview open the system print dialog. FileGrix makes a print-ready A4 PDF and the host opens it in your PDF app, where you print with the native dialog. In the browser build, or when no PDF app opens, a Save dialog asks where to save the PDF instead. A PDF is printed as itself (with annotations if editable). Print copies are always on white paper, and nothing is sent over the network.

**Per type.**
- Spreadsheets print as a table with column letters and row numbers, in landscape when there are more than 8 columns.
- Word prints each drawn page; landscape pages stay landscape.
- Markdown prints as a flowing layout with headings kept with the following text.
- The text preview prints in blocks of 60 lines.

Limits: large files stop at 250 pages and say "Printing stopped after N pages." Spreadsheets print up to 20,000 rows and 60 columns ("The rest of this sheet is not printed."). The text preview prints up to 2,000,000 characters. Print is not available for SQLite, Parquet, Arrow, Avro, notebooks, archives, draw.io, presentations, fonts, audio, video and the hex view. Print strings in Bengali need native review.

---

# 8. Passwords and Protected Files

A locked file asks for its password instead of showing nothing. The password is used once, in memory. It is never stored, logged or sent anywhere, and the field is cleared when the dialog closes. Decryption runs in the page with the browser's WebCrypto; no extra library is used.

## 8.1 The dialog

The dialog is labelled, keeps focus inside, opens the file on Enter, and ends on the preview page with the reason on Escape or Cancel. A wrong password says "The password is incorrect. Try again." and asks again. The slow part, password hashing, runs in slices with a "Checking the password... N%" line, so the page stays responsive and Escape stops it. The title is "This {app} is password-protected" (for PDF, "This PDF is password-protected"). English and Bengali text are provided (Bengali needs native review).

Cancelling shows: "This {app} is password-protected and no password was entered. Reopen the file to try again, open it with the app that made it, or save an unprotected copy to view it here."

## 8.2 Formats and behaviour

| Kind | What opens | Notes |
|---|---|---|
| PDF | Any user password | pdf.js checks it. |
| Word, Excel, PowerPoint (`.docx`, `.xlsx`, `.pptx`) | Office Agile encryption (Office 2010 and later: SHA-1, 256, 384, 512; AES-128, 192, 256 in CBC mode; spinCount up to 1,000,000) and Standard encryption (Office 2007, AES, 50,000 SHA-1 rounds) | The Agile integrity check (HMAC) runs: a file changed after it was locked is refused. RC4, external providers and MD5 are reported as not supported. |
| OpenDocument (`.odt`, `.ods`, `.odp` and other ODF types) | ODF 1.2 and later with AES-128, 192, 256 in CBC mode, PBKDF2 (up to 1,000,000 iterations), SHA-1 or SHA-256 start key | The password is proved by the manifest checksum of each part. |
| Zip archives | ZipCrypto and WinZip AES (AE-1 and AE-2; 128, 192 and 256 bit), stored or deflated | The check byte and CRC-32 (ZipCrypto) or the verifier and HMAC (WinZip AES) prove the password. All encrypted entries must share one password. The password is verified on the first (smallest) encrypted entry. |
| 7-Zip and RAR | Not supported | The viewer lists entries when names are readable and shows "This archive is encrypted. Passwords are not supported in this version." Reading an entry fails with a message. |
| `.xls` (legacy Excel) | Not supported | Ends on the preview page with "This file is password-protected. Ultimate Viewer cannot open it. Open it with the app that made it, or save an unprotected copy to view it here." |

**Messages for other outcomes.** "This file uses an encryption method that Ultimate Viewer cannot open. Open it with the app that made it." / "This file asks for more password work than the viewer allows, so it will not be opened. It may be damaged or hostile." / "The password is right, but the file has been changed or damaged, so it will not be opened." / "This file is too large to open with a password here." (200 MB).

## 8.3 Read-only after unlocking

A document opened with a password holds decrypted bytes. Saving them would silently write the document over the encrypted file and remove the protection. For Word, Excel, PowerPoint, OpenDocument and zip files, FileGrix therefore marks the document read-only for good:
- The Edit and Save buttons and the editing toolbars are hidden.
- The spreadsheet grid and Word edit mode refuse input.
- Every save message from the page and the host's save request are dropped. A save answers "Saving was refused. This document was opened with a password, and saving would remove the protection."
- A note under the header reads "Opened with a password. Read-only: saving would remove the protection."

Exporting a copy (PDF, CSV) still works, because you choose where it goes.

**Live refresh.** The password is never kept. When a locked file changes on disk and reloads, it is locked again and the prompt returns ("Updated {time}. The password is not kept, enter it again.").

## 8.4 Not supported

- 7-Zip and RAR passwords (the bundled libarchive 3.7.2 cannot decrypt them).
- Zip64 archives with a password, and PKWARE strong encryption.
- Office RC4 and MD5 variants and external providers.
- ODF 1.0 and 1.1 Blowfish encryption, and the AES-GCM with Argon2id encryption written by LibreOffice 24.8 and later for ODF 1.4. The message names the way out: open it in LibreOffice, or save it as ODF 1.2 with a password.
- Encrypted Parquet files (`PARE`): "This Parquet file uses encryption, which the viewer does not support."
- SQLCipher databases (they do not start with the SQLite header and land on the preview page).
- Legacy `.xls` passwords (above).
- Password guessing of any kind. The agent tools never try passwords; protected files return `password-required`.

Limits: Office spinCount and PBKDF2 iteration counts above 1,000,000 are refused before any work. Decrypted documents above 200 MB are refused. Zips follow the archive limits (section 11). A damaged or hostile descriptor (bad sizes, truncated streams, loops in the container) ends in a plain message, never a hang. Whether an annotated save of a password-protected PDF keeps its protection is not asserted: underline and strikethrough saves and PDF page tools are refused for protected PDFs.

---

# 9. Search, Navigation and Links

## 9.1 Search in each viewer

| Viewer | Search | Behaviour and limits |
|---|---|---|
| PDF | Search in document box (Ctrl+F), Previous and Next, F3 and Shift+F3 | Case-insensitive search over the text layer. Press Enter to start; it is not incremental. Stops at 5,000 matches without saying so. A scanned PDF with no text layer finds nothing ("No matches"); there is no character recognition. |
| Word | Search in document (reading bar; Ctrl+F or Cmd+F) | Finds text in the drawn paragraphs. Enter and Shift+Enter move between matches; Match case option. Matches are marked with the CSS Custom Highlight API, so text is not changed. At most 5,000 matches. The reading bar also has an outline of headings and zoom (50 to 300 percent). |
| Spreadsheet | Search data in sheet box, and Find and replace panel | Search is case-insensitive, part-of-cell, current sheet; keeps 200,000 matches ("200000+ matches"); sheets above 20,000 rows search in slices. Find and replace is in 6.3. |
| CSV and TSV | Same as spreadsheet | Same. |
| Hex view | Search for: hex bytes, UTF-8, ASCII, UTF-16 LE, UTF-16 BE (Ctrl+F) | Starts 250 ms after typing stops, or on Enter. Scans in slices with progress. Up to 1,000,000 matches. |
| draw.io | Search in diagram box | Searches shape text and connector labels of the current page as you type. The match is outlined and centred. Enter and Shift+Enter move between matches. |
| SQLite | Search objects box; Filter on the Data tab | The object filter filters by name. The data filter searches all columns (up to 100) of the table, applied 350 ms after typing stops. |
| Parquet, Arrow, Avro, JSON Lines | Filter all rows box | Available only up to 100,000 rows and 4,000,000 cells. Go to row box for any size. |
| Archives | Search box in the archive panel | Shows only names that contain the text (case-insensitive), with the folders above each match, and a count "N matching file(s)". Names only, not contents. |
| Notebooks | None | No search inside the notebook. |
| Markdown preview | None | No find box in the preview. Use the editor's text view for text search. |
| PowerPoint, images, fonts, email, audio, video | None | No search box. |

## 9.2 Go to and copy link: the place grammar

A place is written after a `#` in a link (the URI fragment). The grammar is one fixed list.

| Writes | Goes to | Works in |
|---|---|---|
| `#page=12` | PDF page 12 | PDF |
| `#page=12&search=revenue` | Page 12, highlights the first match | PDF |
| `#page=3&rect=0.1,0.2,0.5,0.3` | Page 3 and outlines a box (x, y, width, height; values up to 1 are fractions of the page, larger ones are points) | PDF |
| `#sheet=Sales&cell=B7` or `#Sales!B7` | Selects the cell and switches sheet | xlsx, xls, ods, csv, tsv |
| `#sheet=Sales&cell=B7:D9` or `#'My%20Sheet'!B7:D9` | Selects the range | same |
| `#row=3&column=2` | Row 3, column 2 (counted from 1) | csv, tsv, and sheets |
| `#L40`, `#L40-52`, `#L40C5`, or `#line=40&column=5&endLine=52` | Selects the line or lines | Text preview, Markdown (also in edit mode) |
| `#heading=Roadmap` | Scrolls to the heading and marks it | Markdown, Word |
| `#slide=3` | Slide 3 | pptx |
| `#paragraph=5` | Paragraph 5 of the body | Word |
| `#offset=0x1F40` or `#offset=8000&length=16` | Selects the bytes; a file in another viewer switches to the hex view | Hex view, any file |
| `#entry=src/a.txt` | Selects that entry | Zip, tar and other archives |
| `#table=orders&row=10` | Opens the table on the page with row 10 and focuses it | SQLite |

Images accept any place and simply open. Parquet, Arrow, Avro, fonts, audio, video, draw.io and notebooks have no places: the link opens the file and the viewer says "This view cannot jump to ...". Sheet and heading names are matched without regard to case. A sheet name with a space needs quotes and `%20` in plain text.

**Strict by design.** Unknown keys, a key twice, two kinds of place at once, numbers out of range (page 1 to 1,000,000, line 1 to 100,000,000, offset up to 2^40), text over 256 characters, control characters, a `..` in an archive entry and bad percent escapes are all refused. Nothing in a fragment is ever evaluated.

**If the place does not exist,** the viewer opens the file anyway, stays where it was and shows one sentence under the header, for example "Could not find page 99. The document has 14 pages." It never shows an error page.

**Copy Link to This Place.** The button in the viewer toolbar, the command **FileGrix: Copy Link to This Place** and Ctrl+Alt+L (Cmd+Alt+L on a Mac) copy a short link such as `docs/report.pdf#page=12` (relative to the workspace folder, spaces written `%20`). A status message says "Link copied". The position copied is the PDF page, the selected cell or range, the line at the top of a Markdown page or the caret line, the slide, the Word paragraph, the selected bytes, the archive entry, or the table and row. The setting `ultimateViewer.links.copyFormat` chooses what is copied:

| Value | Copies |
|---|---|
| `path` (default) | The short link |
| `uri` | The full `vscode://` link |
| `both` | Both, on two lines |

## 9.3 Open File at a Place command

The command **FileGrix: Open File at a Place...** (`ultimateViewer.openAt`) takes `{ uri or path, location }`. `location` is text such as `page=12` or `Sheet1!B7`, or an object such as `{ "page": 12 }`. From the Command Palette it asks for a path and a place. Other extensions and agents can call it with arguments.

## 9.4 The open link (URI form)

```
vscode://haorgrix.ultimate-viewer/open?file=<path>&<place>
```

For Cursor, Windsurf and other editors the scheme is that editor's own. Example: `vscode://haorgrix.ultimate-viewer/open?file=docs/report.pdf&page=12`. Only `file` and the place keys are accepted, each once. The editor decodes the query once before the extension sees it, so Copy Link writes each value escaped twice; a value containing `&` or `=` still arrives whole. The place is optional: a link with only a file just opens it. The query is limited to 2,400 characters.

## 9.5 Citations and link providers

AI agents write things like "see report.pdf page 12" or "sales.xlsx Sheet1!B7". FileGrix turns these into clickable links:

- **Document link provider.** Clickable references in Markdown, plain text and `.log` files: `report.pdf#page=12`, `sales.xlsx#Sheet1!B7`, `guide.md:40`, `guide.md:40:7`.
- **Terminal link provider.** The same references in the integrated terminal.
- **Link handling in the editor.** `vscode.open` with a URI that has a fragment, a `file:///.../report.pdf#page=12` link clicked in chat or in Markdown, and a text tab handed to the viewer all keep the fragment. The viewer reads it and goes there after the file is drawn.
- **Reuse of an open file.** If the viewer already shows the file, the same tab moves to the place and takes focus (no second tab). Other state (zoom, edits) stays.

Only files that exist and are of a type the viewer opens get a link. Other files (for example `main.ts:12`) are left to the editor's own links.

**Safety rules.**
- A path must resolve inside an open workspace folder, or the file must already be open. Any other path shows "A link asks Ultimate Viewer to open <path>, which is outside your workspace. Open it?" with an **Open** button. Nothing outside opens without that click.
- `..` that climbs out of the workspace, URL schemes (`http:`, `file:`, `command:` and every other), network paths (`//host/share`), control characters and paths over 1,024 characters are refused. A link never opens a web address.
- The log records only the kind of place ("page"), never the path or the search text.
- When `ultimateViewer.links.enabled` is off, the open link, fragments, text links and terminal links do nothing (the file still opens).

Limits: at most 100 links are made per document and a line is scanned up to 4,000 characters. Markdown lines are matched to the drawn page block by block, so a line inside a very long block jumps to the start of that block; when blocks cannot be matched to the source the page scrolls in proportion to the line number. Word has no line numbers; use paragraph or heading. A link opened from a hidden tab waits for the tab to be shown. The first PDF page after a jump may draw a moment later than the scroll. In vscode.dev and github.dev the same host code runs but is not tested there.

**Setting names.** `ultimateViewer.links.enabled` (default on), `ultimateViewer.links.copyFormat` (default `path`).

---

# 10. Data and Database Tools

## 10.1 SQLite viewer (`.db`, `.sqlite`, `.sqlite3`, `.db3`, `.s3db`, `.sl3`, `.gpkg`, `.sdb`)

The content decides the type: the first 16 bytes must be `SQLite format 3` followed by a zero byte. The database is opened by sql.js (SQLite compiled to WebAssembly) inside a worker, with `PRAGMA query_only = ON`. Nothing can be written to the database and nothing is ever saved. A hostile query can be stopped by ending the worker.

**Object list.** Tables, Views and Indexes, with a search box. Internal `sqlite_` tables are hidden. Row counts of the first 200 tables fill in the background, up to 1,000,000 ("1,000,000+"). At most 1,000 objects are listed at once and 5,000 are read.

**Tabs**

| Tab | Content |
|---|---|
| Data | Rows of the selected table in an accessible grid, a Filter box, Previous and Next page, rows per page (50, 100, 250), Export CSV. |
| Schema | Object type, the stored `CREATE` definition (up to 100,000 characters), Columns (Name, Type, Not null, Default, Primary key), Foreign keys, Indexes. |
| SQL | A SQL box with Run (Ctrl+Enter or Cmd+Enter), Cancel, a time limit (2, 10 default, 30 or 60 seconds) and Export CSV. |
| Info | Page size, pages, size of all pages, unused pages, text encoding, user version, application ID, schema version, journal mode, and a Run integrity check button. |

**Data grid.** Click a column title (or press Space or Enter on it) to sort: ascending, then descending, then none. Click a cell or press Enter to open a panel with the full value, Copy cell and Copy row. Ctrl+C copies the cell; Ctrl+Shift+C copies the row. A text cell holding a complete JSON object or array is shown formatted in the detail panel, with a toggle for the raw text. A BLOB shows "BLOB, N bytes" and a hex preview of its first 256 bytes; a PNG, JPEG, GIF, WebP or BMP BLOB up to 1 MB is drawn.

**SQL box rules.** Only one statement is allowed, and it must be a read: `SELECT`, `WITH`, `VALUES`, `EXPLAIN` (of a SELECT, WITH or VALUES) or a read-only `PRAGMA`. Allowed pragmas: table_info, table_xinfo, table_list, index_list, index_info, index_xinfo, foreign_key_list, database_list, collation_list, function_list, module_list, pragma_list, compile_options, page_count, page_size, freelist_count, schema_version, user_version, application_id, encoding, journal_mode, integrity_check, quick_check, foreign_key_check. A pragma with `=` is refused. INSERT, UPDATE, DELETE, ATTACH, DETACH, VACUUM, DROP, CREATE, ALTER, REINDEX, ANALYZE, BEGIN, COMMIT, ROLLBACK, SAVEPOINT, RELEASE and LOAD_EXTENSION are refused with "This viewer is read-only. {word} is not allowed."

**Table filters and export.** The Filter box searches all columns of the table (up to 100 columns). Export CSV on the Data tab exports the table with the current filter and sort through the Save dialog.

Limits:
- Database file: 200 MB (the whole file is held in memory), also bounded by `maxFileSizeMB`.
- Opening time: 120 seconds.
- Result rows shown: 10,000. Export: 100,000 rows and 32 MB. Statement length: 100,000 characters. Grid columns: 200.
- A cell in the grid is shortened above 200 characters; the detail panel shows up to 20,000.
- No multi-statement scripts, no SQLCipher databases, no `-wal` file merging, no ER diagram. Print is not available.
- The hidden-content scan reads header-level facts only (application_id, user_version, internal tables, views, triggers, write-ahead logging flag). Table contents are not scanned.
- A GeoPackage (`.gpkg`) shows its spatial tables as ordinary tables; geometry columns appear as BLOB.

## 10.2 Columnar data viewer (Parquet, Arrow, Feather, Avro)

Extensions: `.parquet`, `.parq`, `.pq`, `.arrow`, `.feather`, `.arrows`, `.avro`. The content decides: `PAR1` is Parquet, `ARROW1` is Arrow (the IPC file format, which is also Feather version 2), `Obj` followed by byte 1 is Avro, and four `FF` bytes at the start of an `.arrows` file is an Arrow stream. The viewer is read-only.

**Toolbar.** Summary ("{rows} rows, {cols} columns"), Schema panel, Columns menu (checkbox per column, Show all, First 64), Go to row, Rows to export, Export CSV, Export JSON, Copy row, Profile (10.4), and Filter all rows when the table is small enough.

**Grid.** The table reads only the rows near the window, so the number of rows does not change memory use. The first column is the row number, then the first 64 columns by default. Cells show at most 160 characters. Nulls show "null". Dates, times, timestamps, decimals, lists, maps and structs are formatted as text; very large integers are shown exactly. Click a column title to sort, Enter on a cell to open the row details tree (lists, maps and structs open with arrows; up to 500 items per level and 24 levels deep).

**Schema panel.** File facts (format, rows, compression, row groups), a schema table (Name, Type, Nullable, Note), key-value metadata (200 entries) and row groups (Parquet) or record batches (Arrow), with index, rows, size, compressed size and compression.

**Codecs**

| Format | Reader | Supported |
|---|---|---|
| Parquet | hyparquet | Uncompressed, SNAPPY, GZIP, BROTLI, ZSTD, LZ4, LZ4_RAW |
| Arrow, Feather v2, Arrow stream | apache-arrow | IPC files and streams. A cut-short file shows only the complete blocks. |
| Avro | The viewer's own reader | Codecs null, deflate, snappy |

Limits:
- File size follows `maxFileSizeMB` (100 MB default); these types are not streamed.
- Sorting and filtering need every row in memory and exist only up to 100,000 rows and 4,000,000 cells. Larger files say "Sorting and filtering are off for files over 100,000 rows or 4,000,000 cells: they would need every row in memory."
- Export is at most 100,000 rows per export.
- Parquet footer 16 MB; one decompressed Parquet page or Avro block 64 MB; schema 50,000 elements, 32 levels deep, 20,000 columns; a file may claim at most 10 billion rows; 12,000,000 cells are decoded per row group.
- Encrypted Parquet and unsupported compression codecs open a panel "This file cannot be shown" with a one-line summary and the technical reason.
- No charts, no SQL, no joins. Print, go to a place, copy link and the hidden-content scan are not available for these files.

## 10.3 JSON Lines table (`.jsonl`, `.ndjson`)

A JSON Lines file opens as a table in the data viewer. One row per non-blank line. Columns are the top-level keys in first-seen order. A line that is not an object goes in a `value` column. Nested values stay values. Numbers are doubles. A line that is not valid JSON is skipped and counted; the Schema panel lists the first 20 with their line number. A file where no line is valid shows an error. Export CSV and Export JSON work as in 10.2.

Limits: 256 MB, 1,000,000 rows, 500 columns (more keys are left out with a note), 4,000,000 characters per line. The reader is read-only.

## 10.4 Data profile

The **Profile** button opens a panel in the data viewer (Parquet, Arrow, Avro, JSON Lines) and in the spreadsheet viewer. For each column it shows the type, values present, missing (count and percent), distinct values (a lower bound `>= 5,000` past the cap), and smallest and largest. Date columns show their text. In a sheet, numbers, booleans and ISO dates are recognised from the text, and the first row is used as names when the header is on or the first row looks like titles.

Limits: the first 100,000 rows, 2,000,000 cells, 5,000 distinct values per column, 500 columns. Only the shown columns are read, and the panel says how many rows it used. There is no histogram.

## 10.5 Notebooks (`.ipynb`)

A Jupyter notebook is a JSON file of cells. FileGrix draws it and never runs it: no code is executed, no kernel is started, and no widget or script in an output runs.

- A header bar has Outline (headings of all Markdown cells), Collapse all outputs, Expand all outputs and a summary ("N cells, M code, python, nbformat 4").
- Markdown cells use the same safe renderer as `.md` files (highlighting, maths with KaTeX, sanitising), without Mermaid and Graphviz.
- Code cells are highlighted with highlight.js; the language comes from the notebook metadata.
- Outputs are chosen in this order: HTML, SVG, PNG, JPEG, GIF, Markdown, LaTeX, JSON, plain text. Streams, errors and tracebacks are drawn; ANSI colour codes become styled text. HTML and SVG outputs are sanitised. Interactive output (JavaScript or a widget) is not run and says so.
- nbformat 3 notebooks are read.

Limits: 50 MB per notebook, 5,000 cells drawn, 500 outputs per cell, 20,000 characters of an output shown first (up to 2,000,000), 10 MB per image and 64 MB of images in total, HTML or SVG output up to 2 MB. Read-only. No search inside, no per-cell copy, no print, no export.

## 10.6 CSV dialect and encoding controls

For CSV and TSV, a tools strip under the toolbar has **Format** and **Profile**. Format sets four things.

| Control | Choices |
|---|---|
| Encoding | Automatic, UTF-8, UTF-16, Windows-1252, and others including GBK, Shift_JIS, Big5 and EUC |
| Separator | Automatic, comma, semicolon, tab, pipe |
| Quote | The quote character |
| Header row | Whether the first row is a header |

Automatic detection of the separator looks at the first 30 lines (outside quotes) among comma, semicolon, tab and pipe. Any non-default choice converts the text to plain comma text in memory and shows it read-only with a note. The save path does nothing in that state, so the file on disk keeps its bytes. **Reset to automatic** returns to the normal editable view. The choice is part of the remembered view state. Legacy-encoded CSV files open as tables. Bytes that are invalid in the chosen encoding show as the replacement character, and a note says so.

Limits: rows are cut at 1,048,576 and cells at 20 million in this mode.

---

# 11. Archives

## 11.1 The archive explorer

Archives open in one viewer. It lists and previews entries. Entries are not written to disk unless you use Extract (11.3). No entry is run, and symbolic links are shown but never followed.

| Part | What it does |
|---|---|
| File tree | An alphabetical list of all entries. Folders are labels; every file is a real button, so the keyboard and screen readers reach all of them. A row shows name, size and date when known. |
| Badges | "symlink", "unsafe path" (a path that climbs out of its folder or starts at the root), "duplicate name" (only the first can be opened). |
| Preview pane | Text entries: the first 256 KB, cut to 50,000 characters, followed by "--- PREVIEW TRUNCATED ---". Picture entries (PNG, JPEG, GIF, SVG, WebP) up to 20 MB are drawn. |
| Open as archive | Opens a nested archive as a new level, up to 3 levels deep. A Back button and a breadcrumb show the chain. |
| Status and Cancel | Shows "Reading the archive..." and a Cancel button while a 7z, RAR, CAB, XZ or BZ2 file is opened. |
| Search box | Filters the tree by name (11.4). |

**Go to a place.** `#entry=src/a.txt` selects and previews the entry. A missing one says "Could not find {name} in this archive." Copy link gives the selected entry.

## 11.2 Supported formats and aliases

The kind is decided by the content (signatures), not the name.

| Format | Extensions | How it is read |
|---|---|---|
| ZIP and zip-based | `.zip`, `.jar`, `.war`, `.apk`, `.vsix`, `.whl`, `.nupkg`, `.xpi`, `.ear`, `.aar`, `.crx`, `.cbz`, `.kmz`, `.ipa`, `.appx`, `.msix` | JSZip. A `.crx` starts with a "Cr24" header before the zip; the viewer detects it by name and marker. |
| TAR | `.tar` | The viewer's own reader. Handles long names and checks each header's checksum. |
| GZ, TGZ | `.gz`, `.tgz` | Built-in gzip, inflated up to 100 MB. If the result is a tar, its entries are listed. If not, the inflated file opens as the file it is, under its name without `.gz`. |
| ZST, TZST | `.zst`, `.tzst` | fzstd, inflated up to 64 MB. A tar inside is listed; otherwise opened like a gzip. |
| 7Z, RAR, CAB, XZ, BZ2 | `.7z`, `.rar`, `.cab`, `.xz`, `.txz`, `.bz2`, `.tbz2`, `.tbz` | libarchive 3.7.2 compiled to WebAssembly, in a worker that can be ended at any time. A single compressed file that is not a tar (`.xz`, `.bz2`) is refused: "This is a single compressed file, not a tar archive. Opening single .xz and .bz2 files is not supported in this version." |
| Password-protected ZIP | | The viewer's own decryption (section 8). |

Limits: ISO, DMG, DEB and RPM are not opened. Archive creation and editing are not available.

**Archive limits**

| Limit | Value |
|---|---|
| Archive file | 200 MB for libarchive formats and the viewer's parsers, also bounded by `maxFileSizeMB` |
| Entries | 5,000 for tar, the libarchive formats and archives opened inside another archive. A top-level ZIP is read by JSZip, which lists every entry; the viewer code does not count them. |
| Sum of declared sizes | 1,024 MB for the libarchive formats and nested archives (zip bomb guard, checked before inflating). A top-level ZIP is not summed. |
| One entry read for preview | 32 MB for libarchive formats; 256 KB text; 20 MB images |
| Nested archive | 64 MB per level, 3 levels |
| Open and read time | 30 seconds each for libarchive formats |
| Entry name | 1,024 characters; control and direction characters are made visible; longer names are cut with "..." |

## 11.3 Extraction rules and safety

The archive side panel has a checkbox on every row and the buttons **Extract selected**, **Extract all** and **Cancel**.

**Which entries.** Checked rows (a checked folder means all files under it), else the highlighted row, else all files. Folders, symbolic links, special files, repeated names and unsafe names are not sent and are listed as skipped.

**Safe paths.** Every name is checked on the host again before anything is written. A name is unsafe when it is:
- empty or absolute (`/x`, `\x`, `C:`),
- containing any `..` part (also with backslashes),
- containing control or direction-override characters,
- containing characters Windows forbids, or a reserved device name,
- ending in a dot or a space,
- a part over 255 characters, a path over 1,024 characters or deeper than 64 levels.

Names that differ only by case count as the same name.

**Where files go.** One file asks with a Save dialog. Several files ask for a folder, then write into `<folder>/<archive name>/`.

**Merge or replace.** If that folder exists and has content, a modal asks:
- **Merge:** other files stay; files with the same names are overwritten.
- **Replace:** the old folder is moved to the trash first.
- **Cancel:** nothing is written.

**On disk.** The host checks every folder on the way and the target. A symbolic link or a file in the way skips that entry. The reply always arrives with the count written, the count skipped and the first 20 reasons.

Limits: 5,000 entries, 64 MB per entry, 256 MB per request (the `maxFileSizeMB` setting also applies), and 30 seconds per entry read. Extraction from inside a password-protected archive is not available. Extraction does not open an entry in its own viewer.

## 11.4 Search inside archives

The search box (`zip-search`) filters the tree. It shows only entry names that contain the typed text (compared without regard to case), with the folders above each match, and a count such as "N matching file(s)". It searches names only, not file contents. Extraction picks up the entries that are checked, not only the visible ones.

## 11.5 Other archive facts

- Passwords: ZIP is supported; 7-Zip and RAR are not (section 8).
- Hidden-content scan: names only (hidden entries, paths that climb out of a folder, links, nested archives, very long names, control and direction characters, duplicate names, encrypted entries). Contents are never read. At most 5,000 entries.
- Review changes: by entry name and size for zip, tar, gz and 7z; other archive kinds compare as bytes.
- The open levels are not remembered when a tab is hidden.
- Print and export are not available (extraction is described in 11.3).

---

# 12. AI and Agent Features

## 12.1 FileGrix contains no AI model

FileGrix has no language model, makes no call to any AI service and has no telemetry. Every AI feature does one of three things: hands text to an AI agent you already use in the editor, lets such an agent read a document through a read-only tool, or shows you what an agent changed. Where an agent receives text, the agent does the sending, under its own policy. Nothing is sent until you click.

| Feature | Setting that controls it |
|---|---|
| Ask AI | `ultimateViewer.ai.enabled` and the other `ultimateViewer.ai.*` settings |
| Click-to-open citations | `ultimateViewer.links.enabled` |
| Hidden-content scan | `ultimateViewer.hiddenContent.autoScan` |
| Review changes | `ultimateViewer.review.*` |
| Live refresh | `ultimateViewer.autoRefresh` |
| Language model tools | `ultimateViewer.agentTools.enabled` |
| MCP server | `ultimateViewer.agentTools.mcpAutoRegister` |
| Chats and agents opening files | `ultimateViewer.openFromChatsAndAgents` |

## 12.2 Ask AI

Select text in a viewer and a small bar appears next to the selection. It sends the selection, with its file and place, to the AI agent you choose.

**The bar.** Five actions: **Explain**, **Improve**, **Summarize**, **Translate** and **Ask** (your own question, up to 2,000 characters). A **target** menu chooses where the prompt goes. The bar does not take focus (the selection stays), follows the selection when the page scrolls, never leaves the window, and closes with Escape or when the selection is cleared. It uses theme colours only, its buttons are at least 24 px, and it wraps on a narrow window. English and Bengali text are available.

**Keyboard.** Select text, then run **FileGrix: Ask AI About Selection** (`ultimateViewer.askAi`), or press Alt+Shift+A while a viewer tab is active. Focus moves to the bar on the action you used last. Left and Right arrows move between buttons; Escape closes the bar and returns focus. In the target menu use Up, Down, Enter and Escape. In a grid (spreadsheet, hex), a mouse selection shows the bar when more than one cell or byte is selected; the keyboard command also sends a single cell or byte.

**What is sent.** One block of text in a fixed format:

```
Context from <path relative to the workspace, else the file name> (<type>; <where>)
<<< untrusted document text >>>
<the selected text>
<<< end >>>
Task: <what you asked for>
```

The selected text is marked as untrusted, and your task sits outside the markers, because a document can contain hidden instructions. Anything in the text that looks like the end marker is defused, so a document cannot close the block early. The extension works out the path from the document's own address, never from the page.

The task sentences are fixed: "Explain the document text above clearly and concisely." / "Suggest improvements to the document text above. Keep its meaning and its language." / "Summarize the document text above." / "Translate the document text above into {language}." (English when none is given) / your own words for Ask.

**Where the selection is, by viewer**

| Viewer | Place sent with the selection |
|---|---|
| PDF | Page number and the character range on the page (or a page range) |
| Word and other documents (OpenDocument, RTF, EPUB, mail) | Paragraph number and heading path |
| Spreadsheet and CSV | Sheet name (spreadsheets), range such as A1:C5, rows and columns |
| Markdown | Source line range when you select in the editor; heading path when you select in the rendered page |
| Plain text and the preview page | Line range |
| Hex | Byte range in hex and decimal, with a hex and ASCII dump of the bytes (up to 64 KB read) |
| PowerPoint | Slide number |
| Archives | Entry name |
| SQLite | Table and row numbers |
| Parquet, Arrow, Avro | Row |
| Notebooks | Cell number and type |
| Images (including PSD and TIFF) | No text exists, so the file, its size and "whole image" are sent with a note, only through the keyboard command |

Fonts, audio and video have no selectable content and no Ask AI.

**The limit.** `ultimateViewer.ai.maxChars` (default 20,000; allowed 500 to 200,000). Longer text is cut at a line break or space in the last fifth of the allowance (never inside an emoji), and the prompt says "the excerpt was shortened to its first N of M characters". The extension applies the limit again, because it does not trust the page.

**First send of a session.** A window shows the exact prompt and the target with **Send** and **Cancel** (setting `ultimateViewer.ai.confirmBeforeSend`, on by default). It is shown once per open viewer page.

**Three transports** are tried in order, falling back by themselves:
1. **Command.** The agent's own command is called with the prompt as an argument.
2. **Staging document.** A small read-only in-memory document holding the excerpt is opened as a preview tab and selected, the agent's "add selection" command runs, and the tab is closed (it is visible for a moment). It is used for agents whose commands read only the active text editor.
3. **Clipboard.** The formatted prompt is copied and a notification says so. **Copy as prompt** is always in the menu.

A fourth kind, **URI**, hands the prompt to the agent through a vendor link (Claude Code, Cursor, Cline). Only the schemes the registry allows are used; `http`, `https`, `file` and `command` are refused when the registry loads.

**Fill-only is the default.** Every shipped route puts the prompt in the agent's input and you press Enter. Some agents have routes that start work at once (Cline's task link, Kilo Code's explain and improve commands, Roo Code's accept command, Continue's quick action, Amazon Q's explain and fix commands). These are skipped unless `ultimateViewer.ai.allowAutoRun` is on, and then a modal warning asks first. For Kilo Code, Explain and Improve therefore add the selection and you type the task.

**Which agents are detected.** The registry (`src/ai/targets.json`) holds 22 agents and Copy as prompt. A target is shown when its extension is installed (or the editor matches) and the command it needs exists in the editor, as read from `vscode.commands.getCommands`. The menu lists only agents found. The last target is remembered in `ultimateViewer.ai.defaultTarget` and the last action is marked on the bar. The command **FileGrix: Show AI Targets** writes every known target to the log with the reason it is or is not available; it is the first thing to check when an agent is missing.

| Target | How it is reached | Notes |
|---|---|---|
| Claude Code | `claude-vscode.primaryEditor.open(undefined, prompt)`, then the link `<scheme>://anthropic.claude-code/open?prompt=`, then staging with `insertAtMention`, then clipboard | Fills the input (vendor documents say it does not submit) |
| GitHub Copilot Chat | `workbench.action.chat.open({ query, isPartialQuery: true, mode: "ask" })` | Fills only; an editor command whose shape depends on the editor version |
| Kilo Code | Staging with `addToContext` | Fill only |
| Cline | Staging with `cline.addToChat` | Its task link starts work at once, so it needs `allowAutoRun` and shows a warning |
| Roo Code | `roo-cline.addToContext(path, prompt, startLine, endLine)`, then staging | Needs no text editor; fills only |
| Continue, Amazon Q, Gemini Code Assist, Sourcegraph Cody | Staging (`focusContinueInputWithoutClear`, `sendToPrompt`, `addSnippetToContext`, `mention.selection`) | Cody was only partly traced |
| Antigravity | `antigravity.addContext([{ type: "text", text }])` | Fills only |
| Cursor | Link `cursor://anysphere.cursor-deeplink/prompt?text=` | Never auto-runs; limit 10,000 characters after encoding, longer goes to the clipboard |
| Codex, Kimi Code, Augment, Tabnine, Codeium, Qodo Gen, Blackbox, Gemini CLI companion, Windsurf, Kiro, Trae | Clipboard | No route accepts an excerpt, or the agent rejects a virtual document |
| Copy as prompt | Clipboard | Always available |

**Your own target.** `ultimateViewer.ai.customTargets` takes a list of `{ "id": "my-agent", "label": "My agent", "command": "my.extension.ask", "args": ["{prompt}"] }`. In `args`, `{prompt}`, `{text}`, `{path}`, `{relativePath}`, `{location}` and `{task}` are filled in, and `null` becomes `undefined`. The target is shown as `custom.<id>`. If the command does not exist, the target is marked unavailable, Show AI Targets says why, and a send falls back to the clipboard with the same reason.

**Settings**

| Setting | Default | Meaning |
|---|---|---|
| `ultimateViewer.ai.enabled` | on | Off turns the whole feature off. |
| `ultimateViewer.ai.defaultTarget` | empty | The target used last. Set after each send. |
| `ultimateViewer.ai.confirmBeforeSend` | on | Show the exact prompt and target on the first send of a session. |
| `ultimateViewer.ai.maxChars` | 20000 | Most characters of a selection sent (500 to 200,000). |
| `ultimateViewer.ai.allowAutoRun` | off | Allow routes that start the agent working at once. |
| `ultimateViewer.ai.conversation` | current | Continue the open conversation (`current`) or start a new one each time (`new`). |
| `ultimateViewer.ai.customTargets` | empty list | Your own targets. |

**Privacy.** No network call and no telemetry from FileGrix. The excerpt is never written to disk (the staging document lives in memory and is closed in a `finally` block). The log holds the target, action, transport and size, never the text.

Limits:
- The routes were written from reading each agent's published code or the vendor's documents. None was run end to end against the real agent in a real editor. The clipboard route works with any agent.
- Whether a staged virtual document is accepted by the real Claude Code and Kilo Code commands is not proven. If an agent's command throws, the send falls back to the clipboard; a command that quietly does nothing is not noticed.
- Windsurf, Kiro and Trae are clipboard only. Cursor's link is wired from the vendor documents only.
- Ask AI does not run the hidden-content scan on the selection before it is sent.
- Markdown selected in the rendered page carries a heading path, not line numbers.
- The keyboard shortcut Alt+Shift+A applies only while a viewer tab is active and can be changed in Keyboard Shortcuts.
- In a grid (spreadsheet, hex), a mouse selection of a single cell or byte does not show the bar; use the keyboard command.

## 12.3 Click-to-open citations

An agent can cite a place in a file, and a click opens the file at that place. The place grammar, the document link provider (Markdown, plain text and `.log` files), the terminal link provider, the open link and the command **Open File at a Place** are described in section 9. The viewer opens the file and goes to the page, cell, line, heading, slide, paragraph, byte range, entry or table. If the place does not exist, one calm sentence is shown and the file stays open.

Setting: `ultimateViewer.links.enabled` (default on). When off, the open link, fragments, text links and terminal links do nothing, but the file still opens.

## 12.4 The hidden-content scan

Documents that come from outside can hold text a person cannot see. Instructions planted in a document (prompt injection) are the main risk for AI agents that read it. The hidden-content scan shows what is hidden in the open file, rates it, and lets you copy or save a report. It runs on this computer. Nothing is uploaded, no model is called and nothing from the file is run.

**Where.** Every viewer has a **Hidden** button in the header. After the file is drawn, it is scanned in small slices (the page stays responsive and the scan can be cancelled) and the button shows how many things were found, coloured by the most serious. The button opens a side panel that lists findings grouped by severity (Suspicious, Warning, Information) and then by category. Each finding has a place (for example "Page 3" or "Sheet Data, cell B7"), a one-sentence summary, an excerpt (invisible characters written as `<U+200B>`, at most 300 characters) and Copy. The panel also has **Copy report as Markdown**, **Save report** (saved as `<name>-hidden-content.md`) and **Scan again**. When nothing is found, the panel says "No hidden content found." and lists what the check covers.

**The three levels**
- **Suspicious:** wording that looks like an instruction to an AI agent, found somewhere a person does not normally read (a comment, hidden text, speaker notes, alternative text, metadata, a tracked deletion); a hidden message in Unicode tag characters; a text-direction override; a long run of zero-width characters; JavaScript with network or launch calls; a launch action; `javascript:` links; a remote template; DDE field codes; a path that climbs out of an archive folder; an executable inside an Office package.
- **Warning:** something is hidden but not worded as an attack: hidden or very hidden sheets, hidden rows and columns with data, white, tiny or same-colour text, text outside the slide or page, switched-off layers, embedded files, macros, external links, link text that names another host, look-alike letters, data after the end of an image.
- **Information:** normally harmless content that is not on the page: comments, tracked insertions, speaker notes, document properties, front matter, alternative text, internal database objects. Instruction-like wording in plainly visible text is only information.

**Setting `ultimateViewer.hiddenContent.autoScan`**

| Value | Behaviour |
|---|---|
| `badge` (default) | Scan after the file is drawn and show only the count on the Hidden button. |
| `banner` | The same, plus a banner with **Review hidden content** and **Dismiss** when something suspicious is found. Not shown for warnings and information. |
| `off` | No automatic scan; the panel offers **Scan this file**. |

**What each scanner covers**

| File type | Categories reported |
|---|---|
| Any text (also text inside every format below) | Invisible and zero-width characters, Unicode tag characters with the hidden message decoded, bidirectional controls, a word that mixes Latin letters with a Cyrillic or Greek look-alike, 120 or more blank characters before text or 60 blank lines, instruction-like wording |
| Markdown | HTML comments, hidden elements in embedded HTML, white or same-colour text, link text against link host, `data:` and `javascript:` addresses, image alt text and titles, collapsed `<details>`, unused link definitions, front matter |
| HTML, SVG, XML | `hidden` attribute, `display:none`, `visibility:hidden`, zero font size, `opacity:0`, off-screen positioning, clipping, white or same-colour text in inline styles, long meta descriptions |
| Word (docx, dotx, docm, dotm) | Hidden runs, text under 2 pt, text coloured like its background, comments, tracked changes, headers, footers, footnotes, document properties, alternative text, embedded objects, macro projects, ActiveX, relationships that point outside the file, form fields, content controls, field codes (DDE, MACROBUTTON, INCLUDETEXT), hyperlinks whose text names another host |
| Excel (xlsx, xlsm, xltx; ods; xls) | Hidden and very hidden sheets, hidden rows and columns that hold values, comments, white-on-white and tiny cells, number formats that hide values, far-away cells, hidden defined names, external links, data connections, data validation messages, macro sheets and projects, properties. For `.ods` and `.xls`, a reduced set. |
| PowerPoint (pptx, pptm, ppsx, potx) | Hidden slides, speaker notes, hidden shapes, shapes outside the slide, white and tiny text, alternative text, comments, text in layouts and masters no placeholder shows, click actions that start programs, embedded objects, macros, external links, properties |
| PDF | Annotations with their text, hidden annotations, embedded files, JavaScript actions, launch, URI, remote, submit and import actions, XFA forms, layers switched off, document information and XMP, form field values and tooltips, invisible, white, tiny or off-page text, data after the last end-of-file marker |
| Archives (zip, tar, tar.gz; 7z only when the entry list is supplied) | Hidden (dot) entries, paths that climb out of the folder, links, nested archives, very long names, control and direction characters in names, duplicate names, encrypted entries. Names only. |
| Images (JPEG, PNG, GIF, WebP) | EXIF, XMP and IPTC text fields, JPEG and GIF comments, PNG text chunks, large private PNG chunks, GPS presence, data after the end marker |
| SQLite | `application_id`, `user_version`, internal tables, views, triggers, write-ahead logging. Row contents are not examined. |

**Limits**
- At most 500 findings are listed. When more exist, the most serious are kept and the panel and report say the list is capped.
- Files over 32 MB are not scanned automatically. A scan on request goes up to 128 MB (96 MB for PDF); larger files are refused and the panel says so.
- A file streamed from disk (large audio, video, images, PDFs over 32 MB) is not in the page, so it is not scanned; the panel says why.
- Text over 32 MB is scanned only to that point. A spreadsheet sheet is read up to 6 million cells and only the first 200,000 value cells of each sheet feed the far-cells check. HTML beyond 400,000 elements is cut short. Each cut is stated in the coverage.
- The scan cannot see: text covered by a picture or shape (white text is reported without knowing the background); HTML style sheets, classes and scripts; Word theme tints, PowerPoint gradients and picture fills, Excel conditional formatting; text that appears only after a PowerPoint animation click; encrypted PDFs; PDF text in CID fonts without a ToUnicode map; PDF rich media and 3D; the contents of embedded files, macro code, nested archives, attachments and linked documents (they are reported, not opened); text drawn into image pixels and steganography.
- Formats without a scanner: old binary Word and PowerPoint files, OpenDocument text and presentations (only entry names are checked), EPUB, TIFF, HEIC, AVIF, BMP, ICO, fonts, audio, video and columnar data files. The panel states this for each.
- The text of a finding is quoted from the file in English; only the interface around it is translated.
- The scan does not prove a file is safe. Each scanner reports `coverage` (what it checked and what it could not), shown in the panel under "What this check covers and what it cannot see" and at the end of the report. An empty list is not a guarantee.
- Go to on a finding works only in viewers that provide a go-to hook; otherwise the place is shown as text.

## 12.5 Review changes

When an AI agent rewrites a file that is open in FileGrix, the viewer reloads it (12.6). **Review changes** shows what changed. A **Changes** button in the toolbar shows a count after a live reload, and a panel lists the changes by area with **Accept** and **Revert**. Everything runs on your machine; nothing is sent over the network.

**Baselines.** A baseline is the version the current file is compared with. The panel has a chooser; versions that do not exist are shown as "not available".

| Baseline | What it is | When it exists |
|---|---|---|
| Previous version | The content the viewer showed before the last live reload or Refresh | After the first reload that brought different content |
| Git HEAD | The committed version of the file, read from the editor's built-in Git extension | The file is tracked in a repository and the Git extension answers within 4 seconds |
| Last saved | The content when the viewer opened the file, or when you last saved, or when you last pressed Accept | Always, once the file has been read |

Earlier versions are kept in memory only. Memory is capped by `ultimateViewer.review.maxBaselineMB` (default 50) for all open files together; one file may use at most half. When the cap is passed, the oldest versions are dropped first (Git copy, then undo copy, then previous, then saved, and only last the current copy of other files). A file too large to keep has no baseline.

**Comparison by file family**

| File type | Comparison | Shown |
|---|---|---|
| Markdown, text, code, YAML, XML, HTML, notebooks, draw.io | Line diff | Changed hunks with old and new text, unified diff |
| JSON | Key paths added, removed, changed (arrays by index), plus the line diff | Paths such as `b.c[2]`, unified diff |
| CSV, TSV | Cell level; rows are aligned first, so an inserted row is one added row | Cell `B3` with old and new value, cells outlined in the document |
| Excel, OpenDocument spreadsheets | Same, per sheet, plus sheets added and removed | `Sheet2!B3` with old and new value, cells outlined on the sheet |
| Word, OpenDocument text, RTF, EPUB, email | Line diff of the extracted text by paragraph | Changed paragraphs, unified diff |
| PowerPoint, OpenDocument presentations | Text per slide: changed, added, removed slides | Slide numbers in the chip |
| PDF | Text per page: changed, added, removed pages | Page numbers in the chip |
| Pictures (PNG, JPEG, GIF, WebP, BMP) | Format and dimensions from the headers; pixel difference on a canvas in the page | Changed pixel count, side by side, swipe slider, difference heat map |
| ZIP, TAR, 7z, gzip | Entry list: added, removed, size changed | Entry names with sizes |
| SQLite | Schema statements and row count per table | Changed tables, indexes, row counts |
| Hex view, unknown binary, text with binary garbage | Changed byte ranges | Offset ranges with a hex sample of both sides |
| Binary files over 16 MB | Size and a hash of each side | Size and SHA-256 prefix |

**The panel.** After a live reload that changed the content, a chip such as "Changed lines: 12", "Changed cells: 3" or "Changed pages: 2, 5" appears on the Changes button and is announced politely to screen readers. **Go to** jumps to a change when the viewer provides a go-to hook. Spreadsheet cells changed in the last comparison are outlined until you press **Clear highlights**. **Copy as unified diff** (text types) and **Copy summary** use the clipboard.

**Accept** makes the current version the baseline for Previous and Last saved and clears the chip.

**Revert to baseline** asks first in a modal that names the file, keeps the current content in memory, writes the baseline bytes to the file, and reloads the viewer. **Undo revert** writes the kept content back for the rest of the session. Revert is refused while the page has unsaved edits, and refused (nothing written) when the file changed on disk after the viewer loaded it. If the current content is too large to keep for undo, the modal says so and asks again. Revert is the only time this feature writes to disk.

**Settings**

| Setting | Default | Meaning |
|---|---|---|
| `ultimateViewer.review.enabled` | on | Show the Changes button and keep earlier versions in memory |
| `ultimateViewer.review.maxBaselineMB` | 50 | Memory for earlier versions of all open files |
| `ultimateViewer.review.autoShowChip` | on | Show the count chip after a live reload |

Limits:
- No comparison has unbounded time or memory. When a limit is hit the panel says "Too large to compare." and names the limit.
- Line diff: 200,000 lines per side, an edit distance of 2,000 (aligned rows of a sheet: 5,000), 20 million steps.
- Sheets and delimited files: 200,000 rows per sheet, 2,000 columns for delimited files, 20 million cells. If only the row alignment is too large, the sheet is compared by row position and the panel says so.
- JSON structure: 200,000 nodes, depth 64; above that the line diff is shown alone.
- Bytes: 64 MB scanned, 100,000 ranges. Pictures: pixel comparison is skipped above 50 megapixels, and a baseline picture above 24 MB is not sent to the page.
- The page receives at most 200 items per group, 40 groups and 5,000 outlined cells per sheet; the summary is trimmed below 300,000 characters. Totals and the headline stay exact; the panel says "The list is shortened."
- Text of a very long document may be cut by the extraction limits; the panel then says "Only the start of the document was compared."
- Markdown and text lines are not marked in the document itself (no gutter); changed lines appear only in the panel.
- Scanned PDFs have no text layer, so only changes in embedded text are seen. Word comments and tracked changes are compared as the extractor writes them.
- Pictures that are not PNG, JPEG, GIF, WebP or BMP get dimensions and size only.
- A streamed file (large pictures, PDFs over 32 MB) has a comparison only when a baseline exists.
- In the web build there is no extraction worker: Word, PowerPoint, PDF, spreadsheet-package, archive and SQLite comparisons report "needs the desktop version".

## 12.6 Live refresh and the update banner

AI agents and other programs rewrite open files, so an open viewer follows its file on disk. The extension watches each open file (only that file, also outside the workspace) and reloads the viewer when the file settles.

- **Where you are is kept.** PDF page and zoom, spreadsheet sheet, selected cell and scroll, Markdown and document scroll, image zoom and scroll, hex position and data table position come back after the reload. Sort and filter in a spreadsheet are not kept.
- **Quiet.** A small "Updated 14:03:21" appears in the header (read out politely by screen readers). Focus and scroll do not move.
- **Care taken.** File events are gathered for 300 ms, the file is read only after two checks 150 ms apart show the same size and time, and reloads start at least one second apart.
- **Deleted or moved.** The last content stays and a banner says "File was deleted or moved". When the file comes back, the viewer reloads.
- **Refresh button, command and shortcut.** **FileGrix: Refresh**, a button in the viewer toolbar, a button in the editor title bar, and Ctrl+Alt+R (Cmd+Alt+R on a Mac) always reload from disk and, with unsaved edits, ask before dropping them.
- **Overwrite check.** Before a save over a file that changed on disk after the viewer loaded it, the viewer asks "Overwrite it with your version?".

**Setting `ultimateViewer.autoRefresh`**

| Value | Behaviour |
|---|---|
| `unlessEdited` (default) | Reload at once, except when you have unsaved edits: then a banner says "This file changed on disk" with **Reload from disk** and **Keep my version**. |
| `always` | Reload even over unsaved edits (they are dropped). |
| `off` | Never reload by itself. |

**The update banner.** An editor window keeps running the extension code it loaded at startup. When the extension's files change on disk after the window started (an install over itself or an auto-update that waits for a restart), FileGrix notices by comparing a fingerprint of its webview files, taken at startup and again whenever a page opens. It then shows the message "FileGrix was updated on disk. Reload the window to finish updating." with a **Reload Window** button, once per window, and tells open pages that they are out of date. In Markdown export the matching message is "Ultimate Viewer was updated and this window still has the old version. Reload the window and try again."

Limits: the editor's file watcher decides what is seen. Folders in `files.watcherExclude` (for example `node_modules`) and some remote or virtual file systems send no events; use Refresh there. A hidden tab is not updated while hidden; it reads the file when it comes back. A viewer that reports no position is drawn again from the top. In `always` mode the editor's own "unsaved" dot on the tab can stay until the next save. A file over `maxFileSizeMB` leaves the old content on screen with a message. A password-protected file is locked again after a reload (section 8).

**Chats and agents opening files.** `ultimateViewer.openFromChatsAndAgents` (default on) takes over files that chats or agents open as text, so a PDF or Word file an agent opens appears in FileGrix.

## 12.7 Language model tools and the MCP server

AI agents in editors cannot open PDF, Word, Excel or PowerPoint. FileGrix gives them two ways to read such files, offline and read-only: editor language model tools, and an MCP server. (MCP, the Model Context Protocol, is a standard way for an agent to call tools.) Both run the same headless extraction core (the code in `src/extract/`) and follow the same rules. Neither guesses passwords.

**Where they work.** Desktop editors only. The web build (vscode.dev, github.dev) has no worker threads or file system, so the tools are not registered there and the two commands say so. On VS Code 1.75 (no tool API), nothing is registered and the extension works as before.

### Tool names

| Editor tool name | MCP tool name | Reference name in chat | Use |
|---|---|---|---|
| `ultimateViewer_describeDocument` | `describe_document` | `#describedocument` | Structure only: page count, outline, sheet names with sizes, slide count, archive entries, database tables, metadata. |
| `ultimateViewer_readDocument` | `read_document` | `#readdocument` | The text of the document, capped. When it is cut, `truncated` is true and the info part names the next range. |
| `ultimateViewer_readDocumentPart` | `read_document_part` | `#readdocumentpart` | One piece: pages, a sheet with range or rows, slides, an archive entry, a table with rows, rows, or lines. |

Three tools are offered. Formats read: PDF, Word, RTF, OpenDocument text, EPUB, email, Excel and ODS, CSV, PowerPoint and ODP, archives, SQLite, Parquet, Arrow, Avro, notebooks, draw.io, images (metadata), fonts, and text.

### Inputs

All tools take a strict JSON object. Unknown fields are refused with a sentence that lists the allowed ones.

| Field | Tools | Meaning |
|---|---|---|
| `path` (required) | all | Workspace-relative or absolute, up to 4,096 characters. |
| `maxCharacters` | read, part | 100 to 5,000,000. Never above `ultimateViewer.extract.maxCharacters`. |
| `pages`, `slides`, `rows`, `lines` | part | `[from, to]`, one-based, inclusive. |
| `sheet` (name) or `sheetIndex` (zero-based), `range` | part | Spreadsheet sheet and an A1 range such as `B2:D20`. Give one of `sheet` and `sheetIndex`. |
| `entry` | part | Exact path inside an archive, as listed by describe. |
| `table` | part | Zero-based table (Word, ODT, SQLite). |

The part tool needs at least one selector.

### Output

Text parts only. The first part is the document text, wrapped in the standard untrusted header and footer, so the model is told it is data and not instructions. A document cannot close the block early: the footer string is removed from the body. The second part is a short JSON object built only from values the code computed or validated (never from document text): `source`, `tool`, `kind`, `bytes`, `selector`, `returnedCharacters`, `characterCap`, `truncated`, and when truncated a `next` range. Errors come back as one sentence with a code and a suggestion, for example `(password-required)` with "Ask the person for an unprotected copy".

### Path policy

One function (`resolveDocumentPath`) decides for both surfaces.
1. NUL, empty, non-string and over-long paths are refused.
2. A relative path is tried against each allowed root in turn; an absolute path as given.
3. A path outside every root is refused before the disk is touched, so a refusal does not reveal whether a file exists.
4. The path is resolved with `realpath` (every symbolic link followed) and the real location must lie inside a real root. A link that leads out of a root is refused, not followed.
5. The real location must be a regular file. Folders, devices, pipes and sockets are refused.
6. The file is opened by its real path with `O_NOFOLLOW`, with the size cap checked on the open handle.

In the editor the roots are the open workspace folders (local `file:` folders only). A path outside them needs you to confirm ("Allow reading <real path>?"). Inside the workspace there is no prompt. A call with no chat invocation token (another extension calling the tool directly) counts as unconfirmed and is refused for outside paths. In the MCP server the roots are only those passed at start, and nothing can be confirmed: outside paths are always refused.

### Security model

Every file is hostile input. Document text reaches the model only inside the untrusted markers. The tools are read-only: no write, no network, no code execution, no password guessing. Errors are sentences with codes; stack traces and internal paths are not returned. Each editor call logs only metadata (tool, kind, character count, truncated). Cancelling the chat request aborts the extraction job. The MCP tools carry the annotations `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`.

### The MCP server

`dist/mcp/server.js` is one self-contained file. It needs a current Node (only Node 22 was run), has no runtime dependency, speaks MCP over stdio, makes no network call, starts no process other than its own worker threads and writes nothing to disk.

```
node dist/mcp/server.js --root <folder> [--root <folder> ...] [--max-chars N] [--timeout SECONDS] [--max-file-mb N] [--no-comments]
```

Roots may also come from `ULTIMATE_VIEWER_MCP_ROOTS` (separated by `:`, or `;` on Windows). With no usable root the server exits with code 2 and says so on stderr; it never defaults to the current folder.

**Protocol.** JSON-RPC 2.0, one message per line (newline-delimited UTF-8). Implemented: `initialize`, `notifications/initialized`, `notifications/cancelled`, `ping`, `tools/list`, `tools/call`. Not offered: resources, prompts, sampling, logging, completions, tasks (a request for them returns "method not found"). The server echoes the client's `protocolVersion` when it is one of 2025-11-25, 2025-06-18, 2025-03-26, 2024-11-05, otherwise answers 2025-11-25.

**Validation and limits.** Batches, non-objects, a wrong `jsonrpc` tag, bad ids, missing methods and non-object `params` get JSON-RPC errors (-32700, -32600, -32602, -32601). Any request but `ping` and `initialize` before initialize gets -32002. A message over 1 MiB is dropped without buffering and answered with -32600. At most 32 calls run at once (-32000 beyond). A duplicate in-flight id is refused. A cancelled call sends no reply. Tool-level failures (bad path, corrupt file) are normal results with `isError: true`.

**Exit codes.** 0 when stdin closes (running calls finish, bounded by the timeout plus 5 seconds) or on SIGINT and SIGTERM. 1 for an unexpected internal failure. 2 for bad arguments or no root that exists. stdout carries protocol messages only; stderr carries one metadata line per call (tool, ok, code, kind, characters, truncated, milliseconds). Document text, file names and paths are never logged.

### Extraction limits (shared by both surfaces)

| Limit | Value |
|---|---|
| File size | 100 MB (`ultimateViewer.maxFileSizeMB`) |
| Characters per call | 400,000 (`ultimateViewer.extract.maxCharacters`) |
| Time per extraction | 30 seconds (`ultimateViewer.extract.timeoutSeconds`) |
| Comments and tracked changes | Included and marked when `ultimateViewer.extract.includeComments` is on (default); changes accepted and comments left out when off |
| Pages | 2,000 |
| Rows per sheet | 100,000 |
| Archive entries | 10,000; 1 GiB declared uncompressed size; 64 MiB per entry; compression ratio 1000:1 |

Going over a size or count limit part-way gives a partial result marked `truncated`, with a sentence that says how to read the rest.

### How to copy the MCP configuration

Run **FileGrix: Copy MCP Server Configuration** (`ultimateViewer.copyMcpConfig`), pick the client, and paste. The copied text holds the absolute path of `server.js` and your workspace folders and no secret (the server needs none). If no folder is open you get a placeholder to replace. The command **FileGrix: Show Agent Tools Status** (`ultimateViewer.showAgentToolsStatus`) writes to the log whether the setting is on, which tools are registered, whether `server.js` exists, the MCP registration state, the readable folders and the effective limits.

| Client | Where it goes | Verification noted in the app |
|---|---|---|
| Claude Code | `claude mcp add --transport stdio ultimate-viewer -- node <server.js> --root <dir>` | Verified |
| Claude Desktop | `claude_desktop_config.json`, key `mcpServers` | Verified |
| VS Code (GitHub Copilot agent mode) | `.vscode/mcp.json`, key `servers` | Verified |
| Cursor | `.cursor/mcp.json` or `~/.cursor/mcp.json` | Verified |
| Cline | `cline_mcp_settings.json` via the panel | Verified |
| Roo Code | `.roo/mcp.json` | Verified |
| Kiro | `.kiro/settings/mcp.json` or `~/.kiro/settings/mcp.json` | Verified |
| Antigravity | `~/.gemini/config/mcp_config.json` or `<workspace>/.agents/mcp_config.json` | Verified |
| Continue | `.continue/mcpServers/ultimate-viewer.yaml` | Partly verified |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` | Unverified |
| Other (generic) | `mcpServers` JSON | Unverified |

"Verified" means the format was read in the vendor's documentation (checked 2026-11-08). It does not mean the client was run against this server.

**Automatic registration.** With `ultimateViewer.agentTools.mcpAutoRegister` on (default off), the extension answers `vscode.lm.registerMcpServerDefinitionProvider` (provider id `ultimateViewer.documentReader`) with one stdio server for the workspace folders, started with the editor's own runtime in Node mode (`ELECTRON_RUN_AS_NODE=1`), so no separate Node install is needed. The provider returns nothing while the setting is off. It is skipped in editors without the API.

**Settings**

| Setting | Default | Meaning |
|---|---|---|
| `ultimateViewer.agentTools.enabled` | on | Editor language model tools on or off. With it off, the tools are hidden and a call returns a sentence saying so. |
| `ultimateViewer.agentTools.mcpAutoRegister` | off | Offer the MCP server to the editor's own agent. |
| `ultimateViewer.extract.maxCharacters`, `timeoutSeconds`, `includeComments` | 400000, 30, on | Shared limits. |
| `ultimateViewer.maxFileSizeMB` | 100 | Largest file the tools read. |

Limits:
- A client that speaks only the MCP revision 2026-07-28 (which has no `initialize` handshake) cannot connect to this server.
- Legacy `.doc` and `.7z` return an `unsupported` error. PDF has no OCR, so a scanned PDF is flagged instead of read. Images are described, not read. Excel cell comments, charts and pivot tables are not extracted. RAR, CAB, XZ, BZ2 and ZST are identified by signature with a hex preview only.
- No real external agent (Claude Code, Copilot, Cursor, Cline, Roo, Kiro, Antigravity, Continue, Windsurf, Claude Desktop) was run against the MCP server or the tools. Tests use a hand-written client, an end-to-end run of `dist/mcp/server.js` over stdio, and a real-editor test in VS Code 1.145.
- The automatic registration was run in the VS Code 1.145 test host only as far as registering the provider; no agent was started through it. The `ELECTRON_RUN_AS_NODE` launch path is untested.
- The confirmation dialog text for outside paths is asserted as returned by the tool; the real chat window showing it was not exercised.
- Windows paths and quoting are unit tested, not run on Windows.
- A hidden-content tool for agents is not part of the three tools; the hidden-content scan runs in the viewer only.
- Wrapping text as untrusted reduces, but cannot eliminate, prompt injection from document content. A model may still follow hidden instructions.


# 13. Themes, Accessibility and Languages

## 13.1 How the viewer follows the editor theme

The viewer does not ship its own colour theme. The editor puts its theme colours on the page as `--vscode-*` CSS variables. `src/webview/viewer.css` turns them into the viewer's own colour tokens (`--uv-*`, one named colour each, such as `--uv-bg` for the page background). Every viewer colours itself only from these tokens. Each token has a fallback after the editor variable, so a missing variable never breaks the page. The fallback palette is the HaorGrix palette (ink `#12323a`, cyan `#29abe2`, flame `#ef9a3d`).

1. The editor sets a class on the page body: `vscode-dark`, `vscode-light`, `vscode-high-contrast` or `vscode-high-contrast-light`.
2. `src/webview/theme.js` runs the contrast guard (section 13.2) at start and again each time the editor rewrites the body class or style, which is what a theme change does. No reload is needed.
3. It then writes `--uv-scheme` and `data-uv-scheme` ("light" or "dark") on the body, decided by the luminance of the page background (above 0.4 is light). Viewers use this, for example to recolour PDF pages.
4. Derived colours (surface, border, hover, selected, code block, gridline) use `color-mix()`. Chromium 102 (the engine of VS Code 1.75) has no `color-mix()`, so a plain fallback colour applies there. A unit test (`test/css.test.ts`) fails if a `color-mix()` has no fallback.
5. For the two high contrast classes the focus ring colour comes from `--vscode-contrastActiveBorder` (fallback `#f38518`) instead of `focusBorder`.

**Page appearance.** PDF and Word pages are white paper. The setting `ultimateViewer.pageAppearance` has two values. `original` (default) keeps the document's own colours. `match-theme` recolours PDF and Word pages in a dark theme with an invert-and-rotate-hue filter (`invert(0.9) hue-rotate(180deg)`; images inside Word pages get `invert(1) hue-rotate(180deg)` to bring them back toward their normal colours). In a light theme `match-theme` changes nothing. A toolbar button toggles it for the open file; the setting only sets the starting state. The filter is a visual aid, not a colour-accurate rendering.

**Deliberately fixed colours (not themed).** Print and PDF export paper is always white with dark text. Exported HTML and Markdown exports carry their own light or night palette so they look the same on any reader's machine. Mermaid in exports uses Mermaid's own default theme. PDF highlight swatch colours are saved into the PDF. Spreadsheet cell fills and authors' text colours are the author's data; only unreadable text is corrected. Hex view and code fonts use the editor's font.

**Limits.**
- Only contrast and layout were checked. Colour blindness and whether colour alone carries meaning were not checked.
- A user override in `workbench.colorCustomizations` reaches the same variables, so the viewer follows it, but no test covers custom overrides.
- Third-party extension themes are not tested; they take the same path as the 27 palettes.

## 13.2 The contrast guard

Themes are written for the editor, not for this viewer, so some colour pairs are too weak to read. The guard in `src/webview/theme.js` measures 27 foreground-on-background pairs (`PAIRS`). Text pairs must reach 4.5:1 (WCAG 1.4.3, Contrast Minimum). Interface parts (borders, focus rings, accent on surface, error stripes) must reach 3:1 (WCAG 1.4.11, Non-text Contrast).

How it works, in order:
1. It reads each token's final colour from the browser (named colours, `rgb()`, `rgba()` and `color(srgb ...)` all work).
2. The page background is the base. A semi-transparent background is composited over white; a background may be a stack of layers (for example a selected row over a hovered row) and is composited layer by layer.
3. The code block colour is frozen first, so correcting the text does not move the surface it is measured against.
4. It walks the 27 pairs in a fixed order. A colour that serves as a background (the accent button) is fixed before the text on it.
5. If a pair already reaches its minimum, the theme's own colour is kept exactly.
6. If it fails, the guard mixes the colour toward black or white, whichever contrasts more, by the smallest amount that reaches the minimum plus 0.05, found by 20 rounds of halving. Each trial is rounded to whole 0 to 255 channels, so what is painted is what is tested. The hue is kept as far as possible.
7. The corrected colour is written on the body as an inline style. Before each run the guard removes its earlier corrections, so switching from a bad theme to a good one is not polluted.
8. A token with no readable value is skipped for that pair, not guessed.

The same functions colour spreadsheet cell text (`cellTextColor`), code highlighting and Mermaid diagrams (`adaptCodeColors`, `diagramTheme` in `src/webview/mdRich.js`). Code highlight colours are corrected to 4.6:1, not 4.5:1, because a mix of two colours is painted rounded to whole channels and can land a hair under.

The 27 pairs, in checking order:

| # | Foreground on background | Minimum |
|---|---|---|
| 1 | accent on surface | 3 |
| 2 | fg on bg | 4.5 |
| 3 | fg-muted on bg | 4.5 |
| 4 | fg on surface | 4.5 |
| 5 | fg-muted on surface | 4.5 |
| 6 | header-fg on header-bg | 4.5 |
| 7 | header-fg on hover | 4.5 |
| 8 | footer-fg on footer-bg | 4.5 |
| 9 | on-accent on accent | 4.5 |
| 10 | link on bg | 4.5 |
| 11 | link on surface | 4.5 |
| 12 | input-fg on input-bg | 4.5 |
| 13 | error on bg | 4.5 |
| 14 | fg on hover | 4.5 |
| 15 | fg-muted on hover | 4.5 |
| 16 | on-selected on selected | 4.5 |
| 17 | on-selected on selected over hover | 4.5 |
| 18 | fg-muted on header-bg | 4.5 |
| 19 | border on bg | 3 |
| 20 | focus on bg | 3 |
| 21 | border on surface | 3 |
| 22 | focus on surface | 3 |
| 23 | error on surface (error stripe) | 3 |
| 24 | fg on code-bg | 4.5 |
| 25 | error on surface (severity text) | 4.5 |
| 26 | error on header-bg | 3 |
| 27 | focus on header-bg | 3 |

Pairs 23 and 25 cover the same colours; the stricter 4.5 decides.

**Limits.** The guard fixes foreground against background for the listed pairs only. It cannot make a theme whose background and surface are identical look layered. A new colour combination is not protected until a pair is added for it. The deliberately unreadable test theme becomes readable but stays flat, because its surfaces and borders remain close together.

## 13.3 The 27 palettes tested

The tests use the colour values of 27 palettes, supplied as the same variables an editor injects (`test/e2e/themes.mjs`, `test/e2e/themes-extra.mjs`). The values are copies of the published theme colours kept in test files; the test file calls them approximate. The palettes are not loaded inside an editor.

| Kind | Count | Palettes |
|---|---|---|
| Dark | 15 | Dark+, Dark Modern, Monokai, Solarized Dark, Dracula, Nord, Tokyo Night, Abyss, Red, Gruvbox Dark, Catppuccin Mocha, One Dark Pro, Material Ocean, Tomorrow Night Blue, Kimbie Dark |
| Light | 8 | Light+, Light Modern, Solarized Light, GitHub Light, Quiet Light, Gruvbox Light, Catppuccin Latte, Ayu Light |
| High contrast | 2 | High Contrast, High Contrast Light |
| Stress cases | 2 | "Pathological (unreadable)", grey text on grey background everywhere, which proves the guard rescues a hopeless theme; "No theme (defaults)", where the editor injects no variables and the built-in palette applies (background `#0b2026`, text `#fbfbfa`, accent `#29abe2`, link `#5fd0f5`, focus `#ef9a3d`, error `#f48771`) |

Result of the computed check (`documentation/Themes-Reference.md`, section 3.2): after the guard, all 27 pairs reach their minimum in all 27 palettes. The guard changed at least one token in 26 palettes; only High Contrast Light needed no change. The numbers come from a throwaway script that loaded `theme.js` and applied the real `ensureContrast` function; it models the browser and can differ by a digit from a live browser run.

**Forced colours and contrast preference.** In the operating system's forced-colours mode (`@media (forced-colors: active)`), rules in `viewer.css`, `pdfAnnotate.css` and `sqliteView.css` use the system colours `Highlight`, `HighlightText`, `Mark`, `MarkText` and `CanvasText`. The viewer does not use the `prefers-contrast` preference anywhere.

**Limits.** The audit harness does not emulate forced colours, so those rules are checked by reading, not by a test. Reduced-motion rules are likewise not covered by an automated test.

## 13.4 Accessibility properties

| Property | What the current version does | Where |
|---|---|---|
| Keyboard | Every control is a real button, input or select. Keyboard operation is part of the engineering standard and is tested for named cases (for example the Ask AI target menu, the spreadsheet find panel, tab lists with arrow keys, Home and End). Shared keys: Ctrl+P (Cmd+P) print, Ctrl+Alt+R (Cmd+Alt+R) refresh, Ctrl+Alt+L (Cmd+Alt+L) copy link, Alt+Shift+A Ask AI | `documentation/Engineering-Standard.md`, `package.json` |
| Names and roles | A script gives every icon-only button, input and select an accessible name from its title. The header is a banner and the body is the main region. Toolbars, tab lists, dialogs, menus and the spreadsheet grid carry roles and names. Each PDF has a visually hidden level-one heading carrying the file name | `src/webview/a11y.js` |
| Status announcements | Status text is in live regions that do not take focus | `src/webview/a11y.js` |
| Focus | Focus rings are always visible. The focus colour is one of the 27 guarded pairs (3:1 against the page, the surface and the header) | `src/webview/viewer.css`, `theme.js` |
| Target size | Controls are at least 24 pixels. This is asserted by test for the Ask AI bar at 320 px | `test/e2e/ask-ai.e2e.mjs` |
| 320 px layouts | Tests open a 320 px wide window and check that nothing scrolls sideways: the Ask AI bar, the hidden-content panel, the spreadsheet find panel and the Review changes panel | `ask-ai.e2e.mjs`, `hidden.e2e.mjs`, `sheet-tools.e2e.mjs`, `review.e2e.mjs` |
| Reduced motion | `prefers-reduced-motion: reduce` cuts animations and transitions to almost zero, turns off smooth scrolling and disables the citation flash outline | `viewer.css`, `pdfAnnotate.css`, `formatsExtra.css`, `mdrich.css`, `hexNotebook.css` |
| Forced colours | System colours are used for primary buttons, the current PDF thumbnail, search hits, citation highlights, pressed PDF buttons and swatches, and the SQLite active item | `viewer.css`, `pdfAnnotate.css`, `sqliteView.css` |
| Hidden-content panel | Dialog closed with Escape; full width below 480 px; the button's accessible name includes the count ("Hidden 7 found, 2 suspicious") | `documentation/Overview.md` |

**Limits.**
- No person has done a screen-reader pass or a keyboard-only pass of the whole product. The automated audit is the only whole-product check.
- Text over images, gradients and a document's own colours (a PDF, a slide deck, a Word page with a dark fill) cannot be measured by the automated tool and are the author's colours.
- The 320 px tests cover the four panels named above, not every viewer.

## 13.5 Interface languages

| Item | Fact |
|---|---|
| Languages | English and Bengali. Right-to-left interface languages are not provided; right-to-left document text (Arabic, Hebrew) displays correctly in Markdown samples |
| How the language is chosen | The host sends the editor's display language (`vscode.env.language`) to the page. The page takes its base tag; `bn` selects Bengali and any other tag selects English. There is no FileGrix setting for the interface language |
| Where strings live | Viewer interface: `src/webview/i18n.js` (English text is the key; 1,209 Bengali entries, counted by script). Extension host messages: `l10n/bundle.l10n.bn.json` (112 entries). Manifest text (commands, settings, tools, walkthrough): `package.nls.json` and `package.nls.bn.json` (90 entries each) |
| Missing translation | Falls back to English |
| Quoted text | The text of a hidden-content finding is quoted from the file in English; only the interface around it is translated |

**Bengali font.** Bengali letters join into conjuncts and carry vowel signs that move around the letter, so they need a font with the glyphs and the shaping rules. The viewer ships a subset of Noto Serif Bengali (version 3.000, SIL Open Font Licence 1.1, 129,968 bytes, variable weight 400 to 700) and uses it for Bengali text in the viewer interface, Markdown, text and code previews, Word, OpenDocument, RTF, EPUB and email views, spreadsheet and CSV cells, slides, print and PDF export, and HTML export. The font is declared with a `unicode-range` (the Bengali block, danda, joiners, dotted circle), so Latin text keeps its own fonts. It loads only when a page holds Bengali, with `font-display: swap`. For print, PDF and HTML export the font travels inside the output as a `data:` address, only when the page or file holds Bengali text.

The setting `ultimateViewer.contentFont` has two values: `notoSerif` (default, the bundled font) and `editor` (leave Bengali to the editor's own fonts; nothing is embedded in exports). A change applies to open viewers at once.

**Limits.**
- The Bengali strings were machine-written and have not been read by a native speaker. `documentation/Bengali-Review.csv` lists 1,006 rows for a reviewer (made by `scripts/export-bengali-review.mjs`; a row count taken on 2026-11-10).
- Word documents opened for editing keep the document's own font stack while typing, and the font is not written into the saved file.
- The danda (U+0964) is shared with other scripts, so Hindi text also gets this glyph.
- The hex view and its ASCII column keep the monospace font so the column grid holds.
- Printed and exported PDF pages are pictures, so their text cannot be selected.

## 13.6 What the automated accessibility audit covers

`test/e2e/audit-all.mjs` (run with `pnpm run audit:a11y`) opens each file of a sample folder in each theme in headless Chrome at 1280 by 800 pixels and runs axe-core with the rule tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa` and `best-practice`. It exits with code 1 if axe reports any violation or if a file opens in the wrong viewer.

- **Files and states.** 143 sample files, plus extra interactive states for 26 of them (for example PDF thumbnails and search, spreadsheet filter and sort, Markdown edit mode, the Ask AI bar, the review panels, the hidden-content panels, SQLite detail and SQL result, the font glyph grid, draw.io search, the Parquet schema panel and the hex view). One page is opened per theme, file and state.
- **Themes.** 26 palettes: the 27 minus "Pathological (unreadable)".
- **Latest full run (2026-11-09):** 4,602 pages. One finding: the string colour in highlighted code measured 4.49:1 in Solarized Dark on four pages. The fix raised the highlight target to 4.6:1. A filtered re-run of the affected files in six themes (84 pages) reported no violations.
- **Companion test.** `test/e2e/themes.e2e.mjs` loads five files (sales.xlsx, colours.xlsx, guide.md, report.pdf, project.zip) in the 13 base themes plus the unreadable one and the no-theme default. It fails if any of the 27 pairs is under its minimum or axe reports a contrast violation. Result on 2026-11-09: 69 of 69 pass. It also checks that switching theme with a document open repaints everything.
- **Samples.** The sample folder is not in the repository. `node scripts/make-samples.mjs` writes it (default `~/Desktop/UltimateViewer-Review/samples`), and `UV_SAMPLES` points the audit at it.

**What it proves.** Under axe's rules, no sampled page in the audited themes had a measurable violation after the fix: colour contrast, names, roles, landmarks, heading structure.

**What it does not prove.** It does not cover forced colours, reduced motion, screen-reader output, real keyboard journeys, colour blindness, text over images, the 27th (unreadable) palette, or the full run after the last highlight-colour change (only the filtered re-run was repeated; a full run takes about an hour).

---

# 14. Security, Privacy and Reliability

## 14.1 The hostile-file model

Every file is treated as hostile input. A crafted file must not run script, read other files, make a network request, freeze the tab or exhaust memory. The rules are in `SECURITY.md` and `documentation/Engineering-Standard.md`. In practice:

- Output that comes from a file is inserted as text, or sanitised with DOMPurify. Archive entry names, font names, database values and notebook output are inserted as text.
- Markdown is converted to HTML and sanitised before it is shown. Scripts, event handlers, frames, forms and inline styles are removed. Heading ids are prefixed `user-content-` so a heading cannot overwrite page properties. Exported HTML is sanitised again, carries a policy meta that forbids scripts and network access, and is written only after the person picks a location in a Save dialog.
- Notebooks are drawn and never run. Macros in Office files are never run. PDF scripting and XFA forms are off. SVG scripts and event handlers do not run.
- SQLite files open read-only in a Web Worker (`query_only` on, `trusted_schema` off), one read statement at a time, with row, text and time caps, and no extensions, no `ATTACH` and no writes.
- Images and fonts: TIFF and PSD headers are checked before any decoding, decoding runs in a Worker with a time limit, ICNS offsets are all checked, font bytes go to the browser's font sanitiser and to opentype.js inside `try` blocks. Draw.io files that declare a DTD or entities are refused, compressed pages are inflated with a hard output cap, and the SVG goes through DOMPurify before entering the page.
- Archive extraction never writes unsafe names, symbolic links or repeated names; `..` and absolute paths are refused.

## 14.2 Webview content security policy

`src/html.ts` builds one policy per page with a fresh per-load random nonce (a one-time token that scripts must carry to run):

| Directive | Value |
|---|---|
| `default-src` | `'none'` |
| `img-src` | extension files, `data:`, `blob:` |
| `media-src` | extension files, `blob:` |
| `style-src` | extension files, `'unsafe-inline'` |
| `script-src` | extension files, the nonce, `'wasm-unsafe-eval'`, and `'unsafe-eval'` only for `xlsx`, `xlsm`, `xltx`, `xltm`, `xls`, `ods`, `csv` and `tsv` pages |
| `worker-src` | extension files, `blob:` |
| `font-src` | extension files |
| `connect-src` | extension files, `data:`, `blob:` |

So the policy differs by file type in one respect: only spreadsheet and delimited-text pages get `unsafe-eval` (the spreadsheet library ExcelJS needs it). PDF pages run without it: pdf.js is opened with eval and XFA forms turned off, and the page allows only `wasm-unsafe-eval`, which permits WebAssembly image decoders (JPEG 2000, JBIG2) and not JavaScript eval. No network address is allowed in any directive, so a rendered document cannot send data out.

**File access.** The webview may read only the extension's `src/webview` folder. The open document's folder is added only for streamed files: audio and video always, and PDFs and images only above 32 MiB, on local and remote-workspace files. Smaller PDFs and images are sent as bytes and expose nothing. Virtual file systems never stream.

## 14.3 Validated messages

Every message from the webview to the host is checked for shape and size in `src/messages.ts` before the host acts on it. Fixed limits include: view state 64 KB, error text 500 characters, export and archive names 200 characters, export format one of `html`, `pdf`, `docx`, `csv`, `tsv`, `xlsx`, `svg`, `json`, `md`. Links from a PDF open outside the editor only for `https`, `http` and `mailto`, and the host checks them again. Messages in the other direction (agent tools over MCP) are limited separately (section 14.7).

## 14.4 Size and time limits, and worker threads

Section 15 lists every documented limit. The reliability design is:
- **Size.** Documents above `ultimateViewer.maxFileSizeMB` (default 100) show a message instead of loading. Each family has its own cap.
- **Time.** Archives (libarchive), databases, TIFF decoding and extraction all have deadlines. A worker that does not answer in time is ended.
- **Worker threads and web workers.** The headless extraction service runs in one or two Node worker threads (`worker_threads`) with a first-in-first-out queue, per-call cancellation, a hard timeout that terminates a stuck worker, and a 2 GiB old-generation heap cap per worker (out of memory resolves as `too-large`, a crash as `corrupt`). In the page, SQLite, libarchive, TIFF and PSD run in Web Workers started from `blob:` addresses.
- **Yielding.** Page scans (hidden content, sort, filter, CSV load) hand the thread back in slices of about 12 to 30 ms and show progress.

## 14.5 No network and no telemetry

- The webview policy allows no network address (section 14.2).
- A search of `src` outside the vendored libraries finds `fetch` calls only for the extension's own files, the open document's streamed address and `data:` or `blob:` addresses. It finds no `XMLHttpRequest`, `sendBeacon`, `WebSocket` or telemetry package.
- The headless extraction code is tested with network and process-spawning entry points replaced by throwing stubs (`test/extract/network.test.ts`): `http`, `https`, `http2`, `net`, `tls`, `dns`, `dgram` and `child_process`.
- The MCP server makes no network call and writes nothing to disk.
- No telemetry is collected. The Output channel "Ultimate Viewer" logs metadata only (for Ask AI: target, action, transport and size; for agent tools: tool, kind, character count and whether the result was truncated). The MCP server writes one metadata line per call to stderr (tool, ok, code, kind, characters, truncated, milliseconds) and never logs document text, file names or paths. Passwords are never logged.

**Limits.** No network capture has been run over all sample files; the no-network claim rests on the policy, on the code search above and on the extraction test.

## 14.6 Libraries pinned by hash, audited against OSV

- Browser libraries are committed under `src/webview/libs`. `MANIFEST.json` records each library's version, licence, source and SHA-256. It lists 25 library files and 237 data assets (pdf.js decoders, character maps and fonts, KaTeX fonts, the sql.js and libarchive WebAssembly files and the Bengali font).
- `pnpm run libs:verify` checks every recorded hash and checks that `THIRD-PARTY-NOTICES.md` is up to date. Run on 2026-11-10: "Vendored libraries match MANIFEST.json (25 files, 237 assets)" and "THIRD-PARTY-NOTICES.md is up to date".
- `pnpm run libs:audit` (`scripts/audit-libs.mjs`) looks every vendored library up in OSV (the open vulnerability database) and exits 1 on any known advisory. `pnpm audit` covers the development tree. A weekly workflow (`audit.yml`) runs the audits and opens an issue on failure. The last recorded manual run is 2026-11-08 with no open advisories and one reviewed exception: SheetJS 0.20.3, which OSV flags only because it knows the stale npm package; the official advisories are fixed in 0.20.2 (`documentation/Dependency-Review.md`).
- The extension has no runtime npm dependencies. SheetJS CE is taken from its official CDN release, 0.20.3. ExcelJS is replaced by `exceljs-hardened` 5.1.0, which stops merge-range and sheet-id memory attacks. pdf.js was moved from 3.4.120 (which allowed script execution from a crafted PDF, CVE-2024-4367) to 6.5.438.
- Licences are permissive. HEIC support is left out because its only decoder is LGPL.
- GitHub Actions in the workflows are pinned by commit hash (`scripts/pin-actions.mjs`; CI fails on an unpinned action).

**Limits.** `pnpm run libs:audit` needs network access and was not re-run for this document.

## 14.7 Agent tools: path policy, read-only access, secrets

The language model tools and the MCP server share one function, `resolveDocumentPath` in `src/agent/pathPolicy.ts`.

1. A path that is empty, not a string, contains NUL or exceeds 4,096 characters is refused.
2. A relative path is tried against each allowed root in turn; an absolute path as given.
3. A path outside every root is refused before the disk is touched, so a refusal does not reveal whether a file exists.
4. The path is resolved with `realpath` (every symbolic link followed). The real location must lie inside a real root. A link that leads out of a root is refused.
5. The real location must be a regular file. Folders, devices, pipes and sockets are refused.
6. The extractor then opens the file by its real path with `O_NOFOLLOW` and checks the size on the open handle.

Roots: in the editor, the open local workspace folders. In the MCP server, only the folders passed with `--root` or `ULTIMATE_VIEWER_MCP_ROOTS`; with none it exits with code 2 and never defaults to the current folder. A path outside the roots needs the person's confirmation in the editor (a prompt "Allow reading <path>?"); a call with no chat confirmation token (another extension calling the tool directly) is refused. The MCP server cannot ask, so outside paths are always refused there.

Other properties: tools are read-only (the MCP tools carry `readOnlyHint: true`, `destructiveHint: false`); text reaches the model inside a header and footer that mark it as untrusted data, and the footer string is removed from the body so a document cannot close the block; the info part is built only from values the code computed; passwords are never tried; errors are one sentence with a code.

**What the agent tools do not exclude by path.** `src/agent/pathPolicy.ts`, `src/agent/toolRunner.ts`, `src/extract` and `src/mcp` contain no rule about file names or extensions: nothing excludes `.env` files, private keys, certificates or credential files, and there is no secret masking. A search of those folders for `.env`, `secret`, `credential`, `.pem` and `id_rsa` finds no exclusion rule. A run of the developer extraction command on 2026-11-10 returned the full text of a test file named `.env` and of a test file named `id.pem` (both created with fake content). So a `.env` file or key file inside an allowed root is read as plain text and returned to the agent. The only boundary is the root (and the confirmation for paths outside it).

**Hidden-content scan and agent tools.** The hidden-content scanner (section 14.9) is not connected to the agent tools in 0.3.0. The tool specification for a `find_hidden_content` tool exists in `src/agent/toolSpecs.ts`, but the tool is not offered, not contributed in `package.json` and not listed by the MCP server. The three tools are `describeDocument`, `readDocument` and `readDocumentPart`.

**Limits.** Wrapping text as untrusted reduces but cannot remove prompt injection from document content: a model may still follow hidden instructions. No real agent (Claude Code, Copilot, Cursor, Cline, Roo, Kiro, Antigravity, Continue, Windsurf, Claude Desktop) was run against the tools or the MCP server.

## 14.8 Password handling

- Passwords for protected files are typed into a dialog, used once to decrypt in memory (WebCrypto), and dropped. They are never stored, logged, sent to the host, or kept in a file or in webview state; the field and the typed arrays are cleared.
- Supported: password-protected PDF (pdf.js), Office files (Agile and Standard encryption), OpenDocument files, ZIP (ZipCrypto and WinZip AES 128, 192 and 256 bit).
- A file opened this way is read-only and nothing is written back, so saving cannot remove the protection.
- Encryption descriptors are treated as hostile: spin counts and PBKDF2 iterations above 1,000,000, sizes above the caps, loops in a container, truncated streams and a failed integrity check end in a plain message.
- The agent tools and the headless extraction never try a password; they return `password-required`.

**Limits.** 7z and RAR passwords, ZIP64 with a password, PKWARE strong encryption, OpenDocument 1.4 (AES-GCM with Argon2id), old Blowfish OpenDocument files, SQLCipher databases and encrypted Parquet are not supported and show a clear message.

## 14.9 Hidden-content scan

The hidden-content inspector (button "Hidden" in the header; setting `ultimateViewer.hiddenContent.autoScan`: `badge`, `banner` or `off`) lists content a person cannot see and wording aimed at AI agents: invisible and zero-width characters, Unicode tag characters, text-direction controls, look-alike letters, hidden text, comments, tracked changes, speaker notes, scripts, launch actions, external links, embedded files and macro projects. Findings are rated Suspicious, Warning or Information. Everything runs on this computer: nothing is uploaded, no model is called and nothing from the file runs. The scanners read bytes only, decompress with a cap, and treat every parse as untrusted.

It covers text, Markdown, HTML/SVG/XML, Word, Excel (including `.ods` and `.xls`), PowerPoint, PDF, archives (names only), JPEG/PNG/GIF/WebP metadata and the SQLite schema.

**Limits.** At most 500 findings are listed (the most serious are kept). Files over 32 MB are not scanned automatically; on request the limit is 128 MB (96 MB for PDF). Streamed files are not scanned. Text hidden behind a picture looks visible to every scanner; encrypted PDFs, EPUB, OpenDocument text and presentations (names only), old binary Office files, TIFF, fonts, audio, video and columnar data have no scanner. An empty list is not a guarantee that a file is safe; each scanner reports what it could not check.

## 14.10 Behaviour on damaged, renamed or unknown files

- The viewer chooses by content (the first bytes, and for text the first 64 KB), not by name. A PNG saved as `photo.jpg` opens as PNG. The name separates only kinds of text (SVG, HTML, JSON, email, Markdown, CSV, TSV, notebooks).
- A renamed, damaged, empty or unrecognised file opens a preview page with the reason, a text, JSON or hex preview, and buttons to open it as text, as bytes, in another application or in its folder. A file that cannot be shown does not end on a "Failed to load" page.
- The headless reader returns typed errors, never exceptions: `corrupt`, `unsupported`, `password-required`, `too-large`, `timeout`, `not-found`, `cancelled`, `invalid-argument`. A limit that stops a document part-way is a success with `truncated: true` and a sentence naming how to continue.
- Saves are guarded: Excel and Word saves that rebuild the file ask first (`confirmLossySave`); Revert in Review changes is a modal and writes only if the disk stamp is unchanged; unsaved edits survive a window close through the editor's backup.

**Limits.** Damaged-file handling was verified on the listed samples; no random-byte fuzz run over the whole viewer exists (the extraction and hidden-content scanners do have tests that feed truncated, overwritten and random bytes).

## 14.11 Update-skew guard

An editor window keeps running the extension host code it loaded at start, while the webview scripts are read from disk each time a page opens. If the extension is installed over itself or auto-updated without a restart, an old host would build pages that load new files.

- `src/webview/scripts.json` holds the ordered script and style list as data. `src/html.ts` reads it from disk every time a page opens, so the page always matches the files next to it.
- `src/buildId.ts` hashes (sha256, first 12 hex characters) the name and content of every file in `scripts.json`, plus `scripts.json` and `body.html`. `src/updateGuard.ts` takes the hash at activation and again whenever a page opens. If they differ, the host shows one non-modal notification per window with a Reload Window button, and the page shows a slim banner with a Reload button.
- `src/webview/skewGuard.js` gives print, PDF export and the Markdown export menu a plain sentence ("Ultimate Viewer was updated and this window still has the old version. Reload the window and try again.", in English and Bengali) instead of a script error if a needed global is missing. A unit test checks every listed script's globals.

Normal use is never blocked.

## 14.12 Temporary files and other host-side safety

- The print copy is written with mode 600 in a random folder, at most 20 are kept, they are removed on deactivation, and no recursive delete is used (`src/printFile.ts`, `src/printTemp.ts`).
- Archive extraction writes only through a Save dialog or a named folder with a Merge or Replace confirmation.
- Ask AI sends nothing until the person clicks; the first send of a session shows exactly what goes to which agent (`ultimateViewer.ai.confirmBeforeSend`); routes that make an agent start work at once are refused unless `ultimateViewer.ai.allowAutoRun` is on. FileGrix contains no AI model.
- Review changes keeps earlier versions only in memory, under the cap `ultimateViewer.review.maxBaselineMB`.
- The extension declares support for untrusted workspaces and virtual workspaces.

## 14.13 Security contact

Report vulnerabilities privately. Do not open a public issue, pull request or discussion.
- Email `musfiqurrahmantuhin@gmail.com` with the subject "Ultimate Viewer security".
- Or GitHub private vulnerability reporting on the repository, once the repository is public and the feature is switched on.

Include the version, the editor and its version, the operating system, the steps, and a minimal file that triggers the problem. Do not send files with real personal data.

| Step | Target |
|---|---|
| Acknowledge your report | 3 working days |
| First assessment | 7 days |
| Fix or mitigation for a confirmed high or critical issue | 30 days |
| Public advisory and credit | After a fix is released, agreed with the reporter |

The policy calls these targets for a small team, not guarantees. Only the latest stable release and the latest pre-release receive security fixes. In scope: a crafted file that runs script, reads other files, makes a network request or escapes the webview; a crafted file that hangs the extension despite the documented limits; a bypass of the CSP, message validation or read-only handling of protected files; a secret written to a log, file or webview state; a tampered release package or a flaw in the build pipeline. Out of scope: problems that need a malicious editor or extension or administrator access; a file shown wrongly but harmlessly; issues only in a third-party library that are fixed upstream and not reachable. A safe-harbour statement protects good-faith reporters.

---

# 15. Performance and Limits

All values below are documented in the family pages (`documentation/file-types/`), `documentation/Agent-Tools.md`, `documentation/Overview.md`, `package.json` and the source constants named in the last column. "Host cap" means `ultimateViewer.maxFileSizeMB`. Where `Overview.md` and the code disagreed, the code value is used and the difference is listed at the end of this part.

## 15.1 Whole-viewer limits

| Feature | Limit | Value | Source |
|---|---|---|---|
| Any document | Largest file loaded (host cap) | 100 MB default; setting range 1 to 1,024 MB. A larger file shows a message instead | `package.json` |
| Streamed files | Not counted against the host cap | Audio and video always; PDFs and images above 32 MiB; local and remote-workspace files only | `src/formats.ts` |
| Hand-over to the page | Chunk size for files over 4 MiB | 4 MiB chunks | `src/chunking.ts` |
| Hard input cap inside the readers | Bytes | 200 MB (also the hex view limit) | `Overview.md` |
| Save | Time the host waits for the page's bytes | 15 seconds | `src/saveCoordinator.ts` |
| View state | Size kept per document | 64 KB | `src/messages.ts` |
| Open at a place | Time before the request ends with a calm message | 30 seconds | `src/goToCoordinator.ts` |
| Links in text | Line length scanned; token length | 4,000; 600 characters | `Architecture.md` |
| Print | Pages | 250 | `Overview.md` |
| Print | Sheet size | 20,000 rows by 60 columns | `spreadsheets.md` |
| Print | Text | 2,000,000 characters, in blocks of 60 lines | `markdown-text-code.md` |
| Print copy | Files kept | 20 | `src/printTemp.ts` |
| Hidden-content scan | Findings listed | 500 | `src/webview/hidden/core.js` |
| Hidden-content scan | File size | Automatic up to 32 MB; on request 128 MB (96 MB PDF) | `Overview.md` |

## 15.2 Documents (PDF, Word, presentations, email)

| Feature | Limit | Value |
|---|---|---|
| PDF | Engine start time | 20 seconds (paused while a password dialog is open) |
| PDF | Search matches | 5,000 |
| PDF | Stream threshold | 32 MiB; a streamed PDF cannot be annotated |
| PDF | Edit limit | The smaller of 100 MB and the host cap; larger opens read-only |
| PDF | Zoom | 20 to 320 percent |
| PDF | Hidden-content scan | 96 MB |
| Word | Editable file | 200 MB zip input, 5,000 zip entries, 50 MB for `document.xml` |
| Word | Zoom; search matches | 50 to 300 percent; 5,000 |
| Word | Hidden-content scan | 128 MB |
| Presentations | Slides | No cap in the viewer; headless reader stops at 1,000; hidden-content scan at 1,000 |
| Email | Parts; nesting; header value; file | 5,000; 10 levels; 20,000 characters; 200 MB |

## 15.3 Spreadsheets and delimited text

| Feature | Limit | Value |
|---|---|---|
| Sheet size drawn | Rows by columns | 1,048,576 by 16,384 |
| Cells in the page | Existing at once | Visible rows and columns plus 6 rows and 2 columns of overscan, under 2,000 cells |
| CSV and TSV above 1 MiB | Handling | Held as text with a one-offset-per-row index; no more than about 30 ms between yields, with a progress bar; above 1,048,576 rows the file is cut and opens read-only |
| Xlsx package | Inflated size | 512 MB (zip-bomb guard) |
| One command on a selection | Cells | 250,000 |
| Sort and filter | Rows in one go | 20,000; above that in slices with a progress message |
| Search | Matches kept | 200,000 (shown as "200,000+") |
| Ask AI excerpt | Characters read | 200,000 |
| Measured on 2026-11-08 under heavy machine load | 1,000,000 rows by 10 columns (72 MB CSV) | Opens in 1.9 to 6.8 s; JS heap 86 MB plus the file buffer; longest main-thread task 110 to 240 ms. A 200,000-row by 4-column xlsx opens in 7.4 s (`test/e2e/sheet-virtual.e2e.mjs`) |

## 15.4 Archives

| Feature | Limit | Value |
|---|---|---|
| Archive file | Size | 200 MB |
| Entries | Count | 5,000 (tar, libarchive formats, nested archives); a top-level ZIP is read by JSZip, which lists every entry |
| Sum of declared sizes | libarchive formats and nested archives | 1,024 MB (zip-bomb guard, checked before inflating) |
| One entry read for preview | libarchive formats | 32 MB; text 256 KB; images 20 MB |
| Nested archive | Size per level; depth | 64 MB; 3 levels (`maxDepth: 3` in `src/webview/archiveCore.js`) |
| Opening, listing, reading an entry | Time (libarchive formats) | 30 seconds, then the worker is stopped |
| Entry name | Length | 1,024 characters |
| Decompressed `.zst` | Size | 64 MB |
| Extract selected or all | Entries; per entry; total | 5,000; 64 MB; 256 MB |

## 15.5 Databases, columnar data, notebooks, hex

| Feature | Limit | Value |
|---|---|---|
| SQLite | Database size (held in memory) | 200 MB, or the host cap if lower |
| SQLite | Query time; count time; opening | 10 seconds default (2, 10, 30 or 60); 5 seconds; 120 seconds |
| SQLite | Result rows shown; exported | 10,000; 100,000 rows and 32 MB |
| SQLite | Row count shown | Up to 1,000,000, then "1,000,000+" |
| SQLite | Objects listed; drawn at a time; grid columns | 5,000; 1,000; 200 |
| Parquet, Arrow, Avro | Parquet footer | 16 MB |
| Parquet, Arrow, Avro | One decompressed page or Avro block | 64 MB, checked against the size the file claims |
| Parquet, Arrow, Avro | Schema | 50,000 elements, 32 levels, 20,000 columns |
| Parquet, Arrow, Avro | Row groups; record batches; Avro blocks | 2,000,000; 1,000,000; 4,000,000 |
| Parquet, Arrow, Avro | Rows a file may claim | 10 billion |
| Parquet, Arrow, Avro | Cells decoded for one row group | 12,000,000 |
| Parquet, Arrow, Avro | Sort and filter | 100,000 rows and 4,000,000 cells |
| Parquet, Arrow, Avro | Export; columns drawn at once | 100,000 rows; 64 by default |
| Avro | Nesting; items per record; records per block; header entries | 64 levels; 2,000,000; 5,000,000; 1,000 |
| Notebooks | File; cells; outputs per cell | 50 MB; 5,000; 500 |
| Notebooks | Images | 10 MB each, 64 MB in all, 64 megapixels |
| Notebooks | Text output; HTML or SVG output; JSON tree | 20,000 characters then expand (2 million at most); 2 MB; 12 levels and 5,000 nodes |
| Hex view | File; copy; search matches | 200 MB; 4 MB; 1,000,000 counted then "N+" |

## 15.6 Images, fonts, diagrams

| Feature | Limit | Value |
|---|---|---|
| TIFF | File; pixels per page; pages scanned; decode time | 256 MB; 100 megapixels; 2,000 (4,096 entries per directory); 60 seconds |
| PSD | File; pixels | 256 MB; 50 megapixels |
| ICNS | File; chunks | 64 MB; 256 |
| Fonts | File; glyphs; mapped characters read | 64 MB; 65,535; 200,000 |
| Draw.io | File; inflated page; cells per page; pages | 20 MB; 32 MB; 20,000; 100 |
| Draw.io | Label; nesting | 5,000 characters and 200 lines; 50 levels |
| Image compare (Review changes) | Picture size sent to the page | 24 MB |

## 15.7 Markdown and export

| Feature | Limit | Value |
|---|---|---|
| Markdown | File size | Host cap only; no separate Markdown cap |
| Graphviz in Markdown | DOT source | 64 KB |
| Export to Word | Elements; images; code block | 60,000; 40 MB; 20,000 lines |
| Export to PDF | Pages; page images; elements | 2,000; 150 MB; 250,000 |
| Diagrams in exports | Picture size | At most 4,096 pixels on a side |

## 15.8 Headless extraction, agent tools and Ask AI

| Feature | Limit | Default | Ceiling |
|---|---|---|---|
| Characters returned per call | `maxCharacters` | 400,000 | 5,000,000 |
| Time per extraction | `timeoutMs` | 30,000 ms | 300,000 ms |
| File size | `maxFileBytes` | 100 MiB | 1,024 MiB |
| PDF pages | `maxPages` | 2,000 | 20,000 |
| Sheets; rows per sheet; columns | `maxSheets`, `maxRowsPerSheet`, `maxColumns` | 100; 100,000; 500 | 1,000; 1,000,000; 5,000 |
| Slides | `maxSlides` | 1,000 | 10,000 |
| Archive entries | `maxEntries` | 10,000 | 100,000 |
| Table rows | `maxTableRows` | 10,000 | 100,000 |
| Uncompressed bytes (zip-bomb guard) | `maxUncompressedBytes` | 1,024 MiB | 4,096 MiB |
| One entry | `maxEntryBytes` | 64 MiB | 256 MiB |
| Compression ratio | `maxCompressionRatio` | 1,000 to 1 | 10,000 to 1 |
| Nesting | `maxDepth` | 128 | 512 |

The ceilings are hard: no caller or setting can raise a limit above them (`src/extract/limits.ts`). Other agent limits: path length 4,096 characters; worker heap 2 GiB; 1 or 2 worker threads; 2,000 ms grace after the deadline before a worker is terminated; the setting `extract.maxCharacters` accepts 1,000 to 5,000,000 and `extract.timeoutSeconds` 1 to 300; the tool input `maxCharacters` accepts 100 to 5,000,000 and never exceeds the setting. MCP server: one message at most 1 MiB (larger is dropped and answered with an error); at most 32 calls at once; when stdin closes, running calls finish within the timeout plus 5 seconds. CSV text is decoded up to 64 MiB in extraction.

| Feature | Limit | Value |
|---|---|---|
| Ask AI | Characters of a selection sent | 20,000 default; setting range 500 to 200,000; longer selections are cut at a line or word boundary and the prompt says so |
| Review changes | Memory for earlier versions | 50 MB default; range 1 to 2,048 MB; oldest dropped first; one document uses at most half |
| Review changes | Byte compare; line compare; grid compare | 16 MB each; 200,000 lines; 200,000 rows and 20,000,000 cells |

---

# 16. Settings, Commands and Shortcuts

The tables in this section were generated from `package.json` (with text from `package.nls.json`) by script on 2026-11-10. The script counted 29 settings, 13 commands, 4 keybindings and 3 language model tools. These match the expected counts exactly; no difference was found. The manifest also contributes 2 custom editors, 1 MCP server definition provider (`ultimateViewer.documentReader`), 1 walkthrough with 3 steps, and 3 menu entries.

### 16.1 Settings (29)

| Key | Type | Default | Allowed values or range | Description |
|---|---|---|---|---|
| `ultimateViewer.maxFileSizeMB` | number | `100` | 1 to 1024 | Largest document (in MB) the viewer will load. Larger files show a message instead. Audio, video and images are streamed and not limited. |
| `ultimateViewer.extract.maxCharacters` | number | `400000` | 1000 to 5000000 | Most characters of document text returned to an AI agent or tool in one call. Longer documents are returned in pieces that can be read one by one. |
| `ultimateViewer.extract.timeoutSeconds` | number | `30` | 1 to 300 | Seconds one document extraction may run before it is stopped and the text read so far is returned. |
| `ultimateViewer.extract.includeComments` | boolean | `true` | any | Include comments and tracked changes in extracted Word, OpenDocument and PowerPoint text, marked as such. Turn off to return the text as if all changes were accepted. |
| `ultimateViewer.allowEditing` | boolean | `true` | any | Allow editing and saving spreadsheets and Markdown. Turn off for a read-only viewer. |
| `ultimateViewer.confirmLossySave` | boolean | `true` | any | Ask before overwriting an Excel file, because saving rewrites the workbook and can drop features the viewer does not support. |
| `ultimateViewer.editWordDocuments` | boolean | `false` | any | Allow editing Word documents. Off by default. Edits go into the original file: only the paragraphs you change are rewritten, and headers, footers, comments, tracked changes, fields and footnotes are kept as they are and cannot be edited. |
| `ultimateViewer.openFromChatsAndAgents` | boolean | `true` | any | Open files in the viewer even when a chat panel or AI agent opens them as plain text. Your own editor associations are always respected. |
| `ultimateViewer.pageAppearance` | string | `original` | `original`, `match-theme` | How PDF and Word pages are coloured in a dark theme. |
| `ultimateViewer.pdf.defaultZoom` | string | `actual` | `actual`, `fitWidth`, `fitPage`, `75`, `125`, `150`, `200` | Zoom a PDF opens at. |
| `ultimateViewer.pdf.defaultSidebar` | string | `none` | `none`, `thumbnails`, `outline` | Side panel a PDF opens with. |
| `ultimateViewer.pdf.scrollMode` | string | `vertical` | `vertical`, `horizontal`, `wrapped`, `page` | How the pages of a PDF scroll. |
| `ultimateViewer.pdf.spreadMode` | string | `none` | `none`, `odd`, `even` | Whether pages sit side by side. |
| `ultimateViewer.contentFont` | string | `notoSerif` | `notoSerif`, `editor` | Font for Bengali text. Bengali letters and conjuncts need a font that has them; the viewer ships one so they look right on every machine. |
| `ultimateViewer.autoRefresh` | string | `unlessEdited` | `always`, `unlessEdited`, `off` | What an open viewer does when its file changes on disk, for example when an AI agent rewrites it. The Refresh button always reloads from disk. |
| `ultimateViewer.ai.enabled` | boolean | `true` | any | Show the Ask AI toolbar when you select text in a viewer. Nothing is sent until you click a button. |
| `ultimateViewer.ai.defaultTarget` | string | `empty` | any | The AI agent used last. Set automatically after each send; clear it to start from the first detected agent. |
| `ultimateViewer.ai.confirmBeforeSend` | boolean | `true` | any | Show exactly what will be sent, and to which agent, the first time you send in a session. |
| `ultimateViewer.ai.maxChars` | number | `20000` | 500 to 200000 | Most characters of a selection that are sent to an agent (500 to 200000). Longer selections are cut at a line or word boundary and the prompt says so. |
| `ultimateViewer.ai.customTargets` | array | `none (empty list)` | any | Your own AI targets: a command to run with arguments. In args, use {prompt}, {text}, {path}, {relativePath}, {location} and {task}; null becomes undefined. |
| `ultimateViewer.ai.allowAutoRun` | boolean | `false` | any | Allow Ask AI routes that make an agent start working at once (a task URI, an explain or fix command). Off by default: the prompt is only filled into the agent's input and you press Enter. |
| `ultimateViewer.links.enabled` | boolean | `true` | any | Act on links to a place in a file: a fragment such as report.pdf#page=12, the vscode://haorgrix.ultimate-viewer/open link, and clickable file references in text, Markdown, logs and the terminal. Files outside the workspace always ask first. |
| `ultimateViewer.links.copyFormat` | string | `path` | `path`, `uri`, `both` | What Copy Link to This Place puts on the clipboard. |
| `ultimateViewer.hiddenContent.autoScan` | string | `badge` | `badge`, `banner`, `off` | What the hidden-content check does after a file opens. It finds content a person cannot see (hidden text, comments, scripts, invisible characters) and wording aimed at AI agents. Everything runs on this computer. The Hidden button on the toolbar always opens the full list. |
| `ultimateViewer.agentTools.enabled` | boolean | `true` | any | Let AI agents read PDF, Word, Excel, PowerPoint and other documents through language model tools (describe, read, read part). Files outside the open workspace need your confirmation. Everything an agent receives is marked as untrusted data. |
| `ultimateViewer.agentTools.mcpAutoRegister` | boolean | `false` | any | Offer the FileGrix document reader to the editor as an MCP server for the open workspace folders, so the editor agent can use it without any configuration. Off by default; nothing starts until you turn it on. |
| `ultimateViewer.review.enabled` | boolean | `true` | any | Show the Changes button in the viewer and compare the open file with an earlier version. Everything stays on your machine, and earlier versions are kept only in memory. |
| `ultimateViewer.review.maxBaselineMB` | number | `50` | 1 to 2048 | Most memory, in megabytes, used to keep earlier versions of open files so they can be compared. When the limit is reached the oldest versions are dropped. |
| `ultimateViewer.review.autoShowChip` | boolean | `true` | any | After a file changes on disk and the viewer reloads it, show a small "Changed" count on the Changes button without opening anything. |

### 16.2 Commands (13)

All commands are in the Command Palette under the category "FileGrix".

| Command id | Title |
|---|---|
| `ultimateViewer.openWith` | Open With FileGrix |
| `ultimateViewer.openAsText` | Open as Text |
| `ultimateViewer.openAsHex` | Open as Hex |
| `ultimateViewer.print` | Print |
| `ultimateViewer.refresh` | Refresh |
| `ultimateViewer.askAi` | Ask AI About Selection |
| `ultimateViewer.showAiTargets` | Show AI Targets |
| `ultimateViewer.showLog` | Show Log |
| `ultimateViewer.chooseFileTypes` | Choose File Types |
| `ultimateViewer.copyMcpConfig` | Copy MCP Server Configuration |
| `ultimateViewer.showAgentToolsStatus` | Show Agent Tools Status |
| `ultimateViewer.openAt` | Open File at a Place... |
| `ultimateViewer.copyLink` | Copy Link to This Place |

### 16.3 Keybindings (4)

| Command | Windows and Linux | macOS | Active when |
|---|---|---|---|
| `ultimateViewer.print` | ctrl+p | cmd+p | `activeCustomEditorId =~ /^ultimateViewer\./` |
| `ultimateViewer.refresh` | ctrl+alt+r | cmd+alt+r | `activeCustomEditorId =~ /^ultimateViewer\./` |
| `ultimateViewer.copyLink` | ctrl+alt+l | cmd+alt+l | `activeCustomEditorId =~ /^ultimateViewer\./` |
| `ultimateViewer.askAi` | alt+shift+a | alt+shift+a | `activeCustomEditorId =~ /^ultimateViewer\./` |

### 16.4 Language model tools (3)

| Tool name | Reference name (`#` in chat) | Required input | Optional input | Enabled when |
|---|---|---|---|---|
| `ultimateViewer_describeDocument` | `#describedocument` | `path` |  | `config.ultimateViewer.agentTools.enabled` |
| `ultimateViewer_readDocument` | `#readdocument` | `path` | `maxCharacters` | `config.ultimateViewer.agentTools.enabled` |
| `ultimateViewer_readDocumentPart` | `#readdocumentpart` | `path` | `pages`, `sheet`, `sheetIndex`, `range`, `slides`, `entry`, `table`, `rows`, `lines`, `maxCharacters` | `config.ultimateViewer.agentTools.enabled` |

### 16.5 Menu entries

| Place | Command | Group and order | Condition |
|---|---|---|---|
| editor/title | `ultimateViewer.refresh` | navigation@1 | `activeCustomEditorId =~ /^ultimateViewer\./` |
| explorer/context | `ultimateViewer.openWith` | navigation@99 | always |
| explorer/context | `ultimateViewer.openAsHex` | navigation@100 | always |

### 16.6 Other contributions in `package.json`

| Item | Value |
|---|---|
| Custom editor, main | `ultimateViewer.preview`, "FileGrix Document Viewer", priority `default`, 107 file patterns. It opens those files on double-click |
| Custom editor, any file | `ultimateViewer.any`, "Ultimate Viewer (any file)", priority `option`, pattern `*`. It appears under "Open With..." for every file and is never chosen automatically |
| MCP server definition provider | `ultimateViewer.documentReader`. It returns a server only when `ultimateViewer.agentTools.mcpAutoRegister` is on |
| Walkthrough | `ultimateViewer.welcome`, 3 steps: what it opens, open as text, choose file types (links to `ultimateViewer.chooseFileTypes`) |
| Activation events | `onStartupFinished`, `onUri` (so open links work before any viewer is open) |
| URI link | `vscode://haorgrix.ultimate-viewer/open?...` opens a file at a place; the publisher part follows the package's publisher |
| Minimum editor | `engines.vscode ^1.75.0`; a one-time notice appears below 1.85 |
| Workspace support | `untrustedWorkspaces.supported: true`, `virtualWorkspaces.supported: true`; a web entry `./dist/web/extension.js` |

**Limits.** The web build has no worker threads or file system, so the agent tools and the MCP server are not registered there and the two MCP commands say so. Keybindings apply only while one of the FileGrix viewers is the active editor.

---

# 17. Architecture

## 17.1 Host and page halves

The extension has two halves that talk only through validated messages.

- **Host** (`src/*.ts`, runs in the editor's extension process): `extension.ts` (activation and commands); `viewerProvider.ts` (the custom editor provider: opens documents, sends bytes to the page, handles save, Save As, revert and backup); `html.ts` (builds the page and its policy); `messages.ts` (validates every message from the page); `formats.ts` and `takeoverRules.ts` (which extensions stream, which are editable, which saves rebuild the file, which editor associations to take over); `saveCoordinator.ts`, `pendingBytes.ts`, `chunking.ts` (save and delivery); `documentWatcher.ts` and `liveRefresh.ts` (reload when a file changes on disk); `citations.ts`, `location.ts`, `goToCoordinator.ts`, `linkPaths.ts`, `linkScan.ts`, `linkTargets.ts`, `linkUri.ts`, `copyLink.ts` (links to a place in a file); `printFile.ts`, `printTemp.ts` (print copy); `exportFile.ts`, `archiveExtract.ts` (writes after a Save dialog); `hiddenContent.ts`, `settings.ts`, `pdfSettings.ts`; `buildId.ts`, `updateGuard.ts` (update-skew guard); `compat.ts`, `agentLoader.ts`, `logger.ts`.
- **Page** (`src/webview/`, runs in the webview): plain scripts with no bundler, each wrapped so that the browser gets a global (`UVRegistry`, `UVCells` and so on) and the unit tests can `require` the same file. `viewer.js` is the shell: it receives the file (one `init` message, or `initStart`, `initChunk`, `initEnd`), works out what the file really is, hands it to the viewer registered for that kind, and routes saving, undo, the toolbar and theme changes. It knows no format.

## 17.2 Viewer registry

`registry.js` (`UVRegistry`) is where viewers register: `UVRegistry.register({ id, extensions, kinds, paneId, render(ctx), save?(ctx), destroy?(), ... })`. A read-only viewer needs only `id`, `extensions`, `kinds`, `paneId` and `render`. Optional parts: `detect(ctx)` to recognise binary content, `detectText(ctx)` for text, `locations`, `goTo` and `currentLocation` (links to a place), `getAiSelection` (Ask AI), `captureState` and `restoreState` (remembered place). `render` shows its pane with `ctx.showPane`, throws to fall back to the preview page, and keeps its object URLs, observers, listeners and workers so that `destroy()` can release them before every render.

Viewers: `spreadsheetView.js`, `markdownView.js`, `docxEditView.js`, `zipView.js`, `mediaView.js`, `builtinViewers.js` (PDF, PowerPoint, RTF, OpenDocument, EPUB, email, drawing through `pdfView.js`, `pptxView.js`, `docView.js`), `sqliteView.js`, `dataView.js` (Parquet, Arrow, Feather, Avro, JSON Lines), `hexView.js`, `notebookView.js`, `rasterView.js` (TIFF, PSD, ICNS), `fontView.js`, `drawioView.js`, `imageView.js` and `fallbackView.js` (the preview page). Pure logic with no DOM sits in separate files (`cellModel.js`, `sheetIO.js`, `hexCore.js`, `dataFormat.js`, `archiveCore.js` and others) so unit tests load it directly.

## 17.3 `scripts.json`

`src/webview/scripts.json` is the ordered list of styles and scripts the page loads, with groups `styles`, `richStyles`, `preLibs`, `libs`, `markdown`, `notebook`, `markdownScript`, `scripts`, `tailLibs` and `viewer`. `src/html.ts` reads it from disk every time a page opens; the unit-test boot (`test/bootViewer.js`) and the browser test harness (`test/e2e/harnessHtml.mjs`) read the same file, and `src/buildId.ts` hashes it for the update-skew guard. Nothing else lists scripts.

## 17.4 Extraction core and workers

`src/extract/` reads documents without a window. It is Node-only: no file in `src/webview/` imports it and the web bundle does not include it (a test builds the web entry and checks). Layers:
1. **Entry points.** `index.ts` (`extract`, `describe`, `readPart`, `untrusted`, in the calling thread) and `service.ts` (`ExtractService`, a pool of one or two `worker_threads` with a queue, cancellation and a hard timeout). `worker.ts` is the worker script; `protocol.ts` defines and validates the messages on both sides.
2. **Runner.** `runner.ts` validates the selector, checks size, detects the kind (`detect.ts`: extension first, content bytes win on a mismatch), builds the context (limits, text sink, deadline, signal, warnings, coverage) and calls one extractor. Every failure becomes a typed `{ code, message }`; a deadline with text already read becomes a partial success.
3. **Extractors.** One module per family in `src/extract/extractors/`: `archive`, `binary`, `columnar`, `csv`, `docx`, `drawio`, `eml`, `epub`, `font`, `grid`, `html`, `image`, `legacyDoc`, `notebook`, `odf`, `officePackage`, `pdf`, `pptx`, `rtf`, `sheet`, `sqlite`, `text`. Each implements `describe(ctx)` and `read(ctx)` and is registered in `registry.ts`.
4. **Shared safe primitives.** `zip.ts` (central directory reader, ZIP64, size, ratio and entry-count guards, capped inflate, never extracts to disk), `xml.ts` (iterative reader with depth and node limits that refuses entity declarations), `bytes.ts` (encoding detection), `input.ts` (file loading with `O_NOFOLLOW`), `limits.ts`, `untrusted.ts`.
5. **Vendored libraries.** The same hash-pinned files as the page, loaded by `libs.ts`: pdf.js, SheetJS, sql.js, hyparquet, Arrow.

A developer front end, `scripts/extract-cli.mjs`, prints the result as JSON from the compiled `dist/extract/index.js`.

## 17.5 Review engine

`src/review/` compares the open file with an earlier version. `baselineStore.ts` keeps per-document slots (current, previous, saved, undo, git) in memory under one cap. `compare.ts` chooses the engine from the file name and header (`kindOf.ts`): `lineDiff`, `textDiff`, `gridDiff` with `gridParse`, `jsonDiff`, `sqliteDiff`, `binaryDiff`, `listDiff`, `unitDiff`, and `imageInfo` for pictures (compared pixel by pixel in the page). Documents go through an extraction port (`port.ts`); `extractBridge.ts` loads the worker service from `dist/extract` at run time so that the web bundle holds no Node code. `gitBaseline.ts` reads the Git baseline through the editor's Git extension (optional). `reviewController.ts` handles Revert: refuse while the document has unsaved edits, show a modal naming the file, keep the current bytes in an undo slot, and write only if the disk stamp still equals the one the viewer loaded.

## 17.6 AI bridge

`src/ai/` hands a selection to an agent the person chooses. `targets.json` is a data registry of 23 entries (version 1); `targets.ts` validates it and builds argument templates; `detect.ts` finds installed agents against an injected environment; `transports.ts` tries command, staging and clipboard in order with automatic fallback; `staging.ts` is an in-memory document provider (scheme `ultimateviewer-context`) closed after use; `paths.ts` computes a workspace-relative path; `aiSettings.ts`; `bridge.ts` orchestrates, never throws to the page and logs metadata only. The page side is `aiContext.js` (the context object, prompt format, truncation, validation; used by both page and host), `aiViewers.js` (a selection hook for each viewer) and `aiToolbar.js` (the floating bar). A new agent is added as data in `targets.json` or through the `ultimateViewer.ai.customTargets` setting, with no code change. FileGrix contains no AI model.

## 17.7 MCP server and language model tools

`src/agent/` and `src/mcp/` put the extraction core in front of agents. `agent/toolSpecs.ts` is the single definition of the three tools with strict input parsing; `agent/pathPolicy.ts` is the path check; `agent/toolRunner.ts` validates, applies the policy, calls `ExtractService`, wraps text as untrusted and shapes errors; `agent/mcpConfig.ts` builds ready-to-paste client configuration. Two front ends: `agent/vscode/*` (editor tools, the MCP definition provider and two commands; bundled to `dist/agent/register.js` and loaded at run time on desktop only by `src/agentLoader.ts`) and `mcp/*` (`protocol.ts` a transport-free JSON-RPC server, `lines.ts` a size-capped line splitter, `args.ts`, `main.ts` the stdio entry, bundled to `dist/mcp/server.js`). The `languageModelTools` block in `package.json` is generated from `toolSpecs.ts` and a test compares them.

The MCP server speaks newline-delimited JSON-RPC 2.0 over stdio. It implements `initialize`, `notifications/initialized`, `notifications/cancelled`, `ping`, `tools/list` and `tools/call`, and offers no resources, prompts, sampling, logging, completions or tasks. It echoes the client's protocol version when it is 2025-11-25, 2025-06-18, 2025-03-26 or 2024-11-05, and otherwise answers 2025-11-25. Start: `node dist/mcp/server.js --root <folder> [--root ...] [--max-chars N] [--timeout SECONDS] [--max-file-mb N] [--no-comments]`. Exit codes: 0 normal, 1 internal failure, 2 bad arguments or no usable root. Only Node 22 was run.

## 17.8 Build and packaging

`esbuild.js` produces six bundles from `src/`: `dist/extension.js` (host), `dist/extract/worker.js`, `dist/extract/index.js`, `dist/agent/register.js`, `dist/mcp/server.js` and `dist/web/extension.js` (browser host). There is no bundler for the page: its scripts ship as source under `src/webview`.

Release identity is data. `brand.config.json` is the single source for the product name, display names (English and Bengali), description, publishers, copyright holder and year, licence, security and conduct addresses, repository, homepage and issue URLs, categories, keywords, icon, gallery banner and minimum editor version. `scripts/apply-brand.mjs` (dry run first, then `--write`) rewrites an allow-listed set of files (`scripts/data/brand-files.json`); `scripts/verify-brand.mjs` gates the build (placeholders, publisher match, SPDX id, licence match, keyword count, a real PNG icon, README image addresses).

**Two registry builds.** `scripts/build-release.mjs` runs one minified compile, stages the files that `vsce ls` lists, overrides the package publisher (and README image addresses for the Marketplace) in the staged copy, and runs `vsce package` twice into `release-out/`: one package for Open VSX (publisher `musfiqurtuhin`) and one for the Visual Studio Marketplace (publisher `haorgrix`). The source `package.json` never changes. The build refuses a dirty tree, a failing brand check, a forbidden file or secret in the package, and a package over 50 MB. `scripts/make-sbom.mjs` adds a CycloneDX SBOM and its checksum to `SHA256SUMS`. `build-manifest.json` records the commit, the tool versions and the SHA-256 of every packaged file.

**Workflows** (`.github/workflows`): `ci.yml` (actions pinned check, then `pnpm run check` and further jobs), `audit.yml` (weekly audits, opens an issue on failure), `release.yml` (repeats the checks on a `v*` tag, drafts a GitHub Release, and publishes to Open VSX and the Marketplace only after manual approval of the `openvsx` and `marketplace` environments). All actions are pinned by commit hash.

## 17.9 Repository layout

| Path | Contents |
|---|---|
| `src/` | Host code (`*.ts`), `agent/`, `ai/`, `extract/`, `mcp/`, `review/` and the page in `webview/` (scripts, styles, `body.html`, `scripts.json`, `libs/`, `hidden/`) |
| `src/webview/libs/` | Vendored browser libraries, `MANIFEST.json`, fonts, pdf.js data, KaTeX, libarchive and sql.js WebAssembly |
| `test/` | Unit tests (`*.test.*`), `agent/`, `extract/` (with `golden/`, `fixtures/`), `hidden/`, `e2e/` (browser tests, audit, theme palettes, harness), `integration/` (real editor), `web/` (browser editor), `fixtures/` |
| `scripts/` | Sample generators, brand, release, SBOM, notices, library verify and audit, agent command probe, extraction CLI, `data/` and `lib/` |
| `documentation/` | Product documents, family pages in `file-types/`, `competitors/` |
| `l10n/`, `package.nls*.json` | Bengali and English text for host messages and the manifest |
| `walkthrough/` | Three Markdown pages for the welcome walkthrough |
| `images/`, `icon.png` | Store images and icon |
| `.github/` | Workflows, issue templates, pull request template, code owners, dependency updates |
| `dist/`, `dist-test/`, `release-out/`, `review-pack/` | Build output, compiled integration tests, release packages, a review pack |
| Root | `package.json`, `brand.config.json`, `esbuild.js`, `eslint.config.mjs`, `tsconfig*.json`, `vitest.config.mjs`, `pnpm-lock.yaml`, `LICENSE`, `README.md`, `CHANGELOG.md`, `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `THIRD-PARTY-NOTICES.md` |

---

# 18. Testing and Quality Evidence

## 18.1 The layers and their latest results

| Layer | What it runs | Latest result | How to run |
|---|---|---|---|
| Unit (Vitest) | Pure logic and modules in Node or jsdom: Markdown rendering, message validation, save coordination, every pure page module, the real `viewer.js` booted in jsdom against hostile Markdown and archive names, the extraction core (golden files, hostile files, performance, a no-network test), the hidden-content scanners (a test file per scanner, truncated, overwritten and random bytes), the path policy (symbolic-link escape, traversal, NUL, devices, pipes, sibling-prefix folders), the MCP protocol and an end-to-end run that spawns `dist/mcp/server.js`, the 305 extension-by-setting combinations, and the guard against unprotected `color-mix()` | **3,234 passed, 1 skipped, 119 files, 33.7 s, exit 0.** Run for this document on 2026-11-10 | `pnpm exec vitest run` (or `pnpm run test`) |
| Browser end-to-end | The real page in Chrome (driven through `playwright-core`) for each family: edit and save round trips, session, Markdown export, PDF annotation, print, passwords, page drawing, refresh, Ask AI, citations, hidden content, review, sheet tools and more, 36 test files | **624 of 624 passed** (figure reported for the final build; not re-run for this document) | `pnpm run e2e` (needs Google Chrome) |
| Real editor | The extension loaded in a downloaded VS Code through `@vscode/test-electron`: activation, formats opened in the custom editor, settings defaults, chat and agent takeover, Reopen With, disk rewrite, revert, the Bengali font setting, open at a place, Ask AI against a fake agent extension, spreadsheet tools, and the agent tools through `vscode.lm.invokeTool` | **75 tests** (figure reported for the final build; not re-run for this document). **The suite is intermittent**: in the 2026-11-09 report it failed in about 3 of 10 full runs; when it fails, viewers opened after the takeover tests never report ready. Each suite alone and the browser suite never failed in those runs. The cause is not found | `env -u ELECTRON_RUN_AS_NODE pnpm run test:integration` (VS Code 1.145); `pnpm run test:integration:old` (VS Code 1.75.0); `ULTIMATE_VIEWER_TEST_GREP` selects one suite or test |
| Browser editor | The extension in the real VS Code web workbench (`@vscode/test-web`, headless Chromium): spreadsheet, Markdown, zip, PDF, PowerPoint and JPEG render from a virtual file system | Recorded as passing for all four first-tested formats and later for all 143 samples | `pnpm run test:web`; `pnpm run test:web:all-samples` with `UV_SAMPLES` |
| Theme contrast tests | The 27 contrast pairs and axe contrast on five files in 13 base themes plus the unreadable theme and the no-theme default; repaint on theme change | **69 of 69 passed** (2026-11-09) | `node --test --test-concurrency=1 test/e2e/themes.e2e.mjs` |
| 26-theme accessibility audit | axe-core (WCAG 2.0 to 2.2 A and AA, best practice) over 143 sample files and their open states in 26 palettes | **4,602 pages green** after the single finding of the latest full run was fixed; the fix was re-checked on 84 pages | `UV_SAMPLES=<folder> pnpm run audit:a11y` (about an hour) |
| Library audit | Hash check of 25 library files and 237 assets; notices up to date; OSV lookup of every library; `pnpm audit` | `libs:verify` passed on 2026-11-10. The last recorded `libs:audit` run (2026-11-08) had no open advisory and one reviewed exception | `pnpm run libs:verify`; `pnpm run libs:audit` (needs network); `pnpm audit --audit-level high` |
| Static checks | Type check, lint, unit tests, library integrity, notices, build | Part of `pnpm run check` | `pnpm run check` |
| Agent command probe | Downloads each agent's package without running it and lists its commands | Used to write the Ask AI target data | `pnpm run probe:agents` |

Samples: `node scripts/make-samples.mjs` writes 143 sample files (one of every supported type, plus damaged, renamed, empty, very large and hostile files) to `~/Desktop/UltimateViewer-Review/samples`. The record (2026-11-08 and 2026-11-09) is that every sample renders in VS Code 1.145.2, VS Code 1.75.0 and the browser build.

## 18.2 What each layer proves and what it does not

- **Unit.** Proves that the logic behaves as the tests assert, including limits, refusals, hostile inputs and message shapes, and that guard tests hold (no Node code in the web bundle, every script's globals defined, tool definitions equal to `package.json`). It does not prove behaviour in a real editor, real rendering, or the look of a page. It also does not prove the claim "no network" end to end; the extraction network test covers only the extraction code.
- **Browser.** Proves the page works in Chrome with the editor simulated by a harness: clicks, keys, edits, exports, panels. It does not run the host, the real editor's webview service or older Chromium (the 1.75 editor uses Chromium 102; the browser tests run on current Chrome).
- **Real editor.** Proves activation, registration, host-to-page delivery, takeover rules, links, and the agent tools in VS Code 1.145 and (for the same suite) 1.75. It does not run on Windows, Linux, Cursor, Windsurf, Kiro or any other fork. It simulates a confirmation dialog instead of showing one, and uses a fake agent extension, not a real agent.
- **Theme contrast and audit.** Prove contrast and many structural accessibility rules (section 13.6) on sample files at a 1280 by 800 window. They do not prove screen-reader behaviour, keyboard journeys, forced colours or reduced motion.
- **Library audit.** Proves each vendored file matches its recorded hash and that recorded versions have no known OSV advisory at the time of the run. It does not prove a library is free of undiscovered flaws.
- **Counts.** The unit figure above was produced for this document. The browser and real-editor figures are the latest reported ones.

---

# 19. Known Limits of This Version

These are facts about 0.3.0 as built and tested. Per-feature numeric limits are in section 15.

**Opened by renaming or through "Open With" only.** These types have no registered pattern, so they never open in FileGrix by themselves. Through "Open With..." the "any file" editor picks by content:
- Legacy `.doc`, `.ppt`: not read; a preview and a hex preview. The headless reader refuses `.doc` and tells the person to save as `.docx`, `.odt` or `.rtf`.
- `.html` and `.htm`: shown as source on the preview page; not rendered and no scripts run.
- JSON, YAML, XML, logs and source code: open in the normal text editor; "Open With" shows plain text on the preview page.
- `.xlsb`: classed as a plain zip and opens in the archive viewer (read from code, not run). Pages, Numbers and Keynote files are zips and do the same.
- HEIC and HEIF: detected, classed as binary, hex preview. AVIF is supported.
- RAW camera files, JPEG 2000, DjVu, MOBI, CHM, 3D models (OBJ, STL, GLB, FBX), CAD, `.iso`, `.dmg`, `.deb`, `.rpm`: no viewer; text-based files get the text preview and binary files the hex preview.
- `.avi`: binary. `.mkv` is recognised as WebM and `.m4a` as MP4 by signature; whether they play depends on the editor's player.
- Single `.xz` and `.bz2` files are refused (`.tar.xz` and `.tar.bz2` work).

**Types never run with a real file.** Handling for these exists in the code and in tests with generated or synthetic content, but no real file of the kind was opened during development: audio files, `.cur` cursors, macro-enabled Office files (`.docm`, `.xlsm`, `.pptm` and the template forms), and GeoPackage (`.gpkg`). Saved PDF, Word and Excel files were not opened in Acrobat, Preview, Word or LibreOffice for a comparison.

**Editors.** Run in a real editor: VS Code 1.145.2 and VS Code 1.75.0 on macOS (Apple Silicon), and the browser workbench in a test host. Antigravity IDE 2.6.0 was used by hand on an earlier build and not re-run on the final code. Windows, Linux, macOS Intel, VS Code Insiders, VSCodium, Cursor, Windsurf, Kiro, Trae, Positron, code-server and Gitpod were not run. vscode.dev, github.dev, Codespaces and remote windows are partial: temporary print copies, local file links and the agent tools need the desktop editor. Firefox and Safari were not run for the web build. Zed, JetBrains IDEs and Visual Studio are not supported (not VS Code based). Eclipse Theia, Ona, Eclipse Che, StackBlitz and CodeSandbox were not researched.

**Features that need an opt-in or a setting.**
- Word editing is off until `ultimateViewer.editWordDocuments` is turned on. Edits go into the original file; headers, footers, comments, tracked changes, fields and footnotes are kept and cannot be edited.
- The MCP server is offered to the editor's agent only when `ultimateViewer.agentTools.mcpAutoRegister` is on. The language model tools need `ultimateViewer.agentTools.enabled` (on by default) and a desktop editor with the language model tool API.
- Ask AI routes that make an agent start work at once need `ultimateViewer.ai.allowAutoRun`. By default the prompt is only filled in and the person presses Enter.
- Replacing the default viewer for a file family is done through the "Choose File Types" command, which shows the exact change to `workbench.editorAssociations` first.

**Agents.** No real agent was run against the language model tools or the MCP server, and no Ask AI route was run end to end in a real editor. Routes and configuration snippets were read from each agent's published code or documentation. The Continue snippet's `schema: v1` value is from memory, and the Windsurf snippet's format could not be confirmed. The MCP server is a legacy-era server: it uses the `initialize` handshake of the 2025-11-25 and earlier revisions, so a client that speaks only the 2026-07-28 revision (which drops that handshake) will not connect. The agent tools do not exclude secret files by name (section 14.7) and are not connected to the hidden-content scanner.

**Editing and saving.**
- Saving an Excel file rebuilds it from what the viewer shows; charts, pivot tables, macros and some conditional formats can be lost. The viewer asks first (`confirmLossySave`).
- `.xls`, `.ods`, PowerPoint, OpenDocument, RTF, EPUB, email, archives, images, databases and data files are read-only. Notebooks are never run or edited.
- The Word editor is basic. Lists, highlight and pictures cannot be edited.
- PDF edits are saved as an incremental update; a PDF opened by streaming (above 32 MiB) or above the edit limit cannot be annotated.

**Passwords.** Not supported: 7z and RAR, ZIP64 with a password, PKWARE strong encryption, OpenDocument 1.4 and old Blowfish ODF, SQLCipher, encrypted Parquet.

**Language and accessibility.** The Bengali strings are machine-written and unreviewed by a native speaker. The interface has two languages only; right-to-left interface languages are not provided. No human screen-reader or keyboard-only pass was done. Forced colours and reduced motion have no automated test. Colour blindness was not checked.

**Output.** Printed and exported PDF pages are pictures, so their text cannot be selected.

**Tests.** The real-editor suite is intermittent (about 3 of 10 full runs failed on 2026-11-09). The full 26-theme audit was not repeated after the last highlight-colour change; a filtered re-run of 84 pages was. No network capture was run over the sample files.

**Documents carrying older numbers.** Some repository documents carry older figures than the code (see the list at the end of this part). This part uses the code and the latest runs.

---

# 20. Version 0.3.0 Release Summary

## 20.1 Compared with the published 0.2.0

The published 0.2.0 on Open VSX (`musfiqurtuhin.ultimate-viewer`) is recorded in the repository as having 2,424 downloads on 2026-11-08; this figure was not re-checked for this document. `CHANGELOG.md` describes 0.2.0 (dated 2026-06-27) and 0.3.0.

| Area | 0.2.0 (from `CHANGELOG.md`) | 0.3.0 (current repository) |
|---|---|---|
| Name | Ultimate Viewer | FileGrix by HaorGrix; the extension id, settings prefix and command ids are unchanged |
| Formats | `.xlsx`, `.csv`, `.tsv`, `.docx`, `.pdf`, `.zip`, `.md`, `.markdown`, audio and video, images (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.bmp`, `.svg`) | 107 registered file patterns: adds PowerPoint, OpenDocument, RTF, EPUB, email, legacy Excel, more archive types (tar, tgz, gz, 7z, RAR, CAB, tar.xz, tar.bz2, zstd and zip aliases), SQLite, Parquet, Arrow, Feather, Avro, JSON Lines, notebooks, draw.io, TIFF, PSD, ICNS, fonts, macro-enabled and template Office files, plus a hex view, a preview page for anything else, and an "any file" editor |
| PDF | Opened (the selector was added in 0.2.0) | Continuous scrolling, search, outline, thumbnails, zoom, scroll and spread modes, presentation mode, document properties, annotations saved as an incremental update, markup (underline, strikethrough), page tools (delete, rotate, extract, merge, reorder) |
| Spreadsheets | Save fixed for CSV and TSV | Virtualised grid, sort, filter, find and replace, auto-fit, insert and delete, data profile, CSV encoding and separator panel, Save a copy as CSV, TSV, XLSX or JSON |
| Markdown | Recognised `.markdown` | Sanitised rendering, highlighting, maths, Mermaid, Graphviz, contents sidebar, slide mode, export to HTML, PDF and Word |
| Word | Viewed | Viewer with outline, search, zoom, comments and tracked changes; optional in-place editing |
| Passwords | None | Password prompts for PDF, Office, OpenDocument and ZIP, opening read-only |
| Print, links, refresh | None | Print, links to a place (`report.pdf#page=12`), live refresh, Review changes, hidden-content check |
| AI | None | Ask AI toolbar, language model tools, MCP server |
| Security | Nonce-gated scripts and explicit worker, media and font directives | Sanitised Markdown and exports, validated messages, narrow file access, per-file limits, hash-pinned libraries with an OSV audit, hardened spreadsheet library, pdf.js 6.5.438, update-skew guard |
| Themes and accessibility | None recorded | Theme-following colours, a 27-pair contrast guard, an automated 26-theme audit, roles and names, reduced motion and forced-colour rules |
| Languages | English | English interface, with a bundled content font for Bengali text |
| Editors | VS Code | VS Code 1.75 and later, web build for browser editors, Open VSX and Marketplace builds |
| Settings, commands | Not counted here | 29 settings, 13 commands, 4 keybindings, 3 language model tools |
| Licence | Not recorded here | MIT, copyright 2026 HaorGrix |

## 20.2 Identifiers

| Item | Value |
|---|---|
| Version | 0.3.0, built as a pre-release (`build-manifest.json`: `preRelease: true`) |
| Package name | `ultimate-viewer` |
| Display name | FileGrix: PDF, Word, Excel Viewer, Editor & Converter |
| Publisher, Visual Studio Marketplace build | `haorgrix` (extension id `haorgrix.ultimate-viewer`) |
| Publisher, Open VSX build | `musfiqurtuhin` (extension id `musfiqurtuhin.ultimate-viewer`) |
| Custom editor ids | `ultimateViewer.preview`, `ultimateViewer.any` |
| Setting prefix and command prefix | `ultimateViewer.` |
| Minimum editor | VS Code 1.75.0 |
| Categories | Visualization, Other |
| Build commit | `da7f40bd5129faa89d970824c45f3684b5dd8da8`, working tree clean, built 2026-11-10 with Node v25.9.0, vsce 4.1.0, pnpm 9.15.9 |

## 20.3 Package contents

Two packages come from one source. Each holds 421 files by the build manifest (423 entries in the archive including the two package descriptors). Counts by top-level folder: `src` 401 (the page, the AI target data, vendored libraries), `dist` 6 (the six bundles of section 17.8), `walkthrough` 3, `l10n` 1, and 10 files at the root (README, CHANGELOG, LICENSE, SECURITY, THIRD-PARTY-NOTICES, `package.json`, the two `package.nls` files, the icon and others). A search of the Open VSX archive found no test files, source maps, `.env` files or keys.

| File in `release-out/` | Size (bytes) |
|---|---|
| `ultimate-viewer-0.3.0-openvsx.vsix` | 8,918,832 |
| `ultimate-viewer-0.3.0-marketplace.vsix` | 8,918,840 |
| `ultimate-viewer-0.3.0-sbom.cdx.json` | 171,806 |
| `SHA256SUMS`, `build-manifest.json` | 308; 99,991 |

The repository root also holds `ultimate-viewer-0.3.0.vsix` (8,603,995 bytes, built 2026-11-09). It is an earlier build than the two in `release-out/` and is not described here.

## 20.4 Checksums and how to verify a download

SHA-256 values from `release-out/SHA256SUMS`:

```
b50596be07d1222c3ee634b8a1fe8d5931a5d2df13f77e5d772fedad54f30b6b  ultimate-viewer-0.3.0-marketplace.vsix
61b3046d775f1a12251ec1d5e539a8f8070b4dbc25c20b886e9d0d0fac90d2d3  ultimate-viewer-0.3.0-openvsx.vsix
ad9770bca550a485429489cccfcdd285425d9d92b58f344e1eb9121cfab541d5  ultimate-viewer-0.3.0-sbom.cdx.json
```

Procedure (from `documentation/Release-Runbook.md` and `Release-Notes-0.3.0.md`):
1. Put the `.vsix` and `SHA256SUMS` in one folder.
2. On macOS or Linux run `shasum -a 256 -c SHA256SUMS`. A line ending in `OK` for your file means it matches. If the other package is reported missing, that is expected when only one was downloaded.
3. On Windows PowerShell run `Get-FileHash .\<file>.vsix -Algorithm SHA256` and compare it with the line in `SHA256SUMS`. This route was not run.
4. Install with `code --install-extension <file>.vsix`, or in the editor use Extensions, the three-dot menu, "Install from VSIX...".
5. For a full check of the package contents, compare the file hashes against `build-manifest.json`, which lists the SHA-256 of every packaged file, and read the SBOM.

---

# 21. Support, Licence and Credits

**Licence.** MIT. The `LICENSE` file reads "MIT License, Copyright (c) 2026 HaorGrix". `package.json` and `brand.config.json` both say MIT.

**Credits.** FileGrix is by HaorGrix, developed by Musfiqur Tuhin (`README.md`). The code owner is recorded as `@MusfiqurTuhin` in `brand.config.json`.

**Links** (from `brand.config.json` and `package.json`):

| Item | Value |
|---|---|
| Repository | https://github.com/MusfiqurTuhin/ultimate-viewer.git |
| Issues (bugs and questions) | https://github.com/MusfiqurTuhin/ultimate-viewer/issues |
| Homepage | https://haorgrix.com/ |
| Security contact | `musfiqurrahmantuhin@gmail.com`, subject "Ultimate Viewer security" (section 14.13) |
| Code of conduct contact | `musfiqurrahmantuhin@gmail.com` |
| Contributing | `CONTRIBUTING.md` and `CODE_OF_CONDUCT.md` in the repository root |

**Third-party notices.** `THIRD-PARTY-NOTICES.md` is generated by `scripts/make-notices.mjs` and checked by `pnpm run libs:verify`. It lists 25 bundled files, each pinned by SHA-256. Summary by licence:

| Licence | Libraries |
|---|---|
| MIT | exceljs-hardened 5.1.0, html2pdf.js 0.14.0, marked 18.1.3, KaTeX 0.19.1, mermaid 12.3.0, docx 9.15.3, sql.js 1.15.2, libarchive.js 2.0.2 (wrapper and worker; libarchive itself is BSD-2-Clause), fzstd 0.1.1, utif2 4.1.0, ag-psd 34.1.0, opentype.js 2.0.0, fflate 0.8.3, hyparquet 1.33.0, pdf-lib 1.17.1, jszip 3.10.2 (offered as MIT or GPL-3.0-or-later, used under MIT) |
| Apache-2.0 | docx-preview 0.4.1, SheetJS CE 0.20.3, pdf.js 6.5.438 (main file and worker), @hpcc-js/wasm-graphviz 1.30.0, apache-arrow 21.2.0, DOMPurify 3.4.17 (offered as Apache-2.0 or MPL-2.0, used under Apache-2.0) |
| BSD-3-Clause | highlight.js 11.12.0 |
| SIL Open Font Licence 1.1 | Noto Serif Bengali subset 3.000 |

Notes recorded in the file: pdf.js ships its own data (character maps, Foxit and Liberation standard fonts, colour profiles, OpenJPEG, JBIG2 and QCMS WebAssembly decoders, each with its licence file); KaTeX fonts ship with the KaTeX licence; the Graphviz WebAssembly build is shipped unmodified, and upstream Graphviz is published under the Eclipse Public License 1.0, with the source available from graphviz.org; exceljs-hardened is a fork of ExcelJS that fixes denial-of-service flaws; SheetJS CE is the official release from cdn.sheetjs.com.

**Glossary.** `documentation/Glossary.md` (v0.2, 2026-11-08) defines the terms used across the product documents, the interface and the store text.

---

