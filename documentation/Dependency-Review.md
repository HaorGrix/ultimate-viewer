# Dependency review

Last full review: 2026-11-08. Run `pnpm audit --audit-level high` (npm tree) and `pnpm run libs:audit` (vendored browser libraries, checked against OSV) before every release. CI runs both.

## Vendored libraries

| Library | Version | Notes |
|---|---|---|
| pdf.js (pdfjs-dist, legacy build) | 6.5.438 | Replaced 3.4.120, which allowed script execution from a crafted PDF (CVE-2024-4367). Opened with `isEvalSupported` and `enableXfa` off. QuickJS scripting files removed. The page allows `wasm-unsafe-eval` for the JPEG 2000 and JBIG2 decoders only. |
| pdf.js stylesheet and icons (libs/pdfjs/pdf-annotations.css, images/) | 6.5.438 | Same package and licence (Apache-2.0) as pdf.js. Derived from `web/pdf_viewer.css` by `scripts/make-pdf-annotation-css.mjs` (nesting flattened, `light-dark()` resolved, only annotation rules kept). No new dependency. |
| exceljs-hardened | 5.1.0 | Replaces ExcelJS 4.4.0, which has unfixed denial-of-service flaws: zip bombs, merge or validation ranges that expand to billions of cells, and forged sheet ids. A test file with a merge over A1:XFD1048576 crashed the page on 4.4.0 and opens on 5.1.0. |
| SheetJS CE | 0.20.3 | OSV lists GHSA-4r6h-8v6p-xvw6 and GHSA-5pgg-2g8v-p4x9 because it only knows the stale npm package. The official advisories (cdn.sheetjs.com/advisories) fix them in 0.19.3 and 0.20.2. Accepted in `scripts/audit-libs.mjs`. |
| html2pdf.js | 0.14.0 | Bundles jsPDF 4.x, past the 4.2.0 fix for the AcroForm and addJS injection advisories. |
| docx (Word writer) | 9.15.3 | MIT. Added 2026-11-08 for Markdown to Word export. See the review below. |
| sql.js (SQLite WebAssembly, browser build) | 1.15.2 | MIT. Added 2026-11-08 for the SQLite viewer. See the review below. |
| @hpcc-js/wasm-graphviz | 1.30.0 | Apache-2.0. Added 2026-11-08 for Graphviz DOT diagrams. See the review below. |
| libarchive.js (wrapper, worker) and libarchive.wasm | 2.0.2 (libarchive 3.7.2) | MIT wrapper, BSD-2-Clause libarchive. Added 2026-11-08 for 7z, RAR, CAB, tar.xz and tar.bz2. See the review below. |
| fzstd | 0.1.1 | MIT. Added 2026-11-08 for `.zst`. Pure JavaScript, 8 KB, no dependencies. |

| utif2 | 4.1.0 | MIT. Added 2026-11-08 for TIFF. See the review below. |
| ag-psd | 34.1.0 | MIT. Added 2026-11-08 for PSD. See the review below. |
| opentype.js | 2.0.0 | MIT. Added 2026-11-08 for font details. See the review below. |
| pdf-lib | 1.17.1 | MIT. Added 2026-11-10 for PDF page tools and reading file structure for underline and strikethrough. `dist/pdf-lib.min.js` from the npm package (bundles pako, tslib, @pdf-lib/standard-fonts and upng). No eval, new Function, fetch, XMLHttpRequest, WebSocket or sendBeacon in the file. Upstream has not released since 2021 (unmaintained); watch OSV with `pnpm run libs:audit`. |
| fflate | 0.8.3 | MIT. Added 2026-11-08 for compressed draw.io pages. See the review below. |
| Noto Serif Bengali (subset, `libs/fonts/`) | 3.000 | SIL OFL 1.1. Added 2026-11-08 so Bengali renders correctly on machines with no Bengali font. See the review below. |
| jszip, docx-preview, marked, DOMPurify, highlight.js, KaTeX, Mermaid | see MANIFEST.json | No open advisories in OSV. |
| (removed) html-docx-js | 0.3.1 | Removed 2026-11-08. Word editing no longer rebuilds the file from HTML; see the Word editing review below. |

