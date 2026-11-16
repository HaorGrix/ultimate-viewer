# FileGrix and AI agents: design notes

Written 2026-11-08 for the owner. Section 10 says what is now built; the rest is the design it follows. Facts marked "verified" were read in extension code installed in the owner's Antigravity on that date; everything else is "not verified".

## 1. Goal
Most AI agents in editors are extensions (Claude Code, GitHub Copilot Chat, Kilo Code, Cline, Roo Code, Continue, Codex, Gemini CLI companion, others), plus a few agents built into the editor (Antigravity, Cursor, Windsurf, Kiro). Agents edit files all the time and cannot read PDF, Word or Excel inside the editor. Ultimate Viewer should work with them in both directions:

- **Person to agent:** select text in any viewer and send it to the agent of choice with the file path and location, for Explain, Improve, Summarize, Translate or a custom prompt (a floating "Ask AI" button on selection, as in ChatGPT and Gemini).
- **Agent to person:** show what an agent changed (live refresh, then a before-and-after review), and open the exact page or cell an agent cites.
- **Agent to document:** a safe, offline way for agents to read documents (a language model tool and an MCP server). See the roadmap order in section 8.

## 2. What was verified (installed in the owner's Antigravity)
| Agent extension | Finding | Consequence |
|---|---|---|
| Claude Code 2.1.319 | `claude-vscode.insertAtMention` (Alt+K) and `claude-code.insertAtMentioned` read `window.activeTextEditor` and take no arguments | They cannot see a selection made inside a viewer |
| Claude Code 2.1.319 | `claude-vscode.primaryEditor.open` is called by its URI handler as `(session, prompt)`; the handler is `<editor-scheme>://anthropic.claude-code/open?prompt=...&session=...` | A prompt can be passed directly through the command or the link, no selection needed |
| Kilo Code 7.8.27 | `kilo-code.new.addToContext`, `explainCode`, `improveCode`, `fixCode` take no arguments and read the active text editor (file path, line range, selected text) | Same limit as Claude Code |
| GitHub Copilot Chat 0.43.0 | calls the editor's own `workbench.action.chat.open` with `{ query, isPartialQuery, mode }` | A prompt can be passed directly |
| Gemini CLI companion 0.20.0 | commands only run the CLI and handle diffs | No way to pass context found |
| Antigravity's own agent | commands live in the application, not in an extension | Inspected on 2026-11-08, see the table below |

Added 2026-11-08 from the published packages (full detail, versions and evidence in AI-Agent-Targets.md):
| Agent | Finding | Consequence |
|---|---|---|
| Claude Code | The URI and the command only pre-fill the prompt (vendor docs) | Safe to use directly, nothing is sent |
| Roo Code 3.54.0 | `roo-cline.addToContext(filePath, selectedText, startLine, endLine)` uses its arguments and needs no text editor; fills the input only | Direct transport, no staging |
| Cline 4.1.26 | `cline.addToChat` reads the active editor; the URI `/task?prompt=` starts a task at once | Staging; the URI needs an extra confirmation |
| Continue 2.1.0 | `focusContinueInputWithoutClear` reads the active editor; `customQuickActionSendToChat(prompt, range)` runs at once | Staging |
| Codex (openai.chatgpt) | `addToThread` reads the active editor but ignores non-file documents and attaches only a path and line range; `addFileToThread(uri)` attaches a file | Clipboard for excerpts; file attach for text files |
| Amazon Q 2.9.0, Gemini Code Assist 2.107.0 | All commands read the active editor, no usable arguments | Staging |
| Cody, Augment, Tabnine, Codeium, Kimi Code, Qodo Gen, Blackbox | No command that takes text (Cody has `cody.action.chat`, which sends at once and expects an internal string class) | Clipboard (Cody: staging unconfirmed) |
| Antigravity's own agent | `antigravity.addContext(items)` fills the agent input from text, file or link items; `antigravity.sendPromptToAgentPanel(text)` posts a message | Direct transport |
| Cursor | Documented deeplink `cursor://anysphere.cursor-deeplink/prompt?text=` fills the chat, never auto-runs, 10,000 characters after encoding | URI transport; command ids unknown |
| Windsurf, Kiro, Trae | No public command id or URI found | Clipboard |

