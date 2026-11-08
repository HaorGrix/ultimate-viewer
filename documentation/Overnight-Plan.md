# Overnight build plan (2026-11-08 to 2026-11-09)

Written for the owner and for any session that continues this work. Standing instruction from the owner: work autonomously for 7 to 8 hours, no questions, nothing pushed, nothing merged to main, nothing published; the owner renames and goes live in the morning. Everything is enterprise grade or it is not shipped. The driver session merges, verifies and installs. Agents work in git worktrees under `Tooling/uv-work/<name>` (branch `agent9/<name>`) following `Tooling/uv-work/AGENT-RULES.md`.

## Release gates for the morning
1. `pnpm run check` green; full browser e2e green; real-editor integration green on VS Code 1.145.2 and 1.75.0; `test:web` sample run green.
2. Full 26-theme accessibility audit green after the last merge.
3. Package clean (no review-pack, no secrets), size recorded, SBOM generated, third-party notices current.
4. Brand and licence are one-command changeable (`scripts/apply-brand.mjs`), with a dry run; the two registry builds (Open VSX `musfiqurtuhin`, Marketplace `haorgrix`) come from one script.
5. Final build installed in the owner's Antigravity; morning report lists what passed, what was not run, and what needs the owner.

## Work packages
| Id | Package | Wave | Depends on | Status |
|---|---|---|---|---|
| W1-ask-ai | Floating "Ask AI" on any selection, agent adapter layer, targets registry, custom targets | 1 | none | pending |
| W1-probe | Probe remaining AI agent extensions (Cline, Roo Code, Continue, Codex, Amazon Q, Copilot) and built-in agents; probe script | 1 | none | pending |
| W1-cite | Click-to-open citations and deep links (`#page=`, `#Sheet!Cell`), goTo in every viewer | 1 | none | pending |
| W1-hidden | Hidden-content inspector (prompt-injection defence) | 1 | none | pending |
| W1-extract | Headless extractors in Node (PDF, Word, Excel, PowerPoint, CSV, archives, SQLite, Markdown) | 1 | none | pending |
| W2-lmtools | Language model tools and MCP server over the extractors | 2 | extract | pending |
| W2-search | Search inside documents (index) | 2 | extract, cite | pending |
| W2-review | Before-and-after review of agent changes | 2 | live refresh (merged) | pending |
| W2-bengali | Noto Serif Bengali default font with setting | 2 | none | pending |
| W2-release | Brand tooling, two-registry build, CI workflows (not enabled), SBOM, SECURITY, CONTRIBUTING, issue templates | 2 | none | pending |
| W3-gap-a | Archive extraction, CSV dialect and encoding, JSONL table and data profile | 3 | none | pending |
| W3-gap-b | PDF view settings and presentation mode, underline and strikethrough, page tools | 3 | none | pending |
| W3-gap-c | Word viewer parity, extra Office registrations, hex Copy As and inspector, SQLite quality of life, per-type opt-out | 3 | none | pending |
| W3-gap-d | Spreadsheet conversion and sheet-level editing | 3 | none | pending |
| W3-render | Rendered-page capture for agents | 3 | extract or print pipeline | pending |
| W3-edits | Safe agent edit commands (off by default, backup, review) | 3 | extract, review | pending |
| W3-market | README, listing text, screenshots from the real editor, release notes, honest claims list | 3 | all | pending |
| W4-verify | Full verification, audit, packaging, install, morning report | 4 | all | pending |

Decisions on every item of `Competitor-Gap-Analysis.md` section 6 are recorded in `Roadmap-Decisions.md` (build now, build later, not building, each with the reason).

## Merge order and rules
Merge one branch at a time into `agent9/post-handoff-fixes`, run `pnpm run check` after each merge, fix conflicts by hand where the resolver script is unsafe (`messages.ts`, `package.json`), commit immediately. Never merge a branch whose `pnpm run check` fails.

## Status log
- 2026-11-08 evening: wave 1 launched.
- Merged into agent9/post-handoff-fixes: decisions, agent-probe, bengali, extract, ask-ai (unit tests 2,296 green). Audit after skew and refresh merge: 4,420 pages green. Still running: citations, hidden. Wave 2 launched: lmtools, review, release.
