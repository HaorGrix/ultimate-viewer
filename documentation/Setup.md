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
| `ultimateViewer.links.enabled` | true | Act on links to a place in a file (fragments, the `vscode://haorgrix.ultimate-viewer/open` link, text and terminal links). |
| `ultimateViewer.links.copyFormat` | path | What Copy Link to This Place copies: `path`, `uri` or `both`. |

## Testing links to a place

`node --test --test-concurrency=1 test/e2e/citations.e2e.mjs` drives every viewer in the browser harness. `env -u ELECTRON_RUN_AS_NODE pnpm run test:integration` opens a PDF and a CSV through the link handler and through `vscode.open` with a fragment in a real editor. Try it by hand: run **Ultimate Viewer: Open File at a Place...**, enter `docs/report.pdf` and `page=2`.

## Release

1. Update `CHANGELOG.md` and the version in `package.json`.
2. Tag `v<version>` and push the tag.
3. The Publish workflow checks the tag against `package.json` and the changelog, runs `pnpm run check`, publishes to Open VSX and the Marketplace when `OPEN_VSX_TOKEN` and `VSCE_TOKEN` are set as repository secrets, and attaches the `.vsix` to a GitHub release.


## Sample files for manual testing

`node scripts/make-samples.mjs [folder]` writes one sample of every supported type (documents, spreadsheets, slides, e-book, email, archives, SQLite databases, images, audio, video), plus damaged, renamed, empty, very large and hostile files, to `~/Desktop/UltimateViewer-Review/samples` by default. Audio, video and most image formats need ffmpeg and ImageMagick. `UV_SAMPLES=<folder> node test/e2e/smoke-samples.mjs` opens every file in the browser harness and fails on an error page, a "Failed to load" message, a page error or a script dialog.
