# Pack converters

These converters join the Convert button through the group registry (`window.UVConvertGroups`, see [convert.md](convert.md)). They run in the page from small pure files in `src/webview/engines/convert/`. Every result goes through the loss dialog and the editor's Save dialog. Nothing is fetched, nothing is written beside the original.

Code: `packConvert.js` (which extensions offer what, and routing), `packArchive.js` and `packTar.js` (archives), `packText.js` (text and bytes), `packKeys.js` (keys, bundles, tokens), `packLogs.js` (logs, HAR, captures). Tests: `test/convert/packConvert.test.js`, `test/e2e/convert-pack.e2e.mjs`.

## Archives

| From | To | Notes |
|---|---|---|
| zip and zip-like (jar, war, apk, vsix, whl, nupkg, xpi, ear, aar, cbz, kmz, ipa, appx, msix, aab, egg), tar, tgz, tar.gz, 7z, rar, cab, txz, tbz2, tzst, tar.xz, tar.bz2, tar.zst | zip, tar, tgz | Never to the format the file already is. 7z, rar, cab, xz and bzip2 are read by the archive viewer's libarchive backend (a worker), the rest by JSZip, the small tar reader and fflate or fzstd. Zip is written with JSZip, tar by a ustar writer (a pax record carries names that are long or not ASCII), tgz by fflate. |
| gz, bz2, xz, zst, lzma, deflate (zlib or raw) | the decompressed file | Saved as a plain `.bin`, because the compressed file does not store the original name. If the content is a tar, the file is an archive and the zip and tar options are used instead. |
| bin, dat, raw and the text types below | gz | Gzip of the whole file. |

Rules:
- Every entry name is cleaned: a name with `..` as a folder, an absolute path, a drive letter, a control or bidirectional-override character, or more than 1024 characters is dropped. `./` and repeated slashes are tidied. A repeated name keeps the first. Each dropped group is named in the warning.
- Links, devices and other special entries are dropped with a warning. Owners, permissions, comments and encryption are not carried over; modification times are kept where the source stored them. Encrypted archives are refused.
- Limits are the archive viewer's (`UVArchiveCore.LIMITS`): 5,000 entries, 200 MB input, 1,024 character names, 30 s to open. The unpacked total is capped at 256 MB (the viewer allows 1 GB for browsing, but a repack holds everything in memory). Declared sizes are checked before reading, and gzip, zlib, zstd and tar are cut off the moment their output passes the cap, so a bomb stops early.
- A damaged, cut-off or wrong-type file gives a plain message and nothing is written.

## Text encoding and line endings

Types: txt, text, md, markdown, csv, tsv, json, jsonl, yaml, yml, toml, xml, html, htm, svg, sql, ini, srt, vtt, log, cfg, conf, css, js, ts, py, sh, tex, rst, properties, env.

Targets (each with LF or CRLF): UTF-8, UTF-8 with BOM, UTF-16 LE, UTF-16 BE, Latin-1, Windows-1252. The source encoding and line endings are found with the text engine's codec (`textCodec.js`), including UTF-16 and a file that is not valid UTF-8 (read as Windows-1252, with a warning). UTF-16 is written with a byte order mark. Latin-1 and Windows-1252 replace characters they cannot store with `?` and the warning gives the count. Binary files and UTF-32 are refused. Limit 64 MB. A type the Save dialog does not offer by name is saved as `.txt` and the warning says to rename it.

## Bytes as text

Offered for every file type except key stores and private key files (key, p8, pk8, ppk, pfx, p12, jks, keystore, kdbx, gpg, pgp, asc, age, sops), and a file that holds a PEM private key block is refused whole.

- To Base64 text (one line, or lines of 76) and back. Decoding accepts line breaks, a `data:...;base64,` prefix, the URL-safe alphabet and missing padding, and refuses anything else with the position. Limit 128 MB.
- To a hex dump (xxd layout, 32 MB limit) and back (`.xxd`, `.hexdump`, `.hexdmp`, and `.hex` when it is a dump). Offsets are honoured and gaps are filled with zero; offsets that go backwards, odd digits and anything beyond 64 MB are refused. Plain runs of hex digits are read too.
- Intel HEX (`.hex`) and S-record (`.s19`, `.s28`, `.s37`, `.srec`, `.mot`, `.sre`) to a raw binary, and raw binary (`.bin`, `.dat`, `.raw`) to Intel HEX. Checksums are verified and a wrong record names its line. The binary starts at the lowest address, gaps become 0xFF, and the address span is capped at 64 MB, so a record at a far address cannot ask for gigabytes. Raw to Intel HEX starts at address 0 (16 MB limit). Raw to S-record is not offered.

## Keys, bundles and tokens

- OpenSSH public key (`.pub`) to PEM SubjectPublicKeyInfo, and PEM to an OpenSSH line: RSA, Ed25519, ECDSA P-256 and P-384. One key per file; the comment is dropped. The RSA output matches `ssh-keygen -e -m PKCS8` byte for byte (tested).
- PEM bundle (`.pem`, `.crt`, `.cer`) split into `certificate-01.pem` and so on, in a zip. Other blocks are left out and counted.
- JWT (`.jwt`) to JSON with header, payload, the raw signature and readable exp, iat, nbf and auth_time. **The signature is not verified**, and the warning says so. Encrypted tokens (JWE) are refused.
- **Private keys are never converted**: any file with a private key block is refused whole, the same rule as `keyConvert.js`.

## Logs and captures

- `.log` to CSV with the columns line, timestamp, level, message. Time and level use the log viewer's detection (`logCore.js`); the timestamp is kept as written. Stack trace lines are joined to the entry before them. Limits: 64 MB, 1,000,000 entries.
- `.har` to CSV (url, method, status, time_ms, size_bytes, started_at) or to a JSON summary (counts by status and method, totals, slowest and largest requests). Size is the response body size as stored, else the decoded content size. Limits: 64 MB, 100,000 requests.
- `.pcap` and `.pcapng` to a CSV packet summary, the same rows the capture viewer lists (the first 500 packets, and the warning says how many there are). Packet contents are not included.
- Every CSV cell that starts with `=`, `+`, `-` or `@` gets a leading apostrophe so a spreadsheet does not run it as a formula, and cells over 4,096 characters are cut. Both are reported.

Not here (another module): ics, vcf and mbox.
