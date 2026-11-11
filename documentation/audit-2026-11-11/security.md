# Security, privacy and licence audit, 2026-11-11

Result: no defect found in the parsers, the webview policy or the package. One licence gap fixed (licence texts did not ship). Two licence items need an owner decision.

## Numbers
- Parser fuzzing: 373 parser entry points, 278 seed files, 4,850,837 mutated calls in 10 minutes (seed 7). Hangs over 2 s: 0. Non-Error throws: 0. Memory blowups: 0. Worker crashes: 0. Stack overflows: 0. The CI run (5 s) makes about 90,000 calls.
- Hostile content: 8 file types (HTML, SVG, Markdown, XML, EML, PDF, notebook, DOCX) opened in real Chrome with every request outside the local server aborted and recorded. 8 of 8 passed: no script ran, no dialog, no popup, no outside request, no `javascript:` address, no inline handler, no remote address left in a loading attribute. XML external entities did not read a file.
- No network: 12 stock samples (PDF, XLSX, PPTX, Markdown, ZIP, images, CSV, Mermaid) opened with the same interception. 12 of 12 made zero outside requests. Browser run total: 21 of 21 passed.
- Unit tests added: 22 (security), 5 (archive extraction against real symlinks), 1 (fuzz). All pass.
- `pnpm audit --prod` and `pnpm audit`: no known vulnerabilities. The extension has no runtime `dependencies`.
- Package scan of both `.vsix` files: 681 files, 472 text files, 0 findings (no `/Users/`, tokens, keys, `zennpsi`, env files, source maps).

## 1. Fuzzing
Files: `scripts/fuzz-parsers.mjs`, `scripts/lib/fuzzWorker.mjs`, `scripts/lib/fuzzMutate.mjs`, `test/fuzz.test.ts`.
The harness loads every `src/webview` module that exports `parse*`, `read*`, `decode*`, `detect*`, `inspect*`, `scan*` and similar, and calls each with seeded mutations of the seed files (bit flips, truncation, insertion, duplication, 32-bit boundary values, text decoding). Seeds are `test/e2e/samples`, `test/fixtures` and optionally `FUZZ_EXTRA_DIR`. A shared-memory watchdog kills a worker whose call runs over 2 s and records the exact input (rebuilt from seed file and mutation seed). Memory is checked against 1.5 GiB. Longer runs: `FUZZ_SECONDS=600 pnpm exec vitest run test/fuzz.test.ts` or `node scripts/fuzz-parsers.mjs --seconds 600`.
Limit: the harness reaches 373 functions that take one argument (bytes or text). Functions that need a page, a second argument or a loaded library are skipped or fail early with a normal Error. Deep paths behind magic-number checks are reached only when a seed has the right header.

## 2. Hostile content
Webview policy (`src/html.ts`, tested in `test/security.test.ts`): `default-src 'none'`; images, media, fonts, connect only from the webview origin, `data:` and `blob:`; no `http:`, `https:` or `*` anywhere; scripts need the per-page nonce, no `unsafe-inline`; every script tag carries the nonce; `unsafe-eval` only for csv, ods, xls, xlsx (ExcelJS); no frame or object source. `localResourceRoots` is the extension `src/webview` folder, plus the document folder only for streamed files. `enableScripts` is set once. The HTML preview is an empty-sandbox iframe with DOMPurify and its own `default-src 'none'` policy.
Archives: path traversal, absolute, drive-letter and backslash names are refused (`test/archivePaths.test.ts`, new `test/archiveExtractFs.test.ts` on real disk). New tests prove extraction never writes through a symlinked folder, never overwrites a symlink, refuses saving onto a symlink, and caps at 5,000 entries. Zip-bomb limits already tested: declared total over 1 GiB refused, a real compressed bomb stopped by the capped reader, compression ratio and 64 MiB per entry, 256 MiB total.

