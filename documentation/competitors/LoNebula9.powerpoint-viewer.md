# LoNebula9.powerpoint-viewer (PowerPoint Viewer) - feature inventory

Sources: marketplace vsix v1.4.2 unzipped (read only). The compiled JavaScript is plain (out/extension.js, previewProvider.js, converter.js, 888 lines in total), so I read all of it. Also package.json, README.md, CHANGELOG.md, OVERVIEW.md, QUICKSTART.md, WINDOWS-SETUP.md. GitHub issues page for the repo showed none. Tags: [D] documented, [C] found in code, [I] inferred.

## 1. Identity

| Item | Value | Source |
|---|---|---|
| Id | LoNebula9.powerpoint-viewer | package.json |
| Display name | PowerPoint Viewer | package.json |
| Publisher | LoNebula9 | package.json |
| Version | 1.4.2 | package.json |
| Description | "Display PowerPoint files (.pptx) as high-quality images with vertical scrolling within VS Code" | package.json |
| Vsix size | 106,509 bytes download (about 104 KB; 107,809 bytes unzipped vsix) | file listing |
| File count | 20 files (8 of them are contributor or publishing guides that ship by mistake: OVERVIEW, PROJECT-STRUCTURE, PUBLISHING-CHECKLIST, PUBLISHING, QUICK-PUBLISH, QUICKSTART, TESTING, WINDOWS-SETUP) | unzip [C] |
| Min VS Code | ^1.75.0 | package.json |
| Activation events | onCustomEditor:powerpoint-viewer.preview | package.json |
| Browser / web extension | No (uses child_process, fs, os) [C] |
| Workspace trust | No declaration [C] |
| Licence | MIT, copyright 2026 Shogo Miyawaki | package.json, LICENSE.txt |
| Repo | https://github.com/LoNebula/powerpoint_viewer_extension (the issues page title now shows nebourocket/powerpoint_viewer_extension, so the repo seems renamed or moved) | package.json, web |
| Last update | 2026-09-07 | marketplace API |
| Marketplace stats | 15,504 installs, rating 5.0 from 1 rating, 467 download counter, updateCount 12,118 | marketplace API |
| Changelog | 1.4.2 (2026-09-07): fixed "soffice is not recognized" on Windows; switched from shell exec to execFile; added flags --norestore --nologo --nofirststartwizard; timeout raised from 60 to 90 seconds; three-step fallback for pdftoppm; automatic detection of soffice and pdftoppm in three steps; two new settings; better error messages. 1.4.1: "previous stable release" (date placeholder 2025-XX-XX). No other entries | CHANGELOG.md |

Note: README badge says Version 1.4.0, package is 1.4.2 (docs out of date).

## 2. package.json contributes

### Custom editor (1)

| viewType | displayName | Selector | Priority |
|---|---|---|---|
| powerpoint-viewer.preview | PowerPoint Preview | *.pptx | option |

Priority `option`: it does not open by default. The user picks "Open With" or "Reopen Editor With", or runs the command below. [C]

### Commands (1)

| Command id | Title | Keybinding | when | Behaviour |
|---|---|---|---|---|
| powerpoint-viewer.openPreview | PowerPoint: Open Preview | none | none (always visible in the palette) | Takes the active text editor; if there is none shows "アクティブなエディタがありません" (no active editor); if the file name does not end with .pptx shows "このファイルはPowerPointファイルではありません" (this is not a PowerPoint file); otherwise runs `vscode.openWith` with the preview editor [C] |

Note: a .pptx cannot normally be the active text editor, so this command mostly works when the file is open as text or binary editor [I].

### Keybindings, menus, views, languages
None.

### Configuration (2 settings, title "PowerPoint Viewer")

| Key | Type | Default | Enum | Description (written in Japanese) |
|---|---|---|---|---|
| powerpoint-viewer.libreOfficePath | string | "" (empty means auto detect) | none | Absolute path of soffice (LibreOffice). Example C:\Program Files\LibreOffice\program\soffice.exe |
| powerpoint-viewer.pdftoppmPath | string | "" | none | Absolute path of pdftoppm (Poppler). Example C:\poppler\Library\bin\pdftoppm.exe |

## 3. File types

| Type | Mode | What is shown |
|---|---|---|
| .pptx | View only | Every slide as a JPEG image (rendered by LibreOffice then Poppler) in a continuous vertical column |

Not supported: .ppt, .ppsx, .potx, .pptm, .odp. The text is pictures only, so there is no text selection, search or copy [I].

## 4. UI features

