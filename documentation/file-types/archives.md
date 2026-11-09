# Archives: ZIP and relatives, TAR, GZ, ZST, XZ, BZ2, 7Z, RAR, CAB

Part of the [File Types Reference](../File-Types-Reference.md). Terms are in the [Glossary](../Glossary.md) (zip bomb, hostile file, read-only after unlock). Sources are named in brackets.

Twenty-one extensions open in one archive viewer (id archive, pane zip-viewer): `.zip`, `.jar`, `.war`, `.apk`, `.vsix`, `.whl`, `.nupkg`, `.xpi`, `.tar`, `.gz`, `.tgz`, `.7z`, `.rar`, `.cab`, `.xz`, `.txz`, `.bz2`, `.tbz2`, `.tbz`, `.zst`, `.tzst` (see src/webview/zipView.js, archiveCore.js). An archive is a file that holds other files. The viewer only lists and previews entries: nothing is ever extracted to disk, no entry is run, and symbolic links are shown but never followed.

## What you see {#view}

| Control or panel | Id | What it does |
|---|---|---|
| Back | zip-back | Goes up one level after you opened an archive inside an archive. Hidden at the top level. |
| Breadcrumb | zip-crumb-path | The chain of archive names, joined with " > ", shown from the second level on. |
| Status line | zip-status, zip-status-text | "Reading the archive..." (with "N%" for zstd and gzip streams), with a Cancel button while a 7z, RAR, CAB, XZ or BZ2 file is being opened. |
| Cancel | zip-cancel | Stops reading and closes the worker. |
| Notice | zip-notice | A note under the status: "This archive is encrypted. Passwords are not supported in this version." |
| File tree | zip-tree | An alphabetical list of all entries. Folders are labels; every file is a real button, so the keyboard and screen readers reach all of them. Indentation is 12 pixels per level. A file row shows its name, then size (B, KB, MB or GB) and date (year-month-day) when known. The selected row has `aria-current="true"`. |
| Badges | | "symlink", "unsafe path" (a path that climbs out of its folder or starts at the root), "duplicate name" (only the first can be opened). |
| Preview pane | zip-content-preview | Empty at first. Selecting a file shows it here. |
| Text preview | zip-text-preview, zip-code-block | The first 256 KB of the entry, shown as UTF-8 text and cut to 50,000 characters, followed by "--- PREVIEW TRUNCATED ---" when anything was cut. An entry that is not text looks like garbled text, because every entry that is not a listed picture type is decoded as UTF-8. |
| Image preview | zip-image-preview | PNG, JPEG, GIF, SVG and WebP entries up to 20 MB are drawn as pictures. |
| Entry notes | zip-entry-note, zip-entry-note-text | "This item is a symbolic link. It is shown but never followed.", "This item is a special file and has no content to preview.", "This name appears more than once in the archive. Only the first item can be opened.", "This item is an archive. Open it here to browse its contents." |
| Open as archive | zip-open-nested | Opens a nested archive as a new level (up to 3 levels deep). |

Keyboard: Tab to the tree, Enter or Space on a file button to select. There are no shortcuts of the viewer's own.

## Formats {#formats}

| Format | How it is read | Notes |
|---|---|---|
| ZIP, JAR, WAR, APK, VSIX, WHL, NUPKG, XPI | JSZip | These are all ordinary zip files with other names. |
| TAR | The viewer's own reader | Handles long names (extended headers) and checks each header's checksum. Errors: "This file is not a valid tar archive", "The archive has no entries". |
| GZ, TGZ | Built-in gzip | The file is inflated (at most 100 MB). If the result is a tar, its entries are listed. If not, the inflated file is opened as the file it is, under its name without `.gz`, in its own viewer or the preview page. Errors: "This gzip file is damaged or incomplete", "The decompressed file is larger than 100 MB". |
| ZST, TZST | fzstd | Inflated at most 64 MB. Tar inside is listed; otherwise opened like a gzip. Errors: "This file expands to more than 64 MB and is too big to open here", "This zstd file is damaged or incomplete." |
| 7Z, RAR, CAB, XZ/TXZ, BZ2/TBZ2/TBZ | libarchive 3.7.2 compiled to WebAssembly, in a worker started from a blob | The worker can be ended at any time. A single compressed file that is not a tar (`.xz`, `.bz2`) is refused: "This is a single compressed file, not a tar archive. Opening single .xz and .bz2 files is not supported in this version." An empty or unreadable list: "This archive is empty, damaged, or uses a feature the viewer cannot list." |
| Password-protected ZIP | The viewer's own decryption | See Passwords. |

The kind is decided by the content (signatures for gzip, 7z, rar, xz, zstd, cab, bzip2, tar at byte 257, and zip), not by the name (see src/webview/formats.js).

## Limits {#limits}

