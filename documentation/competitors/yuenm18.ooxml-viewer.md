# yuenm18.ooxml-viewer (OOXML Viewer) - feature inventory

Sources: marketplace package v2.1.0 downloaded and unzipped (read only), package.json, README.md, CHANGELOG.md, and the original TypeScript sources recovered from `extension/dist/extension.js.map` (sourcesContent). GitHub issue titles were read from the public issues page (JSON view). Tags: [D] documented, [C] found in code, [I] inferred.

## 1. Identity

| Item | Value | Source |
|---|---|---|
| Id | yuenm18.ooxml-viewer | package.json |
| Display name | OOXML Viewer | package.json |
| Publisher | yuenm18 | package.json |
| Version | 2.1.0 | package.json [D] |
| Description | "Displays the contents of OOXML files" | package.json |
| Vsix size | 6,132,630 bytes (6.1 MB; most of it is 6 demo GIFs, about 6.6 MB uncompressed GIF data) | file listing [C] |
| File count | 22 files in the vsix (incl. manifest and content types) | unzip [C] |
| Min VS Code | ^1.50.0 | package.json engines |
| Activation events | `onCommand:ooxmlViewer.openOoxmlPackage`, `onView:ooxmlViewer` | package.json [D] |
| Entry | ./dist/extension.js (webpack bundle, 310 KB, with source map) | package.json |
| Browser / web extension | No `browser` field, uses Node `fs`, `path`, `crypto` and a disk cache: desktop only [C] | |
| Workspace trust | No `capabilities` block, so no declaration [C] | |
| Licence | MIT | package.json, LICENSE.txt |
| Category | Other. Keywords: ooxml, oxml, office open xml | |
| Repo | https://github.com/yuenm18/ooxml-viewer-vscode | package.json |
| Last update | 2026-04-02 (marketplace lastUpdated); changelog 2.1.0 dated 2026-04-01 | |
| Marketplace stats | 89,482 installs, rating 4.0 from 10 ratings, 1,665 downloads counter | marketplace API |
| Changelog, last 12 months | 2.1.0 (2026-04-01): added `.xlam` to supported extensions (#54). 2.0.5 (2025-07-02): fixed XML `space="preserve"` not being respected during minification (#52). Earlier: 2.0.4 (2025-06-08) fixed Compare with Previous on PowerPoint for Mac; 2.0.3 (2024-12-17) fixed bug where the extension could recursively delete all files (#48); 2.0.2 removes a package from the tree when deleted on disk; 2.0.1 fixed Compare for Excel on Windows; 2.0.0 (2023-06-07) multiple packages in the tree, output-window logging | CHANGELOG.md |

What it is: this is not a visual document viewer. It is an OOXML package explorer: it unzips an Office file and shows the raw XML parts in a tree, lets you edit them as text and writes them back into the zip.

## 2. package.json contributes

### Commands

| Command id | Title | Keybinding | when (command enablement) | Where it appears |
|---|---|---|---|---|
| ooxmlViewer.openOoxmlPackage | Open OOXML Package | none | resourceLangId == ooxml | Explorer file context menu (group navigation, when resourceLangId == ooxml); hidden from Command Palette |
| ooxmlViewer.clear | Clear | none | view == ooxmlViewer | View title bar of the OOXML Viewer view (navigation group); hidden from palette |
| ooxmlViewer.showDiff | Compare with Previous | none | view == ooxmlViewer | Tree item context menu, only on `viewItem == file`; hidden from palette |
| ooxmlViewer.searchParts | Search Parts | none | view == ooxmlViewer | Tree item context menu, only on `viewItem == package`; hidden from palette |
| ooxmlViewer.removeOoxmlPackage | Remove OOXML Package | none | view == ooxmlViewer | Tree item context menu, only on `viewItem == package`; hidden from palette |
| ooxmlViewer.viewFile | (not in package.json, registered in code only) | none | n/a | Fired when a file node is clicked in the tree (View file) [C] |

All five contributed commands have `commandPalette` entries set to `when: false`, so none can be run from the Command Palette. Total commands: 5 contributed plus 1 code-only.

### Custom editors
None. Parts open in normal VS Code text editors from a cache folder.

### Keybindings
None.

### Menus
- explorer/context: Open OOXML Package.
- view/title: Clear.
- view/item/context: Compare with Previous (files), Search Parts (package), Remove OOXML Package (package).
- commandPalette: all five hidden.

### Views
- Explorer sidebar view id `ooxmlViewer`, name "OOXML Viewer", visibility visible. Tree title is set in code to the display name.

### Languages
- id `ooxml`, extensions: .docx .xlsx .pptx .odt .ods .odp .docm .dotm .xlsm .pptm .dotx .xltx .xltm .potx .sldx .ppsx .xlam (17). No aliases, grammar or icon.

### Configuration (4 settings)

| Key | Type | Default | Enum | Description |
|---|---|---|---|---|
| ooxmlViewer.preserveComments | boolean | true | none | If true comments are preserved in XML parts, if false comments are removed on save |
| ooxmlViewer.maximumOoxmlFileSizeBytes | number | 50000000 | none | Max size of an OOXML package it will open |
| ooxmlViewer.maximumNumberOfOoxmlParts | number | 1000 | none | Max number of parts it will open |
| ooxmlViewer.maximumXmlPartsFileSizeBytes | number | 1000000 | none | Max size of an XML part it will format. Note: the package.json description text says "Defaults to 100,000" but the real default and README say 1,000,000 (documentation typo in the manifest) |

## 3. File types

| Type | Mode | What is shown |
|---|---|---|
| .docx .xlsx .pptx .docm .dotm .xlsm .pptm .dotx .xltx .xltm .potx .sldx .ppsx .xlam | Editable (raw XML) | Package tree of every part (folders and files) [D] |
| .odt .ods .odp | Editable (raw XML) | Same tree for OpenDocument zip packages [D] |
| Any zip-based file | Editable | Add with `files.associations` mapping to language `ooxml` (README example `*.vsix`) [D] |

For each, the extension never renders the document as a page, sheet or slide. It shows XML source of each part. Non-XML parts (images, media, binary) are listed and opened in the normal VS Code handler [I from vscode.open on cache path].

## 4. UI features

1. Explorer side panel "OOXML Viewer" with a tree: package root node (package icon), folders (expanded by default), files. Tooltip shows the node path. [C]
2. Right-click a supported file in Explorer: "Open OOXML Package" loads it into the tree. [D]
3. Multiple packages can sit in the tree at once (since 2.0.0). Re-opening one replaces its entry. [D][C]
4. Click a part in the tree: opens a formatted (pretty-printed, 2-space indentation, collapsed content) copy in a normal text editor. [C]
5. Pretty-printing applies to files whose bytes start with `<?xml`. Other files are passed through unformatted. [C]
6. Format on open: any cached "normal" text file opened in the editor is formatted automatically (`onDidOpenTextDocument`). [C]
7. Change status icons in the tree: yellow asterisk = modified, red asterisk = deleted, green asterisk = created (resources/icons asterisk.*.svg). [D]
8. External change detection: a file system watcher re-reads the package when it changes on disk (for example after saving in Word or LibreOffice) and re-marks parts; guarded by an mtime check and a lock to avoid duplicate runs. [C]
9. Package deleted on disk: removed from tree automatically (since 2.0.2). [D][C]
10. "Compare with Previous" on a file node: opens a VS Code diff (`vscode.diff`) between the previous version and the current version of the part. [D]
11. "Search Parts" on a package node: asks for a search term in an input box (title "Search '<package>' OOXML Parts", prompt "Enter a search term."), then runs VS Code Find in Files over the cache folder with case-insensitive, non-whole-word defaults; all normal search options then work. [D][C]
12. "Remove OOXML Package" on a package node and the view-title "Clear" button (removes all packages and clears the cache). [C]
13. Progress notification titled "OOXML Viewer" with messages: "Unpacking '<name>'", "Opening <part path>", "Formatting '<name>'", "Removing '<name>'". [C]
14. Output channel (log output channel named "OOXML Viewer") with trace/debug/info/warn/error logging; settings are logged on startup. [C]
15. Warning messages: file too large (size exceeds the max file size of N bytes), too many parts (number of parts exceeds the maximum of N), XML part too large to format. [C]
16. No toolbar, zoom, page navigation, outline, print, export, comments, charts, formulas or search inside rendered content, because nothing is rendered. Localisation: English only, none declared. [C]
17. No status bar item, no context menu inside editors, no keybindings. [C]
18. Empty state: an empty tree when no package is loaded; there is no welcome view text. [C]

## 5. Editing and save behaviour

- Edit a part in the text editor and save: `onDidSaveTextDocument` triggers `updateOOXMLFile`. The extension compares the saved text with the previous cached copy (normalised by minifying); if equal it does nothing. Otherwise it minifies the XML (comments removed only if `preserveComments` is false) and writes the part back into the zip with DEFLATE and the original mime type, then refreshes the cache and tree. [C]
- If the package file is locked by another program (for example Word), a modal warning appears: "File not saved. '<name>' is open in another program. Close that program before making any changes." and the editor is marked dirty again so the user can retry. [C]
- Limits: package size 50,000,000 bytes, 1000 parts, XML part formatting limit 1,000,000 bytes (all configurable). [D]
- Files must be stored locally (README warns not OneNote, Dropbox, etc.). [D]
- Cache: unzipped parts are stored under the extension's workspace storage folder, in a folder named by a SHA-256 hash of the file path, with `normal`, previous and compare subfolders; cleared on Clear and deactivate. [C]

## 6. Security and privacy

| Topic | Finding |
|---|---|
| Telemetry | None. grep for telemetry, http, fetch found nothing in sources [C] |
| Network calls | None [C] |
| CSP | Not applicable: no webviews [C] |
| Workspace trust | Not declared (no `capabilities.untrustedWorkspaces`) [C] |
| Password-protected files | No handling; encrypted Office files are not zip packages and would fail with an error message [I] |
| Macros | Macro-enabled types (.docm, .xlsm, .pptm, .xlam) open as zip only. vbaProject.bin is shown as a binary part; nothing is executed [I] |
| External links | None opened by the extension [C] |
| Sandbox | Runs in the extension host with full file access [C] |
| Past security bug | Changelog 2.0.3 / issue #48 "Extension can recursively delete all system files": the cache clear could delete a wrong path. Fixed in 2.0.3. [D] |

## 7. Dependencies (runtime, bundled)

| Library | Version range | Use |
|---|---|---|
| jszip | ^3.10.1 | Read and rewrite the zip package |
| xml-formatter | ^3.6.2 | Pretty-print and minify XML |
| mime-types | ^2.1.35 | Mime type for the repacked file (mime-db bundled; licences MIT per dist/extension.js.LICENSE.txt) |

## 8. Known limitations and open issues

Repo has 25+ issues, nearly all closed. Open ones (page 2 of issues list):
- Plug-in functionality has gone missing (#39, opened 2022-10-11)
- Rename images in media folder (#46)
- Open OOXML package on click / double click in explorer (#50)
- Extension causes high cpu load (#53)

Closed themes:
- Compare and change tracking bugs: #27, #31, #36 (PPTX), #44 (Excel), #37 (comments not preserved).
- Open / workspace errors: #23, #24, #26, #32, #33, #42 (VS Code 1.78 break).
- Features delivered: #16 .dotm, #17 search whole package, #22 filename display, #34 and #40 multiple packages, #43 logging, #54 .xlam.
- Safety: #48 recursive delete.
- Encoding: #15 Chinese characters problems, #9 and #14 XML parsing and formatting.
- Other: #6 install trouble, #12 Travis CI, #13 experience report, #19 contact, #20 editing document.xml with shapes.

Limitations from code and README: raw XML only (no visual render), local files only, size and part caps, desktop only, not in Command Palette (must use context menus), no double-click open (open issue #50).

## 9. Unusual or unique

- Only extension in this set that edits and re-saves package internals as XML with a diff against external edits (yellow, red, green markers).
- Works with any zip-based file via `files.associations`.
- Heavy demo assets inflate the vsix to 6 MB.
- Manifest description of maximumXmlPartsFileSizeBytes disagrees with the real default.
- Useful as a developer/debugging tool, not an end-user reader. A reader like Ultimate Viewer would not compete on rendering here, but this part-level inspection and diff idea is a differentiator worth noting.
