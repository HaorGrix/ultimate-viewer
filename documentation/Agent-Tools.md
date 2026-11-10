# Agent tools: letting AI agents read documents

AI agents in editors cannot open PDF, Word, Excel or PowerPoint files. Ultimate Viewer gives them two ways to read such files safely and offline: editor language model tools, and an MCP server. Both run the headless extraction core (`src/extract/`, see [Extract-API.md](Extract-API.md)) and share one set of rules. Terms such as MCP, untrusted content and root are in [Glossary.md](Glossary.md).

Desktop editors only. The web build (vscode.dev, github.dev) has no worker threads or file system, so the tools are not registered there and the two commands say so.

## What the tools do

| Tool (editor name / MCP name) | Use | Cost |
|---|---|---|
| `ultimateViewer_describeDocument` / `describe_document` | Structure only: page count, outline, sheet names with sizes, slide count, archive entries, database tables, metadata. | Cheap for PDF, CSV, archives; about the cost of one page of output for Word, PowerPoint, spreadsheets and SQLite. |
| `ultimateViewer_readDocument` / `read_document` | The text of the document, capped. When it is cut, `truncated` is true and the info part names the next range. | Up to the character cap. |
| `ultimateViewer_readDocumentPart` / `read_document_part` | One piece: pages, sheet with range or rows, slides, archive entry, table with rows, rows, lines. | Small. |
| `find_hidden_content` | Not shipped. See "Hidden-content extension point". | |

Formats are the ones in Extract-API.md: PDF, Word, RTF, ODT, EPUB, email, Excel and ODS, CSV, PowerPoint and ODP, archives, SQLite, Parquet, Arrow, Avro, notebooks, draw.io, images (metadata), fonts, and text.

### Input

All tools take a strict JSON object. Unknown fields are refused with a sentence that lists the allowed ones.

| Field | Tools | Meaning |
|---|---|---|
| `path` (required) | all | Workspace-relative or absolute, up to 4096 characters. |
| `maxCharacters` | read, part | 100 to 5,000,000. Never above the setting `ultimateViewer.extract.maxCharacters`. |
| `pages`, `slides`, `rows`, `lines` | part | `[from, to]`, one-based, inclusive. |
| `sheet` (name) or `sheetIndex` (zero-based), `range` | part | Spreadsheet sheet and an A1 range such as `B2:D20`. Give one of `sheet` and `sheetIndex`. |
| `entry` | part | Exact path inside an archive, as listed by describe. |
| `table` | part | Zero-based table (Word, ODT, SQLite). |

The part tool needs at least one selector. The full JSON schemas are in `package.json` (`contributes.languageModelTools`) and are generated from `src/agent/toolSpecs.ts`, the single definition used by both surfaces.

### Output

Text parts only. The first part is the document text, wrapped in the standard untrusted header and footer (`untrusted()` from the extraction core), so the model is told it is data and not instructions. A document cannot close the block early: the footer string is removed from the body. The second part is a short JSON object built only from values this code computed or validated (never from document text): `source`, `tool`, `kind`, `bytes`, `selector`, `returnedCharacters`, `characterCap`, `truncated`, and when truncated a `next` range rebuilt from numbers. Errors come back as one sentence with the code and a suggestion, for example `(password-required)` with "Ask the person for an unprotected copy".

## Path policy

One function, `resolveDocumentPath` in `src/agent/pathPolicy.ts`, decides for both surfaces.

1. NUL, empty, non-string and over-long paths are refused.
2. A relative path is tried against each allowed root in turn; an absolute path as given.
3. A path outside every root is refused before the disk is touched, so a refusal does not reveal whether a file exists.
4. The path is resolved with `realpath` (every symbolic link followed) and the real location must lie inside a real root. A link that leads out of a root is refused, not followed.
5. The real location must be a regular file. Folders, devices, pipes and sockets are refused.
6. The file is then opened by its real path by the extractor with `O_NOFOLLOW`, with the size cap checked on the open handle.

In the editor the roots are the open workspace folders (local `file:` folders only). A path outside them needs the person to confirm: `prepareInvocation` returns "Allow reading <real path>?" (naming the requested path too when a link was involved). Inside the workspace there is no prompt. A call that carries no chat invocation token (another extension calling `vscode.lm.invokeTool` directly) is treated as unconfirmed and refused for outside paths. In the MCP server the roots are only those passed at start, and nothing can be confirmed: outside paths are always refused.

