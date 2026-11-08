# Security policy

## Reporting a vulnerability

Email **musfiqurrahmantuhin@gmail.com** with the subject "Ultimate Viewer security". Include the file or steps that trigger the problem. You will get a reply within 3 working days. Please do not open a public issue for a vulnerability.

## What the extension does with untrusted files

Documents are treated as hostile input.

- Markdown exports (HTML, PDF, Word) are built in the page from the sanitised preview. Exported HTML is sanitised again, carries a policy meta that forbids scripts and network access, and is written only after the user picks a location in a Save dialog (the host validates the file name, format and size). Graphviz and Mermaid output is sanitised before it is inserted.
- Markdown is converted to HTML and sanitised with DOMPurify before it is shown. Scripts, event handlers, frames, forms and inline styles are removed. Heading ids are prefixed with `user-content-` so a heading cannot overwrite page properties.
- Archive entry names are inserted as text, never as markup.
- SQLite files are treated as hostile. The database is opened read-only inside a Web Worker (`query_only`, `trusted_schema` off), the SQL box allows one read statement, the page can end the worker when a query runs too long, results, text and file size are capped, and every value from the file is inserted as text.
- Passwords for protected files are typed into a dialog, used once to decrypt in memory with WebCrypto and dropped; they are never stored, logged, sent to the host or kept in a file or in webview state, and the field and the typed arrays are cleared. A document opened this way is read-only and nothing is written back, so the protection on the original file cannot be removed by saving. Encryption descriptors are treated as hostile: spin counts and PBKDF2 iterations above 1,000,000, sizes above the caps, loops in a container, truncated streams and a failed integrity check all end in a plain message.
- The webview can read only the extension's own files. The folder holding the open document is exposed only for audio, video and image files, which are streamed.
- Scripts need a per-load nonce. `unsafe-eval` is allowed only for spreadsheet files, because ExcelJS needs it. PDFs run without it: pdf.js has eval and XFA forms turned off, and the page allows only `wasm-unsafe-eval` for its image decoders.
- Messages from the webview are checked for shape and size before the extension acts on them.
- The extension makes no network requests and collects no telemetry.

## Third-party code

Browser libraries are committed under `src/webview/libs`. `MANIFEST.json` there records each library's version, licence, source and SHA-256, and CI fails when a file changes without a matching entry (`pnpm run libs:verify`).

## Supported versions

Only the latest release receives security fixes.
