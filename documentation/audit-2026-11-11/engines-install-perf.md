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
