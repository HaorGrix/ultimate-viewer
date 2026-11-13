# Editor compatibility

Written 2026-11-09. This file says where Ultimate Viewer runs, how sure we are for each place, and how to test a new one. Technical terms are explained where they first appear and in [Glossary.md](Glossary.md). The short version is in [Overview.md](Overview.md) section 5; this file is the full one.

## 1. How to read this file

**Status words.** Each environment has exactly one.

| Status | Meaning |
|---|---|
| VERIFIED | We ran the extension there. The row says what was run and when. |
| EXPECTED | Same VS Code base and the same extension API, so it should work. Not run. |
| PARTIAL | It works, but some features are unavailable by design. The row lists them. |
| UNKNOWN | We do not know. No evidence either way. |
| NOT SUPPORTED | Cannot work. It is not a VS Code editor. |

**What "VERIFIED" does and does not mean.** The real-editor tests in `test/integration/` prove that the extension activates, opens seven file types in the custom editor, applies settings, takes over chat and agent opens, reloads on disk changes, and reverts. They do not prove every viewer on every operating system. The 179 browser tests of the viewer pages alone (Chrome, outside any editor) prove the viewer code, not the editor around it.

**Honest limits of this document.** Product facts about other editors (which registry they use, their base VS Code version, their command-line name) come from the owner's earlier notes, [Publishing-Plan.md](Publishing-Plan.md) and [Market-Research.md](Market-Research.md), or from memory of vendor documentation. They were not re-fetched while writing this file, except for Antigravity, which is installed on the build machine and was read directly. Treat every such fact as "check before you rely on it".

**Publishing state.** The extension is not published yet (Overview section 5). Until it is, every install below uses "Install from VSIX". The registry listing ids will be `musfiqurtuhin.ultimate-viewer` on Open VSX (existing listing, kept for its 2,424 users) and `haorgrix.ultimate-viewer` on the VS Code Marketplace.

## 2. Terms used below

- **Extension host.** The separate process inside an editor that runs extensions. In a desktop editor it is a Node.js process. In a browser editor it is a web worker, which has no Node.js.
- **Webview.** A sandboxed web page inside the editor. All our viewers (PDF, spreadsheet and the rest) are webviews.
- **Custom editor.** An editor tab that a extension draws itself (here, with a webview) instead of the plain text editor. This is how files open in the viewer.
- **Registry.** The online store an editor installs extensions from. Microsoft's VS Code Marketplace may be used only by Microsoft's own products. Most other VS Code based editors use Open VSX, run by the Eclipse Foundation.
- **VSIX.** The extension package file. Every editor can install one from disk.
- **Engine.** The `engines.vscode` field in `package.json`. Ours is `^1.90.0`: the extension asks for VS Code 1.90 or newer, or an editor based on such a version.
- **Feature detection.** Code that checks whether an API exists at run time and skips the feature when it does not, instead of assuming a version. Our language model tools and MCP registration work this way (`src/agent/vscode/lmApi.ts`).

## 3. What the extension needs from the editor

| Need | Where it is declared or used | Why |
|---|---|---|
| Custom editors with webviews | `contributes.customEditors` (package.json) | Every viewer. Without it nothing opens. |
| `engines.vscode ^1.90.0` | package.json | Minimum editor version. |
| Activation events `onStartupFinished`, `onUri` | package.json | Start after the window is ready, and when an open link arrives. |
| Workspace Trust declaration | `capabilities.untrustedWorkspaces.supported: true` | Works in Restricted Mode. Files are read as hostile input anyway. |
| Virtual workspace declaration | `capabilities.virtualWorkspaces.supported: true` | Works on file systems that are not on disk, such as github.dev. |
| Web extension entry | `"browser": "./dist/web/extension.js"` | Runs in a browser extension host. Built by `esbuild.js` with no Node modules except small shims. |
| Language model tools (`vscode.lm.registerTool`) | `src/agent/vscode/registerTools.ts`, `lmApi.ts` | Lets the editor's own agent read PDF and Office files. Desktop only, feature-detected. |
| MCP server definition provider | `contributes.mcpServerDefinitionProviders`, `lmApi.ts` | Offers our MCP server to the editor's agent (setting `mcpAutoRegister`, default off). Desktop only, feature-detected. |
| URI handler | `src/citations.ts` (`registerUriHandler`) | The `vscode://haorgrix.ultimate-viewer/open?...` link. |
| Terminal link provider and document link provider | `src/citations.ts` | Clickable `report.pdf#page=12` in terminals and text. |
| File system watcher | `src/documentWatcher.ts` | Refresh when the file changes on disk. |
| Git extension API (`vscode.git`) | `src/review/gitBaseline.ts` | Baseline for the change summary. Optional. |
| Clipboard (`vscode.env.clipboard`) | `src/copyLink.ts`, `src/ai/` | Copy Link, Copy as prompt, MCP snippets. |
| Node.js (extension host only) | `src/printFile.ts`, `dist/agent/`, `dist/mcp/server.js` | Print temp file, agent tools, MCP server. |
| `env.openExternal` | `src/printFile.ts`, `src/viewerProvider.ts` | Open the print copy, or a file, in another application. |

