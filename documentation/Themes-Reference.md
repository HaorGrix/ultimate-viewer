# Themes Reference

**Status:** 2026-11-09. Written from the code and the audit data of the `agent9/docs-themes` branch.

This document explains how Ultimate Viewer follows the colour theme of the editor, how it protects readability when a theme is weak, and exactly which themes were tested. Terms are explained where they first appear; more are in [Glossary.md](Glossary.md). Nothing here is invented: colour values come from `test/e2e/themes.mjs` and `test/e2e/themes-extra.mjs`, and the contrast numbers were computed with the real `ensureContrast` function from `src/webview/theme.js`.

## 1. Summary

- The viewer does not ship its own colour theme. It reads the `--vscode-*` CSS variables that the editor puts on the page (an editor theme is just a set of these variables), turns them into its own `--uv-*` tokens, and repaints when the theme changes.
- A **token** here means one named colour, such as `--uv-bg` (page background). Every viewer colours itself only from tokens.
- Themes are written for the editor, not for this viewer, so some combinations are too weak to read. A **contrast guard** in `src/webview/theme.js` measures 27 colour pairs and, only where a pair fails, nudges the text colour toward black or white by the smallest amount that passes. Contrast ratio is the WCAG (Web Content Accessibility Guidelines) measure of how different two colours look, from 1:1 (identical) to 21:1 (black on white).
- 27 themes are defined in the test files. They split into:
  - 15 dark themes (Dark+, Monokai, Solarized Dark, Dracula, Nord, Tokyo Night, Dark Modern, Abyss, Red, Gruvbox Dark, Catppuccin Mocha, One Dark Pro, Material Ocean, Tomorrow Night Blue, Kimbie Dark).
  - 8 light themes (Light+, Solarized Light, GitHub Light, Light Modern, Quiet Light, Gruvbox Light, Catppuccin Latte, Ayu Light).
  - 2 high contrast themes (High Contrast, High Contrast Light).
  - 1 deliberately unreadable theme, "Pathological (unreadable)", which has grey text on a grey background everywhere. It exists to prove the guard rescues a hopeless theme. It is checked by contrast numbers only and is skipped by the page audit.
  - 1 "No theme (defaults)" case with no `--vscode-*` variables at all, which shows the built-in HaorGrix palette.
- 26 of the 27 go through the full page audit (all themes except Pathological). That is the "26 themes" figure used elsewhere in the project.
- After the guard, every one of the 27 pairs reaches its minimum in every one of the 27 themes (computed, section 3). The guard changed at least one token in 26 themes; only High Contrast Light needed no change.

## 2. How the viewer follows the theme

1. The editor injects `--vscode-*` variables and a class on `<body>`: `vscode-dark`, `vscode-light`, `vscode-high-contrast` or `vscode-high-contrast-light`.
2. `src/webview/viewer.css` maps them to `--uv-*` tokens. Each token has a fallback after the editor variable, so a missing variable never breaks the page. The fallbacks are the HaorGrix palette (ink `#12323a`, cyan `#29abe2`, flame `#ef9a3d`).
3. `theme.js` (`UVTheme.watch`) runs the guard once at start and again whenever the editor rewrites the body class or style (a theme change). It then writes `--uv-scheme` and `data-uv-scheme` ("light" or "dark") on the body, decided by the luminance of the page background (above 0.4 is light). Viewers use that to decide things such as PDF recolouring.
4. Newer browsers use `color-mix()` for derived colours (surface, border, hover, selected, code block, gridline). Chromium 102 (VS Code 1.75) has no `color-mix()`, so a plain fallback colour applies there (`@supports` block in `viewer.css`).
5. For the two high contrast classes, `--uv-focus` is taken from `--vscode-contrastActiveBorder` (fallback `#f38518`) instead of `focusBorder`.

## 3. Every tested theme

### 3.1 Colours read from the theme files

"Family" is the class the harness puts on the body. Accent is `button-background`, Selected is `list-activeSelectionBackground`, Link is `textLink-foreground`, Error is `errorForeground`, Focus is `focusBorder` (`contrastActiveBorder` for the high contrast themes). Where a theme omits a variable, the value shown is the viewer's fallback from `viewer.css` (for example Quiet Light omits status bar, button, link and selection colours, so those columns show fallbacks). Values with 8 hex digits carry transparency (the last two digits).

