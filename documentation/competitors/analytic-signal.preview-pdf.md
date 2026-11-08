# analytic-signal.preview-pdf (PDF Preview) feature inventory

Source of facts: Marketplace 1.0.0 package unzipped to work/analytic-signal.preview-pdf/x/extension. There is no public repository (package.json has no `repository`, and a GitHub search for the extension found nothing), so only the shipped, compiled files could be read. Tags: D documented, C found in code, I inferred. Paths are relative to work/analytic-signal.preview-pdf/x/extension/.

## 1. Identity

| Item | Value | Source |
|---|---|---|
| Marketplace id | analytic-signal.preview-pdf (not on Open VSX: the Open VSX API returned nothing) | C |
| Display name | PDF Preview | C package.json |
| Publisher | analytic-signal (Analytic Signal Limited; screenshot hosted at analyticsignal.com) | C, D README |
| Version | 1.0.0 | C |
| VSIX size | 3,324,046 bytes | C |
| File count | 375 | C |
| Min VS Code engine | ^1.48.0 | C |
| Activation events | onCustomEditor:analyticsignal.preview-pdf | C |
| Extension kind | workspace (vsixmanifest ExtensionKind) | C extension.vsixmanifest |
| Browser / web extension | No | C |
| Workspace trust | not declared | C |
| Licence | none stated in package.json or package; vendored pdf.js is Apache-2.0 (resources/pdf-js/LICENSE) | C |
| Last update | 2021-06-17 (Marketplace lastUpdated) | C |
| Repo | none public | C |
| Marketplace stats (2026-11-08) | 382,579 installs, rating 4.6 from 5 ratings | C |
| Changelog | 1.0.0 (2021-06-17) bump major version and update icon; 0.0.3 (2021-03-07) documentation; 0.0.1 (2020-09-20) initial release. Nothing in the last 12 months or the last 5 years | C CHANGELOG.md |

## 2. package.json contributes

### 2.1 customEditors

| viewType | displayName | selector | priority |
|---|---|---|---|
| analyticsignal.preview-pdf | PDF Preview | filenamePattern `*.pdf` | not set (default) |

### 2.2 Commands, keybindings, menus, views, languages, configuration

None. The extension contributes exactly one thing: the custom editor (C package.json). There are no settings at all, so the viewer always opens with pdf.js defaults (automatic zoom, sidebar closed, vertical scroll).

## 3. File types opened and what the viewer shows

| File type | Mechanism | What is shown |
|---|---|---|
| `*.pdf` | `registerCustomEditorProvider` (read/write API shape, but the document does nothing on save) | pdf.js 2.5.207 viewer in a webview |

The README describes use: click a PDF to preview it, or right-click and "Open to the Side" to open beside other editors (D). It says to use a browser to open externally via Reveal in Finder (D).

## 4. UI features

The viewer is the stock pdf.js 2.5.207 viewer.html embedded in out/PDFEditorProvider.js. The HTML has about 232 `data-l10n-id` attributes. `resources/extension/viewer.js` (727 bytes) opens the document; `resources/extension/viewer.css` (224 bytes) sets full-height body.

### 4.1 Toolbar and menus

| # | Control | Tooltip / label |
|---|---|---|
| F1 | Toggle Sidebar | "Toggle Sidebar" |
| F2 | Find in Document | "Find in Document" |
| F3 | Previous Page | "Previous Page" |
| F4 | Next Page | "Next Page" |
| F5 | Page number input and "of N" | "Page" |
| F6 | Zoom Out | "Zoom Out" |
| F7 | Zoom In | "Zoom In" |
| F8 | Zoom select | Automatic Zoom, Actual Size, Page Fit, Page Width, 50%, 75%, 100%, 125%, 150%, 200%, 300%, 400% |
| F9 | Presentation Mode | "Switch to Presentation Mode" (main toolbar on wide view, and in tools menu) |
| F10 | Open File | "Open File" |
| F11 | Print | "Print" |
| F12 | Download | "Download" |
| F13 | Current view | "Current view (copy or open in new window)" |
| F14 | Tools | "Tools" (secondary toolbar toggle) |
| F15 | Go to First Page | tools menu |
| F16 | Go to Last Page | tools menu |
| F17 | Rotate Clockwise | tools menu |
| F18 | Rotate Counterclockwise | tools menu |
| F19 | Enable Text Selection Tool | tools menu |
| F20 | Enable Hand Tool | tools menu |
| F21 | Use Vertical Scrolling | tools menu |
| F22 | Use Horizontal Scrolling | tools menu |
| F23 | Use Wrapped Scrolling | tools menu |
| F24 | Do not join page spreads | tools menu |
| F25 | Join page spreads starting with odd-numbered pages | tools menu |
| F26 | Join page spreads starting with even-numbered pages | tools menu |
| F27 | Document Properties... | tools menu |

