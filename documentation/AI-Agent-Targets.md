# AI agent targets: how to hand text to each agent

Researched 2026-11-08. This file backs the Ask AI feature (see AI-Agent-Integration.md). It lists, per agent, the exact way to give it a text excerpt, and how sure we are.

## How the evidence was gathered
- **Verified in code** means the handler was read in the real published package (downloaded from Open VSX or the VS Code Marketplace, never run, read only with grep, unzip and `python3 -I`). The evidence for each is the package id and version plus the search string, so it can be found again. Bundles are often minified, so variable names are not meaningful; the command ids and the property names are.
- **Documented** means the vendor's own documentation says so (URL given).
- **Unknown** means nothing reliable was found.
- Nothing was executed inside an editor in this round, so "fills the input" versus "sends" comes from reading code or documentation. Where the send step lives inside a webview bundle that was not read, that is stated.

## Terms
- **Direct**: our code calls the agent's command with the text as an argument. No text editor involved.
- **Staging**: the agent's command takes no text and reads the active text editor, so we open a small virtual document that holds the excerpt, select it, run the command, and close it.
- **Clipboard**: we put the formatted prompt on the clipboard and tell the person to paste it. Always works.
- **Fill only** versus **auto-send**: whether the text lands in the chat box for the person to review, or the agent starts working at once. The Ask AI design promises that nothing is sent without a click, so fill-only transports are preferred.

## Summary
| Agent | Version probed | Installs | Transport | Sends by itself | Evidence |
|---|---|---|---|---|---|
| Claude Code | 2.1.319 | 29.8M (Marketplace) | direct command or URI | no (vendor docs) | code and docs |
| GitHub Copilot Chat | 0.48.1 | 79.2M | direct core command | no with `isPartialQuery` | code (call sites) |
| Kilo Code | 7.8.28 | 1.7M (Marketplace) | staging | no | code |
| Cline | 4.1.26 | 5.9M | staging (URI starts a task) | URI: yes; addToChat: no | code |
| Roo Code | 3.54.0 | 2.1M | direct command | no | code |
| Continue | 2.1.0 | 4.5M | staging | no (focus commands); yes (quick action) | code (unminified) |
| OpenAI Codex (ChatGPT) | 26.51021.22027 | 16.5M | clipboard, or file attach | no | code |
| Amazon Q Developer | 2.9.0 | 1.9M | staging | explain, fix: yes; sendToPrompt: no | code |
| Gemini Code Assist | 2.107.0 | 5.6M | staging | no | code |
| Sourcegraph Cody | 1.156.0 | 0.9M | staging (not confirmed) | `cody.action.chat`: yes | code, partly traced |
| Augment | 0.904.1 | 0.8M | clipboard (files direct) | slash commands: yes | code |
| Tabnine | 3.346.8 | n/a | clipboard | n/a | code |
| Codeium extension | 1.48.2 | 4.0M | clipboard | explain: yes | code |
| Kimi Code | 0.9.0 | 0.6M | clipboard | no | code |
| Qodo Gen | 2.2.9 | 0.9M | clipboard | no | code, partly traced |
| Blackbox AI | 3.3.33 | 2.9M | clipboard | n/a | manifest only |
| Gemini CLI companion | 0.20.0 | 1.1M | none (clipboard) | n/a | code (earlier round) |
| Antigravity agent panel | IDE 2.6.0 | n/a | direct command | `sendPrompt`: not traced | code (installed app) |
| Cursor | not installed | n/a | URI deeplink | no (vendor docs) | docs |
| Windsurf | not installed | n/a | clipboard | unknown | none found |
| Kiro | not installed | n/a | clipboard | unknown | none found |
| Trae | not installed | n/a | clipboard | unknown | none found |

Install counts are the Marketplace figures on the research date (Open VSX counts differ). Tabnine's count was not collected.

Candidate registry entries are in `src/ai/targets.candidates.json`.

## Extension agents

