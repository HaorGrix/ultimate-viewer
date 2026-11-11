# Engine, install, upgrade and performance audit (2026-11-11)

## Numbers first
- Real editor 1.75.0: could not be run. The 1.75 build fails to start on this Mac (macOS 26.6.2) with exit 1 and no output, even for `-e "process.exit(7)"`; the x64 build under Rosetta fails the same way, and 1.104 and 1.145 start fine. This is the host, not the extension. The Nov 8 audit ran 65 of 65 files on 1.75 before this state. Result: engine floor NOT re-verified in a live editor tonight.
- Evidence for the 1.75 floor instead: `@types/vscode` is pinned to 1.75.0 and equals `engines.vscode ^1.75.0`; `pnpm run typecheck` passes, so no API newer than 1.75 is used without a type error. Newer APIs (language model tools) are feature-detected. `vsce package` accepts the engines value (both registry packages built). No bisect of 1.80 to 1.100 was possible (one extra download was allowed and it was the unusable 1.75).
- Upgrade 0.2.0 (published on Open VSX) to 0.3.0 on editor 1.145.3, clean extensions and user-data dirs: installs over it, activates ("activated on editor 1.145.3", no error), other settings kept (allowEditing, pdf.defaultZoom, maxFileSizeMB), the viewer opened colours.xlsx.
- Renamed setting: 0.2.0 had no settings at all, and `bengaliFont` never shipped, so no public user can lose it. Developer builds could, so `src/settingsMigration.ts` copies `bengaliFont` to `contentFont` per scope when the new key is unset. Verified live: `ultimateViewer.contentFont: "editor"` appeared and the log says "Moved 1 saved setting value(s)". 4 unit tests in `test/settingsMigration.test.ts`.
- Note: the default `package.json` has publisher `haorgrix`; installing that build next to 0.2.0 gives a second extension, not an upgrade. Only the `-openvsx` package (publisher `musfiqurtuhin`) upgrades 0.2.0 in place. Use `scripts/build-release.mjs`, never plain `vsce package`, for Open VSX.

## Uninstall
Uninstalling removed the extension and left nothing in `User/globalStorage` (we never use `globalStorageUri`). What the extension writes:
- globalState keys (editor-managed, removed with the extension data): `ultimateViewer.firstRunShown`, `ultimateViewer.oldEditorNoticeDismissed`, `ultimateViewer.ai.lastAction`.
- User settings written on request only: `ultimateViewer.ai.defaultTarget` (after sending to an agent), `ultimateViewer.contentFont` (migration), `workbench.editorAssociations` (only from the "choose file types" command). The editor keeps settings.json keys after uninstall; they are inert.
- Print copies in the system temp folder (`uv-print-*`, mode 0600), removed after use; none left in /tmp.

## Performance budgets (`test/perf/perf.mjs`, files from `test/perf/generators.mjs`)
Budgets: render under 10 s, longest main-thread task under 200 ms, peak heap plus file bytes under 500 MB. Run: `scripts/with-heavy-lock.sh node --test test/perf/perf.mjs`. Files are scaled to keep the set near 120 MB: PDF 32 MB, SQLite 29 MB (not 200 MB), log 27 MB (not 50 MB), JSON 16 MB (not 20 MB), 4K video 16 MB.

| Family | File | Render ms | Longest task ms | Peak heap MB |
|---|---|---|---|---|
| PDF | 300 pages, 32 MB | 649 | 74 | 56 |
| XLSX | 100,000 rows | 1602 | 991 | 179 |
| CSV | 1,000,000 rows, 22 MB | 687 | 74 | 67 |
| SQLite | 250,000 rows, 29 MB | 544 | 74 | 52 |
| Video | 4K H.264 | 753 | 114 | 40 |
| GLB | 498k triangles | 1078 | 371 | 34 |
| JSON | 120k records | 632 | 99 | 40 |
| Log | 260k lines | 947 | 409 | 52 |

Render and memory pass everywhere. Three families exceed the 200 ms task budget and are listed in `EXCEPTIONS` with reasons and a ceiling, so the test is green but they are not fixed: XLSX (991 ms, main-thread parse), Log (409 ms, indexing in one block), GLB (371 ms, software GL upload in headless Chrome).

