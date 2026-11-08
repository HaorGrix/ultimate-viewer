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
| `ultimateViewer.ai.enabled` | true | Show the Ask AI toolbar on a selection. |
| `ultimateViewer.ai.defaultTarget` | empty | The AI target used last (set automatically). |
| `ultimateViewer.ai.confirmBeforeSend` | true | Show what will be sent before the first send of a session. |
| `ultimateViewer.ai.maxChars` | 20000 | Most characters of a selection that are sent (500 to 200000). |
| `ultimateViewer.ai.allowAutoRun` | false | Allow routes that make an agent start working at once. Off: the prompt is only filled into the agent's input |
| `ultimateViewer.ai.customTargets` | empty | Your own AI targets: `{ id, label, command, args }` with `{prompt}`, `{text}`, `{path}`, `{relativePath}`, `{location}`, `{task}` in `args`. |

## Ask AI

Select text in a viewer and use the bar that appears, or run **Ultimate Viewer: Ask AI About Selection** (`Alt+Shift+A`). **Ultimate Viewer: Show AI Targets** lists the agents found in this editor and why each is or is not available (in the Ultimate Viewer log). To test the host side without a real agent, `pnpm run test:integration` loads a fake agent extension from `test/integration/fixtures/fake-agent`. To add an agent, add an entry to `src/ai/targets.json`; no code change is needed.

## Release

1. Update `CHANGELOG.md` and the version in `package.json`.
2. Tag `v<version>` and push the tag.
3. The Publish workflow checks the tag against `package.json` and the changelog, runs `pnpm run check`, publishes to Open VSX and the Marketplace when `OPEN_VSX_TOKEN` and `VSCE_TOKEN` are set as repository secrets, and attaches the `.vsix` to a GitHub release.


## Sample files for manual testing

`node scripts/make-samples.mjs [folder]` writes one sample of every supported type (documents, spreadsheets, slides, e-book, email, archives, SQLite databases, images, audio, video), plus damaged, renamed, empty, very large and hostile files, to `~/Desktop/UltimateViewer-Review/samples` by default. Audio, video and most image formats need ffmpeg and ImageMagick. `UV_SAMPLES=<folder> node test/e2e/smoke-samples.mjs` opens every file in the browser harness and fails on an error page, a "Failed to load" message, a page error or a script dialog.