1. Prerequisites: LibreOffice and Poppler must be installed separately; without them the user sees an error page. The README does not mention this requirement; OVERVIEW.md and QUICKSTART.md do. [D][C]
2. Loading screen: spinner, text "スライドを変換中..." (converting slides), file name below. [C]
3. Header bar (sticky): file name title, zoom controls, slide count "N スライド". [C]
4. Zoom controls: zoom out (minus, tooltip ズームアウト), zoom level text, zoom in (plus, tooltip ズームイン), reset (tooltip リセット). Range 50 to 200 percent in 10 percent steps, applied as a CSS scale transform. Hidden on narrow panels (under 768 px). [C]
5. Keyboard: Ctrl or Cmd with plus or equals zooms in, minus zooms out, 0 resets; Ctrl or Cmd with mouse wheel zooms. [C]
6. Continuous vertical scrolling through all slides, each with a label "スライド N" above it and a shadow; images are lazy loaded and decoded asynchronously. [C]
7. Current slide detection with an IntersectionObserver; the visible slide gets a highlighted (blue) shadow. [C]
8. Status bar inside the page (bottom): current slide "スライド N / total", zoom percent, file name. [C]
9. Error page: warning icon, title "エラーが発生しました" (an error occurred), message text; also an error notification "PowerPointの変換エラー: ...". Missing-tool errors list the paths searched and download links. [C]
10. Cache: conversion results are cached per file path and modification time (MD5 of path plus mtime) for the session, so reopening is instant. [C]
11. Localisation: all UI text is Japanese only; there is no localisation mechanism and no English strings (README and settings descriptions are partly English and Japanese). [C]
12. Not present: slide navigation buttons, thumbnails, outline, speaker notes, comments, search, print, export, copy, full-screen presentation mode, theme toggle (the page background is always dark grey). [C]

## 5. Editing and save behaviour
None; read-only custom editor. Timeout 90 seconds per conversion step (LibreOffice and pdftoppm); output buffer 50 MB. No explicit file size limit. [C]

How rendering works: `soffice --headless --norestore --nologo --nofirststartwizard --convert-to pdf --outdir <temp> <file>`, then `pdftoppm -jpeg -r 150 -jpegopt quality=85` (fallbacks: `-jpeg -r 150`, then `-jpeg -r 100`), result slide-N.jpg files in a temp folder `pptx-preview-XXXX` under the OS temp directory. [C]

## 6. Security and privacy

| Topic | Finding |
|---|---|
| Telemetry | None found [C] |
| Network calls | None. Only links in error text that point users to the LibreOffice and Poppler download pages [C] |
| CSP | None; the webview HTML has no Content-Security-Policy meta tag; scripts are enabled with inline scripts [C] |
| Local resource roots | The opened file's folder, the entire OS temp directory, and the extension folder. This lets the webview read any file under the system temp folder [C] |
| Workspace trust | Not declared [C] |
| Process execution | Runs the user's LibreOffice and Poppler through `execFile` (no shell) with arguments as an array, after 1.4.2. Finds executables from settings, PATH (`where` or `which`), then standard install folders. A user-set path is used as-is, so a malicious workspace setting could point to any program (settings are not marked machine scoped) [C][I] |
| LibreOffice risks | The PPTX is opened by LibreOffice headless, so LibreOffice parser bugs and embedded macros handling apply (macros are not run by default in headless conversion) [I] |
| Temp files | Slide images stay in the OS temp folder until the extension deactivates or an error occurs (cleanup removes every folder starting with `pptx-preview-`); a crash leaves them behind [C] |
| Password-protected files | LibreOffice would fail and the user sees a conversion error [I] |
| Filename handling | The file name is placed into the HTML title and header without escaping (`${filename}`), so a file name with HTML characters could inject markup into the webview [C][I] |

## 7. Dependencies

No npm runtime dependencies (`dependencies: {}`). External programs (not bundled): LibreOffice (soffice, any recent version) and Poppler (pdftoppm). [C]

## 8. Known limitations and open issues

- GitHub issues: none found on the repo page.
- Requires two external installs (LibreOffice and Poppler); the README does not state this.
- 90 second timeout can fail on large decks; conversion is slow compared with in-browser renderers (each open launches LibreOffice).
- Output is raster images only (no text selection, search, hyperlinks, notes, animations).
- Only .pptx.
- Windows PATH problems were the main bug (fixed in 1.4.2).
- Only Japanese UI.
- Package ships internal publishing guides.
- README version badge (1.4.0) is stale; the 1.4.1 changelog entry is a placeholder.

## 9. Unusual or unique

- Smallest package in the set (about 104 KB) and the only one that relies on external converters (LibreOffice then Poppler) instead of rendering in the webview.
- Fidelity comes from LibreOffice, so fonts, shapes, charts and SmartArt look as they do in LibreOffice rather than approximated.
- Settings for custom soffice and pdftoppm paths and an extensive auto-detect routine including MiKTeX, TeX Live and portable LibreOffice locations.
- Japanese-only interface.