## 4. Where each part runs (local UI, remote host)

In Remote SSH, WSL, Dev Containers and Tunnels, the editor is split in two. The window (the UI, and every webview) runs on your own computer. The extension host runs on the remote machine, next to the files. This is VS Code's normal design for extensions that are not marked as UI extensions.

Ultimate Viewer sets no `extensionKind`, so VS Code runs it in the remote extension host. The consequences:

| Part | Where it runs in a remote window | Effect |
|---|---|---|
| Viewer pages (all webviews) | On your computer, inside the local window | They draw fast and use your screen. File bytes stream from the remote host to the webview. |
| Reading and saving the file, file watching, links, Git baseline | Remote extension host | Work on the remote files, as expected. |
| Language model tools and the MCP server (`dist/mcp/server.js`) | Remote extension host (Node.js, on the remote machine) | They read the remote files. The MCP server is a process on the remote machine; an agent that runs on your computer cannot reach it unless it also runs remotely. |
| Print through a temporary file, and `openExternal` of that file | Disabled when `env.remoteName` is set (`canUseTempFiles()`) | A remote machine cannot open an app on your computer. Print falls back to saving a PDF through the editor's save dialog. Not run in a real remote window. |
| Text extraction (`Extract-API.md`) | Remote extension host | Same code as locally. |

**Browser editors** (vscode.dev, github.dev) have no Node.js at all. The web build runs in a web worker; the Node-only parts (print temp file, agent tools, MCP server) are off and show a message. Codespaces in the browser is different: the UI is in the browser, but the extension host is a real Linux container with Node.js, so the full desktop code path runs there.

## 5. Environments

Base version, registry and install commands for products other than VS Code come from section 1's caveat.

### 5.1 Summary

