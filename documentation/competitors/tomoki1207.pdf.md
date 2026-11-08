# tomoki1207.pdf (vscode-pdf) feature inventory

Source of facts: the Marketplace 1.2.2 package unzipped to work/tomoki1207.pdf/x/extension and the GitHub repo tomoki1207/vscode-pdfviewer cloned to work/tomoki1207.pdf/repo. Each fact is tagged D (documented in README or CHANGELOG), C (found in code) or I (inferred). Paths are relative to work/tomoki1207.pdf/.

One important finding up front: the published 1.2.2 package ships pdf.js 2.10.377 (x/extension/lib/build/pdf.js, line 25959 `pdfjsVersion = '2.10.377'`), but the CHANGELOG says 1.2.1 moved to pdf.js 3.1.81 and the repo main branch really contains 3.1.81 (repo/lib/build/pdf.js line 6289). The two differ in toolbar and features. Both are described below, with the shipped one marked "SHIPPED" and the repo one marked "REPO".

## 1. Identity

| Item | Value | Source |
|---|---|---|
| Marketplace id | tomoki1207.pdf | C package.json |
| Display name | vscode-pdf (package displayName); custom editor shows as "Pdf Preview" | C package.json |
| Publisher | tomoki1207 | C |
| Version | 1.2.2 | C |
| VSIX size | 3,217,467 bytes | C (downloaded file) |
| File count | 378 | C |
| Min VS Code engine | ^1.46.0 | C package.json |
| Activation events | onCustomEditor:pdf.preview | C |
| Extension kind | ui (runs on the local machine, not the remote) | C `extensionKind` |
| Browser / web extension | No (no `browser` entry; issue #159 asks for web support) | C, I |
| Workspace trust | untrustedWorkspaces supported = true | C package.json capabilities |
| Virtual workspaces | not declared | C |
| Licence | none in package.json; repo LICENSE is MIT (c) tomoki1207 plus a pdf.js notice; GitHub API reports NOASSERTION | C repo/LICENSE |
| Last update | Marketplace lastUpdated 2025-01-11 for 1.2.2 (metadata only); Open VSX publish date 2022-12-23; last repo push 2024-03-23 | C Marketplace query, GitHub API |
| Repo | https://github.com/tomoki1207/vscode-pdfviewer (438 stars, 106 open issues and PRs) | C |
| Marketplace stats (2026-11-08) | 14,414,168 installs, rating 4.47 from 128 ratings | C Marketplace query |
| Changelog last 12 months | None. Last entry is 1.2.2 (2022/12/23). The project looks unmaintained (issue #218 asks about maintenance status) | C CHANGELOG.md, I |

Changelog highlights (all older than 12 months): 1.2.2 fix Unicode rendering; 1.2.1 pdf.js 3.1.81-legacy, restore scroll position on reload (#136), run under remote development (#100); 1.2.0 works in untrusted workspaces (#102), pdf.js 2.10.377, Unicode cMap fix (#116), keep page and zoom on reload (#121); 1.1.0 default viewer settings; 1.0.0 move to the Custom Editor API, pdf.js 2.4.456 (D, CHANGELOG.md).

## 2. package.json contributes

### 2.1 customEditors

| viewType | displayName | selector | priority |
|---|---|---|---|
| pdf.preview | Pdf Preview | filenamePattern `*.pdf` | not set (defaults to "default", so it becomes the default editor for PDFs) |

### 2.2 commands, keybindings, menus, views, languages

None contributed. The extension has no command palette entries, no menus, no keybindings, no views and no languages (C package.json). The only user-facing VS Code integration is the custom editor itself, plus the standard "Reopen Editor With..." picker.

### 2.3 configuration (5 settings)

| Key | Type | Default | Allowed values | Description |
|---|---|---|---|---|
| pdf-preview.default.cursor | string | select | select, hand | The default cursor tool for preview (description text spells it "cursol") |
| pdf-preview.default.scale | string | auto | pattern `^(\d+(?:\.\d+)?|auto|page-actual|page-fit|page-width)$` | Default zoom. Numbers are 1-based scale (1.0 = 100%) |
| pdf-preview.default.sidebar | boolean | false | true, false | Show the sidebar on load |
| pdf-preview.default.scrollMode | string | vertical | vertical, horizontal, wrapped | Default scroll mode |
| pdf-preview.default.spreadMode | string | none | none, odd, even | Default spread mode |

Settings are read once when the webview HTML is built (repo/src/pdfPreview.ts getWebviewContents) and applied after `documentloaded` by repo/lib/main.js. There is no live update when a setting changes (I). Page scroll mode ("page") is not offered in the enum although the toolbar has it in the REPO build.

### 2.4 configurationDefaults, capabilities

`capabilities.untrustedWorkspaces.supported = true` (C). Nothing else.

## 3. File types opened and what the viewer shows

| File type | Mechanism | What is shown |
|---|---|---|
| `*.pdf` | custom editor pdf.preview, read-only (`CustomReadonlyEditorProvider`) | Full pdf.js viewer in a webview, opened as an editor tab |

Only PDFs. Matching is by filename pattern, so a PDF without the .pdf extension is not handled (I). A deleted file closes the tab (C pdfPreview.ts watcher.onDidDelete calls `webviewEditor.dispose()`); issue #135 asks to keep it open.

## 4. UI features

The UI is the stock Mozilla pdf.js viewer wrapped in a template (repo/src/pdfPreview.ts, shipped out/src/pdfPreview.js). Items below are numbered for counting. "S" means present in the SHIPPED 2.10.377 build, "R" means present in the REPO 3.1.81 template.

### 4.1 Toolbar and buttons

| # | Control | Tooltip / label | Where | Build |
|---|---|---|---|---|
| F1 | Toggle Sidebar | "Toggle Sidebar" | main toolbar left | S R |
| F2 | Find in Document | "Find in Document" | main toolbar left | S R |
| F3 | Previous Page | "Previous Page" | main toolbar left | S R |
| F4 | Next Page | "Next Page" | main toolbar left | S R |
| F5 | Page number box | "Page" (number input) plus "of N" label | main toolbar left | S R |
| F6 | Zoom Out | "Zoom Out" | main toolbar middle | S R |
| F7 | Zoom In | "Zoom In" | main toolbar middle | S R |
| F8 | Zoom select | "Zoom": Automatic Zoom, Actual Size, Page Fit, Page Width, 50%, 75%, 100%, 125%, 150%, 200%, 300%, 400% (plus hidden custom entry) | main toolbar middle | S R |
| F9 | Open File | "Open File" | main toolbar right | S visible; R hidden (inside display:none block) |
| F10 | Print | "Print" | main toolbar right | S visible; R hidden |
| F11 | Download / Save | "Download" (S), "Save" (R) | main toolbar right | S visible; R hidden |
| F12 | Current view link | "Current view (copy or open in new window)" | main toolbar right (S), tools menu (R) | S R |
| F13 | Text (free text annotation) | "Text", disabled until editor support active | main toolbar right | R only |
| F14 | Draw (ink annotation) | "Draw" | main toolbar right | R only |
| F15 | Tools (secondary toolbar toggle) | "Tools" | main toolbar right | S R |
| F16 | Presentation Mode | "Switch to Presentation Mode" | tools menu | S R |
| F17 | Go to First Page | tools menu | S R |
| F18 | Go to Last Page | tools menu | S R |
| F19 | Rotate Clockwise | tools menu | S R |
| F20 | Rotate Counterclockwise | tools menu | S R |
| F21 | Enable Text Selection Tool | tools menu | S R |
| F22 | Enable Hand Tool | tools menu | S R |
| F23 | Use Page Scrolling | tools menu | R only |
| F24 | Use Vertical Scrolling | tools menu | S R |
| F25 | Use Horizontal Scrolling | tools menu | S R |
| F26 | Use Wrapped Scrolling | tools menu | S R |
| F27 | Do not join page spreads (No Spreads) | tools menu | S R |
| F28 | Join page spreads starting with odd-numbered pages | tools menu | S R |
| F29 | Join page spreads starting with even-numbered pages | tools menu | S R |
| F30 | Document Properties... | tools menu | S R |

The secondary toolbar also repeats Open, Print, Save in R but hidden. In S the open/print/download buttons are visible, but see 5 on what they do.

### 4.2 Sidebar

| # | Item | Detail | Build |
|---|---|---|---|
| F31 | Thumbnails view | "Show Thumbnails" | S R |
| F32 | Document Outline view | "Show Document Outline (double-click to expand/collapse all items)" | S R |
| F33 | Attachments view | "Show Attachments" | S R |
| F34 | Layers view | "Show Layers (double-click to reset all layers to the default state)" | R (3.x) and S (2.10 has layers) |
| F35 | Find Current Outline Item | button, enabled when an outline exists | S R |
| F36 | Sidebar resizer | drag handle | S R |

### 4.3 Find bar

| # | Item | Detail |
|---|---|---|
| F37 | Find input | placeholder "Find in document..." |
| F38 | Previous / Next occurrence buttons | "Find the previous occurrence of the phrase", "Find the next occurrence of the phrase" |
| F39 | Highlight All checkbox | |
| F40 | Match Case checkbox | |
| F41 | Match Diacritics checkbox | R only (3.1.81) |
| F42 | Whole Words checkbox | |
| F43 | Results count and message ("Phrase not found", "n of m matches") | live status line |

### 4.4 Dialogs

| # | Item | Detail |
|---|---|---|
| F44 | Password dialog | "Enter the password to open this PDF file." with OK and Cancel (pdf.js PasswordPrompt, handles wrong password retry) |
| F45 | Document Properties dialog | File name, File size, Title, Author, Subject, Keywords, Creation Date, Modification Date, Creator, PDF Producer, PDF Version, Page Count, Page Size, Fast Web View, Close |
| F46 | Print progress dialog | "Preparing document for printing..." with percentage and Cancel |
| F47 | Error banner | pdf.js error wrapper with More Information / Less Information / Close (S) |
| F48 | Free text annotation parameter popup | Color picker, Size slider 5-100 | R only |
| F49 | Ink annotation parameter popup | Color, Thickness 1-20, Opacity 1-100 | R only |

### 4.5 Viewer behaviours

| # | Behaviour | Detail | Source |
|---|---|---|---|
| F50 | Zoom modes | auto, actual, page-fit, page-width, fixed percentages, custom via Ctrl +/- | C |
| F51 | Page navigation | by buttons, page box, keyboard, links, outline | C |
| F52 | Thumbnails | rendered on demand, click to jump | C |
| F53 | Outline | tree with expand/collapse | C |
| F54 | Text layer and selection | textLayerMode 1 (enabled), text selectable and copyable | C viewer.js option |
| F55 | Find in document | pdf.js internal find controller (not VS Code's find widget; `enableFindWidget:false`) | C extension.ts |
| F56 | Rotation | 90 degree steps, per session | C |
| F57 | Scroll modes | vertical, horizontal, wrapped (and page in R) | C |
| F58 | Spread modes | none, odd, even | C |
| F59 | Presentation mode | full-screen one page at a time | C |
| F60 | Hand tool / text selection tool | | C |
| F61 | Interactive forms | `renderInteractiveForms` true in 2.10.377 (S), form fields are editable on screen | C viewer.js line 124 |
| F62 | PDF JavaScript (Acrobat scripting) | `enableScripting` true in 2.10.377; pdf.sandbox.js bundled | C viewer.js line 83 |
| F63 | Annotations display (links, widgets, highlights) | rendered | C |
| F64 | Attachments listing and download | | C |
| F65 | Optional content layers | toggling | C |
| F66 | Custom cMap and standard fonts for CJK/Unicode | cMapUrl and standardFontDataUrl set to extension folders | C main.js |
| F67 | Live reload on file change | FileSystemWatcher posts `reload`; main.js reloads PDF without flicker and keeps page, zoom and scroll (fingerprint trick) | C pdfPreview.ts, main.js |
| F68 | Scroll position restore on reload | via pdf.js view history fingerprint override | C main.js |
| F69 | Retain context when hidden | `retainContextWhenHidden: true` (keeps webview state in background tabs, higher memory) | C extension.ts |
| F70 | Default settings application | cursor, scale, sidebar, scroll, spread applied after documentloaded | C main.js |
| F71 | Error fallback | `window.onerror` replaces body with "An error occurred while loading the file. Please open it again." | C main.js |
| F72 | Reopen as text message handler | webview can post `reopen-as-text` to run `vscode.openWith ... default` (no visible button uses it) | C pdfPreview.ts |
| F73 | Localisation | pdf.js locale folder shipped (about 100 locales) | C lib/web/locale |

### 4.6 Keyboard shortcuts inside the webview

Standard pdf.js handler (x/extension/lib/web/viewer.js `webViewerKeyDown`; modifier combos Ctrl or Cmd). Marked C.

| # | Keys | Action |
|---|---|---|
| K1 | Ctrl/Cmd+F | Open find bar (pdf.js, not VS Code's) |
| K2 | Ctrl/Cmd+G, F3, Enter in find box | Find next; with Shift find previous |
| K3 | Ctrl/Cmd + "+" / "=" | Zoom in |
| K4 | Ctrl/Cmd + "-" | Zoom out |
| K5 | Ctrl/Cmd+0 | Reset zoom to automatic |
| K6 | Ctrl/Cmd+Up / Ctrl/Cmd+Down | First page / last page |
| K7 | Ctrl/Cmd+S | Download (see section 5) |
| K8 | Ctrl/Cmd+O | Open file |
| K9 | Ctrl/Cmd+P | Print; VS Code Quick Open (Ctrl+Shift+P) conflict reported in #85, #132 |
| K10 | Ctrl+Alt+P | Presentation mode |
| K11 | Ctrl+Alt+G | Focus the page number box |
| K12 | Up, PageUp, Left, K, P, Backspace | Previous page / scroll up |
| K13 | Down, PageDown, Right, J, N, Enter, Space | Next page / scroll down |
| K14 | Shift+Space | Previous page |
| K15 | Home / End | First page / last page |
| K16 | S / H | Select tool / hand tool |
| K17 | R / Shift+R | Rotate clockwise / counterclockwise |
| K18 | F4 | Toggle sidebar |
| K19 | Esc | Close find bar, secondary toolbar or presentation mode |
| K20 | Ctrl + mouse wheel, pinch | Zoom |
| K21 | Double-click on outline toggle | Expand or collapse all outline items |

## 5. Editing features, save behaviour, size limits

| Topic | Finding | Source |
|---|---|---|
| Editing PDFs | None as an extension feature. It is a `CustomReadonlyEditorProvider`. The REPO build exposes Text and Draw annotation buttons but they are disabled (`disabled="disabled"` in the template) | C |
| Save | Not wired. In REPO build the Save button is hidden. In the SHIPPED build the Download button triggers a pdf.js download of the file URL, which has no useful effect inside a VS Code webview (I) | C, I |
| Print | pdf.js print service renders to a hidden container then calls window.print(); webviews generally cannot print (#202 "Printing does not work") | C, issue |
| Size limits | None coded. Large files rely on pdf.js range loading from the webview URI; `disableRange` default false | C |
| File changes | Reloads when file changes on disk, but see issues #151 and #162 (auto-reload broken) | C, issue |

## 6. Security and privacy

| Topic | Finding | Source |
|---|---|---|
| Telemetry | None. No telemetry code, no extension-telemetry dependency | C |
| Network calls | None in extension code. pdf.js loads the document by XHR/fetch from the vscode-resource webview URI only. Content Security Policy `connect-src` is limited to webview cspSource | C |
| CSP | `default-src 'none'; connect-src ${cspSource}; script-src 'unsafe-inline' ${cspSource}; style-src 'unsafe-inline' ${cspSource}; img-src blob: data: ${cspSource};` (out/src/pdfPreview.js line 93). No `unsafe-eval`, and no `worker-src` or `font-src` directive, so those fall back to `default-src 'none'` | C |
| Workspace trust | Declares untrusted workspaces supported | C |
| localResourceRoots | the PDF's own folder plus the extension folder | C pdfPreview.ts |
| pdf.js version | SHIPPED 2.10.377 (July 2021); REPO 3.1.81 (Dec 2022) | C |
| CVE-2024-4367 (arbitrary JS via font rendering, fixed in pdf.js 4.2.67) | Both versions are affected in principle. The CSP has no `unsafe-eval`, so the `new Function` code path that the exploit uses is blocked and pdf.js falls back to non-eval glyph drawing. This is a mitigation by CSP (I, not tested) | I |
| isEvalSupported | default true in 2.10.377 (viewer.js line 192) but CSP blocks eval | C |
| PDF JavaScript | enableScripting true in the shipped build; scripts run in pdf.sandbox.js (asm.js sandbox) | C |
| External links | pdf.js link service, `externalLinkRel` default `noopener noreferrer nofollow`; VS Code intercepts anchor clicks in webviews and asks to open externally (I) | C, I |
| Other unpatched pdf.js issues | 2.10.377 predates many later pdf.js security fixes beyond the CVE above (I) | I |
| Sandbox | Normal VS Code webview iframe isolation only | I |

## 7. Dependencies

| Library | Version | Licence | Use |
|---|---|---|---|
| pdf.js (pdfjs-dist legacy build) | 2.10.377 shipped; 3.1.81 in repo | Apache-2.0 | all rendering, viewer UI, find, print |
| Adobe cMap resources | bundled in lib/web/cmaps | Apache-2.0 | CJK text decoding |
| @types/vscode | ^1.46.0 | MIT | typings only |

No runtime npm dependencies besides the vendored pdf.js. Extension code is about 680 lines of TypeScript (repo/src).

## 8. Known limitations and open issues

GitHub: 106 open items (the first 100 returned by the API contain 84 issues and 16 PRs). Grouped, with numbers:

| Theme | Issues |
|---|---|
| Auto reload / refresh | #162 Auto-reload broken (9 comments), #151 not refreshing on file change, #135 don't close the PDF if deleted |
| Rendering and fonts | #127 v1.2.0 displays no pages, #67 certain fonts, #217 internal GoTo links do nothing, #65 Unexpected server response (0), #46 copy text fails on Linux |
| Settings ignored | #79 sidebar setting ignored with LaTeX PDFs, #187 sidebar setting does nothing, #177 spread mode default not working, #75 scale ignored on reload, #84 sidebar outline default |
| Theming | #117 dark mode toggle (8 comments), #72 cannot change colour/background (9), #90 toolbar background colour |
| Keybindings and focus | #132 disable Ctrl+Shift+P printing, #85 overrides Ctrl+Shift+P, #175 steals focus in explorer, #20 mupdf-style shortcuts |
| Platform and install | #87 WSL2 black screen, #83 cannot install via Marketplace, #89 publish on Open VSX, #150 only local install, #159 no VS Code for the Web, #207 corporate HTTPS/SSO files, #73 file origin does not match viewer |
| Printing / saving | #202 printing does not work, #152 highlight text and save, #44 making highlights, #28 bookmark support |
| Feature requests | #70 PDF diffs, #197 view PDF source, #138 page memory, #166 and #129 links to pages/sections, #168 rework as preview, #119 horizontal mouse scroll |
| Stability | #180 and #179 crashing every second, #164 error loading PDF, #174 unable to open, #147 sometimes opens as plain text, #123 Split Editor gives empty window |
| Maintenance | #218 project maintenance status, #206 claim publisher domain verification, #194 workflow for manual version bumps |

## 9. Anything unusual or unique

1. The shipped VSIX does not match the repo or the changelog: it carries pdf.js 2.10.377, not 3.1.81, and its toolbar still shows Open, Print and Download. The repo template hides those three.
2. Reload without flicker: main.js overrides `PDFViewerApplication.pdfViewer._resetView` temporarily and rewrites `doc._pdfInfo.fingerprints` to the file path so pdf.js restores page, zoom and scroll (C lib/main.js). This is a neat technique worth copying.
3. The only extension that exposes defaults for cursor tool, spread mode and scroll mode as VS Code settings (the other PDF viewers expose zoom and sidebar at most).
4. `retainContextWhenHidden: true` keeps hidden PDF tabs alive, trading memory for instant tab switching.
5. A message channel `reopen-as-text` exists in code but has no UI.
6. Marketplace shows 14.4M installs but 106 open issues and no release since 2022, so it is a large, stale user base.
