# Email (.eml)

Part of the [File Types Reference](../File-Types-Reference.md). Terms are in the [Glossary](../Glossary.md). Sources are named in brackets.

## Email message (.eml) {#eml}

**Detection.** `.eml` selects the main editor. A text file is recognised as email by its first lines: with the extension `eml` at least one of the header names From, To, Subject, Date, MIME-Version, Message-ID, Received or Return-Path must appear in the first 40 lines; without the extension, at least three of them must appear and one of them must be From, Received, Return-Path, MIME-Version or Message-ID (see src/webview/formats.js). So a message saved as `.txt` can still open as email. A binary file named `.eml` goes to the preview page with the "contents do not look like" wording (see src/webview/viewer.js).

**What you see.** A page in the document pane (id doc-viewer, label "Document") with, in this order (see src/webview/docView.js):

| Feature | Behaviour |
|---|---|
| Subject | A heading, or "(no subject)". |
| Header list | From, To, Cc and Date, each shown only when present. Encoded words in headers are decoded (UTF-8 and other character sets). |
| Body | Shown as plain text in a preformatted block. When a message has both a text part and an HTML part, the text part is used. When it has only HTML, the HTML is turned into text (script and style blocks removed, line breaks kept, a few entities decoded). Quoted-printable and Base64 encodings are decoded. |
| Attachments | A heading "Attachments" and a list of "name (type, size B)". Attachment contents are never opened or saved. |

**View or edit.** Read only.

**Limits.** Parts of a multipart message are limited to 5,000, nesting to 10 levels, a header value to 20,000 characters, the file to 200 MB (the host cap `maxFileSizeMB` applies first) (see src/webview/formats.js). Malformed messages show what could be read; a file with no usable headers is refused by the headless reader with "The file has no email headers (From, To, Subject or Date)."

**Print.** The page as a flowing document (up to 250 pages). **Ask AI.** Selected text with a paragraph number. **Links.** No go-to places. **Hidden-content scan.** A message is plain text, so it gets the text scan: invisible and zero-width characters, Unicode tag characters, text direction controls, look-alike letters in one word, long runs of blank space and instruction-like wording; it does not look at HTML inside the message as markup (see src/webview/hidden/index.js). **Review diff.** Paragraphs. **Headless extraction.** Headers, body text, attachment names; attachment contents and the HTML formatting are not covered (see src/extract/extractors/eml.ts). **Languages.** English and Bengali for the labels (From, To, Cc, Date, Attachments, "(no subject)").

**Known limits.** No remote images and no inline images (nothing is fetched); no reply, forward or save of attachments; no display of the signature verification of signed mail.
