# ms-vscode.hexeditor (Hex Editor) feature inventory

Source of facts: Marketplace 1.11.1 package unzipped to work/ms-vscode.hexeditor/x/extension and the MIT-licensed repo microsoft/vscode-hexeditor cloned to work/ms-vscode.hexeditor/repo (main at 2026-11-01, commit "bump serialize-javascript", package version still 1.11.1). The webview source (React, Recoil) in repo/media and repo/shared was read directly. Tags: D documented, C found in code, I inferred. Paths relative to work/ms-vscode.hexeditor/.

Note: the repo main already has a 8th setting, `hexeditor.copyType` (listed in CHANGELOG 1.11.1 as released), but the published 1.11.1 package does not contain it (package.json has 7 settings and dist/extension.js has no `copyType`). So the published build is slightly older than the 1.11.1 tag. Both are recorded below.

## 1. Identity

| Item | Value | Source |
|---|---|---|
| Marketplace id | ms-vscode.hexeditor (also on Open VSX, MIT) | C |
| Display name | Hex Editor | C package.nls.json `name` |
| Publisher | ms-vscode (Microsoft) | C |
| Version | 1.11.1 (3 November 2024 per Open VSX, 2 November per CHANGELOG) | C |
| VSIX size | 554,961 bytes | C |
| File count | 53 | C |
| Min VS Code engine | ^1.89.0-insider | C package.json |
| Activation events | none declared (VS Code derives them from the custom editor and commands; `activationEvents` is absent) | C |
| Browser / web extension | Yes: `browser: ./dist/web/extension.js` (works in vscode.dev, github.dev) | C |
| Workspace trust | untrustedWorkspaces supported true; virtualWorkspaces true | C package.json |
| Licence | MIT | C LICENSE.txt |
| Last update | Marketplace 2024-11-03; repo last push 2026-11-01 (unreleased dependency bumps) | C |
| Repo | https://github.com/microsoft/vscode-hexeditor (602 stars, 72 open issues) | C GitHub API |
| Marketplace stats (2026-11-08) | 7,522,127 installs, rating 3.51 from 61 ratings | C |
| Localisation | 15 locales for manifest strings (cs, de, es, fr, it, ja, ko, pl, pt-br, ru, tr, zh-cn, zh-tw, qps-ploc, en) and l10n bundles | C |

Changelog (last 12 months relative to 2026-11-08): none. The last release was 1.11.1 on 2 November 2024, so the last 12 months have no release. Recent history for context:

| Version | Date | Change |
|---|---|---|
| 1.11.1 | 2024-11-02 | setting for default "Copy As..." format (#540); fix blank editor (#548) |
| 1.11.0 | 2024-11-01 | experimental diff mode (#522), "Copy As..." (#498), UUID/GUID in data inspector (#500), fixes for Ctrl+G scroll state, selection retained when restoring, editing empty files, big-endian UTF-16 |
| 1.10.0 | 2024-04-22 | insert mode (#503), hovered byte status bar (#502), fix saving restored editors |
| 1.9.14 | 2024-02-22 | ULEB128 and SLEB128 (#488), hex display of status offset and selection count (#486), ASCII character in inspector (#483) |
| 1.9.13 | 2024-02-02 | select between offsets (#470), CJK encodings in inspector (#465), float16 and bfloat16 (#451), regex search in binary uses ASCII, localisation, close editors of deleted files |
| 1.9.12 | 2023-07-27 | selection count in tab groups, Home key fix, read-only files fix |
| 1.9.11 | 2023-01-25 | octal in inspector |
| 1.9.10 | 2023-01-04 | offset and selection badge, smaller debug memory page size, scroll performance |

## 2. package.json contributes

### 2.1 customEditors

| viewType | displayName | selector | priority |
|---|---|---|---|
| hexEditor.hexedit | Hex Editor | filenamePattern `*` (every file) | option (never opens by default; user picks it via Open With or `workbench.editorAssociations`) |

### 2.2 configurationDefaults

`workbench.editorAssociations`: `{hexdiff}:/**/*.*` maps to `hexEditor.hexedit` so the experimental diff scheme always opens in the hex editor (C).

### 2.3 Commands (8)

| Command id | Title | Category | Keybinding | When / menu placement |
|---|---|---|---|---|
| hexEditor.openFile | Open Active File in Hex Editor | Hex Editor | none | Editor title bar button (icon `$(file-binary)`, group navigation@1) when `config.hexeditor.showOpenFileButton`; also Command Palette |
| hexEditor.goToOffset | Go To Offset | Hex Editor | Ctrl+G (`activeCustomEditorId == hexEditor.hexedit`) | Command Palette when `hexEditor:isActive` |
| hexEditor.selectBetweenOffsets | Select Between Offsets | Hex Editor | none | Command Palette |
| hexEditor.copyAs | Copy As... | Hex Editor | Alt+Ctrl+C (when custom editor active) | right-click menu in the webview (group 9_cutcopypaste), Command Palette |
| hexEditor.switchEditMode | Switch Edit Mode | Hex Editor | Insert (when `hexEditor:isActive`) | Command Palette when active; also status bar item |
| hexEditor.copyOffsetAsHex | Copy Offset as Hex | Hex Editor | none | webview context menu |
| hexEditor.copyOffsetAsDec | Copy Offset as Decimal | Hex Editor | none | webview context menu |
| hexEditor.compareSelected | Compare Selected in HexEditor (Experimental) | Hex Editor | none | Explorer context menu (group 3_compare) when two files are selected (`listDoubleSelection`); hidden from Command Palette |

### 2.4 Keybindings (3, all above)

Ctrl+G go to offset, Alt+Ctrl+C copy as, Insert switch edit mode.

### 2.5 Menus

| Menu | Entries |
|---|---|
| commandPalette | goToOffset and switchEditMode only when `hexEditor:isActive`; compareSelected hidden (`when: false`) |
| editor/title | openFile button (opt-in setting) |
| webview/context | copyOffsetAsDec, copyOffsetAsHex (when `hexEditor:isActive`); copyAs (when `webviewId == 'hexEditor.hexedit'`) |
| explorer/context | compareSelected |

### 2.6 Views

| Container | View | Type | When |
|---|---|---|---|
| activitybar `hexExplorer` (title "Hex Editor", icon panel-icon.svg) | `hexEditor.dataInspectorView` "Data Inspector" | webview | `hexEditor:showSidebarInspector` (only when `inspectorType` is `sidebar` and a hex editor is open) |

### 2.7 Configuration (7 in the published package; 8 in repo main)

| Key | Type | Default | Enum / limits | Description |
|---|---|---|---|---|
| hexeditor.inspectorType | string | aside | aside, hover, sidebar | Where the data inspector is shown |
| hexeditor.maxFileSize | number | 10 | minimum 0 | Max file size in MB the editor tries to open before warning (applies to non-native file systems, see 5) |
| hexeditor.dataInspector.autoReveal | boolean | true | | Auto reveal the data inspector (sidebar) when the hex editor opens |
| hexeditor.defaultEndianness | string | little | little, big | Endianness selected on load |
| hexeditor.columnWidth | integer | 16 | minimum 1 (UI clamps to 32) | Bytes per row |
| hexeditor.showDecodedText | boolean | true | | Show decoded text column |
| hexeditor.showOpenFileButton | boolean | false | | Show Hex Editor button in editor title menu |
| hexeditor.copyType (repo main only) | string | Hex Octets | Hex Octets, Hex, Literal, UTF-8, C, Go, Java, JSON, Base64 | Default Copy format used by Ctrl+C |

The in-editor gear popup writes `showDecodedText` and `columnWidth` back to user settings (target chosen by existing scope) (C hexEditorProvider.ts writeEditorSettings). `editor.scrollBeyondLastLine` is also read (C readCodeSettings).

## 3. File types opened and what the viewer shows

| File type | Mechanism | What is shown |
|---|---|---|
| Any file (`*`) | custom editor, opt-in (priority option) | Offset gutter, hex bytes, decoded text, data inspector |
| Untitled documents | `UntitledFileAccessor` | same, in memory |
| `vscode-debug-memory:` URIs (debugger memory, e.g. from the C++/other debug adapters "View Binary Data") | `DebugFileAccessor`, page size reduced | live memory bytes, with `baseAddress` for the true address |
| `hexdiff:` scheme (created by Compare Selected) | read-only native accessor | two hex views side by side in the VS Code diff editor with colour decorations |
| Remote, virtual and web file systems | `SimpleFileAccessor` using `workspace.fs` | whole file read in memory; large file warning applies |
| URI query `?baseAddress=0x...` (hex or decimal) | parsed in HexDocument.create | initial offset shown as address of byte 0 |

## 4. UI features

Layout (C media/editor/dataDisplay.tsx): header row (hidden 00000000 gutter, byte column numbers 00 to column width, "Decoded Text" title, "Data Inspector" title), virtualised scroll area, rows of an 8-digit uppercase-less hex address, N hex bytes, N decoded characters. The font is the editor font, row height = editor font size + 8 pixels (C hexEdit.tsx).

### 4.1 Display

| # | Feature | Detail |
|---|---|---|
| F1 | Offset column | 8 hex digits, lowercase, zero padded (e.g. 0000a3f0) |
| F2 | Column header | bytes numbered 00 to N-1 across the top |
| F3 | Hex byte cells | 2 uppercase hex digits |
| F4 | Decoded text column | printable ASCII shown, everything else as "." with a dimmed style (`nonGraphicChar`) |
| F5 | Bytes per row | setting or gear popup, 1 to 32 |
| F6 | Show Decoded Text toggle | setting or gear popup |
| F7 | Settings gear (top right) | popup with "Show Decoded Text" checkbox and "Bytes per row" number box |
| F8 | Virtual scrolling | only visible rows are rendered; file read in 128 KB pages (native files) or 4 KB pages (debug memory) |
| F9 | Loading placeholders | "LOADING" rows while pages are fetched, progress indicator on start |
| F10 | Append cell "+" | at end of file when not read-only, to add bytes |
| F11 | Unsaved bytes highlight | edited ranges coloured until saved |
| F12 | Hovered byte highlight | |
| F13 | Selected bytes highlight and focused cell cursor | different styles for replace, insert-before and insert-middle |
| F14 | Theme integration | uses `--vscode-*` colours (editorLineNumber, selection, cursor, button) |
| F15 | Large file prompt | "Opening this large file may cause instability." with "Open Anyways" link |
| F16 | Read-only warning | "Cannot edit in read-only editor." popup when typing |
| F17 | Webview state restore | selection and endianness restored when the tab is restored (#544) |
| F18 | Right-to-left or vertical layouts | not supported (open issues #151, #162) |

### 4.2 Data inspector

Shown in one of three places (`hexeditor.inspectorType`): aside (to the right of the grid), hover (popup after 500 ms on a byte), or sidebar (own activity bar view with an endianness drop-down). The aside and hover views read 16 bytes ahead, the sidebar view only 8 (C extension code `readBufferWithEdits(offset, 8)`).

Every value shown (C media/editor/dataInspectorProperties.tsx), 26 rows with all encodings available:

| # | Label | Min bytes |
|---|---|---|
| D1 | binary (8 bits) | 1 |
| D2 | octal (3 digits) | 1 |
| D3 | uint8 | 1 |
| D4 | int8 | 1 |
| D5 | uint16 | 2 |
| D6 | int16 | 2 |
| D7 | uint24 | 3 |
| D8 | int24 | 3 |
| D9 | uint32 | 4 |
| D10 | int32 | 4 |
| D11 | uint64 | 8 |
| D12 | int64 | 8 |
| D13 | ULEB128 | 1 |
| D14 | SLEB128 | 1 |
| D15 | float16 | 2 |
| D16 | bfloat16 | 2 |
| D17 | float32 | 4 |
| D18 | float64 | 8 |
| D19 | GUID (RFC 4122, braces, uppercase; byte order flips for little endian) | 16 |
| D20 | ASCII character | 1 |
| D21 | UTF-8 character | 1 |
| D22 | UTF-16 character (UTF-16BE when big endian) | 2 |
| D23 | GB18030 character | 2 |
| D24 | BIG5 character | 2 |
| D25 | ISO-2022-KR character | 2 |
| D26 | SHIFT-JIS character | 2 |

Text rows appear only if the runtime `TextDecoder` supports the encoding. Rows with too few bytes left show "End of File". Because the sidebar view only reads 8 bytes, the GUID row can never be filled there (I, possible bug). The "Little Endian" checkbox (aside and hover) or Endianness select (sidebar) flips multi-byte types; the choice persists per editor in webview state and defaults from `hexeditor.defaultEndianness`.

### 4.3 Find and replace

Widget opens with Ctrl+F or Cmd+F inside the editor (C findWidget.tsx), closes with Esc ("Close Widget (Esc)").

| # | Feature | Detail |
|---|---|---|
| S1 | Find input, text mode | placeholder "Find Text" |
| S2 | Find input, binary mode | "Search in Binary Mode" toggle; placeholder "Find Bytes (hex)"; accepts "AABBCC" style hex (a code comment also shows "AA BB DD"); `??` is a one-byte wildcard (e.g. `AA??DD`); an odd final digit is padded with 0 |
| S3 | Regular expression search | toggle "Regular Expression Search"; in binary mode the file is matched as ASCII (1.9.13) |
| S4 | Case sensitive | toggle |
| S5 | Cancel Search | button while a search runs |
| S6 | Previous Match / Next Match | buttons, Shift+Enter and Enter |
| S7 | Select all matches | Alt+Enter selects every match as multi range |
| S8 | Results count | "Found N...", "N results", "No results"; capped at 10,000 with "More than 10000 results, click to find all" (click uncaps) |
| S9 | Toggle Replace | reveals a replace row |
| S10 | Replace Selected Match / Replace All Matches | buttons; Enter in the replace box replaces the selected match; replace value must be hex ("Only hexadecimal characters (0-9 and a-f) are allowed") |
| S11 | Streaming results | search runs in the extension host and reports progress (`SearchProgress`) |
| S12 | Re-run after file reload | 1.9.13 |
| S13 | Error messages | "Only hexadecimal characters (0-9, a-f) and placeholders (?) are allowed" and similar |

Not supported (open issues): numeric search (#179), 4-bit wildcard (#177), highlight all matches (#112), UTF-16 text search (#432), regex group replacement (#116).

### 4.4 Navigation and selection

| # | Feature | Detail |
|---|---|---|
| N1 | Go To Offset (Ctrl+G) | input box; accepts decimal (12345) or 0x-prefixed hex (0x12345); the view scrolls live as you type; Esc restores the previous scroll position; Enter focuses the byte; error text "Offset must be provided as a decimal (12345) or hex (0x12345) address" (C src/goToOffset.ts) |
| N2 | Select Between Offsets | two input boxes: "Enter offset to select from" then "Enter offset to select until"; plain hex digits (validation message "Invalid offset string") (C selectBetweenOffsets.ts, util.ts) |
| N3 | Arrow keys | move focus by one byte (Left, Right) or one row (Up, Down) |
| N4 | Home / End | start of file / last byte |
| N5 | PageUp / PageDown / Space | one screen up or down |
| N6 | Alt + any movement key | moves 8 times as far |
| N7 | Shift + movement key | extend or shrink selection |
| N8 | Click | select a single byte |
| N9 | Shift+click | extend selection from last focus |
| N10 | Ctrl or Cmd + click | add another selection range (multi-selection) |
| N11 | Ctrl or Cmd + Shift + click | add a range from the last focus to the clicked byte |
| N12 | Drag with mouse | range selection across hex or text columns |
| N13 | Right click on unselected byte | selects it first, like text editors |
| N14 | Tab focus | each cell is `tabIndex` 0 |
| N15 | Both columns linked | selecting in hex also selects in text and the reverse |
| N16 | Scroll restore | scroll position kept after Ctrl+G and after restore |

### 4.5 Editing

| # | Feature | Detail |
|---|---|---|
| E1 | Replace mode (default) | type two hex digits to overwrite a byte; first nibble shown while waiting for the second |
| E2 | Typing in the text column | any single character overwrites the byte with its char code |
| E3 | Insert mode | Insert key or status bar toggles; typed bytes are inserted before the cursor |
| E4 | Append at end | "+" cell lets you add bytes after the last byte |
| E5 | Delete key | deletes the selected range (all ranges) in both modes |
| E6 | Undo and Redo | via VS Code (Ctrl+Z, Ctrl+Y); edits are tracked as an edit list with `previous` bytes |
| E7 | Copy (Ctrl+C) | in hex column copies using `copyType` (default Hex Octets); in text column copies UTF-8 text |
| E8 | Copy As... (Ctrl+Alt+C, context menu) | quick pick of 9 formats: Hex Octets ("DE AD BE EF"), Hex ("deadbeef"), Literal ("\xde\xad"), UTF-8, C (`unsigned char name[len] = {0x..}`), Go, Java, JSON, Base64; plus "Configure HexEditor: Copy Type" (repo main) |
| E9 | Copy Offset as Hex / Decimal | context menu, copies the focused byte offset |
| E10 | Paste | popup "Paste as" UTF-8, Base64 or Hex (radio buttons, invalid ones disabled) and "Paste mode" Replace or Insert; a button reads "Replace N bytes" or "Insert N bytes" (or "Encoding Error" when the text cannot be decoded) |
| E11 | Save | standard VS Code save; `saveCustomDocument` writes the edits; Save As supported |
| E12 | Revert | reloads from disk |
| E13 | Hot exit backups | unsaved edits stored via `backupCustomDocument` (Backup class) and restored |
| E14 | External change handling | silent revert if there are no edits (ignored for 5 s after our own save); otherwise warning "This file has changed on disk, but you have unsaved changes..." with Overwrite or Revert |
| E15 | File deleted | editor tab closes (1.9.13) |
| E16 | Read-only files and file systems | detected by permissions or `isWritableFileSystem`; typing shows the read-only warning |
| E17 | Empty file editing | supported since 1.11.0 |
| E18 | Multi-selection delete and copy | copy joins ranges in order |

Not supported: cut (open issue #71), bookmarks, encoding choice for the text column (#186), coloring (#279, #597), templates (#50), byte grouping (#44), dim zero bytes (#419).

### 4.6 Diff / compare (experimental)

| # | Feature | Detail |
|---|---|---|
| C1 | Compare Selected in HexEditor | Explorer: select two files, right-click |
| C2 | Opens `vscode.diff` on two `hexdiff:` URIs | each side opens in the hex editor, read-only |
| C3 | Myers diff in a worker | `diffWorker.js` computes inserted, deleted and empty ranges (decorators Insert, Delete, Empty) over whole files held in memory |
| C4 | Colour decorations | inserted and deleted bytes coloured in each side |
| C5 | Limits | no size warning ("TODO" in source); no synchronised scrolling (#577, #526) |

### 4.7 Status bar (right side)

| # | Item | Priority | Text |
|---|---|---|---|
| B1 | Edit mode | 99 | "Replace" or "Insert", tooltip "Switch Edit Mode", click toggles |
| B2 | Focused byte | 100 | `{decimal}/0x{HEX}` |
| B3 | Hovered byte and selection | 101 | `{hover}/0x{HEX}`, `({n}/0x{N} selected)` or `selected` variants |

Items appear only while a hex editor is active.

## 5. Editing features, save behaviour, size limits

| Topic | Finding | Source |
|---|---|---|
| Save | Uses the custom editor save API, writing edits to the file or to the Save As target. For non-file URI schemes, issue #585 reports corruption when saving | C, issue |
| Undo model | `onDidChangeCustomDocument` edit events with undo and redo closures | C |
| Local files | Random access in 128 KB pages with a file handle pool (FileHandleContainer), so very large local files open instantly and the large-file warning is skipped (`isLargeFile` is only true when the accessor lacks incremental access) | C hexDocument.ts, fileSystemAdaptor.ts |
| Remote/web/virtual files | Whole file read into memory; if size > `hexeditor.maxFileSize` (10 MB default) the "Open Anyways" prompt shows | C |
| Debug memory | 128 KB requests were reduced; clicking the decoded text can trigger large requests (#559) | C, issue |
| Search | streamed, capped at 10,000 results unless uncapped by the user | C |
| Diff | loads both files fully into memory | C hexDiffModel.ts |

## 6. Security and privacy

| Topic | Finding | Source |
|---|---|---|
| Telemetry | Yes. Uses `@vscode/extension-telemetry` 0.6.2 with an Application Insights key in package.json (`aiKey`). One event: `ms-vscode.hexeditorfileOpen`, one measurement: `filesize` (classification SystemMetaData, purpose FeatureInsight). It is sent on every file open. No file names or content | C src/hexDocument.ts, telemetry.json |
| Respects telemetry setting | Yes. The library follows `telemetry.telemetryLevel` and the VS Code global telemetry switch | I (library behaviour) |
| Endpoints in the bundle | `dc.services.visualstudio.com`, `rt.services.visualstudio.com`, `browser.events.data.microsoft.com/OneCollector/1.0/`, `mobile.events.data.microsoft.com` (strings in dist/extension.js) | C |
| Other network calls | None in extension code | C |
| Content Security Policy | `default-src 'none'; img-src ${cspSource} blob:; font-src ${cspSource}; style-src ${cspSource}; script-src 'nonce-${nonce}';` with random nonce, no inline script besides the nonce-protected one | C hexEditorProvider.ts |
| Workspace trust | Declared supported (untrusted) and virtual workspaces supported | C |
| Webview options | `enableScripts: true`, default local resource roots | C |
| Untrusted file handling | Files are only parsed as bytes; no execution. Regex search runs in the extension host (a pathological regex could stall it, I) | I |
| SECURITY.md | Standard Microsoft MSRC reporting text | C |
| Third party notices | ThirdPartyNotices.txt shipped | C |

## 7. Dependencies

Runtime (package.json dependencies):

| Library | Version | Licence | Use |
|---|---|---|---|
| react, react-dom | ^18.2.0 | MIT | webview UI |
| recoil | ^0.7.7 | MIT | state |
| @popperjs/core, react-popper | ^2.11.6, 2.3.0 | MIT | popovers (inspector hover, paste, settings) |
| @vscode/codicons | 0.0.27 | CC-BY-4.0 / MIT | icons |
| @vscode/extension-telemetry | 0.6.2 | MIT | telemetry |
| cockatiel | ^3.1.2 | MIT | bulkhead for diff and file handles |
| diff | ^5.2.0 | BSD-3-Clause | diff support |
| js-base64 | ^3.7.2 | BSD-3-Clause | Base64 paste and copy |
| vscode-webview-tools | ^0.1.1 | MIT | webview helpers |

Licences are from my knowledge of each package (ThirdPartyNotices.txt in the package has the authoritative list; I did not cross-check every row).

## 8. Known limitations and open issues

72 open issues on GitHub. Grouped, up to 15 per group:

| Theme | Issues |
|---|---|
| Missing editing features | #71 cut and insert data (20 comments), #50 binary templates (21), #587 copy as raw bytes, #576 go to next non-zero, #552 Ctrl+A select all, #569 default edit mode |
| Display and layout | #377 bytes per row above 32, #596 automatic width, #528 and #431 horizontal scroll or narrow layout, #578 text runs into hex view when file shorter than row, #456 extra rows when file length changes, #306 reduce line spacing, #121 does not reflow on font change, #162 vertical layout, #151 right-to-left, #44 byte grouping 1/2/4/8/16 |
| Colour and highlighting | #279 colourise hex data, #597 coloring, #419 dim zero bytes, #501 detect BOM, #132 header colours too loud, #112 highlight all matches |
| Decoded text and encodings | #186 change encoding, #572 UTF-8 text in decoded column, #332 glyphs for control characters, #556 decoded text splits lines wrong, #566 spaces in text view, #412 old JIS, #175 font setting for decoded text, #356 font size source |
| Data inspector | #518 show address of selected byte, #174 selection inspector, #536 show values of all selected bytes, #178 BE and LE at once, #409 Unicode names, #441 1x/2x/4x/8x units |
| Search | #179 numeric search, #177 4-bit wildcard, #116 replace with matched wildcards, #432 UTF-16 text search, #516 Up arrow in Ctrl+F |
| Compare and diff | #607 compare bugs, #577 cannot sync scroll, #526 locked scrolling in compare mode |
| Bugs and stability | #384 GDB data appears briefly then blank, #585 corruption saving on non-file schemes, #582 not refreshing for names with glob characters, #580 no notice of deleted file/media removal, #575 cursor resets after focus switch, #559 debug memory request on click, #440 cannot open after permission change, #439 Ctrl+G not working |
| Accessibility and input | #4 accessibility (12 comments), #99 cannot focus with keyboard, #128 navigation inconsistent with OS, #531 touch screen in VS Code Web, #146 gutter drag select |
| Integration | #283 configurable open-with action, #38 UI to return to normal view, #335 copy/paste within same editor, #562 encoding .hex files, #553 release latest features |

## 9. Anything unusual or unique

1. The published package lags the repo (no `copyType` setting, 2 years without a release while 72 issues stay open).
2. Only extension of the group with browser support (works in vscode.dev and github.dev) and a proper random-access reader for multi-gigabyte local files.
3. Opens debugger memory (`vscode-debug-memory`) as a live hex view, with `baseAddress` query support.
4. Byte-level diff mode runs a Myers diff in a worker and uses the built-in VS Code diff editor with the `hexdiff:` file system provider.
5. Wildcard hex search (`??`), regex in binary mode, multi-range selection from search results (Alt+Enter), and a 10,000 result cap.
6. Three data inspector placements (aside, hover, sidebar) and 26 data types including ULEB128, SLEB128, float16, bfloat16, GUID and five CJK encodings.
7. Insert mode, two-nibble typing with a visible half-typed byte, and hot-exit backups of unsaved edits.
8. The only telemetry in the group: a single `fileOpen` event with file size, to Microsoft endpoints.
9. The gear popup writes back to user settings, so UI changes persist.