## Columnar data libraries review (2026-11-08)

Checked against OSV on 2026-11-08: no advisories for any exact version below. The newest release was used in each case.

| Package | Version | Licence | Vendored as | Size |
|---|---|---|---|---|
| hyparquet | 1.33.0 | MIT | `libs/hyparquet.iife.js` (with the three below) | 165 KB |
| hyparquet-compressors (gzip, brotli, LZ4 files only) | 1.1.3 | MIT | same bundle | |
| fzstd | 0.1.1 | MIT | same bundle | |
| apache-arrow (tree-shaken to `tableFromIPC` and the type enums) | 21.2.0 | Apache-2.0 | `libs/arrow.iife.js` | 215 KB (the package is 5.8 MB) |

Dev only (never shipped): hyparquet-writer 0.18.0 (MIT), apache-arrow 21.2.0, avsc 5.7.9 (MIT, used to cross-check the Avro reader), hyparquet 1.33.0.

Decisions and why:
- **No WebAssembly.** hyparquet-compressors normally pulls hysnappy, a WebAssembly snappy decoder. The bundle leaves it out and uses hyparquet's own pure JavaScript snappy decoder, so no extra CSP or Chromium 102 compile-size concerns arise and the supply chain is one package smaller. The CSP is unchanged.
- **Two small patches in the bundle build.** (1) `gzip.js` of hyparquet-compressors grows its output without limit; a `gunzip.limit` check was added so a deflate or gzip bomb stops at 64 MB. (2) apache-arrow `builder/valid.mjs` builds a function with `new Function`; only the writer side calls it, so the build replaces it with a function that throws. The finished bundles contain no `eval` and no `new Function`.
- **Per-page decompression cap.** Every decompressor handed to hyparquet is wrapped so a page whose header claims more than 64 MB is refused before the decoder allocates anything (zstd and brotli allocate from the claimed size).
- **Avro reader written for the viewer, not avsc.** avsc is built on Node `Buffer` and streams, has no cap on nesting or collection sizes, and returns 64-bit integers as doubles unless a custom type is supplied. A 300-line reader with hard caps, BigInt integers and a block index (headers only) is smaller, safer and exact. avsc stays as a dev dependency: a test compares every decoded value against it.
- **Bundles are built with esbuild** (target chrome102, IIFE, minified) from the exact tarballs, with the entry files `export { parquetMetadataAsync, parquetSchema, parquetRead, snappyUncompress, decompressBrotli, gunzip, decompressLz4, decompressLz4Raw, decompressZstd, inflateRaw }` (hyparquet and its compressors) and `export { tableFromIPC, Type, DateUnit, TimeUnit, IntervalUnit, Precision } from 'apache-arrow'`. Scanned for post-Chromium-102 APIs: only `Array.prototype.at` (Chromium 92) and `SharedArrayBuffer` behind a `typeof` check appear.
- Known reader limits: Parquet DECIMAL values with more than 15 digits are converted to a double by hyparquet and are shown with an approximation sign; Arrow decimals, Arrow timestamps and Avro decimals are exact.

## Own code instead of libraries (2026-11-08)

The hex view and the notebook viewer add no dependency. The ANSI colour converter in `notebookCore.js` (SGR codes only, output as data, built into text nodes by the view) replaces `anser` 2.3.5: the logic is small, and an own converter avoids a library whose output is an HTML string. The hex view has no library at all.

## exceljs-hardened review (2026-11-08)

exceljs-hardened is published by one maintainer (mateocallec), first release 2026-08-23, no npm provenance attestation. Because it ships to users, it was reviewed before adoption:

- No install, postinstall or preinstall script.
- The browser bundle has no network API (no fetch, XMLHttpRequest, WebSocket, sendBeacon). Its URL strings differ from ExcelJS 4.4.0 only by pivot-table XML namespaces and dependency version bumps.
- The single `eval(` in the bundle is the browserify `vm` shim, the same code class the original ships.
- The webview cannot send data out in any case: `connect-src` allows only the extension's own files, `data:` and `blob:`.
- The file is pinned by SHA-256 in `src/webview/libs/MANIFEST.json`, so any change fails `pnpm run libs:verify`.

