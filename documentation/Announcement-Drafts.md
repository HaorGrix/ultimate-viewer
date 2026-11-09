# Announcement drafts

Drafts written 2026-11-10. Nothing here has been posted. Each statement is in [Marketing-Claims.md](Marketing-Claims.md); the forbidden claims in that file apply here too. Fill in the real links and the real publish state before posting. Unverified: the repository must be public and the extension must be live on at least one store when these go out; today neither is confirmed.

## 1. Show HN

**Title:** Show HN: FileGrix, a VS Code extension that opens PDF, Office, CSV, archives and more

**Text:**

I built a VS Code extension that opens documents and data files in an editor tab, so I do not have to leave the editor for a PDF, a spreadsheet, a Word file or a SQLite database. It used to be called Ultimate Viewer; FileGrix is the new name.

It registers 107 file patterns: PDF, Word, Excel, PowerPoint, CSV, Markdown, EPUB, archives, SQLite, Parquet, notebooks, images, audio, video and fonts, with a text or hex preview for anything else. You can search, annotate and fill PDFs, edit spreadsheets and Markdown, and export Markdown to HTML, PDF and Word. Everything runs locally. The extension's own code makes no network calls and has no telemetry.

Two things I made for working next to AI agents. There is no model inside it. First, you can select text and send it, with the file and the place in it (PDF page, sheet and cell range), to the agent you already use, or to the clipboard. Second, it gives agents read-only tools and a small MCP server so they can read a PDF or an Office file as text, in pieces. Because documents can carry hidden text meant for an agent, there is also a Hidden button that lists hidden text, comments, tracked changes and invisible characters, and a Changes button that shows what an agent changed in an open file so you can accept or revert it.

What it does not do well yet:

- I tested it in a real editor only on VS Code 1.145.2 and 1.75.0 on macOS (and by hand in Antigravity). Cursor, Windsurf, VSCodium, Windows and Linux are expected to work but I have not run them.
- The Ask AI routes were written from reading each agent's published code. I have not run them end to end with every agent.
- Saving an Excel file rebuilds it, so charts, pivots and macros can be lost. It asks first.
- Word editing is basic and off by default. No human screen-reader review yet.

It is MIT licensed. I would like to hear which file types you open most that it handles badly, and what a trustworthy way to hand a document to an agent looks like to you.

Repo: (link). Marketplace and Open VSX: (links).

## 2. dev.to outline

**Working title:** What I learned building a document viewer that treats every file as hostile

**Tags:** vscode, opensource, security, webdev

Structure (about 1,200 words; each section is a short block with one concrete example from the repo):

1. **Why.** Leaving the editor to read a PDF or check a CSV. The start of Ultimate Viewer, the rename to FileGrix, what the extension is and is not. State early that it contains no AI model.
2. **Choosing the viewer from content, not the name.** A renamed or damaged file still gets a preview, never an error page. Where this was checked (the listed samples) and where it was not (no random-byte fuzz yet).
3. **Every file is hostile input.** Size, time and nesting limits; no code from a file runs; Markdown sanitised; archive names shown as text; the strict policy per viewer page. Say plainly that this lowers risk and does not make any file safe, and that libraries such as pdf.js have had real flaws.
4. **Hidden text and AI agents.** What the Hidden button looks for (white text, comments, tracked changes, speaker notes, invisible characters, wording aimed at agents) and what it cannot check. Show one prepared test file and its report.
5. **Working next to an agent.** Sending a selection with its place; read-only tools and the MCP server; the Changes view and revert. Be explicit that agent routes come from reading each agent's published code, and say which have been run.
6. **Honest limits.** The editor test table (two tested builds, the rest expected), the lossy Excel save, the intermittent real-editor test failure, no accessibility review by a person yet.
7. **Try it and tell me.** Links, the licence, and three questions: which formats to improve first, which editors to test next, what should an agent be allowed to read.

Needed before writing: the screenshots and clips listed in [Store-Listing.md](Store-Listing.md) section 6, and one prepared hidden-content test file with no personal data. Do not include benchmark numbers or comparisons with other extensions.