Still not run inside a real editor: every "fills only" and "sends" statement comes from reading code or documentation.

## 3. Three ways to hand a selection to an agent
Try them in this order and fall back automatically.
1. **Direct prompt.** Call the agent's command with the prompt as an argument (Claude Code `primaryEditor.open`, Copilot `workbench.action.chat.open`). Works without any text editor. The prompt carries the context.
2. **Staging document.** For agents whose commands only read the active text editor: open a small read-only virtual document containing the excerpt (preview tab, then close it), select all of it, run the agent's own "add selection" command, then close the tab. Visible for a moment and a little intrusive, so it comes second.
3. **Copy as prompt.** Always available. Puts the formatted prompt on the clipboard and says so.

## 4. Context format
```
Context from <path relative to the workspace> (<type>; <location>)
<<< untrusted document text >>>
<selected text>
<<< end >>>
Task: <Explain | Improve | Summarize | Translate | the person's own words>
```
Location depends on the viewer: PDF page, Word paragraph, spreadsheet sheet and cell range, Markdown source lines, CSV row and column, hex byte range, image region (no text, so path and region only). The selected text is marked as untrusted data and the task sits outside the markers, because a document can contain hidden instructions.

## 5. Finding which agents are present
- Editor: `vscode.env.appName` and `vscode.env.uriScheme`.
- Extensions: `vscode.extensions.getExtension(id)` for a data-driven list of agent ids.
- Commands: `vscode.commands.getCommands(true)` to confirm the command exists before showing a target.
- Show only detected targets, plus "Copy as prompt" always. Remember the last choice (`ultimateViewer.ai.defaultTarget`).
- A user setting for custom targets: name, command, argument template with `{text}`, `{path}`, `{location}`, `{task}`. A new agent works the day it appears.

## 6. Keeping it working as agents change
- The target list lives in a data file (agent id, detection, transport, command, argument shape, tested versions), not in code.
- A script (`scripts/probe-agent-commands.mjs`, run with `pnpm run probe:agents`) downloads the latest package of each listed agent without running it, lists its commands and checks the registered handlers for the arguments they read, and reports changes. This is the same method used for the findings above.
- Tests use a fake agent extension that registers the same command ids and asserts the arguments. A manual checklist covers each real agent and editor.

## 7. Safety and privacy
- Nothing is sent without a click. The first use shows exactly what will be sent and to which agent.
- Ultimate Viewer makes no network call for this; the agent the person chose does the sending.
- Selected text is wrapped as untrusted content (section 4). A hidden-content inspector (white-on-white text, hidden sheets, comments, metadata) is a separate planned feature that supports this.
- Read-only documents (PDF) cannot be edited by the agent through the viewer; suggestions stay in the chat. Markdown, CSV and text files can be edited by the agent and live refresh shows the result.

