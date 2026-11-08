# Setup

```sh
corepack enable
pnpm install
pnpm run check
pnpm run package    # writes ultimate-viewer-<version>.vsix
```

Run from source: open the folder in VS Code and press F5.

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `ultimateViewer.maxFileSizeMB` | 100 | Largest document the viewer loads. Audio, video and images are streamed and not limited. |
| `ultimateViewer.allowEditing` | true | Turn off for a read-only viewer. |
| `ultimateViewer.confirmLossySave` | true | Ask before overwriting Excel files. |
| `ultimateViewer.autoRefresh` | unlessEdited | Reload an open viewer when its file changes on disk: `always`, `unlessEdited` or `off`. |
| `ultimateViewer.extract.maxCharacters` | 400000 | Most characters one headless extraction returns. |
| `ultimateViewer.extract.timeoutSeconds` | 30 | Seconds one extraction may run. |
| `ultimateViewer.extract.includeComments` | true | Include comments and tracked changes in extracted text, marked as such. |

## Release

1. Update `CHANGELOG.md` and the version in `package.json`.
2. Tag `v<version>` and push the tag.
3. The Publish workflow checks the tag against `package.json` and the changelog, runs `pnpm run check`, publishes to Open VSX and the Marketplace when `OPEN_VSX_TOKEN` and `VSCE_TOKEN` are set as repository secrets, and attaches the `.vsix` to a GitHub release.


## Sample files for manual testing

`node scripts/make-samples.mjs [folder]` writes one sample of every supported type (documents, spreadsheets, slides, e-book, email, archives, SQLite databases, images, audio, video), plus damaged, renamed, empty, very large and hostile files, to `~/Desktop/UltimateViewer-Review/samples` by default. Audio, video and most image formats need ffmpeg and ImageMagick. `UV_SAMPLES=<folder> node test/e2e/smoke-samples.mjs` opens every file in the browser harness and fails on an error page, a "Failed to load" message, a page error or a script dialog.

## Headless extraction (developers and tools)

`pnpm run compile` also builds `dist/extract/worker.js` and `dist/extract/index.js`. The command line front end prints one JSON document:

```sh
node scripts/extract-cli.mjs <file>                       # extract everything up to the limits
node scripts/extract-cli.mjs <file> --describe            # structure only: pages, sheets, slides, entries, tables
node scripts/extract-cli.mjs <file> --pages 1-3           # PDF pages (also EPUB chapters)
node scripts/extract-cli.mjs <file> --sheet Sales --range B2:D20
node scripts/extract-cli.mjs <file> --slides 2-4
node scripts/extract-cli.mjs <file> --entry path/in/archive.txt
node scripts/extract-cli.mjs <file> --table 0 --rows 1-50  # Word or SQLite table; also --rows for CSV, Parquet, notebooks
node scripts/extract-cli.mjs <file> --lines 10-80
node scripts/extract-cli.mjs <file> --no-comments --max-chars 20000 --timeout 10 --wrap
```

It exits 1 with `{ "ok": false, "error": { "code", "message" } }` when the path does not exist, is a directory or is a symbolic link (links are never followed). `--wrap` puts the text inside the untrusted-content header and footer. Settings: `ultimateViewer.extract.maxCharacters` (400000), `ultimateViewer.extract.timeoutSeconds` (30), `ultimateViewer.extract.includeComments` (true). The interface for code is in [Extract-API.md](Extract-API.md).

Tests for it: `pnpm exec vitest run test/extract` (about 1 minute). Fixtures are in `test/extract/fixtures`; the reviewed expected output of each is in `test/extract/golden`. After a deliberate change, regenerate with `UV_UPDATE_GOLDEN=1 pnpm exec vitest run test/extract/golden.test.ts` and read the diff. The performance test prints its measurements (`PERF ...` lines).
