# FileGrix 0.3.0 documentation: verification notes

Internal notes written while assembling the current version documentation. They list facts that could not be verified and places where repository documents disagree.

# Facts that differ between documents

These were found while writing this part. The code or a script run was taken as correct.

- `documentation/Overview.md` says nested archives go four levels deep; `src/webview/archiveCore.js` sets `maxDepth: 3`, and `documentation/file-types/archives.md` says 3. This part uses 3.
- `documentation/Overview.md` and `Morning-Report.md` still record 2,738 unit tests, 566 browser tests and a 1,144-page audit. The latest figures are 3,234 unit tests (run for this document), 624 browser tests, 75 real-editor tests and a 4,602-page audit.
- `documentation/Learnings.md` says "all 24 vendored libraries" and `Overview.md` says 18 libraries in 19 files; `MANIFEST.json` and `THIRD-PARTY-NOTICES.md` list 25 files and 237 data assets (verified by script).
- `SECURITY.md` says `unsafe-eval` is allowed "only for spreadsheet files"; `src/formats.ts` also gives it to `csv` and `tsv` pages, which open in the spreadsheet viewer.
- `documentation/Overview.md` still says the 0.3.0 package is unpublished and the licence is undecided; `LICENSE`, `package.json` and `brand.config.json` now say MIT.
