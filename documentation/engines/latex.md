# LaTeX papers

Write a `.tex` paper in the normal editor, save, and read the built PDF beside it in FileGrix. This replaces the loop of editing locally and uploading to a web service to see the result. Desktop editors only; the browser build shows a message instead.

## How it works
- **Source** stays in VS Code's own editor, so any AI assistant, Git and the user's own extensions keep working.
- **Build** runs a TeX program already installed on the computer. FileGrix does not bundle one.
  - `latexmk` (TeX Live or MacTeX) is used first when found. It runs every package and class a journal needs.
  - Otherwise [Tectonic](https://tectonic-typesetting.github.io) is used. Install it with `brew install tectonic` (macOS), `scoop install tectonic` (Windows) or the system package manager. Its first build downloads packages and can take minutes; later builds take seconds and need no network for packages already fetched.
  - The setting `ultimateViewer.latex.engine` forces one of them.
- **Preview** is FileGrix's PDF viewer in the column beside the source. A rebuild refreshes it in place.
- **Output** goes to a `.filegrix-build` folder next to the main file (`ultimateViewer.latex.outputFolder`). Add it to `.gitignore`.

## What it does
- Builds on save (`ultimateViewer.latex.buildOnSave`) and from the title-bar button or the command "Build LaTeX and Show the PDF".
- Finds the main file of a multi-file paper: a `% !TEX root = main.tex` comment, a file with `\documentclass`, or the document that `\input`s or `\include`s the open file. Unsaved text in open files is used.
- **Errors and warnings** appear in the Problems panel and as underlines in the source, each at its file and line. Common TeX messages are rewritten in plain words ("Unknown command. Check the spelling, or add the package that defines it."). Overfull and underfull boxes show as information.
- **Paper checks** that need no TeX run, so they work while the build is failing: references to a missing `\label`, labels defined twice, citations that are not in the `.bib` file, bibliography entries never cited, duplicate bibliography keys.
- **Outline** of chapters, sections and subsections in the editor's Outline view and breadcrumbs.
- **Word count** of the whole paper (command "Count Words in the LaTeX Paper"): body text only, without commands, math, comments or the bibliography.
- **SyncTeX**, both ways. "Show This Line in the PDF" (Cmd+Alt+J, Ctrl+Alt+J) scrolls the PDF to the line and marks it. Double-click, or Ctrl/Cmd+click, a spot in the PDF to jump to its source line. Works with both engines (Tectonic is run with `--synctex`).
- Status bar item with the result and time. Click it for the build log. "Stop the LaTeX Build" cancels a running build; a save while building restarts it.

## Limits
- Tectonic does not support every package or class. If a journal template needs one it lacks, install MacTeX or TeX Live and FileGrix switches to `latexmk` by itself.
- Output can differ slightly from other TeX installations (fonts, package versions).
- No real-time collaboration, no shared online projects and no template gallery. Put the folder in Git to share it.
- Builds stop after `ultimateViewer.latex.timeoutSeconds` (300 by default).

## Code
`src/latex/` holds the parts that do not depend on the editor: `engine.ts` (find and choose the program, command line), `compiler.ts` (run it, no shell, timeout and cancel), `logParser.ts` (TeX log and Tectonic output into problems), `project.ts` (main file, included files, `.bib` files), `analysis.ts` (outline, label and citation checks, word count) and `synctex.ts` (reads the `.synctex.gz` file). `src/latex/vscode/entry.ts` joins them to the editor. It is a separate bundle (`dist/latex/register.js`) loaded by `src/latexLoader.ts` on desktop only, like the agent tools.

## Tests
`test/latex/` has unit tests for each part and, when Tectonic is installed, two real builds (a good paper and one with an error).
