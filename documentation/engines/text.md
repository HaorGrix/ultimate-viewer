# Text and code engine

Opens 181 text, code and configuration file types in one viewer with a light editor. The editor entry is "FileGrix Text and Code" (`ultimateViewer.text`, priority "option"): the normal editor stays the default and FileGrix opens these files on request ("Reopen Editor With" or "Open With FileGrix"). The type list lives in three places that a unit test keeps identical: the selector in package.json, `TEXT_ENGINE_EXTENSIONS` in src/takeoverRules.ts and `EXTENSIONS` in src/webview/engines/text/textTypes.js.
Opens 171 text, code and configuration file types in one viewer with a light editor. Another 18 types that belong to the same editor entry (HTML, diff, log, subtitles, HTTP files and profiles) are drawn by their own viewers, described in [views.md](views.md). The editor entry is "FileGrix Text and Code" (`ultimateViewer.text`, priority "option"): the normal editor stays the default and FileGrix opens these files on request ("Reopen Editor With" or "Open With FileGrix"). The type list lives in three places that a unit test keeps identical: the selector in package.json, `TEXT_ENGINE_EXTENSIONS` in src/takeoverRules.ts and `EXTENSIONS` in src/webview/engines/text/textTypes.js plus `ALL` in src/webview/engines/views/viewTypes.js (the types with their own viewer).

## What it does
- Line numbers, syntax colours (highlight.js 11.12.0 plus `libs/highlight-extra.min.js` with 21 more languages), find with match count and next/previous (F3, Shift+F3, Ctrl+F), go to line (Ctrl+G), wrap, copy, and a "Hidden characters" toggle for spaces, tabs, line endings and control characters. A count of hidden and bidirectional control characters is always shown in the note line.
- Links to a place: `#L40`, `#L40-52`, `#L40C5` (goTo and currentLocation).
- Encoding and line endings: UTF-8 (with or without BOM), UTF-16 LE/BE, and Windows-1252 for files that are not valid UTF-8. Saving keeps the encoding, BOM and the original line ending of every line; an unchanged file is written back byte for byte.
- Problem messages (non-blocking) for JSON, JSON with comments, YAML, TOML, XML and INI. YAML is a structure check, not a full parser.

## Limits
- Only the lines on screen exist in the page (at most 400 rows). A line over 20,000 characters is cut on screen.
- Syntax colours: text up to 300,000 characters. Wrap: files up to 4,000 lines. Editing: up to 3,000,000 characters and no line over 20,000 characters (otherwise read-only). More than 3,000,000 lines is refused.
- The normal file size limit (`ultimateViewer.maxFileSizeMB`) applies.
- Binary content, UTF-32 and unreadable files fall back to the preview page.
- While editing, search selects the match but does not paint every match; the Hidden characters toggle is off.

## Settings
`ultimateViewer.allowEditing` turns the editor off (the viewer stays).

## Project, animation and markup types (batch 6)
These 22 types open in the same viewer on request: `sln`, `csproj`, `vcxproj`, `fsproj`, `vbproj`, `props`, `targets`, `xaml`, `axaml`, `vue`, `qmd`, `rmd`, `scad`, `hurl`, `tmx`, `asy`, `dtsx`, `sysml`, `kerml`, `sdf`, `lottie` and `babylon`.
- Colours: the XML-based types (MSBuild projects, XAML, TMX, SSIS packages, SDF and Vue) use the XML colours, `lottie` and `babylon` use JSON, `qmd` and `rmd` use Markdown, `hurl` uses HTTP, `sln` uses INI, `scad` and `asy` use C++ and `sysml` and `kerml` use Java. These are the closest highlight.js languages, not exact grammars.
- Tree mode and problem checks: MSBuild projects, `xaml`, `axaml`, `tmx`, `dtsx` and `sdf` read as XML; `lottie` and `babylon` read as JSON. `vue` is not checked or shown as a tree because it mixes HTML, script and style.
- Summary above the code (src/webview/engines/text/textInfo.js, read when the file opens, shown in Code mode only):
  - `lottie`: size, frame rate, frame count, duration, layer count and version, read from the JSON fields `w`, `h`, `fr`, `ip`, `op`, `layers` and `v`. Anything missing or of the wrong type is left out.
  - `sln`: a table of project name, path and GUID (the first 200 projects).
  - `csproj`, `vcxproj`, `fsproj`, `vbproj`: target framework (or platform toolset), a table of package references with versions and a table of project references (200 rows each). References are found by matching tags, not by running MSBuild, so conditions, imports and wildcards are not resolved.
- A `.lottie` file saved as a dotLottie archive (a ZIP) is binary and falls back to the preview page; only JSON `.lottie` files open here.