### Claude Code (anthropic.claude-code 2.1.319)
- **Hand text:** direct. `claude-vscode.primaryEditor.open(session, prompt)`. Pass `undefined` as `session` for a new conversation. It opens an editor-tab conversation with `prompt` as the initial prompt.
- **URI:** `<editor uri scheme>://anthropic.claude-code/open?prompt=<url-encoded>&session=<id>`. The handler reads `prompt` and `session` and calls the command above.
- **Sends by itself:** no. Vendor docs: "The prompt is pre-filled but not submitted automatically." https://code.claude.com/docs/en/vs-code
- **Limits:** none documented. The URI form is bounded by the operating system's URL length.
- **Other commands:** `claude-vscode.insertAtMention` and `claude-code.insertAtMentioned` read the active text editor and take no arguments (staging possible but unnecessary).
- **Recommendation:** direct command first, clipboard as fallback.
- **Risk:** the argument order is internal (the command is not declared in package.json), so it can change; the probe watches it.
- **Status:** verified. Evidence: `registerCommand("claude-vscode.primaryEditor.open",async(E,C)=>{await c.createPanel(E,C,...)})` and the `case"/open"` branch in the URI handler of `extension/extension.js`.

### GitHub Copilot Chat (GitHub.copilot-chat 0.48.1)
- **Hand text:** direct, through the editor's own command `workbench.action.chat.open` with one object argument `{ query, isPartialQuery, mode }`. `isPartialQuery: true` fills the box without sending; `false` sends. The only `mode` value seen in code is `ask`; other values were not verified.
- **Evidence:** the editor core itself calls `executeCommand("workbench.action.chat.open",{mode:"ask",query:"@vscode ",isPartialQuery:!0})` (Antigravity IDE 2.6.0, VS Code 1.107 base, `workbench.desktop.main.js`). The Copilot extension calls the same command. `attachFiles` and other fields were not verified.
- **Selection:** `github.copilot.chat.attachSelection` forwards to `workbench.action.chat.attachSelection`, which reads the active editor, so it needs staging.
- **Recommendation:** direct, fill only.
- **Risk:** because this is an editor command, its argument shape is owned by the editor version, not the extension. Probe it per editor.
- **Status:** verified.

### Kilo Code (kilocode.Kilo-Code 7.8.28)
- **Hand text:** staging. `kilo-code.new.addToContext` takes no arguments, calls `getEditorContext()` (active text editor: path, line range, selected text) and posts `appendChatContext` to the chat view. It does not send.
- `kilo-code.new.explainCode`, `fixCode` and `improveCode` read the same context and start a task at once with a canned prompt. `kilo-code.new.focusChatInput` focuses the box.
- **Recommendation:** staging with `addToContext`, then `focusChatInput`.
- **Status:** verified (re-read this round).

### Cline (saoudrizwan.claude-dev 4.1.26)
- **Hand text:** staging. `cline.addToChat(range?, diagnostics?)` reads `activeTextEditor` (or the active notebook), builds a fenced block with the file path, and appends it to the chat input after focusing the view. It does not send. If there is no selected text and no notebook it logs and returns.
- `cline.explainCode(range?)` and `cline.improveCode(range?)` call `initTask` with a canned prompt: they start a task at once.
- **URI:** `<scheme>://saoudrizwan.claude-dev/task?prompt=<url-encoded>` calls `handleTaskCreation`, which calls `initTask`: it starts a task at once. It needs a visible Cline view, otherwise it logs "No visible webview found" and does nothing. `/lg-task?prompt-file=...&webhook-url=...` is a second route.
- **Recommendation:** staging with `cline.addToChat`. Do not use the URI without an extra confirmation, because it starts an agent that may run tools.
- **Status:** verified. Evidence: `registerCommand(o.AddToChat,async(d,f)=>{let p=await y7e(d,f)...` and `y7e` reading `window.activeTextEditor` in `extension/dist/extension.js`; `static async handleUri` with `case pyi` where `pyi="/task"`.

