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
| utif2 | 4.1.0 | MIT. Added 2026-11-08 for TIFF. See the review below. |
| ag-psd | 34.1.0 | MIT. Added 2026-11-08 for PSD. See the review below. |
| opentype.js | 2.0.0 | MIT. Added 2026-11-08 for font details. See the review below. |
| fflate | 0.8.3 | MIT. Added 2026-11-08 for compressed draw.io pages. See the review below. |
| jszip, docx-preview, marked, DOMPurify, highlight.js, KaTeX, Mermaid | see MANIFEST.json | No open advisories in OSV. |
| html-docx-js | 0.3.1 | Unmaintained, no newer release, no known advisory. Only used when `ultimateViewer.editWordDocuments` is on (default off), and only to write the user's own edited page out as a .docx. It never reads untrusted files. Replace it when the Word engine is decided. |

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

## TIFF, PSD, font and draw.io libraries (2026-11-08)

All four were checked against OSV (`pnpm run libs:audit`): no advisory for the exact versions, nor for their dependencies pako 1.0.11, pako 2.1.0 and base64-js 1.5.1. All are the newest releases on npm on that date.

| Library | Licence | Vendored file | Size | Why |
|---|---|---|---|---|
| utif2 4.1.0 | MIT | `utif2.min.js` (esbuild IIFE, target chrome102, bundles pako 1.0.11) | 109 KB | Pure JavaScript TIFF decoder: uncompressed, LZW, PackBits, Deflate, JPEG, CCITT; 8 to 32 bit; grey, RGB, palette, CMYK. Alternatives (tiff.js, geotiff) are larger or need WebAssembly. The file contains one `XMLHttpRequest` call inside `UTIF.replaceIMG`, which nothing here calls; `connect-src` blocks it in any case. It follows the next-directory pointer without a loop check, so the viewer cuts the last pointer to zero in the copy it hands over. |
| ag-psd 34.1.0 | MIT | `ag-psd.min.js` (esbuild IIFE exposing `readPsd` and `initializeCanvas`, bundles pako 2.1.0 and base64-js 1.5.1) | 358 KB | The only maintained pure JavaScript PSD reader. The npm package is 18 MB because it ships typings and writer code; only the reader is bundled. Layer images are skipped, so the viewer decodes only the merged image. |
| opentype.js 2.0.0 | MIT | `opentype.min.js` (npm `dist/opentype.min.js`, sourceMappingURL line removed) | 246 KB | Names, licence, metrics, glyph outlines, scripts, features and variable axes. It cannot read WOFF2 (the author left the decompressor out) or TTC. WOFF2 decoders found in research (wawoff2, brotli WebAssembly builds) need `eval` or add a large binary, so they are not adopted; the browser decodes WOFF2 itself for the preview. |
| fflate 0.8.3 | MIT | `fflate.min.js` (npm `umd/index.js`) | 33 KB | Raw inflate for compressed draw.io pages, with the output cap enforced while the stream is read. `DecompressionStream('deflate-raw')` needs Chromium 103, and VS Code 1.75 ships Chromium 102. |

Not adopted: any ICNS package (licence problems, so the format is parsed in about 150 lines), the official draw.io viewer (`viewer-static.min.js`, Apache-2.0, 4.9 MB). The official viewer was not evaluated: the offline test needs more time than this change had, so nothing from it is vendored. HEIC and HEIF stay out of scope (LGPL decoder).
