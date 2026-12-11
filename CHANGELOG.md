# Changelog

The short version of what changed in each release. The complete history is in the [detailed changelog](https://github.com/HaorGrix/ultimate-viewer/blob/main/documentation/Changelog-Detail.md).

## [2026-12-11] README: live badges and install line

- The README opens with live badges (Open VSX downloads, Marketplace installs, version, rating, licence) and one install line with both commands. No code change.

## [1.0.0] FileGrix
- First stable release. Everything from 0.3.x, plus the LaTeX papers feature below and the fixes listed here.
- Open VSX and the VS Code Marketplace now carry the same stable version.

## [0.3.5] FileGrix
- LaTeX papers: save a .tex file and the built PDF appears beside it in FileGrix and refreshes on every save. Errors show in the Problems panel at the right line in plain words. Works with an installed Tectonic or latexmk (TeX Live, MacTeX).
- Checks for missing labels, missing citations, duplicate labels and unused bibliography entries; an outline of sections; a word count of the whole paper.
- Jump from a source line to the PDF (Cmd/Ctrl+Alt+J) and from a spot in the PDF to its source line (double-click, or Ctrl/Cmd+click).
- Stopping a build now ends the whole build process tree, builds run with shell escape off, and the PDF click-to-source match no longer confuses two files with the same ending.
- Security: the bundled HTML sanitiser (DOMPurify) is updated to 3.5.1, which fixes two published advisories.

## [0.3.4] FileGrix
- Code and text files (.py, .js, .json, .txt and about 200 more) stay in VS Code's own editor. FileGrix Text and Code is now opt-in under "Open With...". HTML files still open in FileGrix with their preview.
- Very large Markdown files open about 40% faster: the outline no longer searches the whole page once per heading, and tables are measured once instead of again after every change.
- Word documents show "Page X of Y" and follow your scrolling.
- Cut video works on the video itself: a timeline under the player with Split, Delete, Trim, Undo, Redo and zoom. Nothing is re-encoded.
- Print is now Save PDF, with the Save dialog in your Downloads folder. PDF text selection and repeated Refresh are fixed.
- The first-run note says what FileGrix opens and that code and text stay in the normal editor.

## [0.3.2] FileGrix
- Minimum editor is VS Code 1.90.
- Ask AI no longer stalls while the page is hidden.
- Saving works on editors with older Node, and Windows no longer follows symbolic links in the agent tools.

## [0.3.1] FileGrix
- New icon, screenshots on the listing and the FileGrix homepage link.

## [0.3.0] FileGrix
- New name: FileGrix, formerly Ultimate Viewer. The id and every setting are unchanged.
- Views 527 file types, has an editor for 515 of them, and converts files to other formats from a Convert menu.
- Ask AI sends a selection, with its file and place, to the AI agent you already use. No AI model and no network calls in FileGrix.
- Safe saves, plain error messages, English interface, 26 editor themes.

## [0.1.0] - 2026-06-18
- Initial release: view PDF, Word, Excel, CSV, Markdown, archives and media files.