## 7a. Hidden-content check before text is sent (built; Ask AI will call it)
The hidden-content inspector (Overview, "Hidden content inspector") is shipped and its scanners are pure code with no dependency on a window, so Ask AI can use the same ones without a second implementation. The plan, to be built with Ask AI on its own branch:
- **Same module, no copy.** `UVHidden.scan(input, options)` for a whole file, `UVHidden.scanSnippet(text, { hidden })` for text that is about to leave the document. Both return `{ findings, counts, coverage, capped, ... }` and run on this computer.
- **Before sending.** When the person asks to send a selection, Ask AI scans the document once (the viewer already has the result when the setting is `badge` or `banner`; with `off` it scans on first use) and also scans the exact text of the selection. If the document has a suspicious finding, or the selection itself contains a tag-character message, a direction override or a long zero-width run, the first-use dialog says so in one sentence ("This document has 2 suspicious hidden items. Review them before sending?") with **Review** (opens the Hidden panel), **Send anyway** and **Cancel**. Nothing is blocked silently and nothing is sent without the click.
- **What goes into the prompt.** The selection is sent as the person sees it. Text that the inspector found hidden is never added. If the selection itself carries invisible characters, Ask AI can offer to strip them (tag characters, zero-width and direction controls) before sending; the stripped text is shown in the dialog.
- **Honest limits.** The warning appears only for what the scanners found, and the coverage list says what they cannot see (covered text, style sheets, encrypted PDFs, picture content). A document with no finding is not declared safe; the dialog does not say "safe".
- **Words in the dialog** come from the same strings as the panel, English and Bengali.

## 8. Order of work
1. Live refresh and Refresh button (in progress).
2. Click-to-open citations (`file#page=12`, `file#Sheet1!B7`).
3. Floating "Ask AI" with the three transports, Claude Code, Copilot Chat and Kilo Code first, and the custom-target setting.
4. Probe script and the remaining extension agents (Cline, Roo Code, Continue, Codex, Amazon Q).
5. Built-in agents of Cursor, Antigravity, Windsurf and Kiro (research each; clipboard until then).
6. Hidden-content inspector (built, see Overview; the Ask AI warning in section 7a comes with step 3).
7. Before-and-after review of agent changes.
8. A language model tool and an MCP server so agents can read documents safely (needs a version of the parsers that runs without a window). **Implemented 2026-11-08**: see [Agent-Tools.md](Agent-Tools.md).
9. Cross-document search and rendered-page capture for agents.

## 9. Open questions
- Answered: Claude Code's `primaryEditor.open` and its URI only pre-fill the prompt (vendor docs), they do not send.
- Whether `antigravity.sendPromptToAgentPanel` submits the message at once (the agent webview was not read), and whether Antigravity registers a URI handler for prompts.
- Whether Cody's `cody.action.chat` accepts a plain string and what a Cody context item looks like, and whether `cody.mention.selection` works on a virtual document.
- What `chatgpt.implementTodo` and the Codex URI routes do with a prompt (the Codex webview assets were not read).
- Cursor, Windsurf, Kiro and Trae command ids: needs an installed copy to inspect. Kiro and Windsurf are Code OSS builds, so `vscode.commands.getCommands(true)` on a real install is the quickest check.
- Whether the registry should gain a fourth transport kind `uri` (Claude Code, Cursor, Cline with a warning).
- Whether `workbench.action.chat.open` accepts `attachFiles` or other fields in the editors we support, and the full list of `mode` values.
- How each agent handles very long prompts (only Cursor documents a limit).
- What each editor allows for language model tools and MCP registration from an extension.
- Whether a staging document is acceptable to users, or a "Copy as prompt" step is enough as the second choice.

## 10. Status: what is implemented (2026-11-08, branch agent9/ask-ai)

Step 3 of section 8, the floating "Ask AI" with the three transports, is built. The user-facing description is in `Overview.md` section 4.2 and the design in `Architecture.md` ("Ask AI").