Re-review the diff before moving to a newer version.

## Version policy

Every dependency, vendored or npm, is the newest release that has no open advisory at the time it is adopted. Both audits (`pnpm audit --audit-level high` and `pnpm run libs:audit`) run in CI and must be clean before a merge. A pin below the newest release is allowed only for a stated reason, listed here.

Checked 2026-11-08 against npm, the SheetJS CDN, OSV and GitHub advisories:

| Item | Version | Newest | Status |
|---|---|---|---|
| All 11 npm-sourced vendored libraries | see MANIFEST.json | same | at the newest release |
| SheetJS CE (vendored from cdn.sheetjs.com) | 0.20.3 | 0.20.3 (newer numbers return 404 on the official CDN) | at the newest official release |
| exceljs-hardened | 5.1.0 | 5.1.0 | at the newest release |
| `pnpm audit` | no known vulnerabilities | | clean |
| playwright-core (dev) | 1.65.0 | 1.65.0 | updated |

Deliberate pins (none has a known advisory):

| Item | Pinned | Newest | Reason |
|---|---|---|---|
| mocha (dev) | 10.8.2 | 12.0.3 | Mocha 11 and 12 need Node 20 or newer. The real-editor test on VS Code 1.75 runs in Electron 19, which has Node 16. |
| @types/vscode (dev) | 1.75.0 | 1.145.0 | It is the API floor. Using newer typings would let the code call APIs that do not exist on 1.75. |
| @types/node (dev) | 20.x | 26.x | Matches the Node the tools run on. |
| typescript (dev) | 5.9.3 | 7.0.2 | A major release (the native compiler). A compatibility project, no advisory. Revisit with the lint and test toolchain. |

## docx review (2026-11-08)

The `docx` library by Dolan Miu writes Word documents. It is for Markdown export only: Markdown export needs real Word structures (heading styles, numbering definitions, tables, drawings), which only a structural writer produces.

- Licence MIT. The npm package is 20 MB unpacked because it ships every module format with types; the vendored file is only `dist/index.iife.js`, 1.0 MB, unchanged, pinned by SHA-256.
- The IIFE build bundles its two dependencies (fflate for the zip, nanoid for ids). No `eval`, no `new Function`, no `fetch`, `XMLHttpRequest`, `WebSocket` or `sendBeacon` in the file (checked with grep). It runs under the strict Markdown policy (no `unsafe-eval`) in the end-to-end tests.
- It loads lazily: the page injects it with a script tag from the extension's own folder the first time Word export is used, so Markdown files that are never exported do not parse it.
- No advisory in OSV for 9.15.3. Alternatives considered: building the OOXML by hand with JSZip (more code to maintain and to get wrong) and `html-docx-js` (cannot produce real lists, styles or numbering).

## @hpcc-js/wasm-graphviz review (2026-11-08)

Graphviz compiled to WebAssembly by the HPCC Systems project. Chosen over `@hpcc-js/wasm` (the full 2.36 package with many engines) because it holds one purpose, 820 KB with the wasm embedded as base64, and has no dependencies.

- Licence Apache-2.0 (the package LICENSE file is the Apache 2.0 text; Graphviz itself is published upstream under the Eclipse Public License, which is permissive for use but should be re-read by the owner before a commercial release).
- The wasm is embedded, so there is no fetch of a `.wasm` file. The file contains a `fetch` call used by Emscripten only when the wasm is not embedded, and four `XMLHttpRequest` references in the Emscripten file loader; neither path runs here, and `connect-src` allows only the extension's own files, `data:` and `blob:` in any case.
- The page needs `wasm-unsafe-eval` in `script-src`, which Markdown pages already have (pdf.js needs it too). No `unsafe-eval`.
- The only change from the npm file is removing the trailing `sourceMappingURL` comment, so the browser does not request a map that is not shipped.
- It loads lazily on the first `dot` block and only for Markdown pages. The layout runs on the page thread and cannot be interrupted, so DOT source is capped at 64 KB.
- The output SVG is sanitised with DOMPurify and a hook that keeps only `#` links, because DOT can carry `URL`, `href` and `image` attributes.

