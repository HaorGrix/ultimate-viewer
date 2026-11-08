# ShahilKumar.docxreader (Docx/ODT Viewer, "Enhanced Docx/ODT Viewer") - feature inventory

Sources: marketplace vsix v1.4.3 unzipped (read only). The compiled JavaScript is not bundled, so it is fully readable (out/extension.js, custom_editor.js, docx_handler.js, odt_handler.js, render.js). Also package.json, readme.md, changelog.md, and the public GitHub issues list (skfrost19/Docx-Viewer). Tags: [D] documented, [C] found in code, [I] inferred.

## 1. Identity

| Item | Value | Source |
|---|---|---|
| Id | ShahilKumar.docxreader | package.json |
| Display name | Docx/ODT Viewer (README title "Enhanced Docx/ODT Viewer for VS Code"; contributes title "Docx Reader") | package.json, readme |
| Publisher | ShahilKumar | package.json |
| Version | 1.4.3 | package.json |
| Description | "Docx/ODT files Rendered inside VSCode" | package.json |
| Vsix size | 4,571,913 bytes download (4.6 MB; 4,769,558 bytes unzipped vsix) | file listing |
| File count | 1,173 files (the whole node_modules tree is shipped, 44 packages, plus a 1 MB demo GIF and a sample .docx) | unzip [C] |
| Min VS Code | ^1.90.0 | package.json |
| Activation events | none declared (activates through the custom editor) | package.json |
| Browser / web extension | No (no `browser` field; uses Node fs, child_process, os) [C] |
| Workspace trust | No `capabilities` block; undeclared [C] |
| Licence | package.json has no `license` field; LICENSE.txt present and README says MIT [D] |
| Category | Visualization |
| Repo | https://github.com/skfrost19/Docx-Viewer | package.json |
| Last update | 2026-08-16 | marketplace API |
| Marketplace stats | 426,586 installs, rating 4.45 from 11 ratings, 2,869 download counter | marketplace API |
| Changelog, last 12 months | 1.4.3 (2026-08-16): mammoth upgraded ^1.8.0 to ^1.12.1 for a directory traversal advisory; search result counter ("1/32"); current match emphasised. 1.4.2 (2026-02-24): removed duplicate editor title buttons; toolbar collapsed by default; per-document zoom, outline and toolbar state. 1.4.1 (2026-02-24): theme setting takes precedence over system theme (#27). 1.4.0 (2026-02-07): Git diff rendering (#11), synchronised scrolling (#9), change highlighting (green additions, red removals), git history reading. 1.3.2 (2026-02-06): light theme detection fix (#25), three-state theme toggle. 1.3.1 (2025-12-19): empty 0-byte file renders as empty document (#22). 1.3.0 (2025-11-05): toolbar hide and show, Ctrl+H, mini gear button (#19). Older: 1.2.2 (2025-08-24) duplicate heading navigation (#17); 1.2.1 (2025-07-29) theme toggle; 1.2.0 (2025-07-25) UI overhaul with outline, search, zoom | changelog.md |

## 2. package.json contributes

### Custom editor (1)

| viewType | displayName | Selectors | Priority |
|---|---|---|---|
| docxreader.docxEditor | Docx Reader | *.docx, *.odt | default |

### Commands (7 contributed; all appear in the Command Palette, none have a when clause)

| Command id | Title | Icon | Keybinding in package.json | Behaviour |
|---|---|---|---|---|
| docxreader.openConfig | Open Docx Reader Configuration | none | none | Opens Settings filtered to `@ext:shahilkumar.docxreader` [C] |
| docxreader.zoomIn | Zoom In | $(zoom-in) | none | Zoom in by 25 percent steps up to 300 percent [C] |
| docxreader.zoomOut | Zoom Out | $(zoom-out) | none | Zoom out by 25 percent steps down to 50 percent [C] |
| docxreader.resetZoom | Reset Zoom | $(zoom-reset) | none | Back to 100 percent (also run by clicking the status bar item) [C] |
| docxreader.toggleOutline | Toggle Outline | $(list-tree) | none | Show or hide outline panel [C] |
| docxreader.toggleTheme | Toggle Theme | $(color-mode) | none | Cycle theme [C] |
| docxreader.toggleToolbar | Toggle Toolbar | $(toolbar) | none | Show or hide toolbar [C] |
| docxreader.updateStatusBar | (registered in code only, internal) | | | Refreshes the status bar zoom item [C] |

menus: empty object. keybindings: none contributed (in-webview key handling only). views, languages: none.

### Configuration (4 settings, title "Docx Reader")

| Key | Type | Default | Enum / range | Description |
|---|---|---|---|---|
| docxreader.font | string | Arial | none | Font family for document rendering |
| docxreader.theme | string | auto | auto, light, dark | Theme for viewer; config takes precedence over system theme. auto follows VS Code, light and dark force the mode |
| docxreader.zoomLevel | number | 1 | min 0.5, max 3 | Default zoom level |
| docxreader.showOutline | boolean | true | none | Show document outline by default |

## 3. File types

| Type | Mode | What is shown |
|---|---|---|
| .docx | View only | HTML converted by mammoth: headings, paragraphs and character styles, tables, images, lists, block quotes, code blocks (README) [D] |
| .odt | View only | HTML produced by odt2html [D] |
| .docx and .odt inside VS Code Git diff views (git: scheme) | View only, side by side | Both revisions rendered with paragraph diff highlighting [D][C] |
| Empty (0 byte) files | | Shows "Empty Document" [C] |
| Git LFS pointer files | | Shows a message "Git LFS Pointer File - Original content not ..." [C] |
| Other extensions | | Error page "Unsupported file format - Only .docx and .odt files are supported." [C] |

## 4. UI features

In-webview toolbar (hidden by default since 1.4.2; shown with the gear button) [C][D]:
1. Zoom out button (title "Zoom Out"), zoom level label (percent), zoom in button ("Zoom In"), reset zoom ("Reset Zoom"). Range 50 to 300 percent, 25 percent steps; applied as a CSS scale transform on the document.
2. Toggle Outline button.
3. Theme toggle button cycling Auto, Light, Dark (icons: refresh arrows = auto, moon = light, sun = dark; the README's icon order differs from the code order).
4. Search button (magnifier) opening a search bar with text input (placeholder "Search in document..."), Previous (up arrow), Next (down arrow), Close, and a match counter such as "1/32". Current match emphasised, others highlighted (yellow on light, orange on dark).
5. Hide toolbar button (x). When hidden, a small gear "Show Toolbar" button sits in the top right corner.
6. Document outline panel: headings H1 to H6 with indentation levels; click jumps to that heading; each heading gets a unique id so duplicate heading names navigate correctly (fixed in 1.2.2). Panel can be hidden.
7. Document rendered as a page-like block centred on screen with theme colours.
8. Keyboard shortcuts inside the viewer: Ctrl or Cmd with plus or equals = zoom in; minus = zoom out; 0 = reset; F = open search; H = toggle toolbar; Escape = close search. [C]
9. Status bar item on the right (priority 100) showing a zoom icon and percent; click resets zoom; tooltip "Click to reset zoom". Visible only when a docx viewer panel is active. [C]
10. Welcome notification on first run: "Welcome to Enhanced Docx Viewer! ..." with buttons "Learn More" (opens settings) and "Don't Show Again" (stored in globalState `hasShownWelcome`). [C]
11. Loading state ("Loading document...") and error pages (title plus message in error colour); error notification "Document Viewer Error: ..." [C].
12. Git diff support: when two panels show the same file path (VS Code diff of git revisions), it highlights paragraph-level differences using an LCS algorithm (removed in red on the left, added in green on the right) and synchronises scrolling between both panels (scroll position sent as a percentage). Historical versions are read with `git show <ref>:<path>`. [D][C]
13. Per-document state: each opened document keeps its own zoom, outline and toolbar visibility. [D]
14. Theme override: injected `<style id="docx-theme-override">` with !important variables plus a MutationObserver re-enforcement so the configured theme wins over VS Code body classes. [D][C]
15. Not present: page view with true page breaks, headers and footers, comments, track changes, print, export, copy buttons, text size by font setting beyond the `font` option, localisation (English only), context menu entries, thumbnails. [I]

Document features by the converters [I]: mammoth maps Word styles to semantic HTML (headings, bold, italic, underline, strikethrough, super/subscript, lists, tables, hyperlinks, footnotes and endnotes, images as embedded base64); it intentionally ignores page layout, headers and footers, text boxes content positioning, and comments unless enabled (not enabled here, since only `{ buffer }` is passed). odt2html converts headings, paragraphs, lists, tables, images.

## 5. Editing and save behaviour
None. Read-only; the custom editor provider only displays. Documents render again when reopened. No stated size limits. [C]

## 6. Security and privacy

| Topic | Finding |
|---|---|
| Telemetry | None found [C] |
| Network calls | None. grep for fetch and http found none in the extension code; the only subprocess is `git show` for git diffs (execFile, args array) [C] |
| CSP | None. The generated HTML has no Content-Security-Policy meta tag [C]. Scripts are enabled (`enableScripts: true`) and the converted document HTML is inserted into the page as markup. The mammoth library escapes document text, but a gap in sanitisation is possible, especially with ODT output [I] |
| Local resource roots | The parent folder of the extension's `out` folder [C] |
| Workspace trust | No declaration [C] |
| Password-protected files | Not handled; mammoth would fail and the user sees "Unable to render document content (may be corrupted or incompatible format)" [I] |
| Macros | Not applicable (.docx and .odt only; macros are never executed) [I] |
| External links | Rendered as normal anchors; handling inside the webview not customised [I] |
| Temp files | For non-file ODT sources (for example git:) it writes `temp_<time>.odt` in the OS temp folder, then deletes it [C] |
| Past advisory | Mammoth directory traversal advisory, fixed by upgrading to ^1.12.1 in 1.4.3; issue #14 "Multiple Vulnerabilities Found in Dependencies" (2023) [D] |

## 7. Dependencies

| Library | Version range | Use |
|---|---|---|
| mammoth | ^1.12.1 | .docx to HTML (BSD-2-Clause) |
| odt2html | ^1.0.1 | .odt to HTML |
| Transitive (all shipped in node_modules, 44 packages): jszip, @xmldom/xmldom, adm-zip, bluebird, underscore, lop, sax, xmlbuilder, js-beautify, han, latenize, and others | | Support the converters |

The unbundled node_modules is why the package has 1,173 files. Licences of transitive packages not audited [I].

## 8. Known limitations and open issues

GitHub: 16 issues, all closed, no open issues. Grouped:
- Rendering and fidelity: #16 formatting set by style classes is missing (fix inside), #13 renderer does not use editor font, #15 change styling (CSS), #2 docx not opened error, #1 error opening docx made in non-English Word, #22 failed to load empty document.
- Theme: #25 and #27 plugin ignoring light theme.
- Toolbar and navigation: #19 cannot close the toolbar, #17 incorrect outline navigation with duplicate subsection names, #8 key to refresh.
- Features requested: #9 synchronous scrolling for compared documents, #10 ODT support, #11 render and compare differences in different checkouts, #3 question about setting default editor.
- Security: #14 multiple vulnerabilities in dependencies.

Known gaps from code and docs: no headers or footers, comments or tracked changes, no editing, no copy-as-text tooling beyond browser selection, no CSP, no password support, large number of shipped files, README troubleshooting suggests closing other heavy extensions or reducing zoom for large documents.

## 9. Unusual or unique

- Only extension in this set that renders .docx inside VS Code Git diff (side-by-side) with paragraph-level diff highlighting and synchronised scrolling.
- Highest install count of the group (about 427 thousand), so it sets user expectations for a Word viewer: outline, search with match count, zoom, theme toggle.
- Toolbar can be hidden completely (response to a user complaint) and starts collapsed.
- Ships its whole node_modules folder (1,173 files) and a sample document inside the vsix.
- Welcome pop-up on first install.
