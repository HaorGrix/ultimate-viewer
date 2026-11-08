# Fonts: TTF, OTF, WOFF, WOFF2 and TTC

Part of the [File Types Reference](../File-Types-Reference.md). Terms are in the [Glossary](../Glossary.md). Sources are named in brackets.

Five extensions open in the font viewer (id font, pane font-viewer, label "Font preview"): `.ttf`, `.otf`, `.woff`, `.woff2`, `.ttc` (see src/webview/fontView.js, fontCore.js). TTF and OTF are the common desktop font formats, WOFF and WOFF2 are the compressed web versions, and TTC holds several fonts in one file.

**Detection.** The content decides: `wOFF` is WOFF, `wOF2` is WOFF2, `ttcf` is a collection, `OTTO` is OpenType with CFF outlines, and `true` or `00 01 00 00` is TrueType. At least 12 bytes are needed. A font is never recognised by sniffing alone (the general content check calls it binary); the font viewer is asked to recognise it, which is how a renamed font also opens.

**What you see.** A tab list named "Font views" with four tabs, Specimen, Glyphs, Characters and Details (Left, Right, Home and End move between tabs; each panel is a tabpanel tied to its tab). The browser draws the specimen from a blob of the file through the FontFace mechanism (Chromium reads all four containers). The library opentype.js is loaded on first use to read names and outlines for TTF, OTF and WOFF. It cannot read WOFF2 or TTC (no decompressor is shipped), so for those two the viewer shows the container header and a character map drawn by the browser (see src/webview/fontView.js). Everything taken from a font is inserted as text.

| Tab | What it has |
|---|---|
| Specimen | A group named "Specimen preview". A text box "Specimen text" (default: "The quick brown fox jumps over the lazy dog. 0123456789", at most 5,000 characters), a slider "Size in pixels" (8 to 200, default 48), a slider "Weight" (100 to 900 in steps of 100; replaced by the font's own weight axis when it has one) and one slider per variable-font axis, named "Axis wght" and so on (up to 16 axes). Sliders show their value in an output next to them. |
| Glyphs | A grid of every glyph (up to 65,535) drawn as vector outlines. A listbox named "Glyphs" with a single tab stop and one option per cell; Left, Right, Up, Down move by one cell or one row, Page Up and Page Down by four rows, Home and End to the ends; a detail line (aria-live polite) shows "Glyph index", "Glyph name", "Unicode" (up to 8 code points) and "Advance width". When details are not readable: "The glyph list needs the font details, which are not available for this file." |
| Characters | For a readable font: every character the font maps (up to 200,000), as a listbox named "Characters", with the same keys; the detail line names the code point. For WOFF2 and TTC (no character map): a "Unicode block" select with named blocks (Basic Latin, Latin-1 Supplement, ... Bengali, Thai and others, each smaller than 4,096 code points) and the note "Which characters this font covers is not known for this file type. Characters missing from the font appear in a fallback font." A font without a map says "This font has no character map." |
| Details | Names (family, style, full name, PostScript name, version, designer, manufacturer, copyright, trademark, licence and licence address, description), the outline type (CFF or TrueType), glyph and character counts, units per em, ascender, descender, line gap, cap height, x-height, weight class, variable axes, the list of Scripts and a list labelled "OpenType features" with readable names. For WOFF2 and TTC: Format, Version, Outlines, Tables and "Size when unpacked", with the note "Names, licence, scripts and features cannot be read from this container. The browser still draws the font." The first row is always "File size". |

**View or edit.** Read only. No toolbar.

### Limits and messages

| Limit | Value | Message |
|---|---|---|
| File size | 64 MB (and `maxFileSizeMB`) | "This font file is N MB. The viewer opens fonts up to 64 MB." |
| Glyph count claimed | 65,535 | "The glyph count in the file is not valid." |
| Browser cannot load the font | | "The browser could not load this font: {reason}" (a role alert area at the top) |
| Details cannot be read | | "The font details could not be read: {reason}" |
| Library cannot load | | "The font reader library could not be loaded." |

Every read of font data is guarded because the file is hostile input; a broken table gives empty details, not a crash. The page allows no code from the font.

**Print, Ask AI, Go to a place, Copy link.** Not available (no selectable text). **Hidden-content scan.** Not available (binary). **Review changes.** Bytes. **Headless extraction.** The name table (family, licence and so on) for TTF, OTF and WOFF, and for the first font of a TTC collection (the number of fonts in the collection is reported); for WOFF2 only the container type, with the warning "WOFF2 name tables are Brotli-compressed and not read here. Only the container type is reported."; glyphs are not covered (see src/extract/extractors/font.ts). **Remembered place.** The selected tab, the specimen size and the first 2,000 characters of the specimen text. **Languages.** English and Bengali for every label.

**Known limits.** WOFF2 and TTC details are not read; no font comparison; no installation; no export.
