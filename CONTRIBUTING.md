# Contributing

Requirements: Node 22 and pnpm 9 (`corepack enable`).

```sh
pnpm install
pnpm run check      # typecheck, lint, tests, library integrity, build
pnpm run watch      # rebuild on change; press F5 in VS Code to launch the extension
pnpm run e2e        # real viewer in Chrome (needs Google Chrome)
pnpm run test:integration  # real VS Code window (downloads VS Code once)
pnpm run test:web          # the web build in a browser-based VS Code
pnpm run test:integration:old  # the oldest supported editor (1.75)
pnpm run package    # produce a .vsix
```

Rules:

- Anything that puts text from a document into the page uses `textContent` or the sanitising Markdown renderer. Never assign document text to `innerHTML`.
- A webview message needs a case in `src/messages.ts` and a test.
- To change a vendored library, replace the file, add its details to `src/webview/libs/MANIFEST.json`, then run `pnpm run libs:update` and review the diff.
- Add an entry to `CHANGELOG.md` for every change a user can see.
- Commits use `type(scope): description`.
