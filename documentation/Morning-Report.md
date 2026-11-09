# Morning report, 2026-11-09

Version 0.3.0 is built and ready for review. Nothing has been pushed, merged to main, tagged or published.

## The package
- File: `ultimate-viewer-0.3.0.vsix`, 395 files, 8.21 MB.
- SHA-256: `a15a1c65be387f39d77dc9683d67dd392cb597e1d9cdb83c0bbee02253b1af92`.
- It contains no test files, source maps, env files or keys. It does contain the licence, security policy, third-party notices, the MCP server, the extraction worker and the Noto Serif Bengali font with its licence.
- Installed into your Antigravity as `haorgrix.ultimate-viewer-0.3.0`. Run "Developer: Reload Window" there before testing, otherwise the old host code keeps running.

## What passed
| Check | Result |
|---|---|
| Unit tests | 2,738 pass |
| Browser end-to-end | 566 of 566 pass |
| Real-editor integration | 66 of 66 in two of the last three runs; the other run had 40 pass and 11 fail |
| Theme contrast tests | 69 of 69 pass |
| Full 26-theme accessibility audit | 4,602 pages, 1 finding, fixed; the re-run limited to the affected files is clean |
| Dependency audit | pinned by SHA-256, OSV audit clean at build time |

## What was not run
- The full 4,602-page audit was not repeated after the last small changes. Only the filtered re-run was done.
- No smoke test in Cursor, Windsurf or Kiro. See `Editor-Compatibility.md` for what is verified and what is only expected.
- The Bengali strings have not been read by a native speaker.

## Known open problem
The real-editor suite fails intermittently (3 of about 10 full runs). When it fails, the viewers opened after the takeover tests never send `ready`. Each suite alone and the browser suite never fail. The cause is not found and is recorded in `Learnings.md`. It looks like a stall in the test window, not in the product, but that is not proven.

## Decisions only you can make
1. Licence (MIT recommended) and the legal name for the copyright line.
2. Final product name, then run `brand.config.json` through `apply-brand.mjs` (dry run, then `--write`), `verify-brand.mjs` and `build-release.mjs`.
3. Whether to ship a one-week pre-release first.
4. Who reviews `Bengali-Review.csv`.

## Open VSX
- The TXT record for issue #15319 (`haorgrix`) is live on haorgrix.com. Reply on the issue that it is in place.
- #15319 (`haorgrix`) and #15441 (`musfiqurtuhin`) wait for the administrators.
- In Open VSX settings, confirm `haorgrix` is listed under your account. On the VS Code Marketplace, confirm the publisher `haorgrix` exists.

## Wave 3 status (updated 2026-11-10)
Built and merged: archive extraction, CSV dialect controls, PDF view settings and page tools, Word reading tools, slide navigation, spreadsheet conversion, 33 new file patterns (107 in total), marketing text. Not built: rendered-page capture and safe agent edits.

## Ship steps
Follow `Release-Runbook.md`. Every publish step waits for your explicit yes.