### Roo Code (RooVeterinaryInc.roo-cline 3.54.0)
- **Hand text:** direct. `roo-cline.addToContext(filePath, selectedText, startLine, endLine, diagnostics?)`. When two or more arguments are passed the handler uses them as given and never touches a text editor. The chat box receives the line `<filePath>:<startLine>-<endLine>`, then a fenced block with `selectedText`, then two newlines, and the box is focused. It does not send. `startLine` and `endLine` are numbers.
- `roo-cline.acceptInput` (no arguments) submits what is in the box, if a caller wants to send.
- `roo-cline.explainCode`, `fixCode` and `improveCode` take the same positional arguments and create a task at once. `roo-cline.newTask({ prompt })` creates a task at once; with an empty prompt it shows an input box.
- **Limits:** none found.
- **Recommendation:** direct `addToContext`; put the full formatted prompt (context block plus task) in `selectedText`, because the person can only add words after it. Staging with no arguments also works as fallback.
- **Status:** verified. Evidence: `P7e=(t,e,r)=>{... registerCommand(kWe(e),async(...o)=>{... if(o.length>1)[s,n,u,c,h]=o; else {X_.getEditorContext() ...` and `handleCodeAction` in `extension/dist/extension.js`.

### Continue (Continue.continue 2.1.0)
- **Hand text:** staging. `continue.focusContinueInputWithoutClear` and `continue.focusContinueInput` take no arguments and call `addHighlightedCodeToContext`, which reads the active editor selection (`getRangeInFileWithContents`). They do not send. The first one keeps the current conversation; the second can clear or toggle the panel.
- `continue.customQuickActionSendToChat(prompt, range)` is registered but not declared. It reads `window.activeTextEditor.document.getText(range)` and runs the prompt at once (`shouldRun: true`).
- `continue.selectFilesAsContext(firstUri, uris[])` adds whole files, no selection.
- **Recommendation:** staging with `focusContinueInputWithoutClear`.
- **Status:** verified. The bundle is not minified, so the code is directly readable (`extension/out/extension.js`).

### OpenAI Codex, ChatGPT extension (openai.chatgpt 26.51021.22027)
- **Hand text:** clipboard for excerpts. `chatgpt.addToThread()` takes no arguments and reads the active editor; it ignores documents whose scheme is not `file`, and attaches the file path plus the line range (the text is read from disk later), so a virtual staging document cannot work and a pasted excerpt from a PDF or Word file cannot be represented.
- `chatgpt.addFileToThread(uri?)` attaches a whole file (file scheme only). For a real text file on disk, this is a direct way to hand over the whole file.
- `chatgpt.implementTodo({ fileName, cwd, line, comment })` forwards to the webview as an `implement-todo` message; what the webview does with it (start a task or fill the box) was not read.
- **URI:** `<scheme>://openai.chatgpt/<route>?<query>` navigates the webview to the route. Which routes accept a prompt was not determined (the web assets were not read).
- **Recommendation:** clipboard for excerpts; `addFileToThread` for text files.
- **Limitation of this probe:** the package is 400 MB or more per platform (it ships native binaries), over the 200 MB limit of the probe script. Only `package.json` and `out/extension.js` were read, using HTTP range requests on the zip index. The baseline entry comes from those files.
- **Status:** verified for the commands listed, unknown for the webview behaviour.

### Amazon Q Developer (amazonwebservices.amazon-q-vscode 2.9.0)
- **Hand text:** staging. `aws.amazonq.sendToPrompt`, `explainCode`, `refactorCode`, `fixCode`, `optimizeCode` and `generateUnitTests` all call one helper that reads the active editor selection (a single space when there is no editor), focuses the chat, and posts it to the webview. The only argument is read as the trigger type (`contextMenu` if present, `hotkeys` if absent). `sendToPrompt` puts the code into the prompt box. The others run a generic command (explain, refactor and so on) at once.
- **Recommendation:** staging with `sendToPrompt`.
- **Status:** verified. Evidence: `Wo(){const re=S.window.activeTextEditor; ... re.document.getText(re.selection)` and `Da(re,j,ce)` in `extension/dist/src/extensionNode.js`.

