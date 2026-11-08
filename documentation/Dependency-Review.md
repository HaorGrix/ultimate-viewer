# Dependency review

Last full review: 2026-11-08. Run `pnpm audit --audit-level high` (npm tree) and `pnpm run libs:audit` (vendored browser libraries, checked against OSV) before every release. CI runs both.

## Vendored libraries

| Library | Version | Notes |
|---|---|---|
| pdf.js (pdfjs-dist, legacy build) | 6.5.438 | Replaced 3.4.120, which allowed script execution from a crafted PDF (CVE-2024-4367). Opened with `isEvalSupported` and `enableXfa` off. QuickJS scripting files removed. The page allows `wasm-unsafe-eval` for the JPEG 2000 and JBIG2 decoders only. |
| exceljs-hardened | 5.1.0 | Replaces ExcelJS 4.4.0, which has unfixed denial-of-service flaws: zip bombs, merge or validation ranges that expand to billions of cells, and forged sheet ids. A test file with a merge over A1:XFD1048576 crashed the page on 4.4.0 and opens on 5.1.0. |
| SheetJS CE | 0.20.3 | OSV lists GHSA-4r6h-8v6p-xvw6 and GHSA-5pgg-2g8v-p4x9 because it only knows the stale npm package. The official advisories (cdn.sheetjs.com/advisories) fix them in 0.19.3 and 0.20.2. Accepted in `scripts/audit-libs.mjs`. |
| html2pdf.js | 0.14.0 | Bundles jsPDF 4.x, past the 4.2.0 fix for the AcroForm and addJS injection advisories. |
| docx (Word writer) | 9.15.3 | MIT. Added 2026-11-08 for Markdown to Word export. See the review below. |
| @hpcc-js/wasm-graphviz | 1.30.0 | Apache-2.0. Added 2026-11-08 for Graphviz DOT diagrams. See the review below. |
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