| Theme | Family | Background | Foreground | Accent | Selected | Link | Error | Focus |
|---|---|---|---|---|---|---|---|---|
| Dark+ | dark (vscode-dark) | #1e1e1e | #d4d4d4 | #0e639c | #04395e | #3794ff | #f48771 | #007fd4 |
| Light+ | light (vscode-light) | #ffffff | #000000 | #007acc | #0060c0 | #006ab1 | #a1260d | #0090f1 |
| Monokai | dark (vscode-dark) | #272822 | #f8f8f2 | #75715e | #75715e | #f92672 | #f92672 | #99947c |
| Solarized Light | light (vscode-light) | #fdf6e3 | #657b83 | #ac9d57 | #ac9d57 | #268bd2 | #dc322f | #d3af86 |
| Solarized Dark | dark (vscode-dark) | #002b36 | #839496 | #2aa19899 | #005a6f | #268bd2 | #dc322f | #2aa19899 |
| Dracula | dark (vscode-dark) | #282a36 | #f8f8f2 | #44475a | #44475a | #8be9fd | #ff5555 | #6272a4 |
| Nord | dark (vscode-dark) | #2e3440 | #d8dee9 | #5e81ac | #88c0d0 | #88c0d0 | #bf616a | #88c0d0 |
| GitHub Light | light (vscode-light) | #ffffff | #1f2328 | #1f883d | #818b9833 | #0969da | #d1242f | #0969da |
| Tokyo Night | dark (vscode-dark) | #1a1b26 | #a9b1d6 | #3d59a1 | #202330 | #7aa2f7 | #db4b4b | #545c7e33 |
| High Contrast | High contrast dark (vscode-high-contrast) | #000000 | #ffffff | #0e639c | #000000 | #21a6ff | #f48771 | #f38518 |
| High Contrast Light | High contrast light (vscode-high-contrast-light) | #ffffff | #292929 | #0f4a85 | #ffffff | #0f4a85 | #b5200d | #0f4a85 |
| Pathological (unreadable) | Pathological (unreadable on purpose) (vscode-dark) | #777777 | #808080 | #7b7b7b | #7c7c7c | #818181 | #7b7b7b | #797979 |
| No theme (defaults) | No theme (default palette) ((none)) | #0b2026 | #fbfbfa | #29abe2 | #123f4f | #5fd0f5 | #f48771 | #ef9a3d |
| Dark Modern | dark (vscode-dark) | #1f1f1f | #cccccc | #0078d4 | #04395e | #4daafc | #f85149 | #0078d4 |
| Light Modern | light (vscode-light) | #ffffff | #3b3b3b | #005fb8 | #e8e8e8 | #005fb8 | #f85149 | #005fb8 |
| Quiet Light | light (vscode-light) | #f5f5f5 | #333333 | #4b83cd | #c4d9b1 | #4b83cd | #e51400 | #a6b39b |
| Abyss | dark (vscode-dark) | #000c18 | #6688cc | #2b3c5d | #08286b | #0063a5 | #f48771 | #596f99 |
| Red | dark (vscode-dark) | #390000 | #f8f8f8 | #cc3333 | #880000 | #ff6666 | #ff8888 | #ff6666 |
| Gruvbox Dark | dark (vscode-dark) | #282828 | #ebdbb2 | #458588 | #504945 | #83a598 | #fb4934 | #b8bb26 |
| Gruvbox Light | light (vscode-light) | #fbf1c7 | #3c3836 | #458588 | #d5c4a1 | #076678 | #cc241d | #af3a03 |
| Catppuccin Mocha | dark (vscode-dark) | #1e1e2e | #cdd6f4 | #cba6f7 | #45475a | #89b4fa | #f38ba8 | #cba6f7 |
| Catppuccin Latte | light (vscode-light) | #eff1f5 | #4c4f69 | #8839ef | #bcc0cc | #1e66f5 | #d20f39 | #8839ef |
| One Dark Pro | dark (vscode-dark) | #282c34 | #abb2bf | #4d78cc | #2c313a | #61afef | #e06c75 | #528bff |
| Ayu Light | light (vscode-light) | #fcfcfc | #5c6166 | #ffaa33 | #6b7d8f1f | #399ee6 | #e65050 | #ffaa33 |
| Material Ocean | dark (vscode-dark) | #0f111a | #8f93a2 | #3f51b5 | #1f2233 | #82aaff | #f07178 | #80cbc4 |
| Tomorrow Night Blue | dark (vscode-dark) | #002451 | #ffffff | #003f8e | #003f8e | #bbdaff | #ff9da4 | #bbdaff |
| Kimbie Dark | dark (vscode-dark) | #221a0f | #d3af86 | #6e583b | #7f5d38 | #f79a32 | #dc3958 | #a57a4c |

### 3.2 Contrast ratios before and after the guard

Each cell is "first check / final". First check is the ratio of the theme's own colours at the moment the guard reaches that pair; final is the ratio after all corrections. The two numbers differ when the guard changed that token, either for this pair or for a later pair that shares the token. Minimums: text pairs 4.5, accent on surface 3 (rest of the pairs in section 6). The last column names the tokens the guard changed anywhere in the 27 pairs.

How these numbers were produced: a throwaway Node script outside the repository loaded `src/webview/theme.js` through its UMD export, rebuilt the `--uv-*` tokens from each theme's variables using the same fallback chain as `viewer.css` (with `color-mix` available), then ran the exact pair list and `ensureContrast`. It models the browser; it does not read live computed styles, so a one-digit difference from a real browser run is possible (for example from colour rounding in the browser's own `color-mix`). The audit in section 3.4 is the real browser check.

| Theme | fg on bg | muted on bg | link on bg | on-accent on accent | accent on surface | on-selected on selected | Tokens the guard changed |
|---|---|---|---|---|---|---|---|
| Dark+ | 11.25/11.25 | 5.76/5.76 | 5.43/5.43 | 5.00/5.00 | 2.39/3.06 | 11.99/11.99 | accent, border |
| Light+ | 21.00/21.00 | 4.88/5.66 | 5.68/5.68 | 4.51/4.51 | 4.06/4.06 | 6.11/6.11 | fg-muted, border |
| Monokai | 13.94/13.94 | 5.98/6.19 | 3.93/4.56 | 4.91/4.91 | 3.38/3.38 | 4.91/4.91 | link, error, fg-muted, border |
| Solarized Light | 4.13/5.98 | 2.48/6.83 | 3.41/5.20 | 3.75/4.59 | 2.22/3.06 | 2.72/4.57 | accent, fg, fg-muted, header-fg, footer-fg, on-accent, link, input-fg, error, on-selected, border, focus |
| Solarized Dark | 4.75/6.04 | 2.79/6.06 | 4.08/4.55 | 5.50/5.50 | 2.78/3.05 | 7.80/7.80 | accent, fg-muted, link, error, fg, border, focus |
| Dracula | 13.36/13.36 | 6.06/6.06 | 10.29/10.29 | 4.82/4.82 | 1.73/3.08 | 8.59/8.59 | accent |
| Nord | 9.25/9.25 | 7.85/7.85 | 6.24/6.24 | 3.50/4.57 | 3.10/3.10 | 6.24/6.24 | on-accent, error, border |
| GitHub Light | 15.80/15.80 | 6.11/6.11 | 5.19/5.19 | 4.52/4.52 | 4.24/4.24 | 12.84/12.84 | border |
| Tokyo Night | 8.10/8.10 | 4.18/4.59 | 6.79/6.79 | 5.89/5.89 | 2.69/3.05 | 7.40/7.40 | accent, fg-muted, footer-fg, error, border, focus |
| High Contrast | 21.00/21.00 | 21.00/21.00 | 7.96/7.96 | 6.06/6.06 | 2.89/3.05 | 21.00/21.00 | accent |
| High Contrast Light | 14.55/14.55 | 14.55/14.55 | 8.98/8.98 | 8.98/8.98 | 8.98/8.98 | 14.55/14.55 | none |
| Pathological (unreadable) | 1.13/4.55 | 1.04/4.63 | 1.15/4.55 | 3.16/4.56 | 1.01/3.07 | 1.04/4.56 | accent, fg, fg-muted, header-fg, footer-fg, on-accent, link, input-fg, error, on-selected, border, focus |
| No theme (defaults) | 16.24/16.24 | 8.90/8.90 | 9.47/9.47 | 6.42/6.42 | 4.83/4.83 | 11.02/11.02 | border |
| Dark Modern | 10.26/10.26 | 6.08/6.08 | 6.65/6.65 | 4.53/4.53 | 3.60/3.60 | 11.99/11.99 | border |
| Light Modern | 11.20/11.20 | 4.88/5.10 | 6.31/6.31 | 6.31/6.31 | 5.94/5.94 | 17.14/17.14 | error, fg-muted, border |
| Quiet Light | 11.59/11.59 | 3.83/4.96 | 3.55/4.68 | 3.87/4.59 | 3.46/3.46 | 3.48/4.57 | fg-muted, on-accent, link, error, on-selected, border, focus |
| Abyss | 5.59/6.17 | 5.59/6.17 | 3.12/6.18 | 4.79/4.79 | 1.33/3.05 | 13.76/13.76 | accent, fg, fg-muted, link, border, focus |
| Red | 16.84/16.84 | 11.14/11.14 | 6.26/6.26 | 4.84/4.84 | 2.89/3.06 | 10.26/10.26 | accent |
| Gruvbox Dark | 10.75/10.75 | 5.30/5.81 | 5.48/5.83 | 2.76/4.56 | 2.74/3.06 | 6.43/6.43 | accent, fg-muted, on-accent, link, error, border |
| Gruvbox Light | 10.22/10.22 | 4.29/5.55 | 5.82/5.82 | 3.73/4.56 | 3.08/3.08 | 6.76/6.76 | fg-muted, on-accent, border, error |
| Catppuccin Mocha | 11.34/11.34 | 7.37/7.37 | 7.79/7.79 | 9.23/9.23 | 8.64/8.64 | 6.31/6.31 | border |
| Catppuccin Latte | 7.06/7.06 | 4.37/6.27 | 4.34/4.94 | 4.79/4.79 | 4.45/4.45 | 4.39/4.59 | fg-muted, link, on-selected, border, error |
| One Dark Pro | 6.57/6.57 | 5.65/5.65 | 5.92/5.92 | 4.31/4.57 | 3.57/3.57 | 13.06/13.06 | on-accent, error, border |
| Ayu Light | 6.10/6.10 | 3.11/5.52 | 2.84/4.69 | 3.14/4.57 | 1.80/3.06 | 5.31/5.46 | accent, fg-muted, footer-fg, on-accent, link, error, on-selected, border, focus |
| Material Ocean | 6.15/6.15 | 4.70/5.48 | 8.20/8.20 | 6.44/6.44 | 2.86/3.06 | 15.73/15.73 | accent, footer-fg, fg-muted, border |
| Tomorrow Night Blue | 15.32/15.32 | 10.64/10.64 | 10.64/10.64 | 5.54/5.54 | 1.69/3.05 | 9.99/9.99 | accent, border |
| Kimbie Dark | 8.38/8.81 | 8.38/8.81 | 7.87/7.87 | 5.98/5.98 | 2.73/3.08 | 5.96/5.96 | accent, header-fg, error, fg, fg-muted, border |

