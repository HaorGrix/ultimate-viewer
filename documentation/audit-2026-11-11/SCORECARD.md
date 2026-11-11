# FileGrix 0.3.0 scorecard (2026-11-12)

Final build: commit a72ba6a, pre-release packages 9.7 MB each (Open VSX and Marketplace variants), package audit 0 findings.

| Area | Verified | Not verified | Rating |
|---|---|---|---|
| Viewers (527 extensions) | conformance matrix, 145 real samples, 26 themes x 4654 pages, no accessibility violations | 55 extensions have no real sample | Strong |
| Editors (515) | round-trip suite, atomic saves, read-only refusal | very large files (XLSX 100k rows blocks about 1 s) | Strong |
| Converters (183 pairs) | golden outputs checked by independent tools (soffice, pdfinfo, ffprobe, magick, sqlite3, openssl) | Cancel does not abort synchronous work | Strong |
| UI controls | every visible control clicked; keyboard and focus audit | toolbar wraps to 2 or 3 rows at 320 px (deferred) | Good |
| Security and licences | fuzz, CSP, path and secret scan, notices | EPL items (elkjs, Graphviz) need an owner decision | Good, one open decision |
| Runtime | real editor 1.145.3 and 1.104.0 both 86 of 86 | 1.75 floor, Windows, Linux (CI written, unrun) | Partly verified |
| Performance | budgets met except XLSX open (about 1 s of 1.5 s ceiling) and GLB (313 ms of 600 ms) | package over 25 MB soft warning (26.2 MB) | Acceptable |

Overall: ready for a pre-release to testers. Not yet proven for a stable sale on Windows, Linux or the 1.75 editor floor.

## Ship commands (not run, need an explicit yes)
git push origin agent9/post-handoff-fixes
git tag v0.3.0-pre && git push origin v0.3.0-pre
Publish release-out/ultimate-viewer-0.3.0-openvsx.vsix as a pre-release on Open VSX (musfiqurtuhin).
