# Overnight audit: rules for every agent

Repo: /Users/musfiqurtuhin/Documents/HaorGrix/Tooling/ultimate-viewer, branch agent9/post-handoff-fixes. Goal: enterprise-grade, sellable product by morning. Nothing is "done" until measured results are green; fix what fails and re-run only what failed, in a loop, until green or until a genuine blocker is documented.

## Hard rules
- Never push, tag, publish or merge. Commit locally only. No Co-Authored-By lines. Commit message format `type(scope): short description`.
- pnpm only. Never run `rm -r` or `rm -rf` (delete single files with `rm`, empty folders with `rmdir`).
- Disk is nearly full: about 4 GB free on the data volume. Do not download or generate more than 300 MB in total, no Docker images, no new VS Code downloads except where your brief says so. Keep corpora and outputs under `/Users/musfiqurtuhin/Desktop/UltimateViewer-Review/` (conformance, reports) or the scratchpad, never inside the repo unless small text.
- Never use the email zennpsi@gmail.com anywhere. UI text says "the editor", never "VS Code". English only UI. Text inside files in any script must display correctly.
- Never take full-screen screenshots (the owner's other windows show private work). Only capture the page or window you own (Playwright page screenshots).
- Do not touch CHANGELOG.md or documentation/Coverage-Counts.md (the driver writes those). Write your own report under documentation/audit-2026-11-11/<your-area>.md in plain English, numbers first.
- Other agents work in the same repo at the same time. Edit only the files in your area, stage only your own paths with `git add <paths>` and commit with `git commit <paths> -m ...`; if you hit `index.lock`, wait and retry. Never run `git add -A`, `git stash`, `git reset` or `git checkout .`.
- Heavy runs (browser e2e, the audit harness, the real-editor suite, anything that opens a browser or the editor for more than a minute) MUST go through the lock: `scripts/with-heavy-lock.sh <command>` run with run_in_background so you are notified when it ends. Light unit tests (vitest) do not need it. Check `uptime`; if load stays above 8, wait.
- Real fixes only: if a defect is in the product, fix the product and add a regression test; do not weaken tests or allow-list real failures. An allow-list entry needs a written reason in the report.
- Size yourself for about 35 tool turns. If the job is bigger, finish a coherent part, commit, and say precisely what remains in your report.
- Final report (under 150 words): numbers (rows checked, passed, failed, fixed), what remains, commit hashes.

## Tools on this Mac
soffice (LibreOffice headless), ffmpeg/ffprobe, magick/convert (ImageMagick), pdfinfo/pdftotext (poppler), sqlite3, python3, node, gh. Not installed: qpdf, exiftool, docker is installed but do not use it (disk).

## Where things are
- Samples: /Users/musfiqurtuhin/Desktop/UltimateViewer-Review/samples (145 files) and test/e2e/samples.
- Browser harness: test/e2e (Playwright; see audit-all.mjs for how a file is opened in the viewer page with a theme).
- Real-editor suite: test/integration (env ULTIMATE_VIEWER_TEST_VSCODE, ULTIMATE_VIEWER_PACKAGE_DIR, ULTIMATE_VIEWER_TEST_GREP).
- Counts and registries: scripts/coverage-counts.mjs, documentation/Coverage-Counts.md, documentation/Master-Feature-Matrix.md.
