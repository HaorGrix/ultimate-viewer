# FileGrix 0.3.0: release notes (draft)

Draft written 2026-11-10 for the GitHub Release. Not published. Unverified: the final list of changes, the file names and the checksums, which must be taken from the real build in `release-out/`. Claims are listed in [Marketing-Claims.md](Marketing-Claims.md).

This is a pre-release. FileGrix was called Ultimate Viewer before this version. The extension id (`ultimate-viewer`), the settings (`ultimateViewer.*`) and the commands are unchanged, so existing installs update in place.

## What is new

- **New name and identity.** FileGrix, by HaorGrix. MIT licence.
- **Viewers for 107 file patterns.** PDF, Word, Excel, PowerPoint, OpenDocument, RTF, EPUB, email, CSV and TSV, JSON Lines, Markdown, archives, SQLite, Parquet, Arrow, Avro, images (including TIFF, PSD and ICNS), audio and video, fonts, draw.io, notebooks, plus a hex view and a preview page for anything else.
- **PDF.** Search, outline, thumbnails, scroll and spread modes, presentation mode, annotations (highlight, underline, strikethrough, text, drawing, images, form fields) saved as an incremental update, and page tools (delete, rotate, extract, merge, reorder) that write a new file.
- **Spreadsheets.** Find and replace, auto-fit, insert and delete, data profile, CSV encoding and separator panel, Save a copy as CSV, TSV, XLSX or JSON with a warning about what is lost.
- **Markdown.** Maths, Mermaid, Graphviz, contents sidebar, slide mode, export to HTML, PDF and Word.
- **Password-protected files** open read-only.
- **Print**, **links to a place** such as `report.pdf#page=12`, **live refresh** when a file changes on disk.
- **Ask AI.** Select text, send it with its file and place to the agent you choose or to the clipboard. FileGrix contains no AI model, and nothing is sent until you click.
- **Agent tools.** Editor language model tools and a stdio MCP server (`dist/mcp/server.js`) that let agents read documents. Read-only, limited to allowed folders, results marked as untrusted. Desktop only.
- **Hidden-content check** and **Review changes**.
- **Security.** Every file is treated as hostile input with size and time limits. Markdown is sanitised. Archive entry names are shown as text. SheetJS was upgraded to 0.20.3.

The full list is in [CHANGELOG.md](../CHANGELOG.md).

## Known limits

- **Editors.** Tested in a real editor: VS Code 1.145.2 and VS Code 1.75.0 on macOS (Apple Silicon). Antigravity IDE 2.6.0 was used by hand before the latest changes. Windows, Linux, Cursor, Windsurf, Kiro, VSCodium and others are expected to work and are not tested. vscode.dev, github.dev and remote windows are partial: print, agent tools and the MCP server are off or fall back.
- **Ask AI routes** were written from reading each agent's published code. They have not been run end to end in a real editor. The clipboard route works with any agent.
- **Agent tools and MCP.** Tested with unit tests, an MCP end-to-end test and a real-editor test; not tested against a named external agent.
- **Excel saves** rebuild the file from what the viewer shows. Charts, pivot tables and macros can be lost; FileGrix asks first. Use Save As for originals.
- **Saved PDFs, Word and Excel files** have not been opened in Acrobat, Preview, Word and LibreOffice for a comparison.
- **Word editing** is basic and off by default. `.xls` and most other types are read-only.
- **Passwords.** 7-Zip and RAR passwords are not supported. SQLCipher and Parquet encryption are not supported.
- **Large files.** The default limit is 100 MB per document (`ultimateViewer.maxFileSizeMB`); media and images are streamed.
- **Accessibility and language.** No human screen-reader pass has been done. The Bengali text has not been reviewed by a native reader.
- **Tests.** The real-editor suite failed intermittently in about 3 of 10 full runs in the author's last report; each suite alone passed. The cause is not found.
- **No network test.** FileGrix's own code makes no network calls by design; a network capture over all sample files has not been run.

## How to verify the download

Each release carries the Marketplace package, the Open VSX package, a `SHA256SUMS` file and a software bill of materials (a list of every component in the package, `*-sbom.cdx.json`).

1. Download the `.vsix` you want and `SHA256SUMS` into the same folder.
2. On macOS or Linux run `shasum -a 256 -c SHA256SUMS`. A line ending in `OK` for your file means it matches. (If it reports the other package as missing, that is expected when you downloaded only one; check only your line.)
3. Install with `code --install-extension <file>.vsix`, or in the editor use Extensions, the three-dot menu, **Install from VSIX...**.
4. Compare the hash with the one published in the release description.

Windows PowerShell: `Get-FileHash .\<file>.vsix -Algorithm SHA256` and compare it with the line in `SHA256SUMS`.

Unverified: the `Get-FileHash` route was not run; the `shasum` route comes from [Release-Runbook.md](Release-Runbook.md).

## Report a problem

Bugs and ideas: the repository issue tracker. Security problems: privately, as described in [SECURITY.md](../SECURITY.md).
