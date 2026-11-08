# mathematic.vscode-pdf (PDF Viewer) feature inventory

Source of facts: Marketplace 0.2.7 package unzipped to work/mathematic.vscode-pdf/x/extension and the repo mathematic-inc/vscode-pdf cloned to work/mathematic.vscode-pdf/repo (same code as the package; repo has the TypeScript source). Tags: D documented, C found in code, I inferred. Paths are relative to work/mathematic.vscode-pdf/.

## 1. Identity

| Item | Value | Source |
|---|---|---|
| Marketplace id | mathematic.vscode-pdf (also on Open VSX, licence Apache-2.0) | C |
| Display name | PDF Viewer | C package.json |
| Publisher | mathematic (Mathematic Inc, a 501(c)(3) non-profit per README) | C, D |
| Version | 0.2.7 (released 2026-11-07) | C changelog.md |
| VSIX size | 4,857,662 bytes | C |
| File count | 421 (169 are cMap files, 114 locale folders, 83 images) | C |
| Min VS Code engine | ^1.145.0 (README text still says 1.95 or later) | C package.json, D readme.md |
| Activation events | onStartupFinished (activates on every startup, not lazily on opening a PDF) | C |
| Browser / web extension | No (`main` only, no `browser`) | C |
| Workspace trust | not declared (no `capabilities` block) | C |
| Licence | Apache-2.0 | C |
| Last update | Marketplace lastUpdated 2026-11-07; repo last push 2026-11-07 | C |
| Repo | https://github.com/mathematic-inc/vscode-pdf (70 stars; issues disabled, Discussions enabled; contributions must start in a Discussion, agents open the PRs) | C GitHub API, CONTRIBUTING.md |
| Marketplace stats (2026-11-08) | 2,867,875 installs, rating 4.83 from 24 ratings | C |
| Repo created | 2021-08-02 | C GitHub API |

Changelog highlights, last 12 months (changelog.md, release-please format):

