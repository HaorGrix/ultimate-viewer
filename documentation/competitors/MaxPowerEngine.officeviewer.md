# Feature inventory: MaxPowerEngine.officeviewer (Fast Office Viewer)

Inspected on 2026-11-08. Sources: the 0.0.1 .vsix downloaded from the Visual Studio Marketplace (gzip wrapped, unzipped, read only) and the Marketplace gallery API record. Nothing was installed or run.

Evidence tags: documented (README, listing), found in code (package.json, dist bundles, CSS), inferred (conclusion from code, not stated).

Paths are relative to `work/MaxPowerEngine.officeviewer/vsix/extension/`. The VSIX holds only esbuild bundles. The webview bundles are minified, but the extension's own application code sits at the end of each bundle and was read in full (it is short). Library code inside the bundles was not audited.

This extension is not on Open VSX. It exists only on the Visual Studio Marketplace.

---

## 1. Identity

| Item | Value | Source / tag |
|---|---|---|
| Marketplace id | MaxPowerEngine.officeviewer | package.json |
| Display name | Fast Office Viewer | package.json |
| Publisher | MaxPowerEngine (verified publisher flag on Marketplace, no verified domain) | gallery API |
| Version | 0.0.1 (only version ever published) | gallery API |
| Published and last updated | 2026-08-13 (published 00:51 UTC, record updated 00:57 UTC) | gallery API |
| Marketplace stats | 251 installs, 126 downloads, weighted rating 4.45, 1 update count, trending monthly 59.7 | gallery API |
| VSIX size | 540,757 bytes (about 528 KB) | measured |
| Files in VSIX | 11 (5 dist files, package.json, readme, licence, third-party notices, manifest, content types) | measured |
| Min VS Code | >=1.85.0 | package.json engines |
| Activation events | `onCustomEditor:officeViewer.viewer` | found in code |
| Entry point | `./dist/extension.js` (3,500 bytes) | package.json main |
| Browser / web extension | No `browser` entry. Not usable in vscode.dev. The host code uses Node `crypto` | found in code |
| Extension kind | `workspace` (Marketplace property; package.json does not set it) | gallery API |
| ExecutesCode flag | true (Marketplace property) | gallery API |
| Workspace trust / virtual workspaces | No `capabilities` block, no declaration | found in code |
| Licence | MIT (LICENSE.txt "Copyright (c) 2026 MaxPowerEngine") | LICENSE.txt, package.json |
| Repo | package.json and listing point to https://github.com/masahiri/officeviewer.git. That URL returns 404 ("Repository not found"). No repository could be found. Treat the MIT claim as unverifiable beyond the LICENSE file shipped in the VSIX | package.json, curl |
| Owner mismatch | Publisher is MaxPowerEngine, GitHub owner in package.json is masahiri | found in code |
| Changelog | None shipped. Only one release | found in code |
| Pricing | Free | gallery API |
| Categories and keywords | Visualization; office, docx, xlsx, pptx, word, excel, powerpoint, viewer, preview | package.json |
| Tests | None. No test script | found in code |
| Localisation | None (no nls files, English strings only) | found in code |

### 1.1 Changelog highlights, last 12 months

None exist. Single release 0.0.1 on 2026-08-13.

---

## 2. package.json contributes

Keys present: `customEditors`, `configuration`. Absent: commands, menus, keybindings, views, languages, grammars, snippets, themes, walkthroughs. (found in code)

### 2.1 customEditors (1 viewType, 3 patterns)

| viewType | Display name | Priority | Patterns |
|---|---|---|---|
| officeViewer.viewer | Fast Office Viewer | default | *.docx, *.xlsx, *.pptx |

It registers with `supportsMultipleEditorsPerDocument: true`, and `webviewOptions.retainContextWhenHidden` taken from the setting. It takes over double-click for all three formats. (found in code, dist/extension.js)

### 2.2 commands, keybindings, menus

None contributed. The extension adds no command palette entries, no context menu items, no editor title buttons and no keyboard shortcuts. The README explains users switch editors with VS Code's own "Reopen Editor With..." and "Open With...". (found in code, readme.md "Tips")

### 2.3 configuration (2 settings, title "Fast Office Viewer")

| Key | Type | Default | Range | Description |
|---|---|---|---|---|
| officeViewer.maxFileSizeMb | number | 50 | minimum 1 | Maximum file size in MB that will be rendered. Larger files are refused to avoid freezing the editor |
| officeViewer.retainContextWhenHidden | boolean | true | | Keep the rendered document alive when the tab is hidden (faster switching, more memory). Takes effect after reloading the window |

