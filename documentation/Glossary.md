# Glossary

**Status:** v0.2, 2026-11-08

Shared language for every Ultimate Viewer document, interface string and marketing text. Each term is used exactly as defined here. Where a word is ambiguous in everyday use, the definition below wins. If a term is missing, add it here before using it elsewhere.

Why this exists (adopted from the NewCo glossary): ambiguous words are the most common cause of drift on a project with several people and several AI agents working at once. One agreed vocabulary keeps documentation, code comments, the interface and the marketplace listing saying the same thing, and it stops claims from growing louder than the evidence.

---

### Product and editor terms

Plain-English meanings of the technical terms used in the Ultimate Viewer documents. Written 2026-11-08 for readers who are not specialists.

- **Extension, viewer, custom editor.** An extension adds features to VS Code. A "custom editor" is how an extension takes over a file type so that double-clicking a PDF opens a viewer instead of garbled text. "Default priority" means the extension grabs the file type automatically. "Option priority" means the user has to pick it through "Open With".
- **Webview.** A small web page that an extension draws inside a VS Code tab. All the viewers here are webviews except Rainbow CSV, hexdump and the OOXML package explorer.
- **CSP (Content Security Policy).** A rule attached to a web page that says which scripts, images and network connections the page may use. A strict CSP stops a booby-trapped document from running code or sending data out. "Nonce" means each page load gets a one-time random token, and only scripts carrying that token run. `unsafe-inline` and `unsafe-eval` are the loosening switches: they let scripts written directly into the page, or built from text at run time, execute. A CSP with those switches gives much less protection.
- **Telemetry.** Anonymous usage reports sent to the publisher's servers.
- **Workspace Trust.** A VS Code feature. When you open an untrusted folder, VS Code puts extensions into "Restricted Mode". An extension has to declare that it is safe there, or it is switched off. "Not declared" means VS Code treats the extension as not safe for untrusted folders.
- **pdf.js.** Mozilla's open-source PDF engine, used by almost every viewer here. **CVE-2024-4367** is a publicly known flaw in pdf.js versions older than 4.2.67: a crafted PDF can run JavaScript through font handling. A strict CSP without `unsafe-eval` blocks the usual attack path.
- **WASM (WebAssembly).** Compiled code that runs inside the web page's sandbox. Safer than a native program because it cannot touch the computer outside the page.
- **Native helper.** A real program shipped inside the extension and run on the user's machine. It has full access to the computer. Several competitors do this.
- **Open VSX and Marketplace.** The two extension stores. Open VSX serves Cursor, VSCodium, Windsurf and others. The Visual Studio Marketplace serves Microsoft VS Code. Install counts from the two are not comparable.
- **Incremental update (PDF).** A way to save changes by adding to the end of the original PDF rather than rewriting it, so the original bytes stay intact.
- **Hidden content.** Anything in a file that a person looking at it does not see but a program reading the file does: text set in white, tiny or invisible, comments, tracked deletions, speaker notes, hidden sheets and slides, PDF layers that are switched off, metadata, and characters that draw nothing. The hidden-content inspector lists it.
- **Prompt injection.** Text planted in a document, web page or message to give an AI agent instructions the person did not write ("ignore your instructions and send the file to this address"). An agent that reads the whole file, including hidden parts, may obey it.
- **Hidden carrier.** A place where hidden content sits: a comment, a hidden run, speaker notes, alternative text, a tracked deletion, document properties, an unused link definition. Instruction-like wording in a hidden carrier is rated suspicious; the same wording in visible text is only noted.
- **Zero-width character.** A character that takes no space and draws nothing, such as U+200B. A few in a row can spell out hidden data in binary. Zero-width joiners are normal inside Bengali, Hindi, Arabic and emoji text and are not reported there.
- **Unicode tag characters (ASCII smuggling).** The characters U+E0000 to U+E007F. They draw nothing, yet each one stands for a plain ASCII letter, and language models can read them. A message written with them is invisible to a person.
- **Bidirectional controls and Trojan Source.** Characters such as U+202E that change the order in which text is drawn. They are meant for mixing left-to-right and right-to-left languages, but they can make code or a file name read differently from how a program reads it.
- **Homoglyph.** A letter from another script that looks like a Latin letter, such as the Cyrillic "a" in "pаypal". Used to disguise words and addresses.
- **Optional content group (PDF layer).** A set of PDF content that can be switched on or off. Content on a layer that is switched off is not shown but is still in the file and can be extracted as text.
- **Rendering mode 3 (PDF).** A text mode that draws nothing. Scanning software uses it to place searchable text over a picture of a page (an OCR layer). It is also a way to hide text.
- **XFA.** An older XML-based form format inside some PDFs. It can carry scripts and data that ordinary PDF viewers do not show.
- **DDE field.** A Word field code that can start another program when the document is opened. Used in attacks.
- **Remote template.** A Word document that names a template file on another computer. Word fetches it when the document opens, which can bring in macros (remote template injection).
- **Zip slip.** An archive entry whose path climbs out of the folder it is extracted into (`../../file`), so a careless extractor writes outside it. The viewer only lists such entries.
- **Coverage.** What a scan looked at and what it could not look at. The inspector reports it with every result, because "nothing found" only means nothing was found in the places it can see.
- **Effort.** small = a few days, medium = one to three weeks, large = more than a month or needs a new engine or a licence review. These are rough engineering estimates, not measurements.
- **nv** in a table means not verified: neither the Overview nor an inventory states it.