Reading the table: Solarized Light is the clearest real case. Its muted text `#93a1a1` on the page background was 2.48 (unreadable) and became `#697272` (4.58); its white text on the tan accent button was 3.75 and became near black `#1b1b1b` (4.59). Pathological goes from 1.04 to 1.13 first checks to 4.55 to 4.63 final on every text pair. High Contrast Light needed no change.

### 3.3 Every change the guard made (token, colour before, colour after, ratio before, ratio after, minimum)

A token can appear more than once when it is checked against several backgrounds; each later entry starts from the previous correction. The border and focus tokens are corrected in nearly every theme because editors usually draw borders faintly (below 3:1) on purpose; the viewer needs 3:1 for non-text parts (WCAG 1.4.11).

- Dark+: accent against surface: #0e639c to #2975a7 (2.39 to 3.06, min 3); border against bg: #80808059 to #6a6a6a (1.62 to 3.08, min 3); border against surface: #6a6a6a to #707070 (2.83 to 3.09, min 3)
- Light+: fg-muted against surface: #717171 to #6e6e6e (4.40 to 4.60, min 4.5); fg-muted against hover: #6e6e6e to #676767 (4.16 to 4.62, min 4.5); border against bg: #80808059 to #939393 (1.50 to 3.07, min 3); border against surface: #939393 to #8b8b8b (2.77 to 3.07, min 3)
- Monokai: link against bg: #f92672 to #fa4b8a (3.93 to 4.56, min 4.5); error against bg: #f92672 to #fa4b8a (3.93 to 4.56, min 4.5); fg-muted against hover: #a6a68a to #a9a98d (4.40 to 4.56, min 4.5); border against bg: #414339 to #71726b (1.48 to 3.06, min 3)
- Solarized Light: accent against surface: #ac9d57 to #918449 (2.22 to 3.06, min 3); fg against bg: #657b83 to #5f747c (4.13 to 4.55, min 4.5); fg-muted against bg: #93a1a1 to #697272 (2.48 to 4.58, min 4.5); fg against surface: #5f747c to #586b73 (4.01 to 4.55, min 4.5); fg-muted against surface: #697272 to #616969 (4.03 to 4.59, min 4.5); header-fg against header-bg: #586e75 to #47585e (3.33 to 4.60, min 4.5); footer-fg against footer-bg: #586e75 to #566b72 (4.39 to 4.58, min 4.5); on-accent against accent: #ffffff to #1b1b1b (3.75 to 4.59, min 4.5); link against bg: #268bd2 to #2075b2 (3.41 to 4.58, min 4.5); link against surface: #2075b2 to #1e6ca5 (4.03 to 4.58, min 4.5); input-fg against input-bg: #586e75 to #4c6066 (3.71 to 4.56, min 4.5); error against bg: #dc322f to #d4302d (4.29 to 4.57, min 4.5); fg against hover: #586b73 to #506169 (3.96 to 4.58, min 4.5); fg-muted against hover: #616969 to #596060 (3.99 to 4.56, min 4.5); on-selected against selected: #ffffff to #343434 (2.72 to 4.57, min 4.5); fg-muted against header-bg: #596060 to #515757 (3.98 to 4.56, min 4.5); border against bg: #ddd6c1 to #928d80 (1.35 to 3.07, min 3); focus against bg: #d3af86 to #a58969 (1.90 to 3.05, min 3); border against surface: #928d80 to #888478 (2.70 to 3.05, min 3); focus against surface: #a58969 to #9a7f62 (2.69 to 3.07, min 3); error against surface: #d4302d to #c42c2a (4.02 to 4.58, min 4.5); focus against header-bg: #9a7f62 to #846c54 (2.33 to 3.05, min 3)
- Solarized Dark: accent against surface: #2aa19899 to #247473 (2.78 to 3.05, min 3); fg-muted against bg: #586e75 to #809196 (2.79 to 4.58, min 4.5); link against bg: #268bd2 to #3794d6 (4.08 to 4.55, min 4.5); error against bg: #dc322f to #e56562 (3.25 to 4.55, min 4.5); fg against hover: #839496 to #99a7a8 (3.58 to 4.55, min 4.5); fg-muted against hover: #809196 to #99a7ab (3.45 to 4.57, min 4.5); border against bg: #2b2b4a to #6f6f84 (1.11 to 3.06, min 3); focus against bg: #2aa19899 to #2a7c7b (2.63 to 3.05, min 3); focus against header-bg: #2a7c7b to #3d8887 (2.58 to 3.06, min 3)
- Dracula: accent against surface: #44475a to #6a6d7c (1.73 to 3.08, min 3)
- Nord: on-accent against accent: #eceff4 to #141415 (3.50 to 4.57, min 4.5); error against bg: #bf616a to #cf8a90 (3.05 to 4.57, min 4.5); border against bg: #3b4252 to #797e88 (1.24 to 3.06, min 3)
- GitHub Light: border against bg: #d1d9e0 to #8f9499 (1.43 to 3.06, min 3); border against surface: #8f9499 to #8b8f94 (2.87 to 3.06, min 3)
- Tokyo Night: accent against surface: #3d59a1 to #4762a6 (2.69 to 3.05, min 3); fg-muted against bg: #787c99 to #7f839e (4.18 to 4.59, min 4.5); footer-fg against footer-bg: #787c99 to #7b7f9b (4.40 to 4.58, min 4.5); error against bg: #db4b4b to #de5858 (4.17 to 4.59, min 4.5); border against bg: #101014 to #68686a (1.11 to 3.07, min 3); focus against bg: #545c7e33 to #666772 (1.17 to 3.05, min 3)
- High Contrast: accent against surface: #0e639c to #14679e (2.89 to 3.05, min 3)
- Pathological (unreadable): accent against surface: #7b7b7b to #323232 (1.01 to 3.07, min 3); fg against bg: #808080 to #050505 (1.13 to 4.55, min 4.5); fg-muted against bg: #7a7a7a to #050505 (1.04 to 4.55, min 4.5); header-fg against header-bg: #848484 to #020202 (1.21 to 4.57, min 4.5); footer-fg against footer-bg: #7d7d7d to #070707 (1.07 to 4.56, min 4.5); on-accent against accent: #7e7e7e to #9a9a9a (3.16 to 4.56, min 4.5); link against bg: #818181 to #050505 (1.15 to 4.55, min 4.5); input-fg against input-bg: #7c7c7c to #070707 (1.06 to 4.56, min 4.5); error against bg: #7b7b7b to #050505 (1.06 to 4.55, min 4.5); on-selected against selected: #7f7f7f to #101010 (1.04 to 4.56, min 4.5); fg-muted against header-bg: #050505 to #020202 (4.49 to 4.57, min 4.5); border against bg: #787878 to #2d2d2d (1.01 to 3.08, min 3); focus against bg: #797979 to #2d2d2d (1.03 to 3.08, min 3)
- No theme (defaults): border against bg: #536266 to #5e6c6f (2.64 to 3.08, min 3); border against surface: #5e6c6f to #727f81 (2.32 to 3.05, min 3)
- Dark Modern: border against bg: #2b2b2b to #6b6b6b (1.16 to 3.09, min 3)
- Light Modern: error against bg: #f85149 to #d1443e (3.35 to 4.56, min 4.5); fg-muted against hover: #717171 to #6e6e6e (4.36 to 4.55, min 4.5); border against bg: #e5e5e5 to #939393 (1.26 to 3.07, min 3); border against surface: #939393 to #8e8e8e (2.89 to 3.08, min 3); error against surface: #d1443e to #c9423c (4.29 to 4.57, min 4.5)
- Quiet Light: fg-muted against bg: #7c7c7c to #6f6f6f (3.83 to 4.61, min 4.5); fg-muted against surface: #6f6f6f to #6e6e6e (4.49 to 4.55, min 4.5); on-accent against accent: #ffffff to #181818 (3.87 to 4.59, min 4.5); link against bg: #4b83cd to #4171b2 (3.55 to 4.55, min 4.5); link against surface: #4171b2 to #406fb0 (4.43 to 4.55, min 4.5); error against bg: #e51400 to #df1300 (4.35 to 4.55, min 4.5); fg-muted against hover: #6e6e6e to #6c6c6c (4.48 to 4.61, min 4.5); on-selected against selected: #6c6c6c to #5a5a5a (3.48 to 4.57, min 4.5); fg-muted against header-bg: #6c6c6c to #6a6a6a (4.44 to 4.58, min 4.5); border against bg: #c4b7d7 to #9289a1 (1.74 to 3.05, min 3); focus against bg: #a6b39b to #86907d (2.02 to 3.06, min 3); border against surface: #9289a1 to #90879e (2.97 to 3.05, min 3); focus against surface: #86907d to #848e7c (2.98 to 3.05, min 3); error against surface: #df1300 to #db1300 (4.43 to 4.57, min 4.5); focus against header-bg: #848e7c to #808a78 (2.89 to 3.05, min 3)
- Abyss: accent against surface: #2b3c5d to #66738a (1.33 to 3.05, min 3); fg against surface: #6688cc to #7090cf (4.15 to 4.58, min 4.5); fg-muted against surface: #6688cc to #7090cf (4.15 to 4.58, min 4.5); link against bg: #0063a5 to #2f80b5 (3.12 to 4.57, min 4.5); link against surface: #2f80b5 to #5497c2 (3.40 to 4.58, min 4.5); border against bg: #2b2b4a to #5d5d74 (1.45 to 3.08, min 3); border against surface: #5d5d74 to #717185 (2.29 to 3.07, min 3); focus against surface: #596f99 to #5d739b (2.90 to 3.06, min 3)
- Red: accent against surface: #cc3333 to #ce3c3c (2.89 to 3.06, min 3)
- Gruvbox Dark: accent against surface: #458588 to #508d8f (2.74 to 3.06, min 3); fg-muted against surface: #a89984 to #aea18d (4.17 to 4.57, min 4.5); on-accent against accent: #ebdbb2 to #1c1b16 (2.76 to 4.56, min 4.5); link against surface: #83a598 to #89aa9d (4.31 to 4.58, min 4.5); error against bg: #fb4934 to #fb5642 (4.29 to 4.57, min 4.5); border against bg: #3c3836 to #747270 (1.27 to 3.08, min 3); border against surface: #747270 to #848381 (2.42 to 3.06, min 3); error against surface: #fb5642 to #fc7c6d (3.60 to 4.55, min 4.5)
- Gruvbox Light: fg-muted against bg: #7c6f64 to #776b60 (4.29 to 4.56, min 4.5); fg-muted against surface: #776b60 to #695e55 (3.77 to 4.59, min 4.5); on-accent against accent: #fbf1c7 to #0f0e0c (3.73 to 4.56, min 4.5); border against bg: #d5c4a1 to #948870 (1.51 to 3.08, min 3); border against surface: #948870 to #857b65 (2.55 to 3.05, min 3); error against surface: #cc241d to #bb211b (3.99 to 4.57, min 4.5)
- Catppuccin Mocha: border against bg: #313244 to #696a77 (1.30 to 3.07, min 3)
- Catppuccin Latte: fg-muted against bg: #6c6f85 to #6a6c82 (4.37 to 4.55, min 4.5); fg-muted against surface: #6a6c82 to #65677c (4.23 to 4.56, min 4.5); link against bg: #1e66f5 to #1d63ee (4.34 to 4.56, min 4.5); link against surface: #1d63ee to #1c5ee3 (4.24 to 4.59, min 4.5); fg-muted against hover: #65677c to #565769 (3.59 to 4.59, min 4.5); on-selected against selected: #4c4f69 to #4a4c66 (4.39 to 4.59, min 4.5); border against bg: #ccd0da to #878a91 (1.37 to 3.06, min 3); border against surface: #878a91 to #82848b (2.84 to 3.07, min 3); error against surface: #d20f39 to #cf0f38 (4.46 to 4.57, min 4.5)
- One Dark Pro: on-accent against accent: #ffffff to #0b0b0b (4.31 to 4.57, min 4.5); error against bg: #e06c75 to #e17179 (4.38 to 4.56, min 4.5); border against bg: #181a1f to #747679 (1.24 to 3.07, min 3)
- Ayu Light: accent against surface: #ffaa33 to #c28227 (1.80 to 3.06, min 3); fg-muted against bg: #8a9199 to #6f747b (3.11 to 4.59, min 4.5); fg-muted against surface: #6f747b to #6e7279 (4.47 to 4.58, min 4.5); footer-fg against footer-bg: #8a9199 to #6f747b (3.11 to 4.59, min 4.5); on-accent against accent: #fcfcfc to #282828 (3.14 to 4.57, min 4.5); link against bg: #399ee6 to #2c79b1 (2.84 to 4.57, min 4.5); link against surface: #2c79b1 to #2b77af (4.45 to 4.57, min 4.5); error against bg: #e65050 to #ca4646 (3.64 to 4.57, min 4.5); fg-muted against hover: #6e7279 to #64676e (3.89 to 4.56, min 4.5); on-selected against selected+hover: #5c6166 to #5b5f64 (4.45 to 4.57, min 4.5); border against bg: #e6e8eb to #909193 (1.20 to 3.07, min 3); focus against bg: #ffaa33 to #c58427 (1.85 to 3.05, min 3); border against surface: #909193 to #8f8f91 (2.99 to 3.06, min 3); focus against surface: #c58427 to #c28227 (2.97 to 3.06, min 3); error against surface: #ca4646 to #c74545 (4.45 to 4.56, min 4.5)
- Material Ocean: accent against surface: #3f51b5 to #4456b7 (2.86 to 3.06, min 3); footer-fg against footer-bg: #4b526d to #777c91 (2.44 to 4.55, min 4.5); fg-muted against hover: #717cb4 to #7d88bb (3.93 to 4.58, min 4.5); border against bg: #0f111a to #606167 (1.00 to 3.05, min 3)
- Tomorrow Night Blue: accent against surface: #003f8e to #386aa7 (1.69 to 3.05, min 3); border against bg: #00346e to #4d729a (1.25 to 3.06, min 3)
- Kimbie Dark: accent against surface: #6e583b to #756044 (2.73 to 3.08, min 3); header-fg against hover: #d3af86 to #d6b48d (4.34 to 4.56, min 4.5); error against bg: #dc3958 to #e0516d (3.90 to 4.55, min 4.5); fg against hover: #d3af86 to #d6b48d (4.34 to 4.56, min 4.5); fg-muted against hover: #d3af86 to #d6b48d (4.34 to 4.56, min 4.5); border against bg: #5e452b to #78644e (1.93 to 3.05, min 3)