### 4.2 Sidebar

| # | Item | Detail |
|---|---|---|
| F28 | Thumbnails | "Show Thumbnails" |
| F29 | Document Outline | "Show Document Outline (double-click to expand/collapse all items)" |
| F30 | Attachments | "Show Attachments" |
| F31 | Sidebar resizer | drag |

pdf.js 2.5 has no Layers view and no outline "find current item" button.

### 4.3 Find bar

| # | Item |
|---|---|
| F32 | Find input ("Find in document...") |
| F33 | Previous and Next buttons |
| F34 | Highlight all |
| F35 | Match case |
| F36 | Whole words |
| F37 | Results count and message |

### 4.4 Dialogs

| # | Item | Detail |
|---|---|---|
| F38 | Password prompt | OK and Cancel |
| F39 | Document Properties | file name, size, title, author, subject, keywords, creation and modification dates, creator, PDF producer, PDF version, page count, page size, fast web view |
| F40 | Print progress | "Preparing document for printing..." |
| F41 | Error message | pdf.js error wrapper with More Information, Less Information, Close |
| F42 | Whole-page error fallback | `window.onerror` replaces body with "An error occurred reading the document. Please try again." (C resources/extension/viewer.js) |

### 4.5 Behaviours

| # | Behaviour | Detail | Source |
|---|---|---|---|
| F43 | Zoom, page navigation, rotation, scroll and spread modes, presentation mode, hand and select tools | standard pdf.js | C |
| F44 | Text layer and selection | `textLayerMode` 1 | C pdf.js options |
| F45 | Interactive forms | `renderInteractiveForms` false in 2.5.207 build options, so form fields are shown as static content (pdf.js warns "Interactive form support is not enabled") | C |
| F46 | PDF JavaScript | not available in pdf.js 2.5.207 | I |
| F47 | Annotations display | links, text annotations, rendered | C |
| F48 | Attachments | listed in sidebar | C |
| F49 | Print | pdf.js print service | C |
| F50 | Reload message | extension posts `reload` when a TextDocument with the same URI changes; viewer.js re-opens the PDF | C |
| F51 | CJK text | cMaps bundled (resources/pdf-js/web/cmaps) | C |
| F52 | Locales | 104 entries in resources/pdf-js/web/locale | C |
| F53 | History | `disableHistory` false, so pdf.js keeps last page and zoom per file fingerprint in localStorage of the webview | C |
| F54 | No VS Code settings | cannot set default zoom, sidebar, or scroll mode | C |
| F55 | Message stub | webview message `add` shows an information message "onDidReceiveMessage"; nothing sends it (leftover template code) | C PDFEditorProvider.js |

### 4.6 Keyboard shortcuts

Standard pdf.js 2.5.207 handler (resources/pdf-js/web/viewer.js `webViewerKeyDown`, line 2417). Same list as the other pdf.js viewers.

| # | Keys | Action |
|---|---|---|
| K1 | Ctrl/Cmd+F | Open find bar |
| K2 | Ctrl/Cmd+G, F3, Enter | Find next; with Shift previous |
| K3 | Ctrl/Cmd + "+", "-", 0 | Zoom in, out, reset |
| K4 | Ctrl/Cmd+Up, Ctrl/Cmd+Down | First page, last page |
| K5 | Ctrl/Cmd+S, Ctrl/Cmd+O, Ctrl/Cmd+P | Download, open file, print (Ctrl+P conflicts with VS Code Quick Open when focus is in the webview) |
| K6 | Ctrl+Alt+P | Presentation mode |
| K7 | Ctrl+Alt+G | Focus the page number box |
| K8 | Arrow keys, PageUp/PageDown, Space, Enter, J, K, N, P, Backspace | Page navigation |
| K9 | Home, End | First, last page |
| K10 | S, H | Select tool, hand tool |
| K11 | R, Shift+R | Rotate |
| K12 | F4 | Toggle sidebar |
| K13 | Esc | Close find bar, menu or presentation mode |