Limits: the file size (`ultimateViewer.maxFileSizeMB`), character cap, timeout and the comment setting come from the settings; the extractor adds its own hard limits (entries, rows, zip bombs, nesting).

## Language model tools (editor)

Registered with `vscode.lm.registerTool` and contributed in `package.json` with `modelDescription`, `inputSchema`, `toolReferenceName` (`describedocument`, `readdocument`, `readdocumentpart`), `userDescription`, an icon and `canBeReferencedInPrompt: true`. The `when` clause `config.ultimateViewer.agentTools.enabled` hides them when the setting is off, and a call while off returns a sentence saying so. Registration is feature-detected: on VS Code 1.75 (no tool API) and in the web build nothing is registered and the extension activates as before. The code lives in a separate bundle (`dist/agent/register.js`) that `src/agentLoader.ts` loads on desktop only. Cancelling the chat request aborts the extraction job. Each call logs only metadata (tool, kind, character count, truncated) to the Ultimate Viewer log.

Use from Copilot Chat or any chat that supports tools: attach the tool with `#readdocument` or let agent mode choose it.

## MCP server

`dist/mcp/server.js` is one self-contained file built by `node esbuild.js`. It needs a current Node (only 22 was run), has no runtime dependency, speaks MCP over stdio, makes no network call, starts no process other than its own worker threads, writes nothing to disk.

```
node dist/mcp/server.js --root <folder> [--root <folder> ...] [--max-chars N] [--timeout SECONDS] [--max-file-mb N] [--no-comments]
```

Roots may also come from `ULTIMATE_VIEWER_MCP_ROOTS` (separated by `:`, or `;` on Windows). With no usable root the server exits with code 2 and says so on stderr: it never defaults to the current folder.

### Protocol

JSON-RPC 2.0, one message per line (newline-delimited UTF-8), as the stdio transport specifies. Implemented: `initialize`, `notifications/initialized`, `notifications/cancelled`, `ping`, `tools/list`, `tools/call`. Not offered: resources, prompts, sampling, logging, completions, tasks (a request for them returns "method not found"). Tools carry the annotations `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`.

Version negotiation follows the 2025-11-25 lifecycle page: the server echoes the client's `protocolVersion` when it is one of 2025-11-25, 2025-06-18, 2025-03-26, 2024-11-05, otherwise answers with 2025-11-25. The newer 2026-07-28 revision has no `initialize` handshake (version travels in each request's `_meta`, and `server/discover` is mandatory). This server is a legacy-era server only; a client that speaks only the modern revision will not connect. That is stated here because it is a real compatibility edge, not because any client was seen failing.

Validation: batches, non-objects, a wrong `jsonrpc` tag, ids that are not string or number, missing methods and non-object `params` get JSON-RPC errors (-32700, -32600, -32602, -32601); any request but `ping` and `initialize` before initialize gets -32002. A message over 1 MiB is dropped without buffering and answered with -32600 and a null id. At most 32 calls run at once (-32000 beyond), and a duplicate in-flight id is refused. A cancelled call sends no reply. Tool-level failures (bad path, corrupt file) are normal results with `isError: true`, as the MCP tools page recommends.

### Lifecycle and exit codes

When stdin closes, running calls finish (bounded by the timeout plus 5 seconds) and the server exits 0. SIGINT and SIGTERM abort running calls and exit 0. Exit 1: unexpected internal failure. Exit 2: bad arguments or no root that exists. stdout carries protocol messages only; stderr carries one metadata line per call (tool, ok, code, kind, characters, truncated, milliseconds). Document text, file names and paths are never logged.

## Connecting clients

Run `Ultimate Viewer: Copy MCP Server Configuration`, pick the client, paste. The text holds the absolute path of `server.js` and your workspace folders, and no secret (the server needs none). If no folder is open you get a placeholder to replace. The table says what was checked against the vendor's own documentation on 2026-11-08.

