# Ultimate Viewer

Open PDF, spreadsheet, Word, Markdown, ZIP, audio, video and image files in an editor tab in VS Code, Antigravity, Cursor and VSCodium. Everything runs offline; the extension makes no network requests and collects no telemetry.

![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.85.0-blue) ![License](https://img.shields.io/badge/license-MIT-green)

## Formats

| Format | Open | Edit and save |
|---|---|---|
| `.xlsx`, `.csv`, `.tsv` | yes | yes (cells, formatting, rows, columns, merge) |
| `.xls` | yes | no, read-only |
| `.docx` | yes | basic text editing |
| `.md`, `.markdown` | yes, with working `#heading` links | yes |
| `.pdf`, `.zip` | yes | no |
| `.mp3`, `.wav`, `.mp4`, `.mov`, `.webm` | yes, streamed | no |
| `.png`, `.jpg`, `.gif`, `.webp`, `.bmp`, `.svg` | yes, streamed | no |

Saving a Word or Excel file rebuilds it from what the viewer shows. Features it cannot display (tracked changes, headers and footers, charts, pivot tables, macros) can be lost, so the extension asks before overwriting. Keep a copy of important originals, or use Save As.

## Settings

| Setting | Default | |
|---|---|---|
| `ultimateViewer.maxFileSizeMB` | 100 | Largest document to load. Media and images are streamed. |
| `ultimateViewer.allowEditing` | true | Turn off for a read-only viewer. |
| `ultimateViewer.confirmLossySave` | true | Ask before overwriting Word and Excel files. |

## Commands

- **Ultimate Viewer: Open With Ultimate Viewer** (also in the Explorer menu)
- **Ultimate Viewer: Open as Text**
- **Ultimate Viewer: Show Log**

## Security

Documents are treated as hostile. See [SECURITY.md](SECURITY.md) for what is sanitised, what the webview can reach and how to report a problem.

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md) and [documentation/Architecture.md](documentation/Architecture.md).

## Credits

Designed and maintained by [Musfiqur Tuhin](https://musfiqurtuhin.me/), in partnership with [Haorgrix](https://haorgrix.com/). MIT licence, see [LICENSE](LICENSE). Third-party libraries and their licences are listed in `src/webview/libs/MANIFEST.json`.
