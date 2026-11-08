# slevesque.vscode-hexdump (hexdump for VSCode) feature inventory

Source of facts: Marketplace 1.8.1 package unzipped to work/slevesque.vscode-hexdump/x/extension and the MIT-licensed repo stef-levesque/vscode-hexdump cloned to work/slevesque.vscode-hexdump/repo (src has 5 TypeScript files, about 1,000 lines). Tags: D documented, C found in code, I inferred. Paths relative to work/slevesque.vscode-hexdump/.

This extension is a very different design from the other four: there is no webview and no custom editor. It renders a read-only virtual text document with the `hexdump:` URI scheme (a `TextDocumentContentProvider`), colours it with a TextMate grammar, and adds hover, commands and decorations on top.

## 1. Identity

| Item | Value | Source |
|---|---|---|
| Marketplace id | slevesque.vscode-hexdump (not on Open VSX: Open VSX API returned nothing) | C |
| Display name | hexdump for VSCode | C package.json |
| Publisher | slevesque (Stef Levesque) | C |
| Version | 1.8.1 | C |
| VSIX size | 1,735,244 bytes (mostly bundled node_modules, 231 files) | C |
| File count | 231 | C |
| Min VS Code engine | ^1.17.0 (from 2017) | C |
| Activation events | `*` (starts on VS Code launch) | C |
| Browser / web extension | No (uses `fs` directly) | C |
| Workspace trust | not declared | C |
| Licence | package.json says `LICENSE.md`; GitHub detects MIT | C, C GitHub API |
| Last update | Marketplace lastUpdated 2020-09-11; repo last push 2021-12-21 | C |
| Repo | https://github.com/stef-levesque/vscode-hexdump (136 stars, 21 open issues) | C |
| Marketplace stats (2026-11-08) | 438,850 installs, rating 4.70 from 37 ratings | C |
| Changelog, last 12 months | None. Latest entry 1.8.0 on 2020-09-10 (fix update on save and on file change, #17 #66 #67) | C CHANGELOG.md |

Older changelog highlights: 1.7.0 (2018) copy selection in different formats, multi-byte edit, fix export, search a HEX string; 1.6.0 split code, better large-file handling, `maxLineCount` replaced by `sizeDisplay`; 1.4.0 hexy 0.2.10, nibbles can be 8; 1.3.0 colourise modified bytes; 1.2.x UNC path support, optional button, toggle between file and hexdump, hover selection as string, search string; 1.1.4 split Save and Export, "(modified)" in the status bar.

## 2. package.json contributes

### 2.1 customEditors

None.

### 2.2 Languages and grammars

| Item | Value |
|---|---|
| Language | id `hexdump`, extension `.hexdump` |
| Grammar | scopeName `source.hexdump`, path ./syntaxes/hexdump.tmLanguage (colours offsets, hex groups, ASCII column) |

The file extension `.hexdump` is appended to the real path to create the virtual URI, which lets VS Code pick the `hexdump` language id (C extension.ts hexdumpFile).

### 2.3 Commands (declared 18, plus 1 registered but not declared)

All commands except the first three have `when: editorLangId == hexdump`.

| Command id | Title | Keybinding | Menus |
|---|---|---|---|
| hexdump.hexdumpFile | Show Hexdump | none in the manifest (README wrongly lists Ctrl+Shift+Alt+H for it) | Explorer context, editor title context, editor title bar icon (when `hexdump:btnEnabled` and the resource is a `file` or `hexdump` scheme; toggles between file and hexdump) |
| hexdump.hexdumpPath | Show Hexdump from a path | none | Command Palette; also the fallback when no editor is active |
| hexdump.hexdumpOpen | Show Hexdump for a file selected in an Open dialog | Ctrl+Shift+Alt+H (Cmd+Shift+Alt+H on Mac) | Command Palette |
| hexdump.editValue | Edit Value Under Cursor | Shift+Enter (`editorTextFocus && editorLangId == hexdump`) | Editor context menu, Command Palette |
| hexdump.gotoAddress | Go to Address... | Ctrl+G | Editor context menu, Command Palette |
| hexdump.exportToFile | Export to Binary File... | Ctrl+Shift+S, Cmd+Shift+S | Editor context menu, Command Palette |
| hexdump.toggleEndian | Toggle Between Little and Big Endian | Shift+Alt+Ctrl+E, Shift+Alt+Cmd+E | Editor context menu, Command Palette |
| hexdump.searchString | Search a string in the file | Ctrl+F, Cmd+F | Editor context menu, Command Palette |
| hexdump.searchHex | Search a HEX string in the file | Alt+Ctrl+F, Alt+Cmd+F | Editor context menu, Command Palette |
| hexdump.copyAsFormat | Copy the selection in a specific format | Alt+Ctrl+C, Alt+Cmd+C | Editor context menu, Command Palette |
| hexdump.copyAsText | Copy the buffer selection as text | none | Command Palette |
| hexdump.copyAsC | Copy the buffer selection as C source | none | Command Palette |
| hexdump.copyAsGolang | Copy the buffer selection as Go source | none | Command Palette |
| hexdump.copyAsJava | Copy the buffer selection as Java source | none | Command Palette |
| hexdump.copyAsJSON | Copy the buffer selection as JSON | none | Command Palette |
| hexdump.copyAsBase64 | Copy the buffer selection as Base64 | none | Command Palette |
| hexdump.copyAsHexString | Copy the buffer selection as a hexadecimal string | none | Command Palette |
| hexdump.copyAsLiteral | Copy the buffer selection as a string literal | none | Command Palette |
| hexdump.copyAsIntelHex | Copy the buffer selection as Intel Hex | none | Command Palette |
| hexdump.save (not declared in package.json) | Save file | Ctrl+S, Cmd+S (when `editorLangId == hexdump`) | registered in code only; not in the Command Palette |

Total: 19 commands declared in package.json plus `hexdump.save` registered in code = 20. Sixteen of the declared ones carry `when: editorLangId == hexdump`; hexdumpFile, hexdumpPath and hexdumpOpen do not.

### 2.4 Keybindings (9)

Ctrl+Shift+Alt+H (hexdumpOpen), Shift+Enter (editValue), Ctrl+G, Ctrl+Shift+S, Ctrl+S (save), Shift+Alt+Ctrl+E, Ctrl+F, Alt+Ctrl+F, Alt+Ctrl+C. Seven have a Mac Cmd variant (all except Shift+Enter and Ctrl+G). The README says Ctrl+Shift+Alt+H runs `hexdumpFile`, but the manifest binds it to `hexdumpOpen` (documentation mismatch, C versus D). Note that Ctrl+F, Ctrl+G, Ctrl+S and Ctrl+Shift+S are overridden only while a hexdump document has focus.

### 2.5 Menus

| Menu | Entries |
|---|---|
| explorer/context | Show Hexdump |
| editor/title/context | Show Hexdump |
| editor/title | Show Hexdump icon (two entries: for `file` scheme and for `hexdump` scheme, both gated on `hexdump:btnEnabled`) with light and dark icons (media/hex-icon.svg, hex-icon-dark.svg) |
| editor/context | Edit Value, Go to Address, Search String, Search Hex, Export, Toggle Endian, Copy as Format (all when `editorLangId == hexdump`) |
| commandPalette | all 16 hexdump-language commands |

### 2.6 Views

None.

### 2.7 Configuration (12 settings)

| Key | Type | Default | Enum | Description |
|---|---|---|---|---|
| hexdump.littleEndian | boolean | true | | Default endianness (true little, false big) |
| hexdump.nibbles | number | 2 | 2, 4, 8 | Nibbles per group (2 = bytes, 4 = 16-bit words, 8 = 32-bit words) |
| hexdump.uppercase | boolean | true | | Hex digits in uppercase |
| hexdump.width | number | 16 | 8, 16, 32 | Bytes per line |
| hexdump.showOffset | boolean | true | | Show offset header line |
| hexdump.showAddress | boolean | true | | Show address at the start of each line |
| hexdump.showAscii | boolean | true | | Show the ASCII section |
| hexdump.showInspector | boolean | true | | Hex Inspector on hover |
| hexdump.sizeWarning | number | 5242880 | | Warn if the file is larger than this many bytes |
| hexdump.sizeDisplay | number | 5242880 | | Maximum buffer size to display |
| hexdump.charEncoding | string | utf-8 | any iconv-lite encoding | Source character encoding used for the hover string and search |
| hexdump.btnEnabled | boolean | true | | Show the Hexdump title bar button |

Changing any setting re-renders open hexdump documents (C updateConfiguration).

## 3. File types opened and what the viewer shows

| File type | Mechanism | What is shown |
|---|---|---|
| Any file on disk (`file:` scheme) | command, explorer or title bar button creates `hexdump:` URI = real path + `.hexdump` | A text document: optional header row "Offset: 00 01 02 ...", then rows of address, hex groups and an ASCII column rendered by the `hexy` library |
| `.hexdump` extension | language id `hexdump` | syntax colouring only; the file on disk named `*.hexdump` is plain text unless it is a virtual hexdump URI |
| Network paths (UNC) | supported since 1.2.2 | same |

The hexdump document is a virtual read-only text document. All edits go through the Edit Value command, not typing.

## 4. UI features

### 4.1 Display

| # | Feature | Detail |
|---|---|---|
| F1 | Hexdump text view | one virtual document per file, uses the VS Code text editor (selection, scrolling, minimap, find in the normal sense are VS Code's, except Ctrl+F is overridden) |
| F2 | Offset header | "  Offset: 00 01 02 ..." line, hex numbers per byte column (setting) |
| F3 | Address column | 8 hex digits per row (setting `showAddress`) |
| F4 | Hex groups | 2, 4 or 8 nibbles per group (`nibbles`) |
| F5 | Upper or lower case hex | setting |
| F6 | Width 8, 16 or 32 bytes per line | setting |
| F7 | ASCII column | setting; shown by hexy annotate "ascii" |
| F8 | Size guard | if the file is above `sizeWarning` the user sees "File might be too big, are you sure you want to continue?" with an "Open" button; only the first `sizeDisplay` bytes are rendered and the footer text "(Reached the maximum size to display. You can change "hexdump.sizeDisplay" in your settings.)" is added; cancel shows "(hexdump cancelled.)" |
| F9 | Syntax colouring | TextMate grammar source.hexdump |
| F10 | Selection mapping | selecting bytes in the hex area highlights the same bytes in the ASCII area and the reverse (bordered decoration, blue overview ruler mark, light and dark colours) |
| F11 | Modified bytes highlight | edited bytes get a decoration until saved or exported |
| F12 | Status bar item | text "hex" (little endian) or "HEX" (big endian), tooltip "Little Endian" or "Big Endian", " (modified)" appended when dirty; only visible in hexdump editors |
| F13 | Title bar button | hex icon, toggles between the file and its hexdump (when the file is open in another visible editor it is revealed) |
| F14 | Explorer context "Show Hexdump" | |
| F15 | Prefill | Show Hexdump from palette uses the active file |
| F16 | Header and tail text | see F8 |

### 4.2 Hex Inspector (hover provider)

Hovering a byte in the hex area shows a hover with this content (C src/hoverProvider.ts), formatted in the hexdump language:

| # | Row |
|---|---|
| H1 | Title "Hex Inspector" with "Little Endian" or "Big Endian" |
| H2 | Address: 0x%08X |
| H3 | Selection: 0xSTART - 0xEND (when hovering inside a selection) |
| H4 | Int8 and Uint8 |
| H5 | Int16 and Uint16 |
| H6 | Int32 and Uint32 |
| H7 | Int64 (via the `long` library) |
| H8 | Uint64 |
| H9 | Float32 |
| H10 | Float64 |
| H11 | "String (charEncoding):" decoded text of the selected bytes through iconv-lite when the cursor is inside a selection |

Eight bytes are read from the offset. Disabled by `hexdump.showInspector`. Known bug: Int64 and Uint64 labels flipped (issue #82).

### 4.3 Commands in use

| # | Feature | Detail |
|---|---|---|
| C1 | Show Hexdump | from explorer, tab or title bar |
| C2 | Show Hexdump from a path | input box "File path" placeholder "filepath" |
| C3 | Show Hexdump for an Open dialog | native open dialog |
| C4 | Edit Value Under Cursor | input box "Enter value in hexadecimal" prefilled with the current byte as `%02X`; accepts several bytes separated freely, with or without `0x` (e.g. `0xDE AD BE EF`), writes them from the cursor offset, silently ignores input that would pass the end of the file |
| C5 | Go to Address | input box "Enter value in hexadecimal", placeholder "address", prefilled with current offset `%08X`; moves the cursor to the middle of the byte and reveals it |
| C6 | Export to Binary File... | native Save dialog, writes the edited buffer to a chosen path |
| C7 | Save | Ctrl+S writes the buffer back to the original file, clears the modified state and refreshes; status bar message "Hexdump: exported to <path>" for 3 seconds; on failure "Hexdump: ERROR ..." |
| C8 | Toggle endianness | flips `hexdump.littleEndian` in settings and updates the status bar |
| C9 | Search a string | input box "Enter string to search"; searches the buffer from the cursor with the configured encoding; status bar message "string not found" |
| C10 | Search a HEX string | input box "Enter HEX string to search"; converts pairs of digits to bytes; searches from the cursor; "HEX string not found" |
| C11 | Copy As: Text | decoded buffer text |
| C12 | Copy As: C | `unsigned char rawData[len] = {0x.., ...}` with a header comment "Generated by vscode-hexdump", CRLF on Windows |
| C13 | Copy As: Golang | `var RawData = []byte{...}` with header comment |
| C14 | Copy As: Java | `byte rawData[] = {...}` with header comment |
| C15 | Copy As: JSON | `JSON.stringify(buffer)`, which yields `{"type":"Buffer","data":[...]}` (I, from Node Buffer behaviour) |
| C16 | Copy As: Base64 | |
| C17 | Copy As: HexString | continuous lowercase hex string (`buffer.toString('hex')`) |
| C18 | Copy As: Literal | `\xDE\xAD...` style escaped bytes |
| C19 | Copy As: IntelHex | Intel HEX records, address of the selection start (0 if no selection) via nrf-intel-hex |
| C20 | Copy As quick pick | Text, C, Golang, Java, JSON, Base64, HexString, Literal, IntelHex |
| C21 | Live refresh | an `fs.watch` listener (100 ms debounce) reloads the buffer, discards edits and re-renders when the file changes on disk; issue #79 reports it can fail |

### 4.4 Keyboard shortcuts

Only the VS Code keybindings in 2.4. There are no in-editor keys other than normal VS Code text navigation.

## 5. Editing features, save behaviour, size limits

| Topic | Finding | Source |
|---|---|---|
| Edit | Overwrite only: the Edit Value command replaces 1 to N bytes at the cursor. No insert, no delete, no append, no undo or redo (the text document itself is not edited; changes live in an in-memory buffer) (I for undo) | C extension.ts |
| Save | Ctrl+S writes the whole buffer back with `fs.writeFile`; Export writes to another path | C |
| Large files | The entire file is read into memory with `fs.readFileSync`. Display is cut at `sizeDisplay` (5 MB) and warns above `sizeWarning` (5 MB). Edits beyond the displayed range are possible only via hover offsets within the shown part | C util.ts, contentProvider.ts |
| Buffer cache | A dictionary keyed by physical path; two hexdumps of files with the same name in different folders are fine, but of the same path in different workspaces collide (#59 reports same-name problem) | C, issue |
| File watching | `fs.watch` with debounce; replaces the cached buffer | C |

## 6. Security and privacy

| Topic | Finding | Source |
|---|---|---|
| Telemetry | None. No telemetry package or calls | C grep |
| Network calls | None. The only URL in the source is a comment in the generated "Copy As" header | C |
| Content Security Policy | Not applicable, no webview | C |
| Workspace trust | not declared; file access through `fs` means an untrusted workspace should not run it (I) | I |
| Activation | `*` runs at start-up in every workspace | C |
| Process spawning | `clipboardy` 1.2.3 spawns native clipboard helpers (pbcopy, xclip, clip.exe) through `execa`; copies in "Copy As" commands use it instead of the VS Code clipboard API | C package.json, node_modules |
| Untrusted file handling | The file is read as bytes and shown as text; no parsing or execution. Very large input is capped at 5 MB for display but still read fully into memory | C |
| Known crash | Issue #80 "Maximum call stack size exceeded" | issue |

## 7. Dependencies (from the bundled node_modules)

| Library | Version | Licence | Use |
|---|---|---|---|
| hexy | 0.2.11 | MIT | text hexdump formatting |
| iconv-lite | 0.4.24 | MIT | decode selection to string, search encoding |
| clipboardy | 1.2.3 | MIT | clipboard writes (spawns native tools) |
| execa | 0.8.0 (transitive) | MIT | process spawning for clipboardy |
| nrf-intel-hex | 1.3.0 | BSD | Intel HEX output |
| sprintf-js | 1.1.2 | BSD-3-Clause | number formatting |
| long | 4.0.0 | Apache-2.0 | 64-bit integers |
| others (cross-spawn, which, shebang-*, strip-eof, lru-cache, yallist, pseudomap, safer-buffer, arch, get-stream, is-stream, isexe, npm-run-path, p-finally, path-key, signal-exit) | transitive | various | support for clipboardy and execa |

## 8. Known limitations and open issues

21 open issues on GitHub (all listed):

| Theme | Issues |
|---|---|
| Live update and caching | #77 "File Cashing" (stale content), #79 cannot refresh when file updates, #59 two hexdumps for different files with the same name |
| Editing | #26 inline editing, #73 deleting hex values, #38 add and delete bytes, words and so on, #52 GHex-like functionality |
| Display and encoding | #85 change encoding of hexdump, #84 readable C0 control characters, #78 BOM shown on empty file, #74 customised width, #83 hex details page suggestions |
| Data inspector and correctness | #36 data inspector request, #82 Int64 and Uint64 flipped, #80 RangeError maximum call stack size exceeded |
| Search | #68 search begins at the cursor and does not wrap |
| Features requested | #70 colour highlighting, #44 diff compare, #41 Intel HEX files |

Limitations from code: no wrap-around search, no undo, whole file loaded in memory, no insert or delete, display capped at 5 MB, no web support, activation on `*`.

## 9. Anything unusual or unique

1. No webview and no custom editor: the hexdump is a virtual text document, so users keep VS Code's own text features (selection, scrolling, split, minimap) and themes, at the cost of custom UI.
2. Widest range of copy formats among the five extensions: 9 formats including Intel HEX, JSON, Go, Java, C, Base64.
3. Hover-based Hex Inspector with a string decode in a selectable character encoding (any iconv-lite encoding).
4. Number grouping of 2, 4 or 8 nibbles and widths of 8, 16 or 32 bytes (the Microsoft hex editor allows 1 to 32 bytes but has no grouping).
5. Selection mirroring between the hex area and ASCII area through text decorations.
6. Toggle button between the file and its hexdump, and a status bar "hex"/"HEX" endian indicator.
7. Overrides Ctrl+S, Ctrl+Shift+S, Ctrl+F, Ctrl+G inside hexdump documents (VS Code core commands are replaced while the hexdump language is active).
8. Package still declares a 2017 engine and a 2020 release, so it is a candidate for being treated as legacy.