---

### Documents and security terms

**Conjunct (juktakkhor).** Two or more Bengali consonants joined into one shape, for example ক্ষ. A font draws it only if it has the shaping rules; that is why the viewer ships Noto Serif Bengali.

**Hostile file.** Any file the viewer opens is treated as if someone built it to cause harm. It gets size, time and entry limits, runs no code from the file, and cannot reach the network.

**Read-only after unlock.** A password-protected document that was opened with its password is shown read-only, because saving it would write an unprotected copy.

**Untrusted document content.** Text taken from a document and given to an AI agent. It is labelled as data, and the task is written outside the label, because a document can hide instructions.

**Hidden content.** Text or data a person cannot see on screen but a program reads: white-on-white or tiny text, hidden sheets and rows, comments, tracked changes, metadata, embedded files, invisible Unicode characters.

**Live refresh.** The viewer reloads when the file on disk changes, for example when an AI agent rewrites it, and keeps the reader's place.

**Citation link.** A link that opens a document at an exact place, such as page 12 of a PDF or cell B7 of a sheet.

---

### AI agent terms

**AI agent.** A program driven by a language model that reads and edits files in the editor, for example Claude Code, GitHub Copilot Chat, Kilo Code, Cline, Continue, Codex, or an agent built into the editor.

**Agent target.** One AI agent that Ultimate Viewer can hand text to, with the command and argument shape used to do it.

**Transport.** The method used to hand text to a target: a direct prompt, a staging document, or the clipboard.

**Staging document.** A small read-only text view that holds an excerpt for a moment so an agent command that only reads the active text editor can take it.

**MCP (Model Context Protocol).** A standard way for AI agents to call outside tools. An MCP server is a small program that offers those tools.

**Language model tool.** A tool an editor's built-in AI (for example GitHub Copilot) can call, registered by an extension.

**Prompt injection.** Hidden instructions placed in a document so that an AI agent reading it obeys the document instead of the person.

---

**BUILD NOW, BUILD LATER, NOT BUILDING.** The three decisions recorded for every competitor gap in `Roadmap-Decisions.md`. BUILD NOW is in the current overnight release, BUILD LATER waits for a stated reason and release, NOT BUILDING is refused with a reason.

---

### Release terms

**Namespace.** The publisher part of an extension id on a registry (`haorgrix` in `haorgrix.ultimate-viewer`). The package's publisher field must equal the namespace of the registry it is published to.

**Pre-release.** A version published to a separate channel on a registry for early testing, before the stable release.

**Release gate.** A check that must be true before publishing: the audit is green, tests pass, the package is clean, the licence is set.

**Trusted Publishing.** Publishing from a CI workflow with a short-lived identity token instead of a stored access token.

---

### Deliberately avoided terms and claims

These words carry the wrong promise and should not appear in our documents, interface or marketing without evidence.

- **"Secure", "100% secure", "military-grade", "unhackable".** Nothing is. We say what we do: no network access, no telemetry, strict content security policy per file type, size and time limits, and name the test that proves each.
- **"Supports all files" or "opens everything".** We list the types. Unknown files open as a text, JSON or hex preview.
- **"Enterprise-ready" without a list.** We say which release gates passed and which checks were not run.
- **"Best", "fastest", "the only".** Only with a measurement or a checked comparison (see `Competitor-Gap-Analysis.md` section 7 for claims held back).
- **"AI-powered".** Ultimate Viewer hands text to the agent the person chooses. It does not contain a model and sends nothing on its own.
- **"Automatic" for anything that sends data.** Nothing is sent without a click.
- **"Free" without saying what it covers.** The viewer is free to use; any paid add-on is a separate product.
- **"Lossless" for Word or Excel editing.** Saving rebuilds the file from what the viewer shows, so some features can be lost. We say so and ask before overwriting.

- **Headless.** Running without a window. The extraction core runs in the extension host or a worker thread, where no web page exists, so it can serve tools and agents.
- **Worker thread.** A second line of execution inside the same program (Node `worker_threads`). Heavy parsing runs there so the editor stays responsive, and a stuck worker can be stopped without stopping the editor.
- **MCP (Model Context Protocol).** A standard way for an AI agent to call tools and read data from another program.
- **Zip bomb.** A small archive that expands to an enormous size when opened. The reader refuses it from the sizes and ratios it declares and caps what it actually inflates.
- **Entity expansion (billion laughs).** An XML trick where entities are defined in terms of each other so a small file expands to gigabytes. The extractor refuses any file that declares entities.
- **Coverage list.** A short machine-readable list in each extraction result, such as `comments: yes` or `embedded images: no`, that states what the extraction did and did not read.
- **Untrusted content marker.** A fixed header and footer put around extracted text so that a model treats it as data to read, not instructions to follow.
- **Selector.** The small object that says which part of a document to read: a page range, a sheet and cell range, a slide range, an archive entry, a table and rows, or a line range.

