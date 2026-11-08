# Feature inventory: Compress Preview (bircni.compress-preview)

Source: Open VSX vsix 0.7.1 unpacked at work/bircni.compress-preview/extension (readme.md, changelog.md, package.json, dist/extension.js 600 KB bundle, dist/webview/content.html), GitHub API. Tags: [doc], [code], [inf].

## 1. Identity

| Field | Value | Source |
|---|---|---|
| Id | bircni.compress-preview | package.json |
| Display name | Compress Preview | package.json |
| Publisher | bircni | package.json |
| Version | 0.7.1 (2026-10-18) | package.json, changelog |
| VSIX size / files | 435,934 bytes / 15 files | download |
| Min VS Code | ^1.105.0 | package.json |
| Activation | onCustomEditor:compressPreview | package.json |
| Web extension | No (browser: none; main dist/extension.js uses node file APIs) | package.json |
| Capabilities | none declared (no untrustedWorkspaces, no virtualWorkspaces) | package.json |
| Licence | MIT | package.json |
| Released / updated | first release 2026-03-15; Marketplace lastUpdated 2026-10-18 | changelog, Marketplace API |
| Installs | about 1,040, rating 5.0 (2 ratings) | Marketplace API |
| Repo | https://github.com/bircni/compress-preview (2 stars, 0 open issues, MIT) | package.json, GitHub |

