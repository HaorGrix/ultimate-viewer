# albert-yu.ooxml-viewer-vscode (OOXML document Viewer) - feature inventory

Sources: marketplace vsix v0.1.0 unzipped (read only), package.json, readme.md, dist/extension.js (5.7 KB, readable), dist/webview.js (2 MB bundle, strings grepped), and the upstream library README (https://github.com/yukiyokotani/office-open-xml-viewer, fetched as text) because this extension is "basically office-open-xml-viewer packaged into a VS Code extension". Tags: [D] documented, [C] found in code, [I] inferred, [U] upstream library documentation (capability of the bundled library; applies to this extension only where the wrapper enables it, noted per item).

## 1. Identity

| Item | Value | Source |
|---|---|---|
| Id | albert-yu.ooxml-viewer-vscode | package.json |
| Display name | OOXML document Viewer | package.json |
| Publisher | albert-yu | package.json |
| Version | 0.1.0 | package.json |
| Description | "High-fidelity local viewer for OOXML documents: Word (.docx, .docm), Excel (.xlsx, .xlsm), and PowerPoint (.pptx, .pptm, .ppsx)" | package.json |
| Vsix size | 3,859,955 bytes (3.9 MB, mostly 3 WASM parsers of 1.6 to 1.8 MB each plus webview.js 2.1 MB) | file listing |
| File count | 13 files in the extension folder (vsix has these plus manifest files) | unzip [C] |
| Min VS Code | ^1.90.0 | package.json |
| Activation events | empty array (activates via custom editor contributions) | package.json |
| Entry | ./dist/extension.js | package.json |
| Browser / web extension | Not supported (no `browser` field; uses Node `path` and Buffer) [C] |
| Workspace trust | `untrustedWorkspaces.supported: true` (works fully in untrusted workspaces) [D] |
| Licence | MIT | package.json, readme |
| Repo | https://github.com/albert-yu/ooxml-viewer-vscode | package.json |
| Last update | 2026-09-14 (marketplace lastUpdated) | marketplace API |
| Marketplace stats | 21 installs, no ratings | marketplace API |
| Changelog | None shipped (no CHANGELOG file). Only one version, 0.1.0 | file listing |
| Repo status | GitHub shows 0 issues; README is only developer instructions | issues page |

## 2. package.json contributes

Only `customEditors`. No commands, keybindings, menus, views, languages or configuration. Settings: none. (Count: 3 custom editors, 0 commands, 0 settings.)

| viewType | displayName | Selectors (filenamePattern) | Priority |
|---|---|---|---|
| ooxml.docxViewer | OOXML Document Viewer | *.docx, *.docm, *.dotx, *.dotm | default |
| ooxml.xlsxViewer | OOXML Spreadsheet Viewer | *.xlsx, *.xlsm, *.xltx, *.xltm | default |
| ooxml.pptxViewer | OOXML Presentation Viewer | *.pptx, *.pptm, *.ppsx, *.ppsm, *.potx, *.potm | default |

Priority `default` means it takes over these file types by default (user can pick another editor with "Open With"). The package.json description names fewer types than the selectors do (it omits templates and .ppsm/.potx/.potm).

Webview options set in code [C]: `retainContextWhenHidden: true`, `enableFindWidget: true`, `supportsMultipleEditorsPerDocument: false`. Scripts allowed; local resource roots are the extension `dist` folder and the opened file's folder.

## 3. File types

| Type | View or edit | What is shown |
|---|---|---|
| .docx .docm .dotx .dotm | View only | Canvas-rendered pages, page layout like Word |
| .xlsx .xlsm .xltx .xltm | View only | Canvas-rendered grid with sheet tabs |
| .pptx .pptm .ppsx .ppsm .potx .potm | View only | Canvas-rendered slides |

Total 16 extensions. View-only is by design ("read-only viewer" scope of the library) [U]. Legacy .doc .xls .ppt are not opened (the library has an experimental legacy add-on, not bundled here) [I].

## 4. UI features

What the wrapper enables [C] (options passed in webview.js):

- DOCX viewer: text selection (enableTextSelection), element selection, hyperlink clicking, zoom (enableZoom), refit on resize (refitOnResize). Error callback shows the message in the page.
- PPTX viewer: the same plus media playback (enableMediaPlayback) for video and audio.
- XLSX viewer: zoom slider (showZoomSlider), scrollbars (showScrollbars), resizable columns and rows (resizable), element selection.

Visible UI details:
1. Loading screen: spinner with text "Loading document...", "Loading spreadsheet..." or "Loading presentation...". [C]
2. Error screen: red error text centred, from the library error message; also a VS Code error notification "Failed to read file: <path>" when the file cannot be read. [C]
3. VS Code theme variables are used for background, text colour and font. [C]
4. Native VS Code find widget enabled (enableFindWidget), which searches the text overlay in the page. [C][I]
5. Excel-style zoom slider next to the sheet tabs, 10 to 400 percent, 100 centred; Ctrl/Cmd plus mouse wheel and trackpad pinch zoom. [U]
6. Sheet tab bar with tab colours; cell selection (single, range, row, column, all, multi-area), shift-click extend, Ctrl/Cmd-drag add area, Ctrl+C copy as TSV, header highlight, drag-resize of column and row borders (view only, never modifies the file). [U]
7. Hyperlinks: clickable, internal bookmark and sheet/slide jump navigation. [U] (The wrapper enables hyperlinks for docx and pptx; whether external links open in a browser depends on the library default; the wrapper passes no `onHyperlinkClick`.) [I]
8. Comments: the library can draw comment balloons or cards (Word margin balloons, PowerPoint slide cards, Excel notes with red triangle), but only when opted in with `comments: true`. The wrapper does not pass it for Word or PowerPoint, so these are likely not displayed. Excel cell notes with a red triangle are listed as supported by default. [U][I]
9. Track changes: default render is the final state (deleted text hidden). Markup view is opt-in (`showTrackedChanges`) and not enabled here. [U][C]
10. Speaker notes: the library can return them via `getNotes()`, but the wrapper shows none. [U][I]
11. Rendering fidelity features of the library (all [U]):
    - Word: page size and margins, headers and footers (default, first, even), section breaks, page borders, line numbering, multi-column layout, lists, TOC field with dot leaders, tables with styles and merges, footnotes and endnotes, page-number formats, ruby and furigana, right-to-left text, Japanese kinsoku and vertical writing, text boxes and shapes (186 preset geometries), charts, images including SVG, WMF, EMF and TIFF (TIFF is opt-in), OLE previews, VML.
    - Excel: formula results from cache only (never recalculated), dates and number formats, rich text, fills, borders, merged cells, frozen panes, hidden rows and columns, outline grouping with +/- buttons, images, shapes, charts (bar, line, area, pie, doughnut, radar, scatter, bubble), sparklines, conditional formatting (cellIs, colour scale, data bar, icon set, top10, above average; formula rules partial), slicers (static), pivot tables (saved output only), data validation dropdown panel, notes and threaded comments.
    - PowerPoint: slide layouts and masters, backgrounds, shapes, groups, connectors, tables with 74 built-in styles, charts, SmartArt (saved drawing or text fallback), OLE previews, video and audio, ink, 186 preset shapes, fills, strokes, effects (shadow, glow, soft edge, reflection, bevel), 3D approximations, WordArt warps, text effects, bullets, vertical text, RTL.
    - Not supported or not planned: animations and transitions, Word mail merge, legacy art borders. Math (MathJax) and ChartEx (waterfall, histogram, funnel and others) are opt-in modules; the bundle contains MathML strings but the wrapper does not enable anything beyond the options above, so treat these as probably off. [U][I]
12. Charts that the engine cannot draw show the text "Unsupported chart" in grey inside the chart area. [C]
13. No toolbar, no outline or navigation pane, no page thumbnails, no print, no export, no status bar, no context menu entries, no keyboard shortcuts of its own. [C]
14. Localisation: English only strings in the wrapper ("Loading ..." messages); no l10n files. [C]
15. File watching: a file system watcher reloads the view when the file changes on disk. [C]

## 5. Editing and save

None. Strictly read-only. Whole file is read in the extension host and sent to the webview as base64 in one message; there is no stated size limit in the wrapper. The library enforces resource limits by default: one archive entry up to 128 MiB inflated, 256 MiB total inflated, 4,096 archive entries. [U][C: constants 134217728 and 268435456 and 4096 in webview.js]

## 6. Security and privacy

| Topic | Finding |
|---|---|
| Telemetry | None in wrapper [C]. The library has an optional resource-metrics callback that is content-free and not wired here [U][I] |
| Network calls | The library contains a font loader with 36 Google Fonts CSS URLs (https://fonts.googleapis.com/css2?family=Carlito, Caladea, Noto Naskh Arabic, Noto Sans Arabic, Libre Franklin and others) used as metric-compatible substitutes for Calibri, Cambria and similar fonts [C]. The webview Content Security Policy only allows style-src 'unsafe-inline' plus the webview origin and font-src data:, and connect-src limited to the webview origin, data and blob. So these Google Fonts requests are most likely blocked at runtime, meaning missing fonts fall back to local fonts [I]. A generic `fetch(docUrl)` exists in the init handler for a `docUrl` message, but the extension never sends one [C] |
| CSP | `default-src 'none'`; img-src webview origin, data, blob; media-src webview origin, blob; font-src webview origin, data; script-src nonce plus 'unsafe-eval' plus 'wasm-unsafe-eval' plus webview origin; worker-src data and blob; style-src 'unsafe-inline' plus webview origin; connect-src webview origin, data, blob. Nonce is 32 random alphanumeric characters (Math.random based, not crypto) [C] |
| Workspace trust | Supported in untrusted workspaces [D] |
| Password-protected files | The library decrypts Agile Encryption files client side via WebCrypto when given a `password` [U]; the wrapper never asks for or passes a password, so encrypted files show an error (error codes `encrypted`, `invalid-password`, `unsupported-encryption` exist in the bundle) [C][I] |
| Macros | Macro-enabled types open as ordinary documents; VBA is not run; canvas only rendering, no script or link content injected into the DOM [U] |
| External links | Hyperlink overlay enabled; see section 4 item 7 |
| Sandbox | Webview with scripts; WASM parsers run in webview (data URL, `wasmUrl` passed as base64 data URL) and render workers are blob/data workers [C] |
| Decryption caveat | Library does not verify the HMAC integrity tag of encrypted files [U] |

## 7. Dependencies

| Library | Version | Use |
|---|---|---|
| @silurus/ooxml | ^0.87.0 (bundled into dist/webview.js and 3 render-worker bundles) | Rust parsers compiled to WebAssembly (docx_parser_bg.wasm 1.8 MB, pptx_parser_bg.wasm 1.7 MB, xlsx_parser_bg.wasm 1.6 MB) plus Canvas 2D renderers. MIT for own code; bundles permissive third-party parts (MathJax is Apache-2.0) [U] |
| vscode (host) | ^1.90 | API |

No runtime npm dependencies besides @silurus/ooxml. Build scripts use `node build.mjs`.

## 8. Known limitations and open issues

- GitHub issues: none open or closed on the extension repo (0 issues).
- Upstream notes: whole upstream codebase is written by AI coding agents (stated in its README); animations and transitions not planned; pivot tables and conditional formatting formulas partial; 3D shapes approximated.
- Wrapper limits: no password prompt, no comments or track changes view enabled, no print or export, no search UI of its own, version 0.1.0 with only 21 installs, entire file base64-encoded through postMessage (memory heavy for big files) [I].
- Upstream also publishes its own extension (silurus.office-open-xml-viewer), so this one is a thin third-party repackaging. [U]

## 9. Unusual or unique

- Highest rendering fidelity approach in this set: Rust to WebAssembly parsers drawing to Canvas, not HTML conversion. Pixel-accurate page, grid and slide layout.
- Covers all three Office families plus template and macro-enabled variants in one package, with read-only guarantee.
- Zero configuration, zero commands, zero telemetry.
- AI-authored dependency (self-described) and brand-new wrapper.
- WASM size makes the vsix about 3.9 MB.