### Gemini Code Assist (google.geminicodeassist 2.107.0)
- **Hand text:** staging. `geminicodeassist.addSnippetToContext` and `geminicodeassist.editor.addSelectionToChatContext` take no arguments. They focus the chat view and call `addFileSelectionToContext`, which reads `activeTextEditor`, shows a warning when the selection is empty, and sends an add-snippet action (file path, selected text, full text, language, line range). They add a chip and do not send.
- `geminicodeassist.addFileToContext(uri)` and `addFolderToContext(uri)` add whole files or folders.
- **Recommendation:** staging.
- **Status:** verified. Evidence: `async addFileSelectionToContext(){const e=this.context.code.window.activeTextEditor ...` in `extension/dist/extension.js`.

### Sourcegraph Cody (sourcegraph.cody-ai 1.156.0)
- `cody.action.chat({ text, contextItems?, source?, command?, submitType? })` is registered but not declared. It starts a chat and sends at once. `text` goes through `editorStateFromPromptString`, so it is expected to be Cody's internal `PromptString` class, not a plain string. Whether a plain string works was not tested, so it is not recommended.
- `cody.chat.new`, `cody.chat.newPanel` and `cody.chat.newEditorPanel` take one argument, a JSON string `{ "contextItems": [...] }`, and add the items to the input without sending. The shape of a context item was not traced.
- `cody.mention.selection(uri?)` and `cody.mention.file(uri?)` call `sendEditorContextToChat(uri)`. Their editor read was not traced.
- **Recommendation:** staging with `cody.mention.selection`, clipboard otherwise.
- **Status:** partly verified; `verified` is false in the registry for this reason. The URI handler only handles sign-in callbacks.

### Augment (augment.vscode-augment 0.904.1)
- **Hand text:** clipboard for excerpts. `vscode-augment.addFileToChat(uri, uris?)` attaches whole files that exist on disk (relative to the workspace folder). The slash commands `vscode-augment.chat.slash.explain`, `.fix`, `.test`, `.document` read the active editor selection (or select the current line when empty) and send a canned request. There is no add-selection command. `vscode-augment.chat.sendChatAction` and `queueChatAction` are keybinding entries, not argument-taking commands.
- **Status:** verified.

### Tabnine (TabNine.tabnine-vscode 3.346.8)
- **Hand text:** clipboard. `tabnine.chat.commands.explain-code` and siblings send slash commands (`/explain-code`) and take no free text. `tabnine.chat.submit-message(text, options)` exists in the bundle but is registered only when the environment variable `IS_EVAL_MODE` is `true`, so it is not available to normal users.
- **Status:** verified.

### Codeium extension (Codeium.codeium 1.48.2)
- **Hand text:** clipboard. `codeium.explainCodeBlock` reads the active editor, needs a multi-line selection, and sends at once. `codeium.executeChatAction` needs a protobuf `ChatMessageIntent` object, which cannot be built from another extension. This is the older plugin; the Windsurf editor has its own Cascade panel (see below).
- **Status:** verified.

### Kimi Code (moonshot-ai.kimi-code 0.9.0)
- **Hand text:** clipboard. `kimi.insertMention` takes no arguments, reads the active editor URI and selection, and refuses files outside the selected working directory, so a virtual staging document is rejected. `kimi.focusInput` focuses the box.
- **Status:** verified.

### Qodo Gen (Codium.codium 2.2.9)
- **Hand text:** clipboard. `codium.right_click_add_snippet_to_context` adds a snippet described by file path and line range taken from the active editor, so only real files on disk work.
- **Status:** verified from the start of the handler; the rest of it was not read.