| Client | Where it goes | Status |
|---|---|---|
| Claude Code | `claude mcp add --transport stdio ultimate-viewer -- node <server.js> --root <dir>` (add `--scope user` or `--scope project`) | Syntax verified in the Claude Code docs. |
| Claude Desktop | `claude_desktop_config.json`, key `mcpServers` | Verified in the MCP quickstart. |
| VS Code Copilot agent mode | `.vscode/mcp.json`, key `servers`, `type: "stdio"`; or turn on `ultimateViewer.agentTools.mcpAutoRegister` | Key and fields verified in the VS Code docs. Auto-registration was run in the VS Code 1.145 test host only as far as registering the provider (see below). |
| Cursor | `.cursor/mcp.json` or `~/.cursor/mcp.json`, `type: "stdio"` | Verified in the Cursor docs. |
| Cline | `cline_mcp_settings.json` via the panel, with `disabled` and `autoApprove` | Format verified; the file path is reached through the UI. |
| Roo Code | `.roo/mcp.json` with `disabled` and `alwaysAllow` | Verified in the Roo Code docs. |
| Kiro | `.kiro/settings/mcp.json` or `~/.kiro/settings/mcp.json` | Verified in the Kiro docs. |
| Antigravity | `~/.gemini/config/mcp_config.json` or `<workspace>/.agents/mcp_config.json` | Verified in the Antigravity docs. |
| Continue | `.continue/mcpServers/ultimate-viewer.yaml` | Partly verified: the `schema: v1` value is from memory. |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` | Not verified: the documentation moved to docs.devin.ai and did not show the format. The `mcpServers` shape is the common one. |
| Other | `mcpServers` JSON | Generic, not verified. |

"Verified" means the format was read in the vendor documentation. It does not mean any of these clients was run against this server (see "What was not verified").

### Editor registration

The command `Ultimate Viewer: Show Agent Tools Status` writes to the log: whether the setting is on, which tools are registered, whether `server.js` exists, the MCP registration state, the readable folders and the effective limits.

With `ultimateViewer.agentTools.mcpAutoRegister` on (default off), the extension answers `vscode.lm.registerMcpServerDefinitionProvider` with one stdio server for the workspace folders, started with the editor's own runtime in Node mode (`ELECTRON_RUN_AS_NODE=1`), so no separate Node install is needed. The provider returns nothing while the setting is off. It is feature-detected; editors without the API simply skip it.

## Settings and commands

| Setting | Default | Meaning |
|---|---|---|
| `ultimateViewer.agentTools.enabled` | true | Editor language model tools on or off. |
| `ultimateViewer.agentTools.mcpAutoRegister` | false | Offer the MCP server to the editor's own agent. |
| `ultimateViewer.agentTools.allowSensitiveFiles` | false | Let agents read files that look like they hold secrets (see "Secret files are refused"). |
| `ultimateViewer.extract.maxCharacters`, `timeoutSeconds`, `includeComments` | 400000, 30, true | Shared limits. |
| `ultimateViewer.maxFileSizeMB` | 100 | Largest file the tools read. |

Commands: `Ultimate Viewer: Copy MCP Server Configuration`, `Ultimate Viewer: Show Agent Tools Status`.

## Security model

- Every file is hostile input. Document text reaches the model only inside the untrusted markers; structured fields in the info part contain no document text.
- Read-only: no write, no network, no code execution, no password guessing.
- Access is bounded by roots and by a confirmation for anything else; links cannot smuggle a file in.
- Errors are sentences with codes; stack traces and internal paths are not returned.
- Wrapping text as untrusted reduces, but cannot eliminate, prompt injection from document content. A model may still follow hidden instructions. That is why the hidden-content scan below is planned.

## Secret files are refused

Every agent read (language model tools and the MCP server) goes through one rule in `src/agent/sensitiveFiles.ts` before any byte is read. These are refused by name or place:

- `.env` and `.env.*` (for example `.env.local`), but not the templates `.env.example`, `.env.sample` and `.env.template`; also names ending in `.env`.
- `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.jks`, `*.keystore`, `*.kdbx`.
- SSH private key names (`id_rsa`, `id_dsa`, `id_ecdsa`, `id_ed25519`, with or without `_sk` or a suffix, but not `.pub`) and anything under a `.ssh` or `.gnupg` folder.
- `.aws/credentials`, `.npmrc`, `.netrc`, `.pypirc`, `.git-credentials`.
- `*.tfstate` (Terraform state).
- Any file whose name starts with `secrets` or `credentials` (for example `secrets.json`).

Files made by SOPS (`*.sops.*`, which are ciphertext) are allowed. A content check also refuses any file whose first 16 KiB starts a PEM block for a private key (`PRIVATE KEY`, `ENCRYPTED PRIVATE KEY`, `RSA PRIVATE KEY`, `OPENSSH PRIVATE KEY` and similar), whatever its name.

Names are compared case-insensitively with trailing dots and spaces removed, and the rule is applied to the path as asked and again to the real path after every symbolic link is followed, so a harmless-looking link to a secret file is refused too. A refusal says which file and why, tells the agent not to look for the secret another way, and never contains file content.

The setting `ultimateViewer.agentTools.allowSensitiveFiles` (default off) lifts the refusal. In the editor each read of such a file then still asks for confirmation, and the warning says that its content, including passwords, tokens and keys, goes to the AI model. The MCP server has no confirmation step, so it reads secret files only when started with `--allow-sensitive-files`; the editor adds that flag to its own registration (`mcpAutoRegister`) only while the setting is on, and the pasted client snippets never include it.

The viewer also uses the rule. For a file the rule marks as sensitive, the first Ask AI send shows a warning on the Ask AI bar and needs a second press, and the hidden-content summary line adds "This file looks like it holds secrets." No values are read for either; the viewer checks the name and the start of the file only.

## Hidden-content extension point

`runTool` accepts a `HiddenContentScanner` (`scan(realPath, { signal, limits })` returning a plain-text report and a finding count) in `ToolContext`. When one is supplied, `findHiddenContent` runs behind the same path policy and its report is wrapped as untrusted. Without a scanner the tool is not offered by `offeredTools()`, is not in `tools/list` and is not contributed in `package.json`. To add it: implement the scanner in the branch that builds the scanners, pass it from `src/agent/vscode/registerTools.ts` and `src/mcp/main.ts`, add `findHiddenContent` to `LM_TOOL_IDS`, and regenerate the `languageModelTools` entry in `package.json` (the spec already exists in `toolSpecs.ts`) with its nls strings.

## Troubleshooting

- The tools do not appear in chat: the editor needs the language model tool API (a recent VS Code; the exact first version was not checked); run `Show Agent Tools Status`. Check `ultimateViewer.agentTools.enabled` and that the chat is in agent mode.
- "outside the folders this reader may open": open the folder in the workspace, or for MCP add another `--root`.
- `(too-large)`: raise `ultimateViewer.maxFileSizeMB` or read a smaller part. `(timeout)`: raise `ultimateViewer.extract.timeoutSeconds` or read a smaller part.
- `(password-required)`: remove the password first; passwords are never tried.
- MCP client shows no tools: run `node dist/mcp/server.js --root <dir>` by hand and check stderr; the client must use an absolute path and `node` must be on its PATH (GUI apps often lack your shell PATH; use the full path to `node`).
- A client that supports only the 2026-07-28 MCP revision cannot connect (see Protocol).

## Tests

`pnpm exec vitest run test/agent` covers the path policy (symlink escape, traversal, NUL, devices, pipes, sibling-prefix folders), input validation, result shaping and untrusted wrapping, the MCP protocol, line splitting and arguments, the client snippets, and an end-to-end run that spawns `dist/mcp/server.js` and talks JSON-RPC over stdio against the sample documents (malformed JSON, an oversized message, unknown methods, outside paths, symlink escapes, concurrent calls, cancellation, stdin close, signals, exit codes, a zip bomb and a truncated PDF). The real-editor suite `test/integration/agentTools.ts` calls `vscode.lm.invokeTool` in VS Code 1.145. Breaking the path policy on purpose makes 7 of those tests fail.

## What was not verified

- No real agent (Claude Code, Copilot, Cursor, Cline, Roo, Kiro, Antigravity, Continue, Windsurf, Claude Desktop) was run against the MCP server or the tools. The end-to-end test uses a hand-written client; snippets are checked against documents, not against running clients.
- `registerMcpServerDefinitionProvider` was registered in the 1.145 test host, but no agent was started to launch the server through it. The `ELECTRON_RUN_AS_NODE` launch path is untested.
- The confirmation dialog text for outside paths is asserted as returned by `prepareInvocation`; the real chat UI showing it was not exercised, and neither was the chat invocation token path (tests simulate "confirmed").
- VS Code 1.75 and the web build were not run for this feature; the loader and feature detection are written so those paths skip registration.
- Windows paths and quoting were unit tested (`shellQuote`) but not run on Windows.
