# Dependency review

Last full review: 2026-11-08. Run `pnpm audit --audit-level high` (npm tree) and `pnpm run libs:audit` (vendored browser libraries, checked against OSV) before every release. CI runs both.

## Vendored libraries

| Library | Version | Notes |
|---|---|---|
| pdf.js (pdfjs-dist, legacy build) | 6.5.438 | Replaced 3.4.120, which allowed script execution from a crafted PDF (CVE-2024-4367). Opened with `isEvalSupported` and `enableXfa` off. QuickJS scripting files removed. The page allows `wasm-unsafe-eval` for the JPEG 2000 and JBIG2 decoders only. |
| exceljs-hardened | 5.1.0 | Replaces ExcelJS 4.4.0, which has unfixed denial-of-service flaws: zip bombs, merge or validation ranges that expand to billions of cells, and forged sheet ids. A test file with a merge over A1:XFD1048576 crashed the page on 4.4.0 and opens on 5.1.0. |
| SheetJS CE | 0.20.3 | OSV lists GHSA-4r6h-8v6p-xvw6 and GHSA-5pgg-2g8v-p4x9 because it only knows the stale npm package. The official advisories (cdn.sheetjs.com/advisories) fix them in 0.19.3 and 0.20.2. Accepted in `scripts/audit-libs.mjs`. |
| html2pdf.js | 0.14.0 | Bundles jsPDF 4.x, past the 4.2.0 fix for the AcroForm and addJS injection advisories. |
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
