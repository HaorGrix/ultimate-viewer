# Aafff623.vscode-office-viewer-plus (Office File Preview Plus) - feature inventory

Sources: marketplace vsix v1.2.0 unzipped (read only), and a shallow clone of https://github.com/Aafff623/vscode-office-viewer-plus (read only; the repo has a single commit dated 2026-09-21). I read package.json, README.md, CHANGELOG.md, CONTEXT.md, docs/adr, and the TypeScript sources under src/. Issues come from the public GitHub issues page. Tags: [D] documented, [C] found in code, [I] inferred.

## 1. Identity

| Item | Value | Source |
|---|---|---|
| Id | Aafff623.vscode-office-viewer-plus | package.json |
| Display name | Office File Preview Plus (package displayName "Office File Preview Plus"; marketplace short name in README) | package.json, README |
| Publisher | Aafff623 | package.json |
| Version | 1.2.0 | package.json |
| Description | "Enhanced Office preview for .docx, .xlsx, .pdf, .pptx with Figma-like Hand Tool pan, smooth zoom and modern UI inside VS Code" | package.json |
| Vsix size | 5,960,379 bytes download (5.96 MB; 5,992,719 bytes unzipped vsix) | file listing |
| File count | 210 files (10 per-format webview bundles, pdf.js worker, 3 WASM decoders, 169 CMap files, Liberation and Foxit fonts, icon) | unzip [C] |
| Min VS Code | ^1.128.0 (deliberately pinned so the maintainer's Cursor build loads it; CONTEXT.md) | package.json |
| Activation events | none declared (custom editors) | package.json |
| Browser / web extension | No (`main` only; Node `crypto` and `fs` used in the host) [C] |
| Workspace trust | No `capabilities` block [C] |
| Licence | MIT (LICENSE; fork-style acknowledgement of takashi-uchida/vscode-office-viewer, MIT) | package.json, README |
| Repo | https://github.com/Aafff623/vscode-office-viewer-plus | package.json |
| Last update | 2026-09-21 (marketplace); changelog 1.2.0 is dated 2026-09-16 | |
| Marketplace stats | 81 installs, 73 download counter, no ratings | marketplace API |
| Also on | Open VSX and GitHub Releases (README) | README |
| Changelog highlights (last 12 months, entire history) | 1.2.0 (2026-09-16): Word pagination, outline panel, in-document search, comments and tracked changes, Excel sort and frozen header, legacy .xls, EMF/WMF in PPTX, anchored zoom, pdf.js 6.2.108 with WASM decoders and CJK CMaps, docx-preview 0.3.7, HiDPI thumbnails, many double-click zoom fixes. 1.1.0 (2026-09-16): pan, zoom 30 to 350 percent, double-click zoom, Word TOC dot leaders, Markdown relative images, thumbnails pane, DOMPurify, SheetJS 0.20.3 (CVE fixes), link traversal fix, UTF-16 CSV. 0.5.0 (2026-08-31): TSV. 0.4.x (2026-08): Marp slides, zoom and Fit and Width. 0.3.2: baseline (docx, xlsx, csv, pdf, pptx, mermaid, html, markdown) | CHANGELOG.md |

## 2. package.json contributes

Only `customEditors` is contributed: 10 view types, all registered by one provider class. No commands, keybindings, menus, views, languages or configuration settings. (Counts: 10 custom editors, 0 commands, 0 settings.)

| viewType | displayName | Selectors | Priority |
|---|---|---|---|
| officeViewer.docx | Office Viewer (Word) | *.docx | default |
| officeViewer.xlsx | Office Viewer (Excel) | *.xlsx, *.xlsm, *.xls | default |
| officeViewer.csv | Office File Preview (CSV) | *.csv | option |
| officeViewer.tsv | Office File Preview (TSV) | *.tsv | option |
| officeViewer.pdf | Office Viewer (PDF) | *.pdf | default |
| officeViewer.pptx | Office Viewer (PowerPoint) | *.pptx | default |
| officeViewer.mermaid | Office File Preview (Mermaid) | *.mmd, *.mermaid | default |
| officeViewer.html | Office File Preview (HTML) | *.html, *.htm | option |
| officeViewer.markdown | Office File Preview (Markdown) | *.md, *.markdown | option |
| officeViewer.marp | Office File Preview (Marp Slides) | *.marp.md | default |

Registration options in code: `retainContextWhenHidden: true`, `supportsMultipleEditorsPerDocument: true` (so the same file can be open twice) [C]. Priority `option` means text formats stay in VS Code's own editor until the user picks "Reopen Editor With" [D].

## 3. File types

| Type | Mode | What is shown | Engine |
|---|---|---|---|
| .docx | View only | Paginated Word pages with headers and footers, outline, search, comments and tracked changes | docx-preview 0.3.7 |
| .xlsx .xlsm | View only | All sheets with tabs, sortable columns, frozen header row | SheetJS 0.20.3 to HTML table |
| .xls | View only | Legacy BIFF8 in same preview | SheetJS |
| .csv .tsv | View only (opt-in) | Table with Load more, Shift_JIS fallback banner | Own parser |
| .pdf | View only | All pages rendered to canvas, page thumbnails | pdf.js 6.2 |
| .pptx | View only | Slides flow in a continuous list, EMF and WMF images rasterised | pptx-preview 1.0.4, emf-converter |
| .marp.md (and .md with marp frontmatter via Reopen With) | View only | Marp slide presentation | Marp Core 4 |
| .mmd .mermaid (and mermaid fences in Markdown) | View only | Diagram | Mermaid 11 |
| .md .markdown | View only (opt-in) | Rendered HTML sanitised with DOMPurify, mermaid blocks, relative images | marked 18 |
| .html .htm | View only (opt-in) | Static sandboxed iframe; page scripts disabled | blob iframe |

Not supported: .doc, .ppt, .odt, .ods, .odp, .rtf, .dotx, .xltx, .pptm and other variants.

## 4. UI features

Every preview (interactive layer, src/webview/interactive.ts) [D][C]:
1. Hand-tool pan: hold Space and drag with the left button, or drag with the middle mouse button; panning continues when the cursor leaves the webview; drags do not swallow the next click.
2. Ctrl or Cmd plus mouse wheel zoom from 30 to 350 percent, anchored at the middle of the pane, CSS zoom on the container.
3. Frosted-glass HUD zoom badge that fades automatically (element id office-interactive-zoom-badge); messages such as "Zoom: 100%" and "Reset: 100%".
4. Ctrl or Cmd plus 0 resets to 100 percent.
5. Double-click zoom: jump to 150 percent keeping the content under the pointer in place; double-click again restores the previous zoom and position. Ignored on links, buttons, sheet tabs, thumbnail cards. Not for Marp.
6. Self-verifying zoom anchoring with a probe and corrections for VS Code's non-standard CSS-zoom coordinates (ADR-0002); build beacon logged in the console.
7. Relative links in documents: handed to the host, which opens the target inside the editor only if it stays in the document's folder (path traversal blocked). Absolute and special URLs are left to the browser behaviour.

Word [D][C]:
8. Automatic pagination: sections without explicit page breaks are split into page-sized pages; repeating headers and footers.
9. TOC rendering with real tab stops, dot leaders and right-aligned page numbers (experimental mode plus a flexbox fallback).
10. Outline panel built from real heading styles; click to jump; current section highlighted while scrolling; a slim edge fold handle toggles it ("切换大纲面板" tooltip, Chinese); starts folded.
11. In-document search, Ctrl+F opens a bar with a text field (placeholder "在文档中搜索…", Chinese), previous (up arrow, "上一个 (Shift+Enter)"), next (down arrow, "下一个 (Enter)"), close ("关闭 (Esc)"), counter such as "3/12" or "0/0"; Enter and Shift+Enter navigate; Escape closes; highlights through the CSS Custom Highlight API without touching the DOM.
12. Comments shown as highlighted ranges with hover popovers; tracked changes shown (insertions underlined, deletions struck through).
13. Page thumbnails pane: one live card per page in a collapsible left sidebar (toggle tooltip "切换页面缩略图面板"), HiDPI rendering up to 2x, lazy per-page rasterisation with html2canvas-pro, three retries, current page highlighted, click to jump, open or closed state remembered, starts folded; opening re-fits the page to the remaining width.

Excel and CSV [D][C]:
14. Sheet tabs; sheets render lazily on first activation. Empty state "No sheets available."
15. Click a header to sort (tooltip "Sort by this column"; numeric-aware, natural collation for text; click again to reverse; indicator up or down triangle; Enter and Space on a header also sort).
16. Frozen header row (sticky).
17. CSV and TSV: "Load more" button, counter "Showing N rows", empty state "No data available.", warning banner "This file is not valid UTF-8; it was decoded as Shift_JIS. Characters may be wrong if it uses another encoding."; UTF-8, UTF-16 with BOM, Shift_JIS decoding.
18. Cell styles, number formats, merged cells and column widths are not documented. SheetJS sheet_to_html is used, so values show as formatted text only [I].

PDF [D][C]:
19. All pages rendered up front to canvases at a fit scale (0.4x to 1.4x depending on pane width and pixel ratio); page thumbnails pane downsampled from rendered pages; panel toggle fold handle (Chinese tooltip). No text layer in code, so text selection and in-PDF search are not available [C: no textLayer reference].
20. WASM decoders for JBIG2 and JPX scans, CJK CMaps and standard font data loaded on demand.

PowerPoint [D][C]:
21. Slides flow continuously down the page, scaled to the available width with side margins; 4:3 and 16:9 handled; EMF and WMF vector images converted to PNG at 2x.

Marp [D][C]:
22. Toolbar buttons with tooltips: "Previous slide (left arrow / PageUp)", "Next slide (right arrow / PageDown / Space)", "Zoom out (-)", "Zoom in (+)", "Fit slide to window (0)", "Fit slide to width (W)", "Toggle all slides grid / presentation" (labels Grid and Slide), page counter "n / total" (or "N slides" in grid), zoom label Fit, Width or percent. Zoom 25 to 300 percent. Keys: arrows, PageUp, PageDown, Space, Home, End, +, -, 0, W; Ctrl/Cmd wheel zoom; auto rescale on pane resize. Built-in themes only (default, gaia, uncover). A regular .md with `marp: true` shows a notice to reopen with the Marp viewer.

Other [D][C]:
23. Markdown: sanitised by DOMPurify, mermaid blocks inside lists and `~~~` fences, relative images resolve from the file directory, relative links open the target file in the editor.
24. Mermaid: renders in the VS Code theme.
25. HTML preview: iframe sandbox "allow-popups" only, blob URL; CSP blocks page scripts.
26. Status line: "Loading preview…", "Rendering preview…", errors "Failed to load file: ..." and "Failed to generate preview: ...".
27. No toolbar for Word, Excel, PDF or PowerPoint (gesture and edge handles only), no print, no export, no copy buttons, no status bar item, no commands. [C]
28. Localisation: the README says English strings replaced Japanese ones, but several Word controls still carry Chinese text (search placeholder, search button tooltips, outline and thumbnail toggle tooltips); there is no l10n framework. [C]

## 5. Editing and save behaviour
None; strictly read-only. Whole file is read in the host, base64-encoded and sent by postMessage. No stated size limit; known limitation that PDFs over 200 pages render all pages at once. [D][C]

## 6. Security and privacy

| Topic | Finding |
|---|---|
| Telemetry | None found; the code only logs a build beacon to the webview console [C] |
| Network calls | No fetch to remote hosts in the code. CSP allows `img-src ... https:` so remote HTTPS images referenced by Markdown, Word or Marp content can load (a network request triggered by document content) [C]. The PDF worker is fetched from the extension's own webview origin and turned into a blob worker [C] |
| CSP | `default-src 'none'; img-src <cspSource> blob: data: https:; style-src <cspSource> 'unsafe-inline'; font-src <cspSource> data:; script-src 'nonce-<random> <cspSource> 'wasm-unsafe-eval'; worker-src <cspSource> blob:; connect-src <cspSource> blob: data:; frame-src blob:`; nonce is 16 random bytes base64 via node crypto [C]. No unsafe-eval |
| Workspace trust | No declaration [C] |
| Password-protected files | Not handled (SheetJS and pdf.js would raise an error shown as "Failed to generate preview") [I] |
| Macros | .xlsm is opened as data; macros are never run [I] |
| External links | Absolute links are left to normal webview behaviour; relative links go through a safe resolver restricted to the document folder (traversal fixed in 1.1.0, also uses vscode.open not the OS handler) [D][C] |
| HTML sandboxing | Markdown through DOMPurify; HTML preview in a sandboxed blob iframe with scripts blocked [D][C] |
| Assets | Per-build content hash query on script and CSS URLs to avoid stale bundles [C] |
| Past advisories | SheetJS moved to 0.20.3 to fix CVE-2023-30533 and CVE-2024-22363 [D] |
| Test coverage | CI runs typecheck and 99 node tests before packaging [D] |

## 7. Dependencies (runtime, bundled)

| Library | Version range | Use |
|---|---|---|
| docx-preview | ^0.3.7 | Word rendering |
| xlsx (SheetJS) | 0.20.3 from cdn.sheetjs.com tarball | Excel, XLS and CSV parsing |
| pdfjs-dist | ^6.2.108 | PDF |
| pptx-preview | ^1.0.4 | PowerPoint |
| emf-converter | ^2.0.2 | EMF and WMF to PNG |
| @marp-team/marp-core | ^4.1.1 | Marp slides |
| mermaid | ^11.15.0 | Diagrams |
| marked | ^18.0.5 | Markdown |
| dompurify | ^3.4.15 | HTML sanitiser |
| html2canvas-pro | ^2.4.3 | Word thumbnails rasterisation |
Licences are not stated in the manifest beyond MIT for the extension; most are MIT or Apache-2.0, mermaid and others MIT [I].

## 8. Known limitations and open issues

README "Known limitations" [D]:
- PPTX fidelity depends on slide complexity; animations and SmartArt may not render.
- Large PDFs (200+ pages) render all pages at once.
- PDF canvases are not re-rendered at higher zoom, so zooming beyond fit goes blurry.
- Legacy .xls targets BIFF8; BIFF5 non-Latin text may not decode.
- HTML preview is static, no page JavaScript.
- Marp custom CSS themes not supported.

GitHub issues (2 total):
- #1 CLOSED 2026-09-18: real-machine zoom anchoring still inaccurate (double-click drift or blur, Ctrl+wheel not centred, restore position wrong); VS Code measurement flow and probe script included.
- #2 OPEN 2026-09-19: follow-up on zoom anchoring, centred content point lands at far right (12 to 31 px in real-machine semantics) plus remaining acceptance combinations.

Other observations: UI text mixes English and Chinese (see section 4 item 28); no settings at all, so no user configuration; no commands, so nothing in the Command Palette; no Word, Excel or PowerPoint toolbars; very young project (single commit, 81 installs).

## 9. Unusual or unique

- Widest coverage in this set: Word, Excel (xls, xlsx, xlsm), CSV, TSV, PDF, PowerPoint, Marp slides, Mermaid, Markdown, HTML in one package, split into one webview bundle per format.
- Figma-like canvas gestures (hand-tool pan, anchored zoom 30 to 350 percent, double-click zoom toggle with exact restore) with a measured, self-correcting anchoring system and two ADRs documenting it.
- Word page thumbnails (live per-page cards) and an outline built from real heading styles, plus automatic pagination.
- Word comments and tracked changes visible (highlight ranges, hover popovers).
- Shows legacy .xls and EMF/WMF in slides.
- Strict CSP with nonce, DOMPurify, safe relative-link resolver, per-build asset hashing; CI-gated releases to Marketplace, Open VSX and GitHub.
- Acknowledged as an enhancement line over takashi-uchida/vscode-office-viewer.
- Heavy package (6 MB, 210 files) because of PDF CJK CMaps, fonts and WASM.