Both found in code (package.json) and documented in the README settings table. `maxFileSizeMb` is read at open time on each file; `retainContextWhenHidden` is read once at registration.

---

## 3. File types opened

| Extension | Mode | What the viewer shows | Source |
|---|---|---|---|
| .docx | view only | Paged rendering with headers, footers, footnotes, endnotes and embedded images using docx-preview 0.4.0 | README, found in code |
| .xlsx | view only | Multi-sheet workbook as a plain table with bottom sheet tabs, merged cells, sticky column letters and row numbers, 2,000 rows per batch with "Load more" | README, found in code |
| .pptx | view only | All slides as a vertical scrolling list, with shapes, text, images, tables, charts and SmartArt through @aiden0z/pptx-renderer 1.2.4 | README, found in code |
| .doc, .xls, .ppt, .xlsm, .xlsb, .odt, .pdf, .csv | not supported | Legacy binary formats explicitly unsupported (README) | README |

The webview picks its bundle by extension: `docx.js`, `xlsx.js`, otherwise `pptx.js` (any other extension would fall through to the pptx bundle, but only the three patterns are registered). (found in code)

---

## 4. UI features

IDs (U1, U2 ...) are used so features can be counted. Everything below was read from `dist/extension.js`, `dist/webview/common.css` and the app code at the end of each webview bundle.

### 4.1 Common to all three

| ID | Feature | Detail | Tag |
|---|---|---|---|
| U1 | Loading state | Centred spinner (CSS animation `office-viewer-spin`) and the text "Loading..." | found in code |
| U2 | Error panel | Red bordered box using VS Code error colours; text shown as "Failed to render document: <message>" or the raw read error | found in code |
| U3 | Size refusal | Webview error "File too large: X.XMB exceeds the NMB limit. Increase "officeViewer.maxFileSizeMb" to view this file." plus a VS Code warning toast "Fast Office Viewer: "<file>" is X.XMB (limit NMB). Increase the "officeViewer.maxFileSizeMb" setting to open it." | found in code |
| U4 | Read failure toast | "Fast Office Viewer: failed to read file: <message>" (error toast) | found in code |
| U5 | Render failure toast | "Fast Office Viewer: failed to render "<file>": <message>" (error toast) | found in code |
| U6 | Theme integration | Background, text, font family and size, borders, buttons, errors all use `--vscode-*` variables so it follows the active theme (light, dark, high contrast) | found in code (common.css) |
| U7 | Binary payload handling | Accepts Uint8Array, ArrayBuffer, Buffer-shaped objects and index maps from the host (robustness for remote hosts) | found in code |
| U8 | Remote and virtual file systems | File is read through `workspace.fs.readFile`, so remote and virtual URIs work for reading | found in code |
| U9 | Multiple editors per document | Same file can be open in several tabs or splits | found in code |

### 4.2 Word viewer (docx)

| ID | Feature | Detail | Tag |
|---|---|---|---|
| U10 | Page-faithful layout | docx-preview with `breakPages: true`, `inWrapper: true`, `ignoreLastRenderedPageBreak: true` (pages shown as separate sheets on a grey wrapper) | found in code |
| U11 | Headers and footers | `renderHeaders` and `renderFooters` on | found in code |
| U12 | Footnotes and endnotes | `renderFootnotes` and `renderEndnotes` on | found in code |
| U13 | Embedded images | `useBase64URL: true` so images become data URLs (allowed by CSP `img-src data: blob:`) | found in code |
| U14 | Not enabled | Comments (`renderComments` default false), tracked changes (`renderChanges` default false), no zoom, no print, no search, no outline, no page navigation | found in code, inferred from absence |

### 4.3 Excel viewer (xlsx)