| Limit | Value | At the cap |
|---|---|---|
| Archive file | 200 MB for the libarchive formats; 200 MB for the viewer's parsers; plus `maxFileSizeMB` | "This archive is larger than 200 MB and is too big to open here" |
| Entries | 5,000 for tar, the libarchive formats (7z, rar, cab, xz, bz2) and archives opened inside another archive | "This archive has more than 5000 entries". A top-level ZIP is read by JSZip, which lists every entry; the viewer code does not count them (verified by reading src/webview/zipView.js `render`). |
| Sum of declared sizes | 1,024 MB for the libarchive formats and for archives opened inside another archive | "This archive expands to more than 1024 MB and is too big to open here" (zip bomb guard; checked before inflating). A top-level ZIP is not summed; its entries are inflated one at a time, and only up to the preview limits. |
| One entry read for preview | 32 MB for libarchive formats, 256 KB text, 20 MB images | "This item is N MB, over the 32 MB limit for opening items inside an archive"; "An item inside this archive is too large to read" |
| Nested archive | 64 MB per level, 3 levels | "Archives are nested too deeply to open here" |
| Open and read time (libarchive formats) | 30 seconds each | "Reading this archive took too long, so it was stopped. It may be a decompression bomb." |
| Entry name | 1,024 characters, control and direction characters made visible | Names are cut with "..." |
| Damaged archive | | "This archive is damaged or incomplete." "This item could not be read. The archive may be encrypted (passwords are not supported) or damaged." "This archive uses a feature the viewer does not support." |

## Passwords {#passwords}

- **ZIP.** A password prompt appears (title "This zip archive is password-protected"). Supported: traditional ZipCrypto and WinZip AES (128, 192 and 256 bit; AE-1 and AE-2). Not supported: zip64 archives with a password ("This archive uses the zip64 format with a password, which Ultimate Viewer cannot open yet."), and PKWARE "strong encryption". The password is verified on the first (smallest) encrypted entry; a later entry that does not decrypt ends in a message. After unlocking, the viewer shows "Opened with a password. Read-only: saving would remove the protection." Cancelling shows "This zip archive is password-protected and no password was entered. Reopen the file to try again, or extract it with the password in another app to view the files here." (see src/webview/cryptoZip.js, passwordFlow.js, protection.js).
- **7Z and RAR.** Passwords are not supported. An encrypted archive lists its entries (when its names are readable) with the notice "This archive is encrypted. Passwords are not supported in this version."; reading an entry fails with "This item could not be read. The archive may be encrypted (passwords are not supported) or damaged."

## Other behaviour {#other}

- **View or edit.** Read only. **Print.** Not available. **Export.** None.
- **Go to a place and Copy link.** `#entry=src/a.txt` selects and previews the entry; a missing one says "Could not find {name} in this archive." Copy link gives the selected entry.
- **Ask AI.** Selected text from the preview with the entry name.
- **Hidden-content scan.** Only the list of names: hidden (dot) entries, paths that climb out of the folder or start at the root and links that do the same, nested archives, very long names, control, invisible and direction characters in names, duplicate names, encrypted entries. Not covered: the contents of any entry (including nested archives) and look-alike letters in names. At most 5,000 entries (see src/webview/hidden/archiveScan.js).
- **Review changes.** By entry name and size ("Changed entries") for zip, tar, gz and 7z; other archive kinds compare as bytes.
- **Headless extraction.** ZIP, TAR and GZ: entry names, and the text of one named entry (with a compression ratio check and no nested archives or passwords). 7Z: "7-Zip archives cannot be listed by the headless extractor yet". RAR, CAB, XZ, BZ2 and ZST: only identified by signature with a hex preview (see src/extract/extractors/archive.ts, binary.ts).
- **Live refresh and remembered place.** The open levels are not remembered across a hidden tab (the generic scroll position is).
- **Languages.** English and Bengali, including the status and error messages above.
- **Known limits.** No extraction to disk, no search inside, no sorting options, no archive creation or editing, no support for ISO, DMG, DEB, RPM or Zip64 with passwords.

## Search and extraction {#extract}

Also opened as zip: `.ear`, `.aar`, `.crx`, `.cbz`, `.kmz`, `.ipa`, `.appx`, `.msix` (see src/webview/zipView.js). A `.crx` starts with a "Cr24" header before the zip; the viewer detects it by name and marker.

The archive side panel has a search box (`#zip-search`), a checkbox on every row, and the buttons Extract selected, Extract all and Cancel (see src/webview/archiveExtractUi.js). The pure rules are in src/webview/archiveExtractCore.js and, on the host, src/archivePaths.ts and src/archiveExtract.ts.

- Which entries: checked rows (a checked folder means all files under it), else the highlighted row, or all files. Folders, symbolic links, special files, repeated names and unsafe names are not sent and are listed as skipped.
- Unsafe names (checked again on the host): empty, absolute (`/x`, `\x`, `C:`), any `..` part (also with backslashes), control or direction-override characters, characters Windows forbids, reserved device names, names ending in a dot or space, parts over 255 characters, paths over 1,024 characters or 64 deep. Names that differ only by case count as the same name.
- Limits: 5,000 entries, 64 MB per entry, 256 MB per request (the "maximum file size" setting also applies), 30 seconds per entry read as for previews.
- Where: one file asks with a Save dialog. Several files ask for a folder, then write into `<folder>/<archive name>/`. If that folder exists and has content, a modal asks Merge (other files stay, same names are overwritten) or Replace (the old folder is moved to the trash first); Cancel writes nothing.
- On disk: the host checks every folder on the way and the target; a symbolic link or a file in the way skips that entry. The reply `extractResult` always arrives, with the count written, the count skipped and the first 20 reasons.
- Tests: `test/archivePaths.test.ts`, `test/gapA.test.js`, `test/e2e/gap-a.e2e.mjs` and the real-editor test "Archive extraction in the real editor".
- Not built: expand all, collapse all, copy path, resizable columns, extracting from inside a password-protected archive, opening an entry in its own viewer.