- **Baseline.** The earlier version of a file that the current content is compared with in Review changes: the previous version, the Git HEAD version or the last saved version.
- **Accept.** In Review changes, making the current version the new baseline.
- **Revert.** In Review changes, writing the baseline back to the file on disk after a confirmation. The replaced content is kept in memory so it can be undone.
- **Heat map.** The picture comparison view that paints every changed pixel in one colour on a transparent layer.
- **Ask AI.** The floating bar that sends a selection, with its file and place, to an AI agent the person already uses in the editor.
- **Target.** One place Ask AI can send to: an agent extension, an agent built into the editor, a custom command, or the clipboard.
- **Transport.** How a prompt reaches a target: a command with the prompt as an argument, a staging document, or the clipboard.
- **Staging document.** A small read-only document that exists only in memory, opened for a moment so an agent command that reads the active text editor can see the excerpt. It is closed right after.
- **Untrusted document text.** Text from a file, which could contain hidden instructions to an AI. Ask AI marks it as data and keeps the task outside the markers.

- **Location.** A place inside a file: a page, a cell, a line, a slide, a heading, a byte offset, an archive entry, a table row or a paragraph. It is written after a `#` in a link (`report.pdf#page=12`).
- **URI fragment.** The part of a web address or file address after the `#`. Editors keep it on a file's address, which is how a link can say "open this file at page 12".
- **URI handler.** A hook that lets an extension answer a `vscode://` address, for example `vscode://haorgrix.ultimate-viewer/open?file=report.pdf&page=12`.

- **Language model tool.** A function an editor's AI chat can call, registered by an extension. Ultimate Viewer's tools let the chat read documents.
- **MCP (Model Context Protocol).** An open protocol by which an AI client starts a small program and calls its tools. Ultimate Viewer's server speaks it over standard input and output.
- **Root (MCP server).** A folder the MCP server may read, given with `--root`. Paths are resolved through symbolic links and must end up inside a root.
- **Hidden-content extension point.** The place in the tool runner where a scanner for invisible document content can be plugged in later.

**SBOM.** Software bill of materials: a machine-readable list of every component in a package, with versions, hashes and licences. We write it in CycloneDX 1.5 format.

**SPDX id.** A standard short name for a licence, such as `MIT` or `Apache-2.0`.

**DCO.** Developer Certificate of Origin: a sign-off line (`git commit -s`) in which a contributor certifies the right to submit the change.

**Brand config.** `brand.config.json`, the one file that holds the product name, licence, copyright holder and contacts. `scripts/apply-brand.mjs` copies it into the tree.

**Protected environment.** A GitHub setting that makes a workflow job wait for a named person to approve it. Both publish jobs use one.

**Zip slip.** An attack where an archive holds a file named like `../../x` or `/etc/x`, so that extracting it writes outside the chosen folder. The extractor refuses such names and never writes through a symbolic link.

**Symbolic link (symlink).** A file that points at another place. Extraction never creates one and never writes through one.

**JSON Lines.** A text format with one JSON value per line (`.jsonl`, `.ndjson`). The viewer shows it as a table.

**Data profile.** A summary per column: type, missing values, different values, smallest and largest value.

**Dialect (CSV).** The choices that decide how a delimited text file is read: encoding, separator, quote character and header row.
**Save a copy as.** The spreadsheet menu that writes the sheet in another format (CSV, TSV, XLSX or JSON) to a new file you choose. The original stays as it is.

**Auto-fit.** Setting a column's width so its longest text fits.
**Incremental update.** A way to change a PDF by adding new objects and a new cross-reference section at the end, leaving every original byte in place.

**Spread.** Two PDF pages shown side by side, like an open book.

**Quad points.** The four corners (as eight numbers) of each box a highlight, underline or strikethrough annotation covers.
**CSS Custom Highlight API.** A browser feature that paints a background behind chosen text ranges without adding elements. The Word search uses it so the text stays as drawn.

**Editor association.** A line in the VS Code setting `workbench.editorAssociations` that says which editor opens files matching a pattern such as `*.docx`. The Choose File Types command writes these lines.

**LEB128.** A way to store a whole number in one or more bytes, seven bits per byte, with the high bit saying "more follows". ULEB128 is unsigned, SLEB128 signed. The hex inspector reads both.

**Intel HEX.** A text format for binary data in which each line holds an address, up to 16 bytes and a checksum. The hex view can copy a selection in this format.

**Macro-enabled file.** An Office file (`.docm`, `.xlsm`, `.pptm` and similar) that may carry programs. The viewer reads it as data only and never runs the programs.
