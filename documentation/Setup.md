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
| `ultimateViewer.confirmLossySave` | true | Ask before overwriting Word and Excel files. |

## Release

1. Update `CHANGELOG.md` and the version in `package.json`.
2. Tag `v<version>` and push the tag.
3. The Publish workflow checks the tag against `package.json` and the changelog, runs `pnpm run check`, publishes to Open VSX and the Marketplace when `OPEN_VSX_TOKEN` and `VSCE_TOKEN` are set as repository secrets, and attaches the `.vsix` to a GitHub release.