| ID | Feature | Detail | Tag |
|---|---|---|---|
| U15 | Sheet tabs at the bottom | One button per sheet in a horizontally scrolling strip; active tab has a focus-colour top border; tab title shows full name on hover; max width 200 px with ellipsis | found in code |
| U16 | Lazy sheet rendering | A sheet is built only when its tab is first selected; others stay hidden | found in code, README |
| U17 | Column letters and row numbers | Header row with A, B, C ... (from SheetJS `encode_col`), left column with row numbers, both sticky; sticky corner cell | found in code |
| U18 | Merged cells | Row span and column span from `!merges`, merged cells vertically centred | found in code |
| U19 | Number alignment | Numeric and date cells right aligned (class `num`), text left | found in code |
| U20 | Displayed value | Uses SheetJS formatted text (`w`) when present, else the raw value; so number formats and dates show as formatted in Excel | found in code |
| U21 | Chunked loading | 2,000 rows per batch; footer text "Showing X of Y rows" with a "Load more" button; button hover colour | found in code |
| U22 | Empty sheet state | "Empty sheet" | found in code |
| U23 | No sheets | Error "Workbook contains no sheets" | found in code |
| U24 | Cell clipping | Cells max width 480 px, no wrap, ellipsis for overflow; monospace editor font | found in code |
| U25 | Password-protected workbook | SheetJS raises "File is password-protected", which the error panel shows; no password prompt | found in bundle |
| U26 | Not present | Cell fills, fonts, colours, borders (values only), formulas, images, charts, comments, conditional formats, freeze panes, search, sort, filter, copy, zoom, export. Hidden sheets are probably listed because all `SheetNames` are shown (inferred) | found in code, inferred |

### 4.4 PowerPoint viewer (pptx)

| ID | Feature | Detail | Tag |
|---|---|---|---|
| U27 | Scrollable slide list | `renderMode: "list"`, `listOptions.windowed: true` (only visible slides are kept rendered), `showSlideLabels: true` (slide number labels), `fitMode: "contain"` (slide scaled to container width) | found in code |
| U28 | Content coverage | Shapes, text, images, tables, charts (ECharts), SmartArt, per README. EMF with embedded PDF preview falls back (`pdfjs: false`) | README, found in code |
| U29 | Hyperlinks | Link clicks on slides open in a new window with `noopener,noreferrer`, only for http:, https:, mailto: (allow-list `hj`); internal slide links jump to the slide | found in code |
| U30 | Per-slide error | A failed slide shows a red dashed box "Slide N: Render Error - <message>" instead of failing the whole deck | found in code |
| U31 | Archive limits | zipLimits: 4,000 entries, 32 MiB per entry, 256 MiB total uncompressed, 192 MiB media, concurrency 8 (zip bomb guard) | found in code |
| U32 | Not present | Thumbnails sidebar, slide jump, zoom, presenter mode, notes, animations, transitions, search, print, export | inferred |

### 4.5 Features that do not exist (confirmed absences)

No status bar item, no toolbar of any kind, no keyboard shortcut, no context menu, no drag and drop, no search in any format, no print, no copy helpers, no export or conversion, no zoom, no page thumbnails, no thumbnails reorder, no annotation, no localisation. (found in code, grep of all bundles and CSS)

Total UI features recorded: 32.

---

## 5. Editing features

None. The extension is read-only by design (README: "Viewing only - editing is not supported"). It does not write to disk, has no save, undo or redo, and registers no document model. (documented, found in code)

Size limit: `officeViewer.maxFileSizeMb` default 50, minimum 1, no maximum. Important detail: the check runs after the whole file is already read into memory with `workspace.fs.readFile`, so an oversized file is still read before refusal. Bytes are then posted to the webview in one message. (found in code, inferred cost)

Sheet limit: 2,000 rows per batch only. Columns are not chunked, so sheets with extreme column counts may render slowly (README caveat). (documented)

---

## 6. Security and privacy

### 6.1 Telemetry

None. No telemetry library, no endpoints, no use of the VS Code telemetry setting. (found in code; the host file is 3.5 KB and was read fully)

### 6.2 Network calls

None. grep of all bundles found no `fetch(`, `XMLHttpRequest`, `WebSocket`, `importScripts` or CDN URLs in application code. The only `http://` strings are XML namespaces (w3.org, openxmlformats, sheetjs.com in SheetJS) and SVG namespaces. The README states "nothing is fetched from a CDN or the network". (found in code, documented)

### 6.3 Webview content security policy

Set in the host HTML for every document:

`default-src 'none'; img-src ${cspSource} data: blob:; style-src ${cspSource} 'unsafe-inline'; font-src ${cspSource} data:; script-src 'nonce-<random>';`

A fresh 16 byte random nonce (hex) is generated per webview with Node `crypto.randomBytes`. Scripts load only from the extension's own `dist/webview/` folder via `asWebviewUri`. `localResourceRoots` is limited to `dist/`. `enableScripts` is true. No `connect-src` is allowed, so even a rendering bug cannot exfiltrate data over the network from the webview. This is the strictest policy of the three extensions. (found in code)

