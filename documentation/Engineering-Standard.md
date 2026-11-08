# Engineering standard

Every feature and fix in Ultimate Viewer meets all of this before it is called done. Reviewers check this list.

## Security
- No network access. The webview policy allows only the extension's own files, `data:` and `blob:`. Do not loosen it. No telemetry.
- Treat every file as hostile. Cap input size, entry counts and expanded size. A crafted file must never freeze the tab, run script or read other files. Each new format gets a hostile or oversized sample in `scripts/make-samples.mjs` and a test.
- No `eval` and no `unsafe-eval` except where a vendored library cannot work without it, and then only for that file type. WebAssembly needs `wasm-unsafe-eval` only.
- Output that comes from a file is inserted as text, or sanitised with DOMPurify. Never `innerHTML` with file content.
- Messages from the webview to the host are validated in `src/messages.ts`.

## Dependencies
- Licence must be permissive: MIT, Apache-2.0, BSD, ISC, MPL-2.0, Zlib. GPL, LGPL, AGPL, commercial or unknown licences: stop and report to the owner, do not adopt.
- Libraries are vendored in `src/webview/libs/`, pinned by SHA-256 in `MANIFEST.json`, listed in `scripts/audit-libs.mjs` (`NPM_NAMES`), checked with `pnpm run libs:audit` (must show no unreviewed advisory) and recorded in `documentation/Dependency-Review.md` with version, licence, size and why.
- Use pnpm only. Download a package with `pnpm view <pkg>@<version> dist.tarball` and `curl`, into a new folder under the scratchpad. Never run `rm -r` or `rm -rf`.
- Prefer a small, maintained library over a large one, and no library over a library when the logic is small.
- Patched versions only: adopt the newest release that has no open advisory, check it against OSV and GitHub advisories before vendoring, and re-run `pnpm audit --audit-level high` and `pnpm run libs:audit` before every merge. A pin below the newest release needs a written reason in `documentation/Dependency-Review.md`.

## Accessibility and themes
- Everything works by keyboard. Every control has an accessible name. Status changes are announced. Focus is visible. Motion respects reduced-motion.
- Colours come only from the `--uv-*` tokens, never hard-coded. `color-mix()` must have a fallback (`test/css.test.ts` enforces it).
- Zero axe violations in all 26 themes. Add the new files to `test/e2e/audit-all.mjs` (`EXPECTED_FALLBACK` and `STATES` where relevant).

## Languages
- Every visible string goes through `UVI18n` with English and Bengali entries (`src/webview/i18n.js`, `package.nls*.json`, `l10n/`). Bengali is marked as needing native review in `documentation/Overview.md`.

## Compatibility and performance
- Must work on VS Code 1.75 (Chromium 102), current VS Code and the browser build. No newer browser API without a feature check or shim. No code that needs Node APIs in the webview.
- Large files: set a size or work budget, process in chunks or workers, never block the main thread for more than about 50 ms at a time, and show progress. State the budget in the code and in the test.
- Memory: release object URLs, observers, listeners and workers when a viewer is replaced.

## Tests
- Pure logic lives in a module that vitest can load, with unit tests. UI behaviour has a browser end-to-end test in `test/e2e/`. Tests must fail on the old code and pass on the new.
- New extensions: update `package.json` selectors, `src/formats.ts`, `src/takeoverRules.ts`, `test/matrix.test.ts`, `scripts/make-samples.mjs` (add a sample and a hostile or damaged sample), `test/e2e/smoke-samples.mjs` expectations and `test/e2e/audit-all.mjs`.
- `pnpm run check` and `pnpm run e2e` must pass. Real-editor runs (`test:integration`, `test:integration:old`, `test:web`, all-samples) are run by the lead at merge time.

## Documentation and commits
- Update `documentation/Overview.md`, `README.md` formats table, `CHANGELOG.md`, `documentation/Architecture.md` and `documentation/Setup.md` where the change touches them.
- Plain writing: no emoji, no em-dashes, no marketing words.
- Conventional commits (`feat(scope): ...`). No co-author lines, no agent nicknames. Never push, merge, tag or publish.