### Blackbox AI (Blackboxapp.blackboxagent 3.3.33 on Open VSX; Marketplace shows 3.7.0)
- **Hand text:** clipboard. No command taking context was found in the manifest. Only buttons and settings.
- **Status:** manifest only; the newer Marketplace build was not downloaded.

### Gemini CLI companion (Google.gemini-cli-vscode-ide-companion 0.20.0)
- Commands only run the CLI and handle diffs: `gemini.diff.accept`, `gemini.diff.cancel`, `gemini-cli.runGeminiCLI`, `gemini-cli.showNotices`. Nothing to pass context. Clipboard.

### Not analysed
- Google.google-antigravity 1.11.0 (Open VSX) is a plug-in for the Antigravity product and has the commands `antigravity.insertSnippet` and `antigravity.commentForSelection`. It is in the probe list so changes are tracked, but its handlers were not read.
- Sixth (Sixth.sixth-ai) is not on Open VSX and was not downloaded.

## Agents built into editors

### Antigravity IDE (installed locally, IDE 2.6.0, VS Code 1.107.0)
- Inspected read only in `Contents/Resources/app/out/vs/workbench/workbench.desktop.main.js`. `product.json` has `urlProtocol: "antigravity-ide"` and an Open VSX gallery (`https://open-vsx.org/vscode/gallery`).
- **`antigravity.addContext(...items)`** (hidden from the command palette, registered as a normal command): accepts either one array or several arguments. Each item is one of: a string; `{ type: "text", text }`; `{ type: "file", uri, label?, range?: { startLineNumber, startColumn, endLineNumber, endColumn } }`; `{ type: "link", url }`; or a `Uri`. It builds chunks, calls `populateInput` for each (separated by a space) and then toggles focus. It fills the agent input and does not send. Unknown shapes are logged and ignored.
- **`antigravity.sendPromptToAgentPanel(text)`**: opens the panel and fires a `sendMessage` action with a text chunk. Whether the agent webview submits it at once was not traced (the agent UI lives in `out/jetskiAgent`), so treat it as "may send".
- Other registered ids found: `antigravity.openAgent` (toggles the panel), `antigravity.toggleChatFocus`, `antigravity.startNewConversation`, `antigravity.sendTerminalToSidePanel`, `antigravity.sendTerminalToChat`, `antigravity.explainAndFixProblem`, `antigravity.openChatView`.
- **Recommendation:** direct, `antigravity.addContext` with a text item holding the formatted prompt. Detect with `vscode.commands.getCommands(true)` (these ids do not appear in any extension manifest).
- **Risk:** these are internal commands of the application and can change with any update. Keep the clipboard fallback.
- **Status:** verified in code for argument shape; send behaviour unknown.

### Cursor (not installed)
- **Documented:** deeplinks `cursor://anysphere.cursor-deeplink/prompt?text=<url-encoded>`, with a web equivalent `https://cursor.com/link/prompt?text=...`. Also `/command?name=&text=` and `/rule?name=&text=`. The vendor says deeplinks never run automatically and the person confirms. Maximum URL length is 10,000 characters after encoding. https://cursor.com/docs/reference/deeplinks
- Forum posts report parse errors on some prompts ("Invalid text for prompt") and stray `+` characters, so the text should be percent-encoded with `encodeURIComponent` (spaces as `%20`) and tested. https://forum.cursor.com/t/error-handling-deep-link-invalid-text-for-prompt/149270
- **Command ids:** none documented. The forum thread asking for an "add selection to composer" command id has no answer. Unknown.
- **Recommendation:** URI transport via `vscode.env.openExternal` (needs a fourth transport kind in the registry; the candidate file carries it as `uriTransport`), clipboard for text over about 4,000 characters of the original, and as fallback.
- **Status:** documented by the vendor, never run.

### Windsurf (not installed)
- Public documentation only describes opening Cascade with Cmd or Ctrl plus L and that selected text is included. No command id or prompt URI was found. The `windsurf://` scheme exists for opening the editor, files and extensions (third-party list), not documented for prompts. Unknown. Clipboard.

