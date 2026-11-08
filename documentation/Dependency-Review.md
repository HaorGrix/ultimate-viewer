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
| @hpcc-js/wasm-graphviz | 1.30.0 | Apache-2.0. Added 2026-11-08 for Graphviz DOT diagrams. See the review below. |
| jszip, docx-preview, marked, DOMPurify, highlight.js, KaTeX, Mermaid | see MANIFEST.json | No open advisories in OSV. |
| html-docx-js | 0.3.1 | Unmaintained, no newer release, no known advisory. Only used when `ultimateViewer.editWordDocuments` is on (default off), and only to write the user's own edited page out as a .docx. It never reads untrusted files. Replace it when the Word engine is decided. |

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
| html-docx-js | 0.3.1 | 0.3.1 | Unmaintained, no newer release. Replaced when the Word engine is built. |

## docx review (2026-11-08)

The `docx` library by Dolan Miu writes Word documents. It replaces nothing: `html-docx-js` (altChunk, MIME-wrapped HTML that Word re-imports) stays only for the opt-in Word editing feature, while Markdown export needs real Word structures (heading styles, numbering definitions, tables, drawings), which only a structural writer produces.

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

## PlantUML review (2026-11-08)

No PlantUML support is added. PlantUML is a Java program. The only browser builds on npm run the Java original through CheerpJ (`@sakirtemel/plantuml.js` 1.0.1 is 176 MB unpacked: a 4.4 MB jar, a 17.7 MB precompiled file, and a loader that calls `cheerpjInit`, the CheerpJ Java-in-browser runtime, which is a separate commercial-licence product) or call a server. Both break the rules of this extension (no network, no Java, permissive licences, small download). `plantuml` and `puml` fenced blocks show their source as text with a notice that they are not drawn. Revisit if a permissively licensed, offline, pure JavaScript or WebAssembly PlantUML renderer appears.
