# Glossary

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
- **Effort.** small = a few days, medium = one to three weeks, large = more than a month or needs a new engine or a licence review. These are rough engineering estimates, not measurements.
- **nv** in a table means not verified: neither the Overview nor an inventory states it.
- **Ask AI.** The floating bar that sends a selection, with its file and place, to an AI agent the person already uses in the editor.
- **Target.** One place Ask AI can send to: an agent extension, an agent built into the editor, a custom command, or the clipboard.
- **Transport.** How a prompt reaches a target: a command with the prompt as an argument, a staging document, or the clipboard.
- **Staging document.** A small read-only document that exists only in memory, opened for a moment so an agent command that reads the active text editor can see the excerpt. It is closed right after.
- **Untrusted document text.** Text from a file, which could contain hidden instructions to an AI. Ask AI marks it as data and keeps the task outside the markers.