### 3.4 Audit result per theme

Data: `audit-final.json` in `Tooling/uv-work`, written 2026-11-08 18:32 (local time), from `test/e2e/audit-all.mjs` over the 143 sample files. This is an earlier run on the branch before the latest fixes; it is NOT a green run. The column counts pages (theme, file and interactive state) where axe-core (the accessibility rule engine) reported at least one finding.

The same non-colour findings appear identically in every audited theme (so they are not theme problems): `page-has-heading-one` 7 pages and `label-content-name-mismatch` 7 pages (best-practice rules), `scrollable-region-focusable` 2, `target-size` 1, `label` 1, `select-name` 1, and `state-unreachable` 1 (the form.pdf annotation state could not be opened within 30 s in that run). Per theme that is 20 pages (the sum of those counts); any number above 20 in the table is colour contrast pages on top of it.

| Theme | Pages with any finding | Colour contrast pages |
|---|---|---|
| Dark+ | 20 | 0 |
| Light+ | 29 | 9 |
| Monokai | 28 | 8 |
| Solarized Light | 36 | 16 |
| Solarized Dark | 29 | 9 |
| Dracula | 20 | 0 |
| Nord | 21 | 1 |
| GitHub Light | 20 | 0 |
| Tokyo Night | 20 | 0 |
| High Contrast | 20 | 0 |
| High Contrast Light | 20 | 0 |
| Pathological (unreadable) | not audited (excluded in audit-all.mjs) | - |
| No theme (defaults) | 20 | 0 |
| Dark Modern | 20 | 0 |
| Light Modern | 28 | 8 |
| Quiet Light | 28 | 8 |
| Abyss | 20 | 0 |
| Red | 20 | 0 |
| Gruvbox Dark | 20 | 0 |
| Gruvbox Light | 20 | 0 |
| Catppuccin Mocha | 20 | 0 |
| Catppuccin Latte | 28 | 8 |
| One Dark Pro | 20 | 0 |
| Ayu Light | 28 | 8 |
| Material Ocean | 28 | 8 |
| Tomorrow Night Blue | 20 | 0 |
| Kimbie Dark | 28 | 8 |