## sql.js review (2026-11-08)

sql.js compiles SQLite (3.54.0 in this release) to WebAssembly. It is the only maintained browser build of SQLite that runs without a server and without a SharedArrayBuffer or cross-origin isolation (the official SQLite wasm build needs a worker plus, for most features, special headers; sql.js works as a plain in-memory engine, which is all a read-only viewer needs).

- Licence MIT. 0 advisories in OSV for 1.15.2 (`pnpm run libs:audit`).
- Vendored files: `libs/sql-wasm-browser.js` (46 KB, unchanged from `dist/`) and `libs/sqljs/sql-wasm-browser.wasm` (685 KB, unchanged) with its LICENSE, all pinned by SHA-256. The `-debug`, `-asm`, `-inline` and worker builds are not shipped.
- No `eval`, no `new Function`, no `importScripts`. The loader has `fetch` and `XMLHttpRequest` paths that load the `.wasm`; the viewer passes `wasmBinary`, so neither runs. The page needs `wasm-unsafe-eval` only (already in the policy for pdf.js). `connect-src` stays limited to the extension's files, `data:` and `blob:`.
- Chromium 102 (VS Code 1.75): the JavaScript uses optional chaining and logical assignment (Chromium 80 and 85) and BigInt; a scan found no later API (`at`, `structuredClone`, `findLast`, `Object.hasOwn`, `replaceAll`, `toSorted`). The wasm module has a data count section (bulk memory, Chromium 75) and no exception, SIMD or tail-call sections. The end-to-end tests run on current Chrome only; this was not run on an actual Chromium 102.
- It loads lazily: the page fetches it only when a database is opened, and runs it in a Web Worker built from a Blob, so a query that never ends is stopped by ending the worker.
- Hardening applied by the viewer: `PRAGMA query_only=ON`, `trusted_schema=OFF`, `cell_size_check=ON`; one read statement per request; no extension loading (`load_extension` does not exist in this build and is also refused by the classifier); 200 MB file cap.
- Known behaviour: the database is copied into the SQLite heap, so memory use is about three times the file size (page copy, worker copy, SQLite heap). Large integers come back as BigInt and are converted to exact text when outside plus or minus 2^53.

## PlantUML review (2026-11-08)

No PlantUML support is added. PlantUML is a Java program. The only browser builds on npm run the Java original through CheerpJ (`@sakirtemel/plantuml.js` 1.0.1 is 176 MB unpacked: a 4.4 MB jar, a 17.7 MB precompiled file, and a loader that calls `cheerpjInit`, the CheerpJ Java-in-browser runtime, which is a separate commercial-licence product) or call a server. Both break the rules of this extension (no network, no Java, permissive licences, small download). `plantuml` and `puml` fenced blocks show their source as text with a notice that they are not drawn. Revisit if a permissively licensed, offline, pure JavaScript or WebAssembly PlantUML renderer appears.

## libarchive.js and fzstd review (2026-11-08)

libarchive.js 2.0.2 is the MIT wrapper (Nika Begiashvili); libarchive.wasm is libarchive 3.7.2 built with Emscripten. OSV has no advisory for libarchive.js 2.0.2, Comlink 4.4.1 or fzstd 0.1.1 (checked 2026-11-08). OSV does not index the C library inside the wasm: libarchive 3.7.2 predates later upstream security fixes, so hostile-file behaviour is bounded by the limits in `archiveCore.js` and the worker boundary, not by trusting the parser.

