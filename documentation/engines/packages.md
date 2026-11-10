# Packages and disk images engine

This engine opens installers, packages and disk images for reading. It never installs, mounts, runs or extracts anything. It lists what the file says it contains and states plainly which parts it did not decode.

## What it opens

| Extension | What is shown | Not decoded |
|---|---|---|
| iso | Volume name, size, dates, publisher, the full folder tree (Joliet long names when present, otherwise ISO 9660 names) | File contents, Rock Ridge, El Torito boot details |
| img | A raw ISO is shown like an iso. Otherwise the boot sector: FAT12/16/32 details, the FAT12/16 root directory (short names), MBR and GPT partition tables | Files inside partitions, the FAT32 tree |
| dmg | The UDIF trailer, the partition list from the property list, or the volume header of a raw HFS+ image | File lists (the data is in compressed chunks) |
| snap | The SquashFS superblock: version, compression, block size, counts, dates | The file listing (the tables are compressed) |
| rpm | Header tags: name, version, architecture, summary, license, file list with sizes and modes, requires, provides | The payload, scripts, signatures |
| gem | The gemspec fields (name, version, authors, license, dependencies) and its file list | The packed source (data.tar.gz) |
| msi | Summary information, the table list with column names, the Property table (ProductName, ProductVersion and the rest) | Rows of other tables, the cabinet, custom actions |
| asar | The JSON header, the file list with sizes and flags, text previews of up to 20 small text entries | Integrity hashes, binary entries |
| pak | The resource table: id, offset, size and a guess at the kind (versions 3, 4 and 5) | Resource contents |
| pkg | The xar table of contents: paths, types and sizes | Payload, Bom, scripts, signatures |
| rdb | Redis dump version, header fields, key counts per database, key types, a sample of 100 key names | Values, streams and modules (reading stops there and says so) |
| nib | A NSKeyedArchiver binary property list: object classes and strings. A compiled NIBArchive: header counts and readable text. An XML nib: custom class names | The object graph and view hierarchy |
| scpt | The type (compiled AppleScript or plain text) and the readable strings found in the file | The byte code; the script is never run |
| aab, egg | Open in the archive viewer (both are zip files) | Same as zip |

## Limits

- Files above 512 MB are refused with a message.
- Tables show up to 5000 rows, drawn 500 at a time with a "Show more" button and a filter box. The total is always shown and a cut-off is stated.
- An ISO listing stops at 20000 entries and follows folders at most 16 levels deep; a folder that loops back is visited once.
- Decompression (gem metadata, xar table of contents) stops at 32 MB of output.
- Strings recovered from nib and scpt files: at most 500, scanned in the first 16 MB.
- Property list parsing stops at 300000 objects or 32 levels of nesting.

Every read is bounds checked. A file that is cut off or malformed ends in a message that names what is wrong, never in a blank page. Names from the file are shown as text and control characters are replaced with spaces.

## Settings and commands

None of its own. The usual "Choose File Types" command lists these extensions under "Packages and disk images" (aab and egg sit under Archives). Opening a file with the text editor instead works through the normal switch button.

## Code map

All files are in `src/webview/engines/packages/`. Each parser is a small module that runs in the webview and in Node tests.

- `pkgUtil.js`: limits, bounds-checked reader, text helpers, capped inflate, result model.
- `pkgDisk.js`: iso, img, dmg, snap.
- `pkgLinux.js`: rpm, gem.
- `pkgMsi.js`: msi (OLE compound file and the Windows Installer string pool).
- `pkgData.js`: asar, pak, rdb.
- `pkgMac.js`: pkg, nib, scpt and the binary property list reader.
- `pkgCore.js`: picks the parser by extension and turns every failure into a message.
- `pkgView.js`, `pkgView.css`: the pane (`pkg-viewer` in body.html).

Tests: `test/packages.test.js` (every parser with hand-built files, truncated and malformed input) and `test/packagesView.test.js` (rendering, filter, text-only insertion).
