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
| `ultimateViewer.agentTools.enabled` | true | Editor language model tools for reading documents. |
| `ultimateViewer.agentTools.mcpAutoRegister` | false | Offer the MCP document reader to the editor's agent. |

| `ultimateViewer.review.enabled` | true | Show the Changes button and keep earlier versions of open files in memory. |
| `ultimateViewer.review.maxBaselineMB` | 50 | Memory for earlier versions of all open files, in MB. |
| `ultimateViewer.review.autoShowChip` | true | Show the count chip after a live reload. |
| `ultimateViewer.ai.enabled` | true | Show the Ask AI toolbar on a selection. |
| `ultimateViewer.ai.defaultTarget` | empty | The AI target used last (set automatically). |
| `ultimateViewer.ai.confirmBeforeSend` | true | Show what will be sent before the first send of a session. |
| `ultimateViewer.ai.maxChars` | 20000 | Most characters of a selection that are sent (500 to 200000). |
| `ultimateViewer.ai.allowAutoRun` | false | Allow routes that make an agent start working at once. Off: the prompt is only filled into the agent's input |
| `ultimateViewer.ai.customTargets` | empty | Your own AI targets: `{ id, label, command, args }` with `{prompt}`, `{text}`, `{path}`, `{relativePath}`, `{location}`, `{task}` in `args`. |

## Ask AI

Select text in a viewer and use the bar that appears, or run **Ultimate Viewer: Ask AI About Selection** (`Alt+Shift+A`). **Ultimate Viewer: Show AI Targets** lists the agents found in this editor and why each is or is not available (in the Ultimate Viewer log). To test the host side without a real agent, `pnpm run test:integration` loads a fake agent extension from `test/integration/fixtures/fake-agent`. To add an agent, add an entry to `src/ai/targets.json`; no code change is needed.

| `ultimateViewer.links.enabled` | true | Act on links to a place in a file (fragments, the `vscode://haorgrix.ultimate-viewer/open` link, text and terminal links). |
| `ultimateViewer.links.copyFormat` | path | What Copy Link to This Place copies: `path`, `uri` or `both`. |

## Testing links to a place

`node --test --test-concurrency=1 test/e2e/citations.e2e.mjs` drives every viewer in the browser harness. `env -u ELECTRON_RUN_AS_NODE pnpm run test:integration` opens a PDF and a CSV through the link handler and through `vscode.open` with a fragment in a real editor. Try it by hand: run **Ultimate Viewer: Open File at a Place...**, enter `docs/report.pdf` and `page=2`.

| `ultimateViewer.hiddenContent.autoScan` | badge | The hidden-content check after a file opens: `badge`, `banner` or `off`. |

## Release

1. Update `CHANGELOG.md` and the version in `package.json`.
2. Tag `v<version>` and push the tag.
3. The Publish workflow checks the tag against `package.json` and the changelog, runs `pnpm run check`, publishes to Open VSX and the Marketplace when `OPEN_VSX_TOKEN` and `VSCE_TOKEN` are set as repository secrets, and attaches the `.vsix` to a GitHub release.


## Sample files for manual testing

`node scripts/make-samples.mjs [folder]` writes one sample of every supported type (documents, spreadsheets, slides, e-book, email, archives, SQLite databases, images, audio, video), plus damaged, renamed, empty, very large and hostile files, to `~/Desktop/UltimateViewer-Review/samples` by default. Audio, video and most image formats need ffmpeg and ImageMagick. `UV_SAMPLES=<folder> node test/e2e/smoke-samples.mjs` opens every file in the browser harness and fails on an error page, a "Failed to load" message, a page error or a script dialog.

## Agent tools

`pnpm run compile` builds `dist/agent/register.js` (editor tools) and `dist/mcp/server.js` (MCP server). Run the server by hand with `node dist/mcp/server.js --root <folder>`; `--help` lists the options and exit codes. Settings: `ultimateViewer.agentTools.enabled` (true), `ultimateViewer.agentTools.mcpAutoRegister` (false). Tests: `pnpm exec vitest run test/agent` (the end-to-end file builds the worker and server first) and the real-editor suite with `env -u ELECTRON_RUN_AS_NODE pnpm run test:integration`. Client setup steps: [Agent-Tools.md](Agent-Tools.md).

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

`node scripts/make-hidden-fixtures.mjs [folder]` writes the crafted hidden-content files (and their clean controls) to `test/fixtures/hidden` or the folder given. `scripts/make-samples.mjs` writes the same files into the review pack. Run the scanners over a generated folder with `UV_SAMPLES=<folder> pnpm exec vitest run test/hidden/samples.test.js`: no file may be suspicious except the crafted and hostile ones.
