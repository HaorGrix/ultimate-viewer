## What and why

<!-- One paragraph. Link the issue. -->

## Checklist

- [ ] `pnpm run check` is green, and I ran the e2e or integration tests that match my change
- [ ] I added or updated tests, and confirmed at least once that a test fails when the feature is broken
- [ ] Accessibility: keyboard operable, accessible names, visible focus, theme tokens only, touch targets 24 px or more, works from 320 px width
- [ ] Bengali: every new user-visible string has a Bengali entry (i18n.js, package.nls.bn.json, l10n bundle)
- [ ] Documentation: CHANGELOG.md (Unreleased), README.md, documentation/Overview.md, Architecture.md, Glossary.md as needed
- [ ] No network calls and no telemetry added; document text never reaches `innerHTML`; webview messages are validated in `src/messages.ts`
- [ ] Security: no secrets in code, logs or fixtures; new file handling has size, time and entry limits
- [ ] Every commit is signed off (`git commit -s`) as described in CONTRIBUTING.md