## 5. Editing features, save behaviour, size limits

| Topic | Finding | Source |
|---|---|---|
| Editing | None. pdf.js 2.5 has no annotation editing | C |
| Save | None. The provider is registered with `registerCustomEditorProvider` without a save handler; the Download button triggers the browser-style download, which has little effect in a webview (I) | C, I |
| Print | pdf.js print service; likely blocked by the webview (I) | I |
| Size limits | none coded | C |
| Reload | Uses `onDidChangeTextDocument`, which does not fire for a binary PDF opened in a custom editor, so automatic reload on file change very likely never happens (I) | C, I |

## 6. Security and privacy

| Topic | Finding | Source |
|---|---|---|
| Telemetry | None | C grep of out/ and resources/extension |
| Network calls | None coded. pdf.js uses XMLHttpRequest to load the document and cMaps from the webview URI | C |
| Content Security Policy | None. The HTML has no CSP meta tag, so scripts, eval, remote connections and frames are unrestricted by the page (the VS Code webview sandbox still applies) | C out/PDFEditorProvider.js |
| `localResourceRoots` | default (workspace folders plus the extension folder); options only set `enableScripts: true` | C |
| Workspace trust | not declared; VS Code disables the extension in Restricted Mode (I) | I |
| pdf.js version | 2.5.207 (resources/pdf-js/build/pdf.js line 338 and 3801; released mid 2020) | C |
| CVE-2024-4367 | AFFECTED. pdf.js up to 4.1.392 is vulnerable; `isEvalSupported` defaults to true (build/pdf.js line 1839) and there is no CSP to block `new Function`. A crafted PDF could run JavaScript inside the webview. With no CSP the script could read workspace files through vscode-resource URLs and send them to any server. Severity is high for a viewer that opens untrusted PDFs (I; not exploited) | C, I |
| Other pdf.js issues | 2.5.207 predates years of security and parser fixes (I) | I |
| External links | pdf.js default `externalLinkTarget` 0 and `externalLinkRel` "noopener noreferrer nofollow"; VS Code intercepts clicks | C |
| Sandboxing | webview iframe only | I |

## 7. Dependencies

| Library | Version | Licence | Use |
|---|---|---|---|
| pdf.js (prebuilt, ES5 build) | 2.5.207 | Apache-2.0 | everything |
| Adobe cMap resources | bundled | Apache-2.0 | CJK |
| Runtime npm packages | none | | |
| Dev: TypeScript 3.8, ESLint 7, mocha 8, vscode-test 1.4 | | | build and test only |

Extension code: out/extension.js (11 lines) and out/PDFEditorProvider.js (about 330 lines, most of it the HTML template).

## 8. Known limitations and open issues

No public repo, so there is no issue tracker. Marketplace shows 5 ratings. Limitations found by reading the code:

1. pdf.js 2.5.207 is nearly 4 years behind and has the known CVE above.
2. No Content Security Policy.
3. No settings of any kind.
4. Interactive forms disabled.
5. Likely no auto-reload on file change (listens to text document changes only).
6. Locale file link points to `resources/web/locale/locale.properties`, a folder that does not exist in the package (it is under `resources/pdf-js/web/locale`), so the viewer probably always uses built-in English strings (I).
7. Leftover template message handler.
8. No workspace trust or virtual workspace declaration.
9. No update since June 2021.

## 9. Anything unusual or unique

1. It is the smallest extension of the group (one editor, no settings, no commands), so it works as a baseline for what a bare minimum PDF viewer looks like.
2. Positioned for data scientists who keep PDFs (slides, technical documents) next to notebooks (D README).
3. README shows "Open to the Side" as the intended flow for side-by-side viewing.
4. It still ships pdf.js's sample file `resources/pdf-js/web/compressed.tracemonkey-pldi-09.pdf` (about 1 MB of dead weight) and the debugger files (C file list).
5. Uses the full-featured pdf.js `viewer.html` with the whole toolbar, including Open File and Download, unmodified.
