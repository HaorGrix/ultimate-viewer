# Contributing

Thank you for helping. This page tells you how to set up, which checks to run, the rules a change must follow, and how to sign off your commits. Terms are explained in `documentation/Glossary.md`.

By taking part you agree to the [Code of Conduct](CODE_OF_CONDUCT.md). Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md), never in a public issue.

## Setup

Requirements: Node 22 and pnpm 9 (`corepack enable`). Use pnpm only. Do not run `npm` or `npx`, and never commit a `package-lock.json`. Use `pnpm dlx` where you would use `npx`.

```sh
pnpm install --frozen-lockfile
pnpm run watch     # rebuild on change; press F5 in VS Code to start the extension
```

## Checks and when to run them

| Command | What it proves | When |
|---|---|---|
| `pnpm run check` | typecheck, lint, unit tests, library integrity, notices, build | before every commit |
| `pnpm run e2e` | the real viewer in Chrome (needs Google Chrome) | when you change anything under `src/webview/` |
| `pnpm run test:integration` | a real VS Code window (downloads VS Code once) | when you change host code in `src/` |
| `pnpm run test:integration:old` | the oldest supported editor (1.75) | before a release |
| `pnpm run test:web` | the web build in a browser-based VS Code | when you change host code that the web build shares |
| `pnpm run audit:a11y` | contrast and axe audit across 26 themes | when you change UI colours or markup (long; run once, not in a loop) |
| `pnpm audit --audit-level high` and `pnpm run libs:audit` | known vulnerabilities in dependencies and vendored libraries | before a release |
| `node scripts/verify-brand.mjs` | name, licence, contacts and registry metadata are ready | before a release |
| `pnpm run package` | produces one `.vsix` (releases use `node scripts/build-release.mjs`) | when you need a package to try |

A failing end-to-end test under load: run the file alone before calling it a bug.

## Worktree workflow

Work in your own git worktree so parallel work never collides.

```sh
git worktree add ../uv-work-<topic> -b <your-handle>/<topic>
cd ../uv-work-<topic>
ln -s <main-checkout>/node_modules node_modules    # optional, saves an install
```

Commit locally in small steps as `type(scope): description` (`feat`, `fix`, `refactor`, `docs`, `test`, `chore`). Open a pull request against `main`. Do not push to `main`, and do not rewrite other people's commits.

## Sign-off (Developer Certificate of Origin)

Every commit must carry a sign-off line, added with `git commit -s`:

```
Signed-off-by: Your Name <you@example.com>
```

By signing off you certify the Developer Certificate of Origin 1.1 (https://developercertificate.org/): that you wrote the change or have the right to submit it under this project's licence.

## Standards

- Strict TypeScript, no `any` (document an unavoidable one). No placeholder comments, TODO stubs, dead code or unused imports. Every function that can fail handles the error.
- Security promises are absolute: no network calls and no telemetry from our code, every file is hostile input (size, time and entry limits), the webview policy stays strict per file type, messages from the webview are validated in `src/messages.ts`, secrets never appear in code or logs. Text from a document goes into the page with `textContent` or the sanitising Markdown renderer, never `innerHTML`.
- UI is keyboard operable, has accessible names and visible focus, uses colours only from theme tokens (add pairs to `src/webview/theme.js` PAIRS for new colour combinations), has touch targets of at least 24 px, and works from 320 px width up.
- Every user-visible string has an English and a Bengali entry (`src/webview/i18n.js`, `package.nls.bn.json`, `l10n/bundle.l10n.bn.json`). A unit test enforces it. No emoji.
- One responsibility per file. Keep logic pure and unit-tested where possible. Full list: `documentation/Engineering-Standard.md`.
- Anything that changes behaviour a user can see gets an entry under Unreleased in `CHANGELOG.md`, and updates to `README.md`, `documentation/Overview.md`, `documentation/Architecture.md` and `documentation/Glossary.md` as needed.
- Do not edit `CHANGELOG.md` history lines, `THIRD-PARTY-NOTICES.md` by hand (run `node scripts/make-notices.mjs`), or the brand files by hand (edit `brand.config.json` and run `node scripts/apply-brand.mjs`).
- To change a vendored library, replace the file, record it in `src/webview/libs/MANIFEST.json`, run `pnpm run libs:update`, and review the diff.

## How to add a viewer

The full steps are in `documentation/Architecture.md`, section "Adding a format". In short: a module under `src/webview/` that registers with `UVRegistry`, its pane in `body.html`, strings with Bengali in `i18n.js`, the script in `src/webview/scripts.json` only (the single script list), the extension in `package.json` selectors, `src/formats.ts` and `src/takeoverRules.ts`, a detect hook if sniffing does not recognise it, then tests: a unit test for the logic, a browser end-to-end test added to the `e2e` script in `package.json`, and a hostile sample.

## How to add an AI agent target

Ask AI hands selected text to an agent. Targets are data, not code: add an entry to `src/ai/targets.json` (id, label, extensionId, ordered transports of kind `command`, `uri`, `staging` or `clipboard`, tested versions) and prove the transport in the real agent first, as recorded in `documentation/AI-Agent-Targets.md`. Prefer fill-only transports: nothing may be sent without the person's click. Add the target to `test/aiTargets.test.ts`, run `pnpm run probe:agents` to record the agent's commands, and add Bengali strings if you add any text.