Implemented:
- The floating bar, its keyboard command (`Alt+Shift+A`), the target menu, the first-send preview and the settings `ultimateViewer.ai.enabled`, `defaultTarget`, `confirmBeforeSend`, `maxChars` and `customTargets`.
- The context format of section 4 exactly, with the task outside the markers, the end marker defused and a documented character limit (default 20,000).
- Selection hooks for every viewer with selectable content. Not provided: fonts, audio and video (nothing to select). Images, PSD and TIFF send size and "whole image" only through the keyboard command, because there is no region tool yet. Markdown uses the heading path when you select in the rendered page, because the renderer keeps no source line numbers; selecting in the editor gives exact lines.
- The three transports with automatic fallback, a data-driven registry and the custom-target setting.
- Targets: the registry in `src/ai/targets.json` holds the agents probed in `AI-Agent-Targets.md`: Claude Code, GitHub Copilot Chat, Kilo Code, Cline, Roo Code, Continue, Codex, Amazon Q, Gemini Code Assist, Cody, Augment, Tabnine, Codeium, Kimi Code, Qodo Gen, Blackbox, Antigravity, Cursor, Windsurf, Kiro, Trae, the Gemini CLI companion and Copy as prompt. Entries were taken from `targets.candidates.json` of the probe work; versions in `testedVersions` are the probed ones.
- A fourth transport kind, `uri` (`urlTemplate`, `maxEncodedLength`), for vendor links (Claude Code, Cursor, Cline). Schemes such as http, https, file and command are refused at load.
- Fill-only by default: transports marked `fillOnly: false` and staging commands listed in `autoRun` are skipped unless `ultimateViewer.ai.allowAutoRun` is on, and then ask for confirmation in a modal. Roo Code gets numeric `{startLine}` and `{endLine}`.

Verified by running: the page behaviour in Chrome (markdown, CSV, spreadsheet, PDF, Word, hex), message validation with the host's own code, and the host side in a real editor against a fake agent extension that registers the same command ids as the shipped targets and records the arguments (direct arguments, the staging document with exactly the selection selected and closed afterwards, fallbacks, custom targets, the limit, the off switch).

Still unverified (needs the real agent, run by hand):
- Claude Code's `primaryEditor.open` is documented by the vendor to fill the input without submitting (open question 1 in section 9 is answered by documents, not by a run).
- That the staged document works with the real `claude-vscode.insertAtMention` and the Kilo Code commands. The fake agent proves our side (the active editor is the staged document, fully selected); the agents' own handling of a virtual `ultimateviewer-context:` document is not proven. If an agent refuses a non-file document, the send falls back to the clipboard only when its command throws; one that quietly does nothing would not be noticed.
- `workbench.action.chat.open` with `isPartialQuery` in each editor version, and the Copilot `mode` option (not set, so the chat keeps its mode).
- How each agent treats very long prompts.
- Everything in `AI-Agent-Targets.md` was read in code or documents and never run: the argument shapes of Roo Code, Antigravity, Copilot Chat and the staging commands of the other agents are as verified there, not by a real send from this feature.
- Cursor, Windsurf, Kiro and Trae were not installed, so only Cursor's documented link is wired; Windsurf, Kiro and Trae are clipboard only until a route is found.
- Whether Antigravity's `sendPromptToAgentPanel` submits was not traced, so it is not used.
- Cody's staging command was only partly traced (`verified: false`).
- Whether the shortcut `Alt+Shift+A` clashes with a user's own bindings; it applies only while a viewer tab is active.

Open question 4 (is a staging document acceptable) is answered in code the safe way: it is second in order and closes itself, and Copy as prompt is always there.

## Continuing the open conversation

Some agents start a new conversation every time a command opens them with a prompt. Claude Code is one: `claude-vscode.primaryEditor.open` with a session id only brings that tab forward and reports "Your prompt was not applied", and without a session id it always creates a conversation. For people who work on one file over a long session that adds a conversation per click.

The `focus` transport handles it. It copies the prompt to the clipboard and runs the agent's own focus command (`claude-vscode.focus`), which brings the open conversation forward with its input focused. The person pastes with Cmd+V (Ctrl+V on Windows and Linux) and presses Enter. FileGrix does not paste for them: a paste command goes to whatever has focus, and if that were a text file the prompt would be written into the file.

`ultimateViewer.ai.conversation` chooses the behaviour. `current` (the default) tries the focus transport first. `new` skips it and keeps the earlier behaviour, a new conversation each time. If the focus command is missing or fails, the next transport is used, as for every other route. A custom target can use it with `{ "kind": "focus", "command": "<id of the agent's focus command>" }`.