The colour contrast findings in that run were all in data and font viewers (Avro, Arrow, Feather and Parquet tables, the font details and character map), almost all in light themes and Solarized Dark: for example a muted "null" marker `#6e6e6e` on the active-row colour `#e8e8e8` measured 4.16. The pair `--uv-fg-muted` on `--uv-hover` was added to the guard afterwards for that reason (the comment in `PAIRS` names it). That run did not include any later re-measurement.

Final run status: a newer run, `final-audit2` (started 2026-11-09 00:45, output `final-audit2.json`), was still in progress when this was written. Its log showed 1650 pages audited at 01:04 with no summary yet, so it is not used here. An earlier attempt, `final-audit.log`, stopped when the browser could not open a tab ("Target.createTarget: Failed to open a new tab") and produced no result. The numbers above must be replaced by the `final-audit2` result when it finishes.

Other tests that cover themes (not run for this document): `test/e2e/themes.e2e.mjs` loads five files (sales.xlsx, colours.xlsx, guide.md, report.pdf, project.zip) in the 13 base themes, fails if any of the 27 pairs is under its minimum or if axe reports a colour contrast violation, and also checks live theme switching, spreadsheet cell colours, PDF page appearance, and toolbar button hover contrast in all 27 themes except Pathological.

## 4. A theme that is not in the list

