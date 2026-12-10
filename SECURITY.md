# Security policy

## Reporting a vulnerability

Report privately. Do not open a public issue, pull request or discussion for a vulnerability.

- Email <!-- brand:securityEmail -->feedback@haorgrix.com<!-- /brand --> with the subject "Ultimate Viewer security".
- Or use GitHub private vulnerability reporting on the repository (Security tab, "Report a vulnerability"), once the repository is public and the feature is switched on.

Include the version, the editor and its version, the operating system, the steps, and a minimal file that triggers the problem if there is one. Do not send files that hold real personal data.

### Response targets

| Step | Target |
|---|---|
| Acknowledge your report | 3 working days |
| First assessment (accepted, needs more information, or not a vulnerability) | 7 days |
| Fix or mitigation for a confirmed high or critical issue | 30 days |
| Public advisory and credit | After a fix is released, agreed with you |

These are targets for a small team, not guarantees. If a deadline slips we will tell you why.

### Supported versions

Only the latest stable release and the latest pre-release receive security fixes. Older versions should be updated.

### In scope

- A crafted file that runs script, reads other files, makes a network request, or escapes the webview.
- A crafted file that makes the extension hang or exhaust memory despite the documented size, time and entry limits.
- A way to bypass the Content Security Policy, the message validation in the host, or the read-only handling of password-protected files.
- A secret or password written to a log, a file or webview state.
- A malicious or tampered release package, or a flaw in the build and release pipeline.

### Out of scope

- Problems that need a malicious editor, a malicious extension already installed, or local administrator access.
- A file that is shown wrongly but does no harm.
- Issues only in a third-party library that are already fixed upstream and not reachable through this extension (tell us anyway and we will update).
- Social engineering of maintainers, and denial of service by sending many requests (the extension has no server).

### Safe harbour

If you act in good faith, stay within this policy, avoid harming other people's data or systems, and give us a reasonable time to fix the issue before you disclose it, we will not take legal action against you and will work with you to fix it. This statement is not a licence to test systems you do not own.

## What the extension does with untrusted files

Documents are treated as hostile input.

- Markdown exports (HTML, PDF, Word) are built in the page from the sanitised preview. Exported HTML is sanitised again, carries a policy meta that forbids scripts and network access, and is written only after the user picks a location in a Save dialog (the host validates the file name, format and size). Graphviz and Mermaid output is sanitised before it is inserted.
- Markdown is converted to HTML and sanitised with DOMPurify before it is shown. Scripts, event handlers, frames, forms and inline styles are removed. Heading ids are prefixed with `user-content-` so a heading cannot overwrite page properties.
- Archive entry names are inserted as text, never as markup.
- SQLite files are treated as hostile. The database is opened read-only inside a Web Worker (`query_only`, `trusted_schema` off), the SQL box allows one read statement, the page can end the worker when a query runs too long, results, text and file size are capped, and every value from the file is inserted as text.
- Passwords for protected files are typed into a dialog, used once to decrypt in memory with WebCrypto and dropped; they are never stored, logged, sent to the host or kept in a file or in webview state, and the field and the typed arrays are cleared. A document opened this way is read-only and nothing is written back, so the protection on the original file cannot be removed by saving. Encryption descriptors are treated as hostile: spin counts and PBKDF2 iterations above 1,000,000, sizes above the caps, loops in a container, truncated streams and a failed integrity check all end in a plain message.
- The webview can read only the extension's own files. The folder holding the open document is exposed only for audio, video and image files, which are streamed.
- Scripts need a per-load nonce. `unsafe-eval` is allowed only on pages for spreadsheet and table files (xlsx, xlsm, xltx, xltm, xls, ods, csv, tsv), because ExcelJS needs it. Markdown, Mermaid diagrams, Word and every other format run without it. PDFs run without it: pdf.js has eval and XFA forms turned off, and the page allows only `wasm-unsafe-eval` for its image decoders.
- Messages from the webview are checked for shape and size before the extension acts on them.
- The extension makes no network requests and collects no telemetry.

## LaTeX builds

Building a LaTeX paper runs a program on your computer: Tectonic or latexmk, whichever you installed. FileGrix starts it without a shell, with fixed arguments and the paper's own folder as the working directory, and stops it after a time limit (`ultimateViewer.latex.timeoutSeconds`). It never turns on unrestricted shell escape. Tectonic has no shell escape; latexmk with TeX Live keeps its default, which allows only a short list of safe commands. FileGrix itself still makes no network request; Tectonic downloads packages on its own the first time it needs them. A paper you did not write should be treated as code you are about to build: open it in a restricted workspace and the build is not started (Workspace Trust).

## Secret files and AI agents

The agent tools (language model tools and the MCP server) refuse files that usually hold secrets before reading them: `.env` files (not `.env.example`), private keys and certificate stores (`.pem`, `.key`, `.p12`, `.pfx`, `.jks`, `.keystore`, `.kdbx`, SSH keys, anything under `.ssh`), `.aws/credentials`, `.npmrc`, `.netrc`, `.pypirc`, `.git-credentials`, Terraform state, files named `secrets.*` or `credentials.*`, and any file that starts a private key block, under any name. Symbolic links are followed first, so a link cannot hide one. SOPS-encrypted files are allowed because they are ciphertext. The setting `ultimateViewer.agentTools.allowSensitiveFiles` is off by default; when you turn it on, each read still needs your confirmation in the editor and everything read goes to the AI model. The MCP server needs the explicit flag `--allow-sensitive-files`. Details: `documentation/Agent-Tools.md`.

## Third-party code

Browser libraries are committed under `src/webview/libs`. `MANIFEST.json` there records each library's version, licence, source and SHA-256, and CI fails when a file changes without a matching entry (`pnpm run libs:verify`).

## More detail

The full security model (webview policy per file type, message validation, hostile-file limits) is in `documentation/Architecture.md` (section Security) and `documentation/Engineering-Standard.md`.