Licences of what is inside the wasm, read from its strings and the package:
- libarchive: BSD-2-Clause. Its RAR and 7-Zip readers are libarchive's own clean-room code (BSD-2-Clause). The unRAR source and its licence restriction are not present; there is no RAR writer. PPMd decoding is derived from 7-Zip (public domain).
- zlib (Zlib), bzip2 1.0.6 (BSD-style), liblzma (0BSD or public domain), Emscripten libc (MIT).
- No zstd, lz4 or lzo. No GPL or LGPL code. Decryption is compiled out ("lack of crypto library"), so 7-Zip and RAR passwords cannot work even though libarchive.js exposes `usePassword` (tested). Passwords for zip, Office and OpenDocument files do not use libarchive: they use the browser's WebCrypto in the viewer's own modules.
- OpenSSL-derived hash and cipher code is linked (strings `cryptlib.c`, `evp_enc.c`, `OpenSSL internal error`). The file names point to the 1.x series, which is under the OpenSSL and SSLeay licences: permissive, with an advertising clause and a notice requirement, and not on the list in `Engineering-Standard.md`. This is not GPL, LGPL or the unRAR restriction, so it was not treated as a stop, but it needs the owner's decision (open item in the delivery report). The notice is in `src/webview/libs/libarchive/NOTICE.txt`. OpenSSL 1.1.1 is end of life; the code only runs for checksums and passphrase paths that this viewer never enables.

Findings that shaped the design:
- libarchive.js `getFilesObject()` builds nested objects from entry names with `cur[part] = cur[part] || {}`, so an entry named `__proto__/x` writes into `Object.prototype`. The viewer does not call it; it uses `reader.client.listFiles()` and `extractSingleFile()`.
- The worker reads a whole entry into memory sized from the header. The viewer checks the declared size before every read (32 MiB) and the declared total before showing anything (1 GiB). A 1.3 GB zero file as 7z is 192 KB and is refused from its header.
- `archive_entry_mtime_nsec` is the only date the worker returns and it is only the nanosecond part, so 7z, RAR and CAB entries have no dates.
- Truncated or garbage archives return an empty list without an error. The viewer treats an empty list as a failure.
- The wasm has no raw single-file reader, so a lone `.xz` or `.bz2` that is not a tarball cannot be read. Adding xzwasm and seek-bzip would cover them; not done in this release.
- The worker locates its wasm with `new URL("libarchive.wasm", import.meta.url)`, which breaks under a blob URL. `buildWorkerSource` rewrites exactly that expression and fails if it is not found, so an update of the worker cannot silently load the wrong file (a unit test also checks the vendored file).
- Maintenance risk: last release January 2024, one maintainer. The backend contract in `archiveCore.js` keeps the library replaceable in one file.

fzstd 0.1.1 (Arjun Barrett, MIT, last release March 2024) is pure JavaScript with a streaming `Decompress` class; the viewer feeds it 16 KB slices and stops at 64 MiB of output.

RAR test files come from the libarchive test suite (BSD-2-Clause); there is no permissive RAR writer. Only the files in `test/fixtures/archives` were tested: compressed RAR 5, RAR 4 with a symlink, RAR 5 stored, symlink and encrypted variants. RAR 3 with the VM filter is not supported by libarchive.

## TIFF, PSD, font and draw.io libraries (2026-11-08)

All four were checked against OSV (`pnpm run libs:audit`): no advisory for the exact versions, nor for their dependencies pako 1.0.11, pako 2.1.0 and base64-js 1.5.1. All are the newest releases on npm on that date.

| Library | Licence | Vendored file | Size | Why |
|---|---|---|---|---|
| utif2 4.1.0 | MIT | `utif2.min.js` (esbuild IIFE, target chrome102, bundles pako 1.0.11) | 109 KB | Pure JavaScript TIFF decoder: uncompressed, LZW, PackBits, Deflate, JPEG, CCITT; 8 to 32 bit; grey, RGB, palette, CMYK. Alternatives (tiff.js, geotiff) are larger or need WebAssembly. The file contains one `XMLHttpRequest` call inside `UTIF.replaceIMG`, which nothing here calls; `connect-src` blocks it in any case. It follows the next-directory pointer without a loop check, so the viewer cuts the last pointer to zero in the copy it hands over. |
| ag-psd 34.1.0 | MIT | `ag-psd.min.js` (esbuild IIFE exposing `readPsd` and `initializeCanvas`, bundles pako 2.1.0 and base64-js 1.5.1) | 358 KB | The only maintained pure JavaScript PSD reader. The npm package is 18 MB because it ships typings and writer code; only the reader is bundled. Layer images are skipped, so the viewer decodes only the merged image. |
| opentype.js 2.0.0 | MIT | `opentype.min.js` (npm `dist/opentype.min.js`, sourceMappingURL line removed) | 246 KB | Names, licence, metrics, glyph outlines, scripts, features and variable axes. It cannot read WOFF2 (the author left the decompressor out) or TTC. WOFF2 decoders found in research (wawoff2, brotli WebAssembly builds) need `eval` or add a large binary, so they are not adopted; the browser decodes WOFF2 itself for the preview. |
| fflate 0.8.3 | MIT | `fflate.min.js` (npm `umd/index.js`) | 33 KB | Raw inflate for compressed draw.io pages, with the output cap enforced while the stream is read. `DecompressionStream('deflate-raw')` needs Chromium 103, and VS Code 1.75 ships Chromium 102. |