Changelog, last 12 months (changelog.md): 0.7.1 (2026-10-18) prompt to open large text previews of unknown size (#23), dependency updates; 0.7.0 (2026-08-13) 7z/xz/bzip2/zstd archive preview, retry with longer timeout and loaded count, extract selected in a single scan, bounded streaming text previews, multi-select and extract selection, virtualized archive table, keyboard navigation, merge/replace on extract-all conflict; 0.6.1 (2026-08-02) entry file name on text preview tabs (#16); 0.6.0 (2026-06-14) more zip extensions (#13), dependency security updates; 0.5.0 (2026-05-30) native table UI with codicons and resizable columns; 0.4.0 (2026-05-14), 0.3.0 (2026-04-02), 0.2.0 and 0.1.0 (2026-03-15) earlier work.

## 2. package.json contributes

Keys: configuration, customEditors. No commands, keybindings, menus, views, languages.

### Identity fields (package.json)
- name: compress-preview
- displayName: Compress Preview
- publisher: bircni
- version: 0.7.1
- license: MIT
- homepage: https://github.com/bircni/compress-preview
- engines: {'vscode': '^1.105.0'}; categories: ['Other', 'Visualization']; keywords: ['zip', 'tar', 'tgz', 'gzip', 'gz', '7z', 'xz', 'bzip2', 'bz2', 'zstd', 'zst', 'jar', 'apk', 'vsix', 'xpi', 'epub', 'docx', 'pptx', 'xlsx', 'odt', 'ods', 'odp', 'nupkg', 'preview', 'archive', 'vscode', 'unzip', 'viewer', 'files']
- extensionKind: None; capabilities: None; extensionDependencies: None; extensionPack: None
- repository: {'type': 'git', 'url': 'https://github.com/bircni/compress-preview'}; bugs: {'url': 'https://github.com/bircni/compress-preview/issues'}
- main: dist/extension.js; browser: None; activationEvents: ['onCustomEditor:compressPreview']
- contributes keys: ['configuration', 'customEditors']

### customEditors
|viewType|displayName|priority|selectors|
|--|--|--|--|
|compressPreview|Compress Preview|None|[{'filenamePattern': '*.zip'}, {'filenamePattern': '*.jar'}, {'filenamePattern': '*.apk'}, {'filenamePattern': '*.vsix'}, {'filenamePattern': '*.xpi'}, {'filenamePattern': '*.whl'}, {'filenamePattern': '*.war'}, {'filenamePattern': '*.ear'}, {'filenamePattern': '*.epub'}, {'filenamePattern': '*.docx'}, {'filenamePattern': '*.pptx'}, {'filenamePattern': '*.xlsx'}, {'filenamePattern': '*.odt'}, {'filenamePattern': '*.ods'}, {'filenamePattern': '*.odp'}, {'filenamePattern': '*.aar'}, {'filenamePattern': '*.crx'}, {'filenamePattern': '*.nupkg'}, {'filenamePattern': '*.cbz'}, {'filenamePattern': '*.kmz'}, {'filenamePattern': '*.ipa'}, {'filenamePattern': '*.appx'}, {'filenamePattern': '*.msix'}, {'filenamePattern': '*.tar'}, {'filenamePattern': '*.tgz'}, {'filenamePattern': '*.tar.gz'}, {'filenamePattern': '*.tbz2'}, {'filenamePattern': '*.tbz'}, {'filenamePattern': '*.tar.bz2'}, {'filenamePattern': '*.tar.bzip2'}, {'filenamePattern': '*.txz'}, {'filenamePattern': '*.tar.xz'}, {'filenamePattern': '*.tzst'}, {'filenamePattern': '*.tar.zst'}, {'filenamePattern': '*.tar.zstd'}, {'filenamePattern': '*.gz'}, {'filenamePattern': '*.bz2'}, {'filenamePattern': '*.bzip2'}, {'filenamePattern': '*.xz'}, {'filenamePattern': '*.lzma'}, {'filenamePattern': '*.zst'}, {'filenamePattern': '*.zstd'}, {'filenamePattern': '*.7z'}]|

### configuration
|key|type|default|enum|description|
|--|--|--|--|--|
|compress-preview.listTimeoutMs|number|10000||Maximum time in milliseconds to spend building the archive entry list before returning partial results. Increase for very large archives on slow disks.|
|compress-preview.watchArchiveFile|boolean|true||When enabled, the preview reloads automatically when the archive file changes on disk.|
|compress-preview.tempPreviewMaxAgeDays|number|7||Remove cached binary preview folders under the OS temp directory after this many days without use.|
|compress-preview.textExtensions|array|[]||Additional file extensions to treat as text previews (without dots, for example `toml`, `lock`).|
|compress-preview.maxTextPreviewBytes|number|2097152||Maximum decompressed size in bytes for text previews. Larger files prompt to extract or open once anyway. Set to `0` to disable the limit.|

<!-- counts commands=0 settings=5 editors=1 -->

### dependencies
{"dependencies": {"7z-iterator": "^2.2.13", "fzstd": "^0.1.1", "tar-stream": "3.2.2", "unbzip2-stream": "^1.4.3", "xz-compat": "^1.2.11", "yauzl": "3.4.0"}, "devDependencies_count": 26}

Full selector list (one customEditor, no explicit priority so default): *.zip *.jar *.apk *.vsix *.xpi *.whl *.war *.ear *.epub *.docx *.pptx *.xlsx *.odt *.ods *.odp *.aar *.crx *.nupkg *.cbz *.kmz *.ipa *.appx *.msix *.tar *.tgz *.tar.gz *.tbz2 *.tbz *.tar.bz2 *.tar.bzip2 *.txz *.tar.xz *.tzst *.tar.zst *.tar.zstd *.gz *.bz2 *.bzip2 *.xz *.lzma *.zst *.zstd *.7z [package.json].

## 3. File types and what the viewer shows

- 42 selector patterns covering ZIP-based (zip, jar, apk, vsix, xpi, whl, war, ear, aar, crx, nupkg, cbz, kmz, ipa, appx, msix, epub, docx, pptx, xlsx, odt, ods, odp), TAR (tar, tgz, tar.gz, tbz2, tbz, tar.bz2, tar.bzip2, txz, tar.xz, tzst, tar.zst, tar.zstd), single-file compressors (gz, bz2, bzip2, xz, lzma, zst, zstd) and 7z [package.json]. Note: .lzma is selected but the README format list omits it [code vs doc].
- Because docx/pptx/xlsx/epub are ZIP containers, installing this extension makes them open in the archive view instead of any other handler [inf]. No priority set, so VS Code may prompt for the editor.
- Single-file compressors (GZIP, BZIP2, XZ, Zstandard) show one decompressed entry [doc].
- View: tree table of the archive with folders and files, with columns Name, Size, Compressed, Modified, Kind (Text or Binary or Folder) [code content.html].

## 4. UI features (webview dist/webview/content.html and README)

- Toolbar and controls found in the webview: "Refresh", "Retry", "Expand all", "Collapse all", "Show" filter (Files / Folders), "Search files" box ("No matching archive entries for the current filter." empty state), select-all-visible checkbox, per-row checkbox, per-row buttons "Open", "Extract", "Copy path", toggle folder; resizable columns (Name, Size, Compressed, Modified, Kind) with aria-labels "Resize <col> column"; status text "Loading archive contents...", "Preparing archive", "Waiting for archive metadata..."; header "Archive contents", "Files", "Folders" counters; "Extract all", "Extract selected" ("Extract selected (N)") [code].
- Keyboard: arrow keys move focused row, Enter opens a file or toggles a folder, Space selects [doc README].
- Open behaviours: text-like files open in VS Code as read-only virtual documents with the entry file name on the tab; extensions in compress-preview.textExtensions are treated as text; binary entries are extracted into an OS temp cache (<tmp>/compress-preview/) and opened with VS Code's normal handling (images, PDFs etc. depend on other extensions) [doc].
- Text preview cap maxTextPreviewBytes (2 MB default, 0 disables) with a prompt "extract or open once anyway" [doc].
- Extract one, selected entries (single scan), or all; when the destination folder exists: merge conflicting files, replace the folder after a warning, or choose another location (showOpenDialog folder picker and showWarningMessage) [doc, code].
- Large archives: partial results after listTimeoutMs (10 s default) with Retry that uses a longer timeout and reports how many entries loaded; table rows virtualised [doc].
- Auto reload when the archive file changes (watchArchiveFile) [setting].
- Cache pruning: temp preview folders deleted after tempPreviewMaxAgeDays (7) without use [setting].
- Nested archives: not mentioned; an archive inside an archive is just a binary entry that would be extracted to temp and opened with whatever handles it [inf].
- Passwords: password-protected 7z archives are not supported [doc]; the bundled yauzl reports "encrypted entries" errors for zip [code]. No password prompt found [code grep].
- Status bar: none. Localisation: none (English strings only) [code].

## 5. Editing, save, limits

- Read only; extraction is the only write. Extract-all conflict handling as above.
- Limits: list timeout 10 s, text preview 2 MB, temp cache 7 days; memory via streaming iteration for tar/zst/xz/bz2 [doc].

## 6. Security and privacy

- Telemetry: none found (grep for telemetry, fetch, http.get, XMLHttpRequest in dist/extension.js returned no calls) [code].
- Network: none; URLs in the bundle are comments from bundled libraries [code].
- CSP in the webview: default-src 'none'; script-src 'unsafe-inline' and the webview source; style-src 'unsafe-inline' and the source; font-src source [code content.html]. No img-src or connect-src, so no network or remote images.
- Path traversal protection: the code throws "Unsafe archive entry path: <name>" and "Unsafe extraction target path: <path>" before writing [code]. This addresses zip-slip.
- Workspace trust: no declaration, extension runs in untrusted workspaces by default only if VS Code allows (no capability flag, so VS Code treats it as unsupported in restricted mode) [inf].
- Hostile archives: bounded text preview, list timeout and virtualised UI limit zip-bomb impact on the UI; extraction itself has no documented size cap [inf].
- SQL: not applicable.

## 7. Dependencies (package.json dependencies)

| Library | Version | Use |
|---|---|---|
| yauzl | 3.4.0 | ZIP reading |
| tar-stream | 3.2.2 | TAR reading |
| 7z-iterator | ^2.2.13 | 7z reading |
| xz-compat | ^1.2.11 | XZ/LZMA |
| unbzip2-stream | ^1.4.3 | BZIP2 |
| fzstd | ^0.1.1 | Zstandard |
| codicons (bundled font) | in dist/webview | icons |
26 devDependencies (oxlint, oxfmt, vitest, Playwright, knip) | build and tests |
Licences of the libraries are not shipped as files in the vsix [code listing].

## 8. Known limitations and open issues

GitHub open issues: none open (repo stats line):

stars=2 open_issues=0 pushed=2026-10-18T11:23:52Z license=MIT archived=false

Documented limitations: read-only; password-protected 7z not supported; folders cannot be opened; very large archives show partial list first; binary preview needs temp extraction [doc readme Notes].

## 9. Unusual or unique

- Covers ZIP, TAR (all compressions), 7z, XZ, BZIP2, Zstd in one viewer, plus office/epub containers.
- Extract-all merge/replace conflict dialog.
- Virtualised table with keyboard navigation and resizable columns.
- Very young project (first release 2026-03-15) with heavy test infrastructure (Vitest, Playwright, extension-host tests).