| Version | Date | Change |
|---|---|---|
| 0.2.7 | 2026-11-07 | dependency update across the stack |
| 0.2.6 | 2026-09-27 | patch `qs` in VSIX tooling, keep VS Code engine compatibility, fix vulnerable transitive packages |
| 0.2.5 | 2026-09-05 | harden release workflows and repository checks |
| 0.2.4 | 2026-09-01 | one-time non-profit support prompt added (feature) |
| 0.2.3 | 2026-08-29 | avoid delayed PDF worker startup |
| 0.2.2 | 2026-08-27 | wait for PDF pages before fragment navigation |
| 0.2.1 | 2026-08-27 | require VS Code ^1.134.0 |
| 0.2.0 | 2026-08-27 | BREAKING: needs VS Code 1.95 or newer at that time; update to PDF.js 6.2.108; load viewer resources via webview URIs; match VS Code light, dark and high-contrast themes; security fix: validate webview message origins and restrict local PDF links to the current resource root (#55); tooling hk, Oxlint, Oxfmt, strict TypeScript, Dependabot, hardened CI |
| 0.1.11 | 2026-03-13 | fix viewer initialisation errors (#37) |
| 0.1.10 | 2026-03-12 | remove error overlay that caused open failures |
| 0.1.9 | 2026-03-11 | prevent overlay manager crash on load |
| 0.1.8 | 2026-03-11 | default zoom, sidebar, Ctrl+P and drag crash fixes |
| 0.1.7 | 2026-03-11 | modernise tooling and project structure |
| 0.1.6 | 2025-04-16 | open relative links to other PDFs |

Earlier history (older than 12 months): 0.1.5 remove worker src; 0.1.3 CSP fix for thumbnails; 0.1.1 PDF.js 4.10.38; 0.0.3 disable printing, opening and download keyboard shortcuts; 0.0.5 keep sidebar closed on PDF update; 0.0.6 retain page number on refresh.

## 2. package.json contributes

### 2.1 customEditors

| viewType | displayName | selector | priority |
|---|---|---|---|
| pdf.view | PDF View | filenamePattern `*.pdf` | not set (default) |

### 2.2 Commands, keybindings, menus, views, languages

None contributed (C package.json). No command palette entries.

### 2.3 Configuration (2 settings, both scope "resource")

| Key | Type | Default | Enum | Description |
|---|---|---|---|---|
| pdf.defaultZoomValue | string | auto | auto, page-actual, page-fit, page-width, 50, 75, 100, 125, 150, 200 (labels: Automatic, Actual size, Fit page, Fit width, 50% ... 200%) | Default zoom level when opening a PDF |
| pdf.sidebarViewOnLoad | number | 0 | -1 (Restore previous state), 0 (None), 1 (Thumbnails), 2 (Outline), 3 (Attachments), 4 (Layers) | Sidebar panel to show when opening a PDF |

Because settings have `resource` scope they can differ per folder or per file (the code reads `workspace.getConfiguration("pdf", document.uri)`). They are read when the editor opens, not live (I). Note the setting is applied via PDF.js options `defaultZoomValue` and `sidebarViewOnLoad` with `disablePreferences` true (assets/main.mjs), so PDF.js's own saved view history and preferences are switched off.

### 2.4 Other

Extension code also registers an info message with a "Support Mathematic" button, shown once, remembered in globalState key `supportPromptShown` (C repo/src/extension.ts).

## 3. File types opened and what the viewer shows

| File type | Mechanism | What is shown |
|---|---|---|
| `*.pdf` | custom editor pdf.view, `CustomReadonlyEditorProvider`, `supportsMultipleEditorsPerDocument: false` | Full PDF.js 6.5.438 viewer in a webview |

Relative links inside a PDF to other local files (including other PDFs and `#page=` fragments) open through `vscode.open` when they stay under the current folder (C pdf-viewer-provider.ts, patched viewer.mjs `VSCodeLinkService`).

## 4. UI features

The viewer is the modern PDF.js viewer (6.5.438) with a small patch (patches/pdf.js.patch). English labels below were taken from assets/pdf.js/web/locale/en-US/viewer.ftl joined to viewer.html (scripts/math_l10n.txt, 204 ids). "Visible" means rendered by default with the extension's options; "Gated" means the markup exists but the PDF.js option that enables it is false in this build (so hidden). Option defaults come from assets/pdf.js/web/viewer.mjs `defaultOptions` (line 5325).

### 4.1 Main toolbar and tools menu

| # | Control | Label / tooltip | Status |
|---|---|---|---|
| F1 | Sidebar toggle (views manager) | "Manage pages" button, opens the sidebar panel | Visible |
| F2 | Find in Document | "Find in Document" | Visible |
| F3 | Previous Page | | Visible |
| F4 | Next Page | | Visible |
| F5 | Page number input and "of N" | "Page" | Visible |
| F6 | Zoom Out | | Visible |
| F7 | Zoom In | | Visible |
| F8 | Zoom select | Automatic Zoom, Actual Size, Page Fit, Page Width, 50%, 75%, 100%, 125%, 150%, 200%, 300%, 400% | Visible |
| F9 | Highlight | "Highlight" with colour picker (yellow #FFFF98, green #53FFBC, blue #80EBFF, pink #FFCBE6, red #FF4F5F and others), "Thickness" slider for free highlight, "Show all" toggle | Visible |
| F10 | Text (free text) | "Text" with Color and Size (5-100) controls | Visible |
| F11 | Draw (ink) | "Draw" with Color, Thickness (1-20), Opacity | Visible |
| F12 | Add or edit images (stamp) | "Add or edit images", "Add image" | Visible |
| F13 | Add signature | "Add signature" | Gated (`enableSignatureEditor` false) |
| F14 | Comment | "Comment" | Gated (`enableComment` false) |
| F15 | Print | "Print" | Visible, but Ctrl+P is blocked and printing mostly fails in webviews (see 5) |
| F16 | Save | "Save" (download of edited PDF) | Visible, behaviour limited (see 5) |
| F17 | Tools | "Tools" opens secondary menu | Visible |
| F18 | Open File | "Open File" | In tools menu |
| F19 | Presentation Mode | "Switch to Presentation Mode" | tools menu |
| F20 | Current Page link | "Current Page (View URL from Current Page)" | tools menu |
| F21 | Go to First Page | | tools menu |
| F22 | Go to Last Page | | tools menu |
| F23 | Rotate Clockwise | | tools menu |
| F24 | Rotate Counterclockwise | | tools menu |
| F25 | Text Selection Tool | | tools menu |
| F26 | Hand Tool | | tools menu |
| F27 | Page Scrolling | | tools menu |
| F28 | Vertical Scrolling | | tools menu |
| F29 | Horizontal Scrolling | | tools menu |
| F30 | Wrapped Scrolling | | tools menu |
| F31 | No Spreads | | tools menu |
| F32 | Odd Spreads | | tools menu |
| F33 | Even Spreads | | tools menu |
| F34 | Document Properties... | | tools menu |
| F35 | Image alt text settings | opens alt-text settings dialog | Gated (`enableAltText` false) |
| F36 | Digital signature properties | button for signed PDFs | Gated (`enableSignatureVerification` false) |

### 4.2 Sidebar (views manager)

| # | Item | Detail | Status |
|---|---|---|---|
| F37 | Views selector | menu to choose Pages, Document outline, Attachments, Layers | Visible |
| F38 | Pages (thumbnails) | thumbnails, click to jump | Visible |
| F39 | Document outline | collapsible tree | Visible |
| F40 | Attachments | embedded file list | Visible |
| F41 | Layers | optional content toggles | Visible |
| F42 | Find Current Outline Item | button | Visible |
| F43 | Sidebar resizer | "Sidebar resizer" | Visible |
| F44 | Add file | merge another PDF or image into the document | Gated (`enableSplitMerge` false) |
| F45 | Select pages / Manage | page selection mode | Gated |
| F46 | Copy / Cut / Delete selected pages | | Gated |
| F47 | Export selected... | | Gated |
| F48 | Undo (page manager status bar) | | Gated |

### 4.3 Find bar

| # | Item |
|---|---|
| F49 | Find input ("Find in document...") |
| F50 | Previous and Next occurrence buttons |
| F51 | Highlight All |
| F52 | Match Case |
| F53 | Match Diacritics |
| F54 | Whole Words |
| F55 | Result count and "Phrase not found" message |

### 4.4 Dialogs and overlays

| # | Item | Detail |
|---|---|---|
| F56 | Password dialog | "Enter the password to open this PDF file." OK and Cancel |
| F57 | Document Properties | File name, File size, Title, Author, Subject, Keywords, Creation Date, Modification Date, Creator, PDF Producer, PDF Version, Page Count, Page Size, Fast Web View, Close |
| F58 | Print progress | "Preparing document for printing..." with percent and Cancel |
| F59 | Editor undo bar | "Undo" and "Close" toast after deleting an annotation |
| F60 | Alt text dialog | description or "Mark as decorative" (gated) |
| F61 | New alt text dialog with AI alt text creation | "Create alt text automatically", model download progress (gated) |
| F62 | Alt text settings dialog | automatic alt text, show alt text editor right away (gated) |
| F63 | Add signature dialog | Type, Draw (thickness), Image upload, description, Save signature (limit 5 saved), Clear (gated) |
| F64 | Edit signature description dialog | (gated) |
| F65 | Comment manager dialog | "Add comment", Save (gated) |
| F66 | Comments sidebar | (gated) |

### 4.5 Viewer behaviours

| # | Behaviour | Detail | Source |
|---|---|---|---|
| F67 | Theme matching | body class vscode-light, vscode-dark, high-contrast variants set `color-scheme`; PDF.js viewer CSS follows `viewerCssTheme` 0 (automatic) | C assets/main.css, defaultOptions |
| F68 | Forced page colours | `forcePageColors` false, so pages render in original colours | C |
| F69 | Zoom modes | auto, page-actual, page-fit, page-width, 50 to 400 | C |
| F70 | Pinch zoom, Ctrl or Cmd + wheel zoom | `supportsPinchToZoom`, `supportsMouseWheelZoomCtrlKey/MetaKey` true | C |
| F71 | Text layer, selection, copy | textLayerMode 1 | C |
| F72 | Interactive forms (AcroForm) and XFA forms | `enableXfa` true; forms rendered via annotationMode 2 (ENABLE_FORMS) | C |
| F73 | PDF JavaScript | `enableScripting` true, runs in QuickJS WebAssembly sandbox (build/pdf.sandbox.mjs, web/wasm/quickjs-eval.wasm) | C |
| F74 | Annotation editing: highlight, free text, ink, stamp (image) | `annotationEditorMode` 0 (enabled, not auto-started) | C |
| F75 | Auto-linking of URLs in text | `enableAutoLinking` true | C |
| F76 | Page labels | `disablePageLabels` false | C |
| F77 | Hardware acceleration and WebGPU rendering | `enableHWA`, `enableWebGPU` true | C |
| F78 | Optimised partial rendering and detail canvas | `enableDetailCanvas` true | C |
| F79 | JBIG2 and JPEG2000 decoding | via wasm decoders (jbig2.wasm, openjpeg.wasm, with JS fallbacks) | C assets/pdf.js/web/wasm |
| F80 | ICC colour profiles | iccUrl set to bundled folder | C |
| F81 | System fonts | `useSystemFonts` undefined (default) | C |
| F82 | Max canvas size | `maxCanvasPixels` 2^25 (33.5 M pixels), `maxCanvasDim` 32767 | C |
| F83 | Print resolution | `printResolution` 150 dpi; `enablePrintAutoRotate` true | C |
| F84 | Live reload on change | FileSystemWatcher (onDidChange and onDidCreate) posts `reload`; main.mjs reopens the PDF and restores the page number (clamped to the new page count) | C |
| F85 | Deep link by fragment | `file.pdf#page=3` style fragments handled with `pdfLinkService.setHash` after pages load | C assets/main.mjs |
| F86 | Relative link to other files | opens in VS Code via message `{open: url}` limited to the PDF folder | C |
| F87 | Localisation | 114 PDF.js locales bundled | C |
| F88 | Presentation mode | | C |
| F89 | History | `disableHistory` false, PDF.js view history not persisted because preferences are off | C |
| F90 | Ctrl/Cmd+P suppressed | capture-phase listener in main.mjs stops pdf.js from opening the print dialog | C |

### 4.6 Keyboard shortcuts

Same PDF.js handler as other PDF.js-based viewers (viewer.mjs `webViewerKeyDown`, line 26005; C). Ctrl+P and Cmd+P are intercepted by the extension and do nothing. Ctrl+Alt+P matches the same intercept because the test is only `ctrlKey && key === "p"` (I).

| # | Keys | Action |
|---|---|---|
| K1 | Ctrl/Cmd+F | Find |
| K2 | Ctrl/Cmd+G, F3, Enter in find box; Shift reverses | Find next/previous |
| K3 | Ctrl/Cmd + "+" and "-" and 0 | Zoom in, zoom out, reset |
| K4 | Ctrl/Cmd+Up, Ctrl/Cmd+Down | First page, last page |
| K5 | Ctrl/Cmd+S, Ctrl/Cmd+O | Download, open file |
| K6 | Ctrl+Alt+G | Focus page number |
| K7 | Ctrl+Alt+P | Presentation mode (suppressed by the extension, I) |
| K8 | Arrow keys, PageUp/PageDown, Space, Enter, J, K, N, P, Backspace | Page navigation |
| K9 | Home, End | First, last page |
| K10 | S, H | Select tool, hand tool |
| K11 | R, Shift+R | Rotate |
| K12 | F4 | Toggle sidebar |
| K13 | Esc | Close find bar, menus, presentation mode |
| K14 | Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z or Ctrl+Y | Undo, redo annotation edits (PDF.js editor manager; I) |
| K15 | Delete or Backspace on selected annotation | Delete annotation (I) |

## 5. Editing features, save behaviour, size limits

| Topic | Finding | Source |
|---|---|---|
| Editing | The editor toolbar (highlight, text, draw, image) is available because PDF.js defaults are kept. README says the extension "seeks to provide only viewing capabilities" | C, D |
| Saving edits | The provider is `CustomReadonlyEditorProvider`; there is no save handler. Save and Download go through the patched `_triggerDownload`, which only allows http, https and blob URLs. In a VS Code webview this is unlikely to write back to the file (I). Edits are lost when the tab closes | C, I |
| Print | Ctrl+P blocked; print button likely fails (webview has no print support) | C, I |
| Size limits | No explicit limit. Canvas limited to 33.5 M pixels; webview memory is the practical limit | C |
| Reload | Page number kept across reloads; zoom is reset to the default setting (I) | C |

## 6. Security and privacy

| Topic | Finding | Source |
|---|---|---|
| Telemetry | None. No telemetry package; grep of dist/extension.js finds no telemetry | C |
| Network calls | None coded. Only external URL in the extension bundle is `https://github.com/sponsors/mathematic-inc`, opened only if the user clicks "Support Mathematic". `connect-src` is `${cspSource} blob: data:` so the webview cannot call remote servers. PDF.js can still follow user-clicked http links through VS Code | C |
| Alt-text AI model | PDF.js could download an AI model for automatic alt text (`enableAltTextModelDownload` true) but `enableAltText` is false and CSP blocks remote fetch, so it cannot run | C |
| CSP | `default-src 'none'; connect-src ${cspSource} blob: data:; script-src ${cspSource} 'wasm-unsafe-eval'; worker-src ${cspSource} blob:; style-src ${cspSource} 'unsafe-inline'; img-src ${cspSource} blob: data:; font-src ${cspSource} data:; media-src blob:; base-uri 'none'; form-action 'none';` The strictest of the five extensions: no inline scripts, no `unsafe-eval`, only WASM compile allowed | C repo/src/pdf-viewer-provider.ts |
| Workspace trust | not declared, so VS Code treats it as not supporting untrusted workspaces: the editor is disabled in Restricted Mode (I) | I |
| Message validation | Webview messages must be an object with `open` string; origin and path prefix must match the PDF's folder; otherwise ignored (security fix #55) | C |
| localResourceRoots | the PDF's folder and the extension folder | C |
| pdf.js version | 6.5.438 (assets/pdf.js/build/pdf.mjs header and repo/pdfjs_version.txt) | C |
| CVE-2024-4367 | Not affected (fixed in pdf.js 4.2.67 and later) | I |
| isEvalSupported | not present in this PDF.js generation as an option; CSP forbids eval anyway | C |
| PDF JavaScript | enabled, runs in QuickJS compiled to WebAssembly; `wasm-unsafe-eval` is the only relaxation | C |
| Download patch | `_triggerDownload` rejects non-http/https/blob URLs | C patches/pdf.js.patch |
| Supply chain | release-please, Dependabot, CodeQL, pinned tools via mise, hardened CI (changelog 0.2.5, 0.2.6) | D |

## 7. Dependencies

| Library | Version | Licence | Use |
|---|---|---|---|
| PDF.js | 6.5.438 (commit 79ae38c8) | Apache-2.0 | rendering and viewer |
| core-js | 3.51.0 (bundled inside viewer.mjs) | MIT | polyfills |
| QuickJS (wasm) | bundled | MIT | PDF JavaScript sandbox |
| OpenJPEG (wasm) | bundled | BSD-2-Clause | JPEG 2000 |
| jbig2 (wasm, from PDFium) | bundled | BSD-style (PDFium Authors licence in LICENSE_JBIG2) | JBIG2 images |
| qcms (wasm) | bundled | MIT (Mozilla and Marti Maria) | colour management |
| CGATS001Compat-v2-micro.icc | bundled | CC0 1.0 (web/iccs/LICENSE) | CMYK profile |
| Adobe cMap resources | bundled | Apache-2.0 | CJK |
| Build only | tsup 9, TypeScript 7, @vscode/vsce 4, oxlint, oxfmt, @types/vscode 1.145 | MIT | tooling |

The extension code itself is about 530 lines of TypeScript plus one 100-line module (assets/main.mjs). Licence texts are in `LICENSE_*` files under assets/pdf.js/web/wasm.

## 8. Known limitations and open issues

GitHub issues are disabled; only Discussions are used. GitHub API shows 9 open items and 0 open issues (all recent PRs are closed bot PRs). I could not list open Discussions without GraphQL access.

Known limitations from the code and README (inferred where noted):

1. Read-only provider: no Save back to file (I).
2. Printing blocked or non-functional (C main.mjs, I).
3. Activates on every VS Code startup (`onStartupFinished`), adding start-up cost even if no PDF is opened (C).
4. Engine ^1.145.0 is very recent, so older VS Code builds and forks (many VSCodium-based editors) cannot install it (C).
5. No workspace trust declaration, so disabled in untrusted workspaces (I).
6. No settings for cursor tool, scroll mode, spread mode (only zoom and sidebar) (C).
7. Reload keeps only page number, not zoom or scroll offset (I).
8. Contributions only through Discussions and agent-written PRs (D).

## 9. Anything unusual or unique

1. Newest engine of the group: PDF.js 6.5.438 with WebGPU, annotation editors (highlight, text, ink, image), XFA forms and a QuickJS-WASM script sandbox.
2. Strictest CSP of the five extensions, with `base-uri 'none'` and `form-action 'none'`.
3. Per-resource settings (`scope: resource`).
4. Patch-based approach: the PDF.js tree is vendored and re-patched with one small patch (84 lines) when upgrading (tools/prepare_pdfjs.sh).
5. Deep links with `#page=N` fragments and safe local-file link handling inside PDFs.
6. One-time donation prompt on first activation, with no telemetry.
7. Theme integration through VS Code body classes only; pdf.js `viewerCssTheme` is automatic, so the page background follows light or dark but page content stays unchanged.
8. Repo is maintained by AI agents under a discussion-first policy (CONTRIBUTING.md).
