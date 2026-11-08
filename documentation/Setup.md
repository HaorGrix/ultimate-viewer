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
| `ultimateViewer.hiddenContent.autoScan` | badge | The hidden-content check after a file opens: `badge`, `banner` or `off`. |

## Release

1. Update `CHANGELOG.md` and the version in `package.json`.
2. Tag `v<version>` and push the tag.
3. The Publish workflow checks the tag against `package.json` and the changelog, runs `pnpm run check`, publishes to Open VSX and the Marketplace when `OPEN_VSX_TOKEN` and `VSCE_TOKEN` are set as repository secrets, and attaches the `.vsix` to a GitHub release.


## Sample files for manual testing

`node scripts/make-samples.mjs [folder]` writes one sample of every supported type (documents, spreadsheets, slides, e-book, email, archives, SQLite databases, images, audio, video), plus damaged, renamed, empty, very large and hostile files, to `~/Desktop/UltimateViewer-Review/samples` by default. Audio, video and most image formats need ffmpeg and ImageMagick. `UV_SAMPLES=<folder> node test/e2e/smoke-samples.mjs` opens every file in the browser harness and fails on an error page, a "Failed to load" message, a page error or a script dialog.

`node scripts/make-hidden-fixtures.mjs [folder]` writes the crafted hidden-content files (and their clean controls) to `test/fixtures/hidden` or the folder given. `scripts/make-samples.mjs` writes the same files into the review pack. Run the scanners over a generated folder with `UV_SAMPLES=<folder> pnpm exec vitest run test/hidden/samples.test.js`: no file may be suspicious except the crafted and hostile ones.
