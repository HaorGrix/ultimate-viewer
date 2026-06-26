# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2026-06-27

### Fixed
- **PDF files now open.** The custom editor was never registered for `*.pdf`, so the (already-implemented) PDF.js viewer was unreachable. Added the `.pdf` selector.
- **Save no longer blanks CSV/TSV files.** The global Save button serialized every spreadsheet type with `xlsx.writeBuffer()`, writing XLSX binary into `.csv`/`.tsv` files and corrupting them. All save paths now route through a single per-type serializer (CSV/TSV as text, XLSX as binary).

### Added
- Standalone image viewer: `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.bmp`, `.svg`.
- `.markdown` extension now recognized alongside `.md`.
- Editable custom editor: native VS Code dirty indicator, `Ctrl+S`, Save As, and Revert now work for spreadsheet/Word/Markdown views.

### Changed
- Editor `priority` is now `default`, so supported files open in the viewer on double-click.
- Media and images are **streamed via a webview resource URL** instead of being base64-loaded into memory, fixing slowdowns/crashes on large files.
- `retainContextWhenHidden` enabled — switching tabs no longer re-decodes the document.

### Security
- Hardened Content-Security-Policy: nonce-gated inline scripts (removed script `'unsafe-inline'`), explicit `worker-src`/`media-src`/`font-src`.

## [0.1.0] - 2026-06-18

### Added
- Initial release.
- Support for viewing `.xlsx`, `.csv`, `.tsv`, `.docx`, `.pdf`, `.zip`, `.md`, and various media formats.
- Basic editing support for spreadsheets.
- Enterprise-grade codebase improvements including strict linting, CSP security, and modularized dependencies.