### 6.4 Other security points

| Topic | Finding | Tag |
|---|---|---|
| Workspace trust | No declaration; runs in untrusted workspaces | found in code |
| Virtual workspaces | No declaration. Reads through `workspace.fs` so it likely works in remote and virtual file systems | found in code, inferred |
| Child processes | None | found in code |
| Password-protected files | docx and pptx: the underlying libraries would fail with an error. xlsx: SheetJS error "File is password-protected" shown in the error panel. No prompt, no decryption | found in bundle |
| Macros and scripts | Never executed; only OOXML formats are claimed (.xlsm is not matched) | found in code |
| External links | Allow-listed protocols http, https, mailto (pptx). docx and xlsx hyperlinks are not made clickable by the extension code | found in code |
| Zip bomb limits | pptx path sets explicit limits (section 4.4). docx and xlsx paths show no such limits in app code | found in code |
| Bundle hygiene | No source maps in the VSIX, minified code, third-party notices file listing licences | found in code |
| Marketplace signature | The Marketplace record includes a `VsixSignature` asset | gallery API |

---

## 7. Dependencies (runtime, bundled into dist/)

| Package | Version | Licence | Use |
|---|---|---|---|
| docx-preview | 0.4.0 | Apache 2.0 | DOCX rendering (also pulls jszip) |
| xlsx (SheetJS Community Edition) | 0.20.3 from https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz | Apache 2.0 | XLSX parsing, dense mode |
| @aiden0z/pptx-renderer | 1.2.4 | Apache 2.0 | PPTX rendering; transitively bundles jszip (MIT/GPLv3 dual, used under MIT), echarts (Apache 2.0), zrender, tslib |
| jszip | 3.10.1 | MIT or GPLv3 | zip reading |

Build tooling: esbuild ^0.25, TypeScript ^5.6, @types/vscode ^1.85. Bundle sizes: extension.js 3.5 KB, docx.js 176 KB, xlsx.js 375 KB, pptx.js 1.1 MB, common.css 3.7 KB. (found in code, THIRD_PARTY_NOTICES.md)

---

## 8. Known limitations and open issues

### 8.1 README caveats (documented)

- Viewing only, editing not supported.
- Legacy binary formats (.doc, .xls, .ppt) are not supported.
- Some complex PPTX elements (for example EMF images with embedded PDF previews) fall back to simpler rendering.
- Very large spreadsheets are chunked by rows only; sheets with an extreme number of columns may render slowly.

### 8.2 Open issues

No repository found, so there are no issues to list. The package.json repository URL (https://github.com/masahiri/officeviewer) returns 404 for both the git clone and the web page. The Marketplace listing shows no Q and A items in the record I read (not checked on the website).

### 8.3 Gaps visible from the code

- No toolbar, search, zoom, print, copy or export in any viewer.
- Excel shows values only: no fills, fonts, borders, formulas, charts or images.
- Word has no zoom, print, outline or page navigation; comments and tracked changes are not rendered.
- PowerPoint has no thumbnail strip or slide jump.
- No password handling beyond showing the library error.
- No localisation.
- No settings beyond file size and context retention.
- No telemetry and no changelog (new product, one release).
- File size check happens after reading the entire file.
- Repository is missing, so the MIT claim cannot be checked against source and there is no public issue tracker or contribution path.

---

## 9. Unusual or unique

1. It is the strictest of the three on security: nonce-only script CSP, no `connect-src`, localResourceRoots limited to the extension's dist folder, no network code, no child processes, no telemetry. This is the model to match or beat.
2. Very small and focused: 11 files, 528 KB, three formats, two settings.
3. It reuses well-known open source renderers (docx-preview, SheetJS, pptx-renderer) rather than writing parsers, so it will look like those libraries rather than like Office.
4. The pptx path declares explicit zip-bomb limits and a protocol allow-list for links, which the docx and xlsx paths do not show.
5. PowerPoint rendering includes charts and SmartArt through pptx-renderer and ECharts. The other two competitors do not render charts in pptx (Omni uses a custom parser with canvas approximations).
6. Listed as a verified publisher but with no verified domain; repository link is dead and the GitHub owner name differs from the publisher name.
7. Early stage: published 2026-08-13, 251 installs, single version. Download momentum is small compared with the other two (191,147 and 513,918 Open VSX downloads).
8. It exists only on the Visual Studio Marketplace, not on Open VSX.