The 27 themes are test cases, not a whitelist. Any theme in any VS Code based editor goes through the same path:

1. Every `--uv-*` token takes the editor variable if it exists, otherwise the documented fallback (section 5). A theme that sets only an editor background and foreground still works because surface, border, hover, selected, code block and muted colours are then derived by mixing those two.
2. On start and on every theme change, the guard reads each token's final colour (it asks the browser for the computed colour, so named colours, `rgb()`, `rgba()` and `color(srgb ...)` all work).
3. It takes the page background as the base. A background that is semi-transparent is composited over white; a foreground that is semi-transparent is composited over whatever it sits on. A background may be a stack ("+" in a pair, for example selected row over hovered row) and is composited layer by layer.
4. The code block colour is frozen at its current value first, so correcting the text colour does not move the surface the text is measured against.
5. It walks the 27 pairs in a fixed order. The order matters: a colour that serves as a background (for example the accent button) is fixed before the text that sits on it.
6. For each pair it computes the contrast ratio. If the ratio already reaches the minimum, nothing happens and the theme's own colour is kept exactly.
7. If it fails, it picks black or white, whichever has the higher contrast against the background. It then mixes the original colour toward that target and finds the smallest mix amount that reaches the minimum plus 0.05 (a small safety margin), using 20 rounds of halving. Each trial is rounded to whole 0 to 255 channels, so the colour that is really painted is what is tested. The result keeps the theme's hue as far as it can and becomes opaque.
8. The corrected colour is written on the body as an inline style, so it wins over the stylesheet. Later pairs see the corrected value.
9. Before each run the guard removes its earlier corrections, so a switch from a bad theme to a good one is not polluted by old fixes.
10. A token that cannot be read (no value at all) is skipped for that pair, not guessed.
11. If the editor supplies no theme variables, the built-in palette applies: background `#0b2026`, text `#fbfbfa`, accent `#29abe2`, link `#5fd0f5`, focus `#ef9a3d`, error `#f48771`. It is dark, passes the pairs, and needed only the border fix in the "No theme" run above.

What the guard cannot do: it fixes foreground against background for the listed pairs only. It cannot make a theme whose background and surface are identical look layered, and it does not rescue pairs that are not listed (add a pair when you add a new colour combination; the engineering standard requires that).

Other places use the same functions: `cellTextColor` (spreadsheets), `adaptCodeColors` and `diagramTheme` in `src/webview/mdRich.js` (code highlighting and Mermaid).

## 5. Every `--uv-*` token

From `src/webview/viewer.css`. "Source" is the editor variable tried first; the text after it is the fallback.

| Token | Meaning | Source variable, then fallback |
|---|---|---|
| `--uv-bg` | Page background | `editor-background`, `#0b2026` |
| `--uv-fg` | Body text | `editor-foreground`, `#fbfbfa` |
| `--uv-fg-muted` | Secondary text (labels, null markers) | `descriptionForeground`, mix of fg 72% and bg (plain `#9d9d9d` on old browsers) |
| `--uv-surface` | Panels, toolbars, cards | `editorWidget-background`, mix of bg 90% and fg (`#252526` on old browsers) |
| `--uv-border` | Lines around panels and controls | `contrastBorder`, then `editorWidget-border`, then `panel-border`, then mix of bg 70% and fg |
| `--uv-gridline` | Spreadsheet and table grid lines (not guarded; decorative) | mix of bg 84% and fg (`rgba(128,128,128,0.3)` on old browsers) |
| `--uv-header-bg` | Document header band | `editorGroupHeader-tabsBackground`, then `titleBar-activeBackground`, then surface |
| `--uv-header-fg` | Header text and toolbar buttons | `tab-activeForeground`, then `titleBar-activeForeground`, then fg |
| `--uv-footer-bg` | Footer or status band | `statusBar-background`, then surface |
| `--uv-footer-fg` | Footer text | `statusBar-foreground`, then fg |
| `--uv-accent` | Primary buttons, active controls | `button-background`, `#29abe2` |
| `--uv-on-accent` | Text on the accent | `button-foreground`, `#0b2026` |
| `--uv-link` | Links, and keywords in code | `textLink-foreground`, `#5fd0f5` |
| `--uv-focus` | Keyboard focus ring | `focusBorder`, `#ef9a3d`; `contrastActiveBorder` (fallback `#f38518`) in high contrast classes |
| `--uv-hover` | Hovered row or button | `list-hoverBackground`, mix of bg 88% and fg (`rgba(128,128,128,0.15)`) |
| `--uv-selected` | Selected row, active tab | `list-activeSelectionBackground`, mix of bg 78% and accent (`rgba(41,171,226,0.3)`) |
| `--uv-on-selected` | Text on a selected row | `list-activeSelectionForeground`, then fg |
| `--uv-selection` | Text selection colour | `editor-selectionBackground`, accent at 35% (not guarded) |
| `--uv-input-bg` / `--uv-input-fg` | Text boxes and menus | `input-background` then bg; `input-foreground` then fg |
| `--uv-input-border` | Text box border | `input-border`, then border (not guarded) |
| `--uv-code-bg` | Code blocks, banners, previews | `textCodeBlock-background`, mix of bg 90% and fg (`rgba(128,128,128,0.15)`) |
| `--uv-quote-border` | Block quote bar | `textBlockQuote-border`, then border (not guarded) |
| `--uv-error` | Error text and severity marks | `errorForeground`, `#f48771` |
| `--uv-hit` / `--uv-hit-current` | Search matches, and the current one | `editor-findMatchHighlightBackground` (`rgba(239,154,61,0.45)`); `editor-findMatchBackground` (`rgba(237,90,42,0.7)`); not guarded because text keeps its own colour on top |
| `--uv-match-row` | Row that holds a match | mix of bg 85% and `#ef9a3d` (not guarded) |
| `--uv-shadow` | Drop shadows | fixed `rgba(0,0,0,0.35)` |
| `--uv-scheme`, `data-uv-scheme` | "light" or "dark", set by the guard | page background luminance above 0.4 is light |
| `--uv-hl-base`, `-keyword`, `-string`, `-number`, `-comment`, `-title` | Code highlighting colours | built from fg, link, error and muted in `src/webview/mdrich.css` (section 7) |
| `--uv-bn-family` | Bengali font family | `bengaliFont` setting |