## Remaining
- Run the real-editor suite on 1.75 on a machine where it starts; the 1.104 run was queued behind the lock and its result is not recorded here.
- Fix the three long tasks (worker parse for XLSX, chunked index for logs).

## Follow-up: compile floor, CI matrix, 1.104 run

Compile floor (scratch install of each `@types/vscode`, repo pin untouched, whole `src` and `test` type-checked with `paths` pointing at the scratch copy):

| @types/vscode | tsc errors |
|---|---|
| 1.75.0 | 0 |
| 1.80.0 | 0 |
| 1.85.0 | 0 |
| 1.90.0 | 0 |
| 1.95.0 | 0 |
| 1.100.0 | 0 |

All six compile cleanly, so the lowest version checked, 1.75, is the compile floor and `engines.vscode` stays `^1.75.0`. This proves only that no API missing from the 1.75 typings is called; it does not prove runtime behaviour on 1.75.

CI: `.github/workflows/ci.yml` gained the job `editor-matrix` (ubuntu, windows, macos by editor stable, 1.104.0, 1.75.0; fail-fast off; corepack plus pnpm/action-setup; frozen lockfile; fast check; browser smoke subset on the stable cell; real-editor suite under xvfb on Linux with `ULTIMATE_VIEWER_TEST_VSCODE` per cell; editor download cached; logs uploaded on failure). `actionlint` and a YAML parse pass, and `scripts/pin-actions.mjs` reports every action pinned. It cannot run until the branch is pushed. UNVERIFIED until it has run green once: the 1.75 floor at runtime, Windows, and Linux. The test runner's `--user-data-dir=/tmp/uv-ud-<pid>` may need a Windows-safe path on the first Windows run.

First 1.104.0 real-editor run (package built earlier from an older tree): 83 passing, 3 failing. All three failures are `api.testing.save` / `setOverwriteConfirm is not a function`: the suite already had test seams from another agent's newer work that the older package lacked. Re-run against a fresh package is queued (see report).

Fresh 1.104.0 real-editor run (package built from the current tree with `scripts/build-release.mjs --pre-release --allow-dirty`): 86 passing, 0 failing, exit 0. This replaces the earlier 83 and 3 result, whose failures came from the older package lacking test seams.

## CPU profiles for the three long tasks (self time, sampled during open)
- XLSX: spread over ExcelJS (`getCode10` 454 ms, `reconcile` 202 ms, other ExcelJS 350 ms), JSZip inflate (about 340 ms), the hidden-content scan `streamSheet` in `excelScan.js` (179 ms) and 1050 ms of garbage collection. No single function to chunk; the fix is to parse in a worker or skip ExcelJS for large sheets.
- Log: the hidden-content text scan (`homoglyphs` in `textScan.js` 360 ms plus several prompt-injection regexes about 400 ms) and the log analysis (`findTime` 339 ms, `findLevel` 114 ms, `analyse` 79 ms in `logCore.js`). Fix: run the scan and `analyse` in time slices that yield to the page.
- GLB: one function in the bundled three.js (`M`, 425 ms), the geometry build for 250,000 vertices. Fix: build in steps with yielding, or cap the mesh drawn at open.
These three are still in `EXCEPTIONS`; the profiles are the starting point for fixing them.

## Perf fixes, result
| Family | Longest task before | After | Status |
|---|---|---|---|
| Log (260k lines) | 409 ms | 177 ms | Fixed: `analyseAsync` in `logCore.js` works in 20 ms slices and yields; render 947 ms to 7863 ms (still under 10 s). Exception removed, budget strict. Unit test checks it equals the one-piece result. |
| GLB (498k triangles) | 371 ms | 313 ms | Improved only: `modelView.js` now yields between parse, mesh collection and statistics. The rest is one block inside bundled three.js (likely the first GPU upload under the software renderer). Still an exception, ceiling 600 ms. |
| XLSX (100k rows) | 991 ms | 991 ms | Not fixed. The block is ExcelJS `workbook.xlsx.load` (sax parse and row reconcile in the vendored library, about 1.3 s of busy time with JSZip inflate). The hidden-content scan already yields every 12 ms. Real fix needs a worker plus a cheaper way to hand the workbook back (rebuilding ExcelJS's model on the main thread is itself synchronous), or a values-only path for big files that would drop styles on save. That is a design decision for the owner. Still an exception, ceiling 1500 ms. |