| # | Environment | Vendor | Engine or base | Registry | Status |
|---|---|---|---|---|---|
| 1 | VS Code stable, macOS Apple Silicon | Microsoft | 1.145.2 tested | Marketplace | VERIFIED |
| 2 | VS Code stable, Windows (x64, Arm64) | Microsoft | 1.90+ | Marketplace | EXPECTED |
| 3 | VS Code stable, Linux (x64, Arm64) | Microsoft | 1.90+ | Marketplace | EXPECTED |
| 4 | VS Code stable, macOS Intel | Microsoft | 1.90+ | Marketplace | EXPECTED |
| 5 | VS Code Insiders | Microsoft | newest daily build | Marketplace | EXPECTED |
| 6 | VS Code 1.90.0 (minimum), Linux, macOS and Windows in CI | Microsoft | 1.90.0 | Marketplace | EXPECTED |
| 7 | vscode.dev | Microsoft | web build | Marketplace | PARTIAL |
| 8 | github.dev | GitHub | web build | Marketplace | PARTIAL |
| 9 | GitHub Codespaces | GitHub | remote host, browser or desktop UI | Marketplace | PARTIAL |
| 10 | Remote SSH | Microsoft | split UI and host | Marketplace | PARTIAL |
| 11 | WSL | Microsoft | split UI and host | Marketplace | PARTIAL |
| 12 | Dev Containers | Microsoft | split UI and host | Marketplace | PARTIAL |
| 13 | Remote Tunnels | Microsoft | split UI and host | Marketplace | PARTIAL |
| 14 | VSCodium | community | follows VS Code | Open VSX | EXPECTED |
| 15 | Cursor | Anysphere | VS Code fork, base not checked | Open VSX | EXPECTED |
| 16 | Windsurf | Cognition (formerly Codeium) | VS Code fork, base not checked | Open VSX | EXPECTED |
| 17 | Antigravity IDE 2.6.0 | Google | VS Code 1.107.0 (read from the app) | Open VSX (read from the app) | VERIFIED |
| 18 | Kiro | Amazon | VS Code fork, base not checked | Open VSX | EXPECTED |
| 19 | Trae | ByteDance | VS Code fork, base not checked | not confirmed | EXPECTED |
| 20 | Positron | Posit | VS Code fork, base not checked | Open VSX | EXPECTED |
| 21 | Eclipse Theia | Eclipse Foundation | own implementation of the API | Open VSX | UNKNOWN |
| 22 | Gitpod Classic (OpenVSCode Server) | Gitpod | follows VS Code | Open VSX | EXPECTED |
| 23 | Ona (Gitpod's successor) | Ona | not checked | not checked | UNKNOWN |
| 24 | code-server | Coder | follows VS Code | Open VSX | EXPECTED |
| 25 | Eclipse Che | Eclipse Foundation | Che-Code (VS Code) or Theia, by setting | Open VSX | UNKNOWN |
| 26 | Zed | Zed Industries | not VS Code based | own | NOT SUPPORTED |
| 27 | JetBrains IDEs | JetBrains | not VS Code based | JetBrains Marketplace | NOT SUPPORTED |
| 28 | Visual Studio | Microsoft | not VS Code based | Visual Studio Marketplace | NOT SUPPORTED |
| 29 | StackBlitz | StackBlitz | not checked | not checked | UNKNOWN |
| 30 | CodeSandbox | CodeSandbox | not checked | not checked | UNKNOWN |

Count by status (30 environments): VERIFIED 3, EXPECTED 12, PARTIAL 7, UNKNOWN 5, NOT SUPPORTED 3.

### 5.2 What was actually run (the VERIFIED set)

| Row | What was run | When | Evidence |
|---|---|---|---|
| 1 | The real-editor suite `test/integration/suite.ts` in VS Code 1.145.2 (downloaded and driven by `@vscode/test-electron`), macOS arm64: 14 tests pass (activation, 7 formats opened in the custom editor, settings defaults, chat and agent takeover, Reopen With). Later tests were added to that file (disk rewrite, revert, Bengali font setting, open at a place); their pass counts on the final code are not recorded in Overview. | Counts recorded 2026-11-08 | Overview section 5, `test/integration/runTest.ts` |
| 6 | The same suite with `ULTIMATE_VIEWER_TEST_VSCODE=1.75.0` (Electron 19.1.9, Chromium 102.0.5005.194, read from the app): same 14 tests pass. The run found and fixed two old-browser bugs (module loading, `Promise.withResolvers`). | 2026-11-08 | Overview section 5 |
| 17 | Installed and used by the owner by hand, before the latest security upgrades. That is where the "Failed to load file" bug was found and fixed. A copy `haorgrix.ultimate-viewer-0.3.0` sits in `~/.antigravity-ide/extensions` (folder dated 2026-11-08 21:47; its `dist` holds only `extension.js` and `web`, so it is an earlier build than the one with agent tools and the MCP server). Not re-run on the final code. What the owner saw beyond that bug was not recorded. | 2026-11-08 | Overview section 5, this file section 5.3 |

Also verified, but not an editor: the browser build runs in `@vscode/test-web` with headless Chromium (`pnpm run test:web`, `test/web/suite.ts`): spreadsheet, Markdown, zip, PDF, PowerPoint and JPEG render. This is the real VS Code web workbench, not vscode.dev itself. It is the evidence behind the PARTIAL status of rows 7 and 8.

### 5.3 Antigravity, as read from the installed app (2026-11-09)

Read only, from `/Applications/Antigravity IDE.app/Contents/Resources/app/product.json` and `package.json`. Nothing was started.

| Field | Value |
|---|---|
| Name, vendor | Antigravity IDE, Google |
| IDE version (`ideVersion`) | 2.6.0 |
| VS Code base (`version`) | 1.107.0. Above our 1.90 minimum. Newer APIs are feature-detected. |
| Release date in product.json | 2026-10-26 |
| Quality | stable |
| Commit | 9e3a5da5d6731effd57d47d88bbe5df14ac6ccdd |
| Extension registry | Open VSX: gallery `https://open-vsx.org/vscode/gallery`, item URL `https://open-vsx.org/vscode/item` |
| URI scheme | `antigravity-ide` (so our link is `antigravity-ide://haorgrix.ultimate-viewer/open?file=...`; not clicked in a real run) |
| Application name, data folder | `antigravity-ide`, `~/.antigravity-ide` |
| Command-line launcher | `~/.antigravity-ide/antigravity-ide/bin/antigravity-ide` exists. Its flags were not run. [Release-Runbook.md](Release-Runbook.md) assumes `--install-extension` and `--user-data-dir` work as in VS Code; that is not verified. |
| Architecture of this install | arm64 (Mach-O) |
| Built-in agent commands | `antigravity.addContext` (fill only), `antigravity.sendPromptToAgentPanel` (may send), found in the application bundle. See [AI-Agent-Targets.md](AI-Agent-Targets.md). |
| MCP config file for our server | `~/.gemini/config/mcp_config.json` or `<workspace>/.agents/mcp_config.json`, format read in vendor docs, not run ([Agent-Tools.md](Agent-Tools.md)). |

### 5.4 Per environment: install steps and feature availability

Common first step for all VS Code family editors while we are unpublished: build or download `ultimate-viewer-<version>.vsix`, then use the editor's Command Palette command **Extensions: Install from VSIX...**, or the Extensions view menu (the three dots) and **Install from VSIX...**. After the listing exists, search for "Ultimate Viewer" in the Extensions view. A command line install, where the editor has one, is `<command> --install-extension <file.vsix or id>`. Add `--force` to replace an installed version.

Availability key in the tables: **Yes** (the editor implements it, same as VS Code), **No** (by our design or the editor's limits), **Detect** (feature-detected, works only if the editor has the API), **Not run** (should work, no test).

#### Group A: VS Code desktop (rows 1 to 6)

- Install: Marketplace search, or `code --install-extension haorgrix.ultimate-viewer`, or `code --install-extension ultimate-viewer-<version>.vsix`. Insiders uses `code-insiders`.
- Operating systems: the package has no native code (section 6), so the same VSIX serves Windows, macOS and Linux, on x64 and Arm64.
- Row 6 (1.90.0) is the oldest we support. Older editors will not install (engine check). Tests on VS Code 1.82 and 1.85 showed Ask AI hanging (fixed) and a viewer that sometimes does not render when a file is reopened right after being closed mid-startup; 1.90 and 1.96 pass the whole suite repeatedly. 1.90 is also the first editor with Node 20, which the PDF reader (pdf.js 6) needs.

| Feature | Availability |
|---|---|
| Custom editors with webviews | Yes (rows 1 and 6 run) |
| Workspace Trust and virtual workspace declarations | Yes |
| Web extension entry | Not used on desktop |
| Language model tools | Detect: present in newer versions only. Row 1 registers them; on editors without the API they are skipped. |
| MCP definition provider | Detect: present in newer versions only. Row 1 registered the provider (Agent-Tools.md). |
| URI handler | Yes (opening a link from the operating system: not run) |
| Terminal link provider | Yes |
| File watcher | Yes (disk rewrite tests run in row 1) |
| Git extension API | Yes when the built-in Git extension is enabled |
| Clipboard | Yes |

#### Group B: browser editors (rows 7 and 8)

- Install: the Marketplace, from the Extensions view. Local VSIX install in vscode.dev is not offered in the same way; extensions that have a `browser` entry install from the Marketplace. Not run on the real sites.
- The extension host is a web worker. Files come from a virtual file system (github.dev: the GitHub repository), so we read bytes through `vscode.workspace.fs`, not Node.

| Feature | Availability |
|---|---|
| Custom editors with webviews | Yes (test-web host run) |
| Workspace Trust, virtual workspaces | Yes (declared) |
| Web extension entry | Yes (this is what runs) |
| Language model tools | No (`uiKind` check: shows "Agent tools need the desktop editor") |
| MCP definition provider and the MCP server | No (needs Node) |
| URI handler | Detect: registered; whether the browser passes a `vscode://` link back is the browser's decision and not tested |
| Terminal link provider | Registered; web editors have few or no terminals |
| File watcher | Depends on the file system provider; virtual systems may not send events, so live refresh may not fire. Not tested. |
| Git extension API | Detect: absent or limited on virtual workspaces; the change summary baseline then does not appear |
| Clipboard | Detect: the browser may ask for permission. Not tested. |
| Print through a temporary file | No (print falls back to the editor's save) |

#### Group C: Codespaces and remote windows (rows 9 to 13)

- Install: from the Marketplace in the remote window, which installs it on the remote side. For a VSIX in a remote window use **Install from VSIX...** while connected, or list `haorgrix.ultimate-viewer` in `customizations.vscode.extensions` of `devcontainer.json` so every container gets it. Not run.
- See section 4 for the split. Everything in the table of section 3 works as in group A, except the print temporary file (off whenever `env.remoteName` is set).
- Codespaces in the browser: the webviews run in your browser tab, so the browser notes of group B apply to the viewer pages (Chromium only is tested, section 7), while Node features run in the container.
- Remote Tunnels: a vscode.dev or desktop window attached to a remote machine. Same split.
- None of these were run. They share the code path of group A plus the print difference, so the status is PARTIAL by design, not because of a known fault.

#### Group D: VS Code based editors with Open VSX (rows 14 to 20, 22, 24)

- Install: Open VSX search from the Extensions view (the registry is built in), or Install from VSIX. Command names, from memory and not checked here: `codium` (VSCodium), `cursor`, `windsurf`, `kiro`, `trae`, `positron`, `code-server`, `openvscode-server`. Antigravity: see 5.3.
- Use the Open VSX package (`...-openvsx.vsix`), built by `scripts/build-release.mjs`, not the Marketplace package. The Marketplace's terms allow only Microsoft's own products to use it.
- Link scheme: each editor registers its own URI scheme (`cursor://`, `windsurf://`, `antigravity-ide://`, and so on). The Copy MCP Server Configuration and Copy Link commands use the editor's `vscode.env.uriScheme`.
- Feature availability depends on the base VS Code version, which for forks lags VS Code by weeks to months. Fork base versions were not checked, except Antigravity (1.107.0).

| Feature | Availability |
|---|---|
| Custom editors with webviews | Yes (Antigravity: used by the owner) |
| Workspace Trust, virtual workspaces | Yes |
| Language model tools | Detect: depends on the base version and whether the product keeps the `vscode.lm` API. Some forks stub or disable it. Not run. |
| MCP definition provider | Detect: same. Forks mostly ship their own MCP settings; use the Copy MCP Server Configuration command, which has a snippet for each. |
| URI handler | Yes, with the editor's own scheme |
| Terminal link, file watcher, clipboard | Yes (Not run except in Antigravity, informal) |
| Git extension API | Yes, built-in Git extension; forks sometimes ship it disabled |

Notes per product:

- **VSCodium** (row 14): VS Code built without Microsoft's telemetry and branding. Same API. Open VSX is its default.
- **Cursor** (15): AI editor. Cursor documents `.cursor/mcp.json`. It has a verified-publisher check on Open VSX ([Publishing-Plan.md](Publishing-Plan.md)). Ask AI for Cursor is a URI deeplink per vendor docs, not run.
- **Windsurf** (16): MCP config path `~/.codeium/windsurf/mcp_config.json` is not verified (Agent-Tools.md). Ask AI falls back to the clipboard.
- **Kiro** (18): MCP config `.kiro/settings/mcp.json`, documented. Ask AI falls back to the clipboard.
- **Trae** (19): the registry it uses by default was not confirmed (Publishing-Plan.md lists it as open research). If its store lacks Ultimate Viewer, use Install from VSIX.
- **Positron** (20): a data science IDE. Same custom editor API. R and Python panels do not matter to us.
- **Gitpod Classic** (22) uses OpenVSCode Server. **code-server** (24) runs VS Code in a browser from your own server: webviews run in your browser, extension host on the server, like Codespaces. Both install from Open VSX or a VSIX through the command line `--install-extension` on the server.

#### Group E: unknown or different platforms

- **Eclipse Theia** (21): implements the extension API itself and only in part. Custom editors with webviews are implemented in recent versions, but our needs (custom editor provider, webview message passing, `vscode.lm`) were not checked. UNKNOWN.
- **Ona** (23) and **Eclipse Che** (25): not researched. Che can run Che-Code (a VS Code build) or Theia depending on setup; the answer would differ.
- **StackBlitz** (29), **CodeSandbox** (30): web based coding sandboxes. We found no documented way to install a VS Code extension into them and did not research further. UNKNOWN.
- **Zed** (26), **JetBrains** (27), **Visual Studio** (28): they use different extension systems and cannot load a VS Code extension. NOT SUPPORTED. For these, use the headless Extract API only through the Node package ([Extract-API.md](Extract-API.md)); that is a library, not an editor integration.

### 5.5 AI agent extensions that work alongside

These are not editors. They run inside the editors above and are targets of Ask AI and users of our agent tools. Everything about how text is handed to each one, with the evidence, is in [AI-Agent-Targets.md](AI-Agent-Targets.md) and [AI-Agent-Integration.md](AI-Agent-Integration.md). Not repeated here.

| Agent | Role for us | Status |
|---|---|---|
| Claude Code | Ask AI target (command or URI); MCP client | EXPECTED |
| GitHub Copilot Chat | Ask AI target (core editor command); reads our language model tools and MCP provider | EXPECTED |
| Kilo Code, Cline, Roo Code, Continue | Ask AI targets (staging or direct); MCP clients | EXPECTED |
| Codex, Amazon Q, Gemini Code Assist | Ask AI targets (clipboard or staging) | EXPECTED |

EXPECTED here means: the transport was read in the agent's published code and the integration test uses a stand-in agent extension (`test/integration/fixtures/fake-agent`), but no real agent was driven by our feature. Installed counts and versions probed are in the Targets file. Nothing was sent to a real agent.

## 6. Operating systems and processor types

**The package is platform independent.** `pnpm exec vsce ls --no-dependencies` lists the files that go into the package (387 source-side entries on 2026-11-09, before `dist/` is built, run in the docs-ides worktree). Counting by extension: JavaScript 123, `bcmap` 168 (PDF character maps, data), `woff2` 21 and `ttf` 4 and `pfb` 10 (fonts), CSS 14, JSON 10, SVG 8, Markdown 5, and **WebAssembly 5** (`libarchive.wasm`, `sql-wasm-browser.wasm`, `jbig2.wasm`, `openjpeg.wasm`, `qcms_bg.wasm`). There are **no** `.node`, `.exe`, `.dll`, `.dylib` or `.so` files. WebAssembly is a portable instruction format run by the editor's JavaScript engine, so it is not a native binary and runs the same on every processor. There is no runtime npm dependency, so no platform-specific install step. The built package adds `dist/` (also JavaScript) and its size is 7.9 MB with 351 files (Overview, 2026-11-08; the file count differs from the list above because the `vsce ls` run above lists unbuilt sources and was not packaged).

| Platform | Notes |
|---|---|
| macOS Apple Silicon | Rows 1 and 6 ran here. |
| macOS Intel | Same package. Not run. |
| Windows 10 and 11 (x64, Arm64) | Not run. Paths: the code uses `vscode.Uri` and `path` helpers, not hard-coded separators, and open links accept forward slashes. Windows drive letters and backslashes in an open link's `file=` value were not tested on Windows. The print copy is written to the Windows temp folder with mode `0o600` (Windows ignores Unix modes). Clipboard goes through the editor's `env.clipboard`, so no platform call. The `Ctrl+Alt+L` shortcut: on Windows some keyboard layouts treat Ctrl+Alt as AltGr, so a character may be typed instead; use the command. |
| Linux (x64, Arm64) | Not run. The print temp file opens through the editor's `openExternal`, which needs a desktop session and a default PDF application. Headless servers should use the remote window path (print falls back to save). |

## 7. Browsers for the web build

| Browser | Status |
|---|---|
| Chromium (Chrome, Edge) | The only one run: `@vscode/test-web` with headless Chromium for the editor build, and Google Chrome for the 179 viewer page tests (480 browser tests in all, 465 passed in the full run; the other 15 were theme contrast checks, fixed afterwards). |
| Firefox | Not run. |
| Safari | Not run. |

We do not claim Firefox or Safari support. Web features that could differ: the viewers use Web Workers, WebAssembly, `Intl`, the Web Crypto API for password files, and dynamic `import()`. The minimum browser engine we support is that of VS Code 1.75's Electron (Chromium 102), which is why two old-browser bugs were fixed. Anything that works in Chromium 102 is expected to work in current Firefox and Safari, but that is an expectation, not a test. VS Code for the Web itself may not support every browser; check Microsoft's current documentation.

## 8. How to test a new editor

Do these in order. Stop at the first failure and note which step. Use a clean profile (an empty user data folder and extensions folder) so nothing from earlier installs interferes.

1. **Install.** Install the VSIX from the right registry package (Open VSX build for forks). Command line if the editor has one, else Install from VSIX. Confirm the Extensions view shows the right publisher, name and icon, and that the **Ultimate Viewer** output channel has no errors.
2. **Open one file of each family.** From `test/e2e/samples`: a PDF, a spreadsheet (`.xlsx`), a Word file, a PowerPoint, a Markdown file, an archive (`.zip`), an image, a CSV, a database or Parquet file. Each must draw in a custom editor tab.
3. **Print.** Use the Print button on the PDF and the spreadsheet. Expect the operating system's print flow on a desktop editor, or a save prompt in a remote or browser window.
4. **Password.** Open the password-protected samples (Word, zip). The prompt appears, a wrong password is refused, the right one opens.
5. **Refresh.** With a file open, overwrite it on disk (copy another file over it). The viewer updates, or shows the change summary, and never shows a stale page silently.
6. **Ask AI target detection.** Run `Ultimate Viewer: Show AI Targets`. Compare the list with the agents you installed. Record any that are missed or wrongly detected. Then select text in a viewer and use Ask AI with the clipboard target at least.
7. **Links.** Click `report.pdf#page=12` in a Markdown file and in the terminal. Run `Ultimate Viewer: Open File at a Place...` with `page=12`. Try the editor's own `<scheme>://haorgrix.ultimate-viewer/open?file=...` link from the browser or a shell. Use Copy Link to This Place and paste it.
8. **MCP configuration.** Run **Copy MCP Server Configuration**, pick the editor's own snippet, paste it into the editor's MCP settings, and call `describe_document` on a PDF from the agent. If the editor offers MCP auto registration, try `ultimateViewer.agentTools.mcpAutoRegister`.
9. **Theme.** Switch light, dark and a high contrast theme while a viewer is open. Colours follow at once, and text stays readable.
10. **Bengali.** Set the display language to Bengali (or the setting for the viewer language). Interface strings and the Bengali font render; no boxes.

Record for each step: pass, fail or not available, plus the editor name, its version from Help, About, the operating system and the extension version. Add the result to section 5.2 only when all steps ran.

### Smoke-test script suggestion

A short scripted check would catch the common failures (install, activation, the seven main formats) without a person. It would not replace the checklist for steps 3 to 10.

1. For a headless-capable editor, run its CLI with a clean `--user-data-dir` and `--extensions-dir`, `--install-extension <vsix>`, then `--list-extensions` and check that `ultimate-viewer` appears.
2. Launch the editor on `test/e2e/samples` with `--extensionTestsPath` pointing at the compiled `dist-test/integration/suite.js`. This flag belongs to VS Code's test runner (`@vscode/test-electron`); forks may not support it. Where it works, the existing suite is the smoke test, and `ULTIMATE_VIEWER_TEST_VSCODE` already selects the VS Code version.
3. For editors without that flag: open a workspace on the samples folder and use `code`-style `--goto` on a PDF, wait, then read the extension's log file under the editor's logs folder for the line "Ultimate Viewer activated on editor <version>." (written in `src/extension.ts`) and for any error line.
4. Print one JSON line per editor (name, version, install ok, activation ok, formats opened) and store it with the date, so section 5.2 can be updated from facts.

This script does not exist yet. It is a proposal.

## 9. What could not be verified

- Every environment marked EXPECTED, PARTIAL, UNKNOWN: nothing was run in any of them during this work, apart from the web test host.
- Windows and Linux desktop, macOS Intel: no machine available.
- The real vscode.dev and github.dev sites, Codespaces, and any remote window: not run, so the print fallback and the split behaviour are read from code only.
- Fork base versions (Cursor, Windsurf, Kiro, Trae, Positron) and which registry Trae uses: not checked.
- Whether each fork keeps `vscode.lm` and the MCP provider API: not checked.
- Antigravity: the final build was not run; the owner's earlier manual use was not recorded in detail; command line flags were not run.
- Firefox and Safari for the web build.
- The command-line names of the forks.
- Theia, Ona, Che, StackBlitz, CodeSandbox: not researched.
- Real agent extensions: transport read in code only (see Targets).