### Kiro (not installed)
- Documentation lists only shortcuts: Cmd or Ctrl plus L opens chat and adds the selected code to the session; Cmd or Ctrl plus Shift plus L starts a new session with the selection. https://kiro.dev/docs/ide/editor/keyboard-shortcuts.md No command id or URI scheme is documented. Kiro is built on Code OSS and uses Open VSX, so extension commands and `vscode.commands.getCommands(true)` would work once an install is available for inspection. Unknown. Clipboard.

### Trae (not installed)
- Documentation covers "Add to Chat" buttons and shortcuts (Cmd+U side chat, Cmd+I inline chat); no command id or URI found. Unknown. Clipboard.

## Findings that change the design
1. Roo Code and Antigravity accept the text directly and fill only. Claude Code and Copilot also accept a prompt directly. Four of the biggest agents need no staging.
2. Staging is the main route for Kilo Code, Cline, Continue, Amazon Q and Gemini Code Assist, and it works for them only because they accept a virtual document. Codex (file scheme only) and Kimi Code (working directory only) reject virtual documents.
3. Several agents offer a command that starts work at once (Cline, Roo Code, Kilo Code, Continue quick action, Amazon Q, Cody). The registry marks them `fillOnly: false` so the product can refuse them by default.
4. A fourth transport kind, `uri`, is worth adding (Claude Code, Cursor, Cline with a warning).
5. Open VSX packages can be platform builds. Codex is 400 MB or more per platform. The probe script picks the universal build first and skips anything over 200 MB.
6. Declared commands are not the whole story: `cody.action.chat`, `continue.customQuickActionSendToChat`, `antigravity.addContext` and `antigravity.sendPromptToAgentPanel` are registered but not declared in any manifest.

## How to re-probe
`pnpm run probe:agents` runs `scripts/probe-agent-commands.mjs`.
1. It reads the list in `src/ai/probe-list.json` (extension id, source `openvsx` or `marketplace`, optional platform).
2. For each id it downloads the package (limit 200 MB, https only, five redirects, 60 second idle timeout) into a new folder under the operating system's temp folder. Marketplace packages that arrive gzip-wrapped are unpacked.
3. It lists the zip with the system `unzip -Z1` (limit 30,000 entries), extracts only `extension/package.json` and the `main` bundle (limit 120 MB), and never runs any of it.
4. It reads the manifest (declared commands, activation events) and scans the bundle text for `registerCommand` calls (literal ids, object-map entries in the extension's namespace, and unresolved expressions), noting for each handler the parameter count, how many parameters the body uses, and whether it reads the active editor; and for `registerUriHandler` and `handleUri`, the paths and query parameters.
5. It prints a JSON report and compares it with `src/ai/probe-baseline.json`.
- Exit code 0: same, only additions, or only size warnings. 1: a known command disappeared, a known handler changed argument usage, or a known URI path or parameter disappeared. 2: some package could not be downloaded (network error) and nothing regressed. A package over the size limit (Codex) is reported as `too-large` and is only a warning.
- Options: `--only <id>`, `--keep-temp` (keep the downloaded files), `--write-baseline` (merge this run into the baseline), `--local <id>=<folder>` (analyse an already extracted package, used for Codex).
- After a deliberate change, re-read the changed handler by hand, update `targets.candidates.json` and this file, then run with `--write-baseline`.
- The scan is text matching on minified code. It cannot see arguments forwarded through other functions, command ids held in variables (Cline and Roo Code are listed as unresolved, so only their declared commands are tracked), or registrations through a wrapper such as Amazon Q's `Commands.register`. URI parameter lists can include unrelated `.get("...")` calls near the handler. It does not prove behaviour. It is an alarm for "look again", not a test.
- Unit tests for the parsing and diffing are in `test/probeCore.test.js` with fixtures in `test/fixtures/probe/`.
