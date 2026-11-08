# Ultimate Viewer and AI agents: design notes

Written 2026-11-08 for the owner. This is a plan, not shipped code. Facts marked "verified" were read in extension code installed in the owner's Antigravity on that date; everything else is "not verified".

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
| Antigravity's own agent | commands live in the application, not in an extension | Not inspected; needs separate research |

Not verified: Cline, Roo Code, Continue, Codex, Amazon Q, Cursor, Windsurf, Kiro, Trae.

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
- A script (`scripts/probe-agent-commands.mjs`, to be written) downloads the latest package of each listed agent without running it, lists its commands and checks the registered handlers for the arguments they read, and reports changes. This is the same method used for the findings above.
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
8. A language model tool and an MCP server so agents can read documents safely (needs a version of the parsers that runs without a window).
9. Cross-document search and rendered-page capture for agents.

## 9. Open questions
- Whether Claude Code's `primaryEditor.open` sends the prompt immediately or only fills the input box (not read in detail).
- How each agent handles very long prompts.
- What each editor allows for language model tools and MCP registration from an extension.
- Whether a staging document is acceptable to users, or a "Copy as prompt" step is enough as the second choice.