## 3. Places that can make a network call
Extension host: none. A static test fails if any host file imports `http`, `https`, `net`, `tls`, `dgram`, `dns`, `undici`, `axios`, `ws` and so on, or calls `fetch`, `XMLHttpRequest`, `WebSocket` or `child_process`. The only code that hands an address to the system is `vscode.env.openExternal` in four files (test pins the list): `src/viewerProvider.ts` (a link the person clicked, after `isSafeLink`, or the open document), `src/messages.ts` (message validation), `src/printFile.ts` (a local file), `src/ai/bridge.ts` (Ask AI hand-off, after a click). The Ask AI transports run editor commands and open a link; they do not open sockets.
Webview: `fetch` calls in 20 scripts all read the document (`resourceUri`), local libraries or wasm, which the policy confines to the webview origin. A static test confirms no webview script fetches, imports or assigns a literal http(s) address. The browser tests prove it at run time.

## 4. Dependencies and licences
- Fixed: the package carried a list of libraries but not their licence texts, which MIT, BSD and Apache require. New `scripts/make-licenses.mjs` writes `THIRD-PARTY-LICENSES.txt` (107 entries, 291 KB: all 28 manifest libraries, the font, and every package bundled inside `mermaid.min.js`). `--check` mode is part of `test/security.test.ts`. `.vscodeignore` does not remove it (`vsce ls` lists it). Licence files already in `libs/` (pdfjs, katex, sqljs, libarchive, OFL font) ship in the current vsix (verified with `unzip -l`).
- Fixed: `THIRD-PARTY-NOTICES.md` did not mention that `mermaid.min.js` bundles about 100 packages, nor elkjs. Generator `scripts/make-notices.mjs` now says both.
- SBOM: `release-out/ultimate-viewer-0.3.0-sbom.cdx.json` has 293 components and includes every manifest library and asset.
- Copyleft: no GPL, AGPL or LGPL is used as the chosen licence. Items for the owner:
  1. `jszip.min.js` is MIT OR GPL-3.0-or-later. MIT taken. Not a blocker.
  2. `mermaid.min.js` bundles elkjs 0.12.1 (EPL-2.0 OR GPL-3.0-or-later). EPL-2.0 is a weak, file-level copyleft. Taken under EPL-2.0, unmodified, text shipped, source at github.com/kieler/elkjs. Not a hard blocker; confirm before a commercial release.
  3. `graphviz.esm.js` embeds Graphviz (upstream EPL-1.0) as WebAssembly. Already noted in the notices as "review again before a commercial release". Same treatment as elkjs.
- Unverified: for libraries not installed locally (docx-preview, exceljs-hardened, html2pdf, SheetJS, docx, utif2, ag-psd, opentype, fflate, pdf-lib, three, fzstd, sql.js text is shipped) the licence section uses the standard licence text with "the <name> authors" as holder, plus the source URL. Exact copyright lines should be checked against upstream before a commercial release.
- Not rebuilt: `release-out/*.vsix` predate this change, so they do not yet contain `THIRD-PARTY-LICENSES.txt`. Rebuild the package.

## 5. Package hygiene
`scripts/audit-package.mjs <vsix>` scans for developer paths, GitHub, Slack, AWS, Google and npm tokens, private keys, forbidden file names (env, pem, key, map, secret), and unlisted email addresses (allowed: musfiqurrahmantuhin@gmail.com, security, support and hello at haorgrix.com, example domains). Email addresses inside vendored libraries (author lines, embedded data) are ignored except `zennpsi`. Both vsix files: 0 findings. `test/security.test.ts` runs it on `release-out` and on synthetic bad packages.

## Remaining
- Add `test/e2e/hostile.e2e.mjs` to the `e2e` script in `package.json` (not edited: shared file).
- Rebuild the vsix and re-run `node scripts/audit-package.mjs` on it.
- Owner decision on elkjs and Graphviz (EPL) and a holder-line check for the libraries listed above.