Older names (`--ide-*`, `--doc-*`) in `viewer.css` are aliases of these tokens.

## 6. The contrast pairs and minimums

27 pairs in `PAIRS` in `src/webview/theme.js`, in the order they are checked. 4.5 comes from WCAG 1.4.3 (Contrast Minimum, normal-size text). 3 comes from WCAG 1.4.11 (Non-text Contrast: icons, borders, focus rings, controls).

| # | Foreground on background | Minimum |
|---|---|---|
| 1 | accent on surface | 3 |
| 2 | fg on bg | 4.5 |
| 3 | fg-muted on bg | 4.5 |
| 4 | fg on surface | 4.5 |
| 5 | fg-muted on surface | 4.5 |
| 6 | header-fg on header-bg | 4.5 |
| 7 | header-fg on hover (toolbar buttons change background on hover) | 4.5 |
| 8 | footer-fg on footer-bg | 4.5 |
| 9 | on-accent on accent | 4.5 |
| 10 | link on bg | 4.5 |
| 11 | link on surface | 4.5 |
| 12 | input-fg on input-bg | 4.5 |
| 13 | error on bg | 4.5 |
| 14 | fg on hover | 4.5 |
| 15 | fg-muted on hover | 4.5 |
| 16 | on-selected on selected | 4.5 |
| 17 | on-selected on selected over hover (active cell on a hovered row) | 4.5 |
| 18 | fg-muted on header-bg (tab and toolbar labels) | 4.5 |
| 19 | border on bg | 3 |
| 20 | focus on bg | 3 |
| 21 | border on surface (Ask AI toolbar) | 3 |
| 22 | focus on surface | 3 |
| 23 | error on surface (error stripe) | 3 |
| 24 | fg on code-bg (hidden-content finding cards) | 4.5 |
| 25 | error on surface (severity text on panel and cards) | 4.5 |
| 26 | error on header-bg (header badge) | 3 |
| 27 | focus on header-bg | 3 |

Pairs 23 and 25 cover the same colours; the stricter 4.5 decides in the end.

Outside this list, other code applies the same 4.5 or 3 limits: code highlighting tokens against the code background (4.5), Mermaid text colours (4.5) and borders and lines (3), and spreadsheet cell text (4.5).

## 7. Other content colours

- **Markdown and code highlighting.** Highlight colours are tokens (`--uv-hl-*`) derived from link, error, fg and muted, with `color-mix` blends for strings, numbers and titles on newer browsers. `adaptCodeColors` in `mdRich.js` re-measures each one against the code background and corrects any under 4.5:1; it runs again after a theme change. The notebook viewer reuses the same highlighting.
- **Mermaid.** `diagramTheme` builds the Mermaid theme variables from the tokens: node fill is surface, node text is fg corrected to 4.5 on the surface, borders corrected to 3 on the page, lines use muted corrected to 3, accent nodes use the on-accent text corrected to 4.5. The diagram repaints on a theme change. For export, Mermaid uses its own `default` theme so exported files are the same in every theme.
- **Graphviz.** The diagram is drawn by the vendored Graphviz engine with its default black and white. CSS in `mdrich.css` rewrites the default black text, lines and filled shapes to `--uv-fg` and makes white shape fills transparent. Colours the author sets explicitly in the DOT source are kept as written, so an author who picks a dark colour will see it on a dark theme as authored. That case is not corrected.
- **draw.io.** The viewer's own frame (tabs, search, notes) uses tokens; search hit boxes use `--uv-hit` and `--uv-hit-current`. The diagram's own fills and strokes come from the file and are drawn as the author set them.
- **Spreadsheets.** `cellTextColor` decides each cell's text colour. A cell with a fill and no text colour gets black or white to suit the fill (whichever reads better). A text colour set by the author is kept unless it fails 4.5:1 on the background it will sit on (the cell's fill, or the theme page colour if there is no fill); then it moves toward black or white by the smallest amount that passes. So "black text, no fill" is lifted to light text on a dark theme and stays black on a light one. Fills are shown as the author set them.
- **PDF annotations.** The highlight swatches are fixed pastel colours (yellow `#FFFF98`, green `#53FFBC`, blue `#80EBFF`, pink `#FFCBE6`, red `#FF6F7B`) because a highlight is saved into the PDF and must look the same everywhere. The swatch ring uses `--uv-border`, `--uv-fg`, `--uv-bg` and `--uv-focus`.
- **Images.** The transparency checkerboard in the image viewer is drawn from `--uv-bg` and `--uv-gridline`, so it follows the theme. The ZIP preview image and the review canvas use `#808080` and surface/hover tokens respectively (the ZIP preview checkerboard is a fixed grey).
- **Ask AI, hidden content and review panels.** They use only tokens (76 `var(--uv-...)` references across `aiToolbar.css`, `hiddenView.css` and `reviewView.css`, and no hard-coded hex colours). Pairs 21 to 27 above were added specifically for them.
- **Bengali font (`ultimateViewer.bengaliFont`).** This setting does not change colours. `notoSerif` (default) uses the bundled Noto Serif Bengali; `editor` uses the editor's own fonts. It is exposed as `--uv-bn-family`.

## 8. Page appearance modes (`ultimateViewer.pageAppearance`)

PDF and Word pages are white paper. In a dark theme a white page is bright. The setting chooses:

- `original` (default): the document's own colours. White pages stay white.
- `match-theme`: when the theme is dark (`data-uv-scheme="dark"`) the viewer recolours the page. For PDF, the page canvas and the thumbnails get `filter: invert(0.9) hue-rotate(180deg)` and the page background becomes `--uv-bg`; images inside PDF pages are recoloured too (they are part of the canvas). For Word, the page section gets the same filter, but its images get `invert(1) hue-rotate(180deg)` so that pictures are brought back toward their normal colours after the section is inverted. The hue rotation keeps colours roughly the same hue while flipping light to dark.
- In a light theme `match-theme` changes nothing, because the rule needs the dark scheme.
- The toolbar button (`global-tb-appearance`) toggles it for the open file; the setting only decides the starting state. The button is offered only for viewers that declare `appearance: true` (PDF, Word and the built-in viewers that registered it).
- Inverting is a visual aid, not a colour-accurate rendering. Charts and photographs in a Word page are inverted back only for images, not for vector drawings.

## 9. Deliberately fixed, not themed

| Item | Why |
|---|---|
| Print and PDF export paper (`PALETTE` in `src/webview/printCore.js`: paper `#ffffff`, text `#1f2328`, muted `#59636e`, link `#0969da`, border `#d1d9e0`, code `#f6f8fa`, header `#eef1f4`, error `#cf222e`) | Paper is white. A dark theme must never produce a dark print. The print scope overrides the tokens with these values so shared viewers print correctly. |
| Exported HTML and Markdown export palettes (`mdExport.js`: a light and a night palette, white `#ffffff` or `#0d1117`) | An exported file must look the same on any reader's machine. It cannot depend on the exporter's editor. The preview recolours Graphviz defaults; the exported page keeps them black and white. |
| Mermaid in exports | Uses Mermaid's own `default` theme for the same reason. |
| PDF highlight swatch colours | Saved into the PDF; must match everywhere. |
| Spreadsheet cell fills and author text colours | The author's data. Only unreadable text is corrected. |
| Hex view and code fonts | Use the editor's font (`--vscode-editor-font-family`, then a monospace fallback) so columns align and match the editor; fonts are not colours. |
| Selection, hit and shadow tokens | Decorative or highlight overlays over text that keeps its own colour; not part of the guard. |
| Forced colours (see section 10) | Handled by the operating system. |

## 10. High contrast, forced colours and reduced motion

- **Editor high contrast themes** (High Contrast, High Contrast Light) are ordinary themes to the viewer. The only special case is the focus ring colour (`contrastActiveBorder`). Both tested themes pass all 27 pairs; High Contrast Light needed no correction and High Contrast needed only the accent colour nudged from 2.89 to 3.05 against the surface.
- **Forced colours** (the operating system's high contrast mode, CSS `@media (forced-colors: active)`) is handled in `viewer.css` (primary buttons, the current PDF thumbnail, search hits and citation highlights), `pdfAnnotate.css` (pressed toolbar buttons and swatches) and `sqliteView.css` (active list item, cell and tab). They use the system colours `Highlight`, `HighlightText`, `Mark`, `MarkText` and `CanvasText`. The audit harness does not emulate forced colours, so these rules are checked by reading, not by a test.
- **`prefers-contrast`** is not used anywhere in the viewer (searched in `src`; only third-party libraries mention it). The viewer therefore does not change colours for that operating system preference by itself.
- **Reduced motion** (`prefers-reduced-motion: reduce`): animations and transitions are cut to almost zero and smooth scrolling is turned off in `viewer.css`, and the citation flash outline animation is disabled.

## 11. How to test a new theme

1. Add the theme to `test/e2e/themes-extra.mjs` (a name, a class `vscode-dark`, `vscode-light`, `vscode-high-contrast` or `vscode-high-contrast-light`, and the `--vscode-*` variables without the `--vscode-` prefix). Copy the shape of an existing entry. Use the real published colours; leave out variables the real theme omits so the fallbacks are exercised.
2. Quick check of the pairs and basic pages: `node --test --test-concurrency=1 test/e2e/themes.e2e.mjs`. Edit `FILES` or the `THEMES` import if you want the new theme in the loop. It also runs the toolbar hover check over all themes.
3. Full page audit for just the new theme (add `--json out.json` to keep the findings):

   `UV_SAMPLES=$HOME/Desktop/UltimateViewer-Review/samples UV_THEMES="My Theme" UV_WORKERS=2 node test/e2e/audit-all.mjs`

   `UV_THEMES` takes names separated by `|`, `UV_FILES` filters sample files the same way, `UV_WORKERS` is the number of parallel browser pages (the default of 4 is heavy on a shared machine). The script exits with code 1 if axe finds any WCAG 2.2 A or AA or best-practice violation, or if a file opens in the wrong viewer. Pathological themes are skipped by name.
4. The audit covers 143 sample files in `UltimateViewer-Review/samples`, plus extra interactive states for 26 files (for example PDF thumbnails and search, spreadsheet filter and sort, Markdown edit mode, the Ask AI toolbar, the review panels, hidden content panels, SQLite detail and SQL result, font glyph grid, draw.io search, Parquet schema panel, hex view). One page is opened per theme, file and state.
5. Look at the page by eye too: the audit measures contrast, not whether a screen looks balanced.

## 12. Limits and honest gaps

- The 27 palettes are copies of published theme colours kept in test files. The test file says values "approximate the published themes". They cover the editor variables the viewer reads; a real theme sets hundreds more that the viewer ignores.
- Third-party extension themes outside the list are not tested. They take the same path (section 4), so they are protected by the guard, but no one has looked at them.
- Users can override colours with `workbench.colorCustomizations`. The editor applies these to the same variables, so the viewer follows them and the guard protects the listed pairs. No test covers custom overrides.
- Contrast is measured for the 27 pairs and for the page text that axe-core checks in the audit. Text over images, gradients and the content of a document's own colours (a PDF, a slide deck, a Word page with a dark fill) cannot be measured by axe and are the author's colours.
- Only contrast and layout were checked. Not checked: colour blindness, whether a colour alone carries meaning, or how the viewer looks next to every editor skin.
- The audit run in section 3.4 is an earlier one with open findings (colour contrast on data and font viewers). The re-run was not finished when this was written. Do not read the table as a pass.
- The throwaway computation of section 3.2 models the browser, as explained there. `themes.e2e.mjs` and `audit-all.mjs` are the real browser checks; they were not run for this document because they are heavy and shared.
- The Pathological theme is a stress test of the guard, not a supported look. Its text is made readable, but surfaces and borders remain close to each other and the page will look flat.
- Forced colours rules and `prefers-reduced-motion` rules are not covered by an automated test.