Not adopted: any ICNS package (licence problems, so the format is parsed in about 150 lines), the official draw.io viewer (`viewer-static.min.js`, Apache-2.0, 4.9 MB). The official viewer was not evaluated: the offline test needs more time than this change had, so nothing from it is vendored. HEIC and HEIF stay out of scope (LGPL decoder).

## Word editing review (2026-11-08)

Word editing adds no library. It uses JSZip (already vendored) only to compress the one part it rewrites, and two modules of our own: `docxModel.js` (tokenizer and paragraph model of `word/document.xml`) and `docxZip.js` (central directory reader and single-entry replacement that copies every other entry byte for byte). html-docx-js was removed from `src/webview/libs`, `MANIFEST.json` and `scripts/audit-libs.mjs`.

The vetting research suggested @xmldom/xmldom 0.9.12 for the XML. It is not used, for these reasons:

- The edit has to leave every byte outside the changed paragraphs alone. A DOM parse and serialise of the whole part would reformat the document (declaration, attribute quoting, namespace declarations, self-closing tags), so a splice into the original string is the only way to keep the part identical outside the edit. The tokenizer that finds the paragraphs is about 60 lines, rejects DOCTYPE, entity declarations and unknown entities, caps nesting at 200, and checks that tags match.
- Reading with a DOM is not needed for that. The browser's own `DOMParser` (Chromium's libxml, no network, no entity expansion once a DOCTYPE is refused) checks that the finished part is well formed before every save.
- Fewer dependencies: nothing new to vendor, pin, audit or keep patched. (Had it been vendored, the scoped `@xmldom/xmldom` and not the unscoped `xmldom`, which has advisories, would have been the choice, checked against OSV first.)

## Noto Serif Bengali review (2026-11-08)

| Item | Value |
|---|---|
| Asset | `src/webview/libs/fonts/NotoSerifBengali-subset.woff2`, 129,968 bytes |
| Asset SHA-256 | `b73b2e53ad3ae97583b90846c3430fd27bb9a8cdb8604514754917e857a3e755` |
| Upstream | https://github.com/notofonts/bengali, font version 3.000, taken from the Google Fonts repository at commit `8b0a1d0f5983c89bc2b93f1b5fb55f9e252744b5` (`ofl/notoserifbengali/NotoSerifBengali[wdth,wght].ttf`, 981,812 bytes, SHA-256 `083180a7b47cf3b101ed55a8724aa1b38869daa9baf23b7cf198f9d225365aba`) |
| Licence | SIL Open Font License 1.1, copyright 2022 The Noto Project Authors. Text kept in `libs/fonts/OFL-NotoSerifBengali.txt` (SHA-256 `754f0e221aa7d5a915489f3bf1f20fe53ddc35ab2834a4d91656d78f9622de70`). No Reserved Font Name is declared. |
| Why | Bengali conjuncts and vowel signs break on machines with no or an old Bengali font. |
| What changed from upstream | Width axis fixed at 100, weight limited to 400 to 700, subset to Bengali U+0980-09FF, U+0964-0965, U+200C-200D, U+25CC, no-break space, Basic Latin, common punctuation; layout tables (GSUB, GPOS, GDEF) kept; hinting and unused tables dropped. The full font is not stored. |
| Code | None. It is a data file with no scripts. The webview policy `font-src` already allowed the extension origin. |
| Network | None at run time. |
