# Ultimate Viewer: publishing plan and open work

Written 2026-11-08 for the owner. Nothing here has been done: no account created, nothing pushed or published. Every step below needs the owner's explicit yes. Facts about registries come from vendor documentation fetched on 2026-11-08; items marked "not verified" were not confirmed.

## 1. Decisions the owner must make first
1. **Licence.** Recommendation: MIT. Reason: every competitor is free, the biggest is MIT with 1.6M installs, and licence checks would break the "offline, no telemetry" promise. Choose FSL (source-available, turns MIT after two years) only if a paid core is a firm plan, because relicensing later is hard. Avoid AGPL: it fits a free viewer poorly and companies avoid it.
2. **Copyright holder.** Recommendation: the HaorGrix company name, not a personal name. Contributors (people and agents) should accept a short contributor agreement or sign off their commits. The exact legal name is needed.
3. **Money.** Recommendation: free core. Any paid value is a separate add-on (different extension id) or HaorGrix services. Neither registry sells extensions for authors. The incumbent (cweijan.vscode-office) already sells a $28 lifetime "Pro" licence on top of a free MIT core, so a free core plus a paid add-on is a proven model in this market, with the licence check calling a server (which we would not do in the free core).
4. **Pre-release first?** Recommendation: yes, a one-week pre-release on both registries before the stable release.
5. **Name check.** "Ultimate Viewer" must be unique on the Marketplace and must not clash on Open VSX. Check the exact listings before publishing.

## 2. Where to publish
| Place | Reaches | Needs |
|---|---|---|
| Open VSX | Antigravity, Cursor, Windsurf, Kiro, VSCodium, code-server and other non-Microsoft editors | Eclipse account, signed publisher agreement, access token |
| VS Code Marketplace | VS Code, GitHub Codespaces, vscode.dev and github.dev (browser editors need a `browser` entry) | Microsoft publisher, Trusted Publishing from GitHub Actions |
| GitHub Releases | anyone installing the `.vsix` by hand, locked-down companies | public repo, checksum |
| haorgrix.com page | search and clients | screenshots, install links |
| Communities (Show HN, r/vscode, dev.to), curated lists | launch visibility | rules checked first (Show HN: must be usable without signup, no friends upvoting; the other rules not verified) |

Microsoft's terms allow the Marketplace only for the Visual Studio family, not for forks of VS Code. That is why Open VSX is required, not optional.

## 3. Identity and the two namespaces
- Open VSX keeps `musfiqurtuhin.ultimate-viewer` (2,424 downloads, existing users get updates automatically).
- The Marketplace listing is `haorgrix.ultimate-viewer`. The publisher id is permanent, so confirm "haorgrix" before creating it.
- The `publisher` field in `package.json` must equal the namespace on each registry, so one source is built into two packages with a small script.
- **Claim `haorgrix` on Open VSX as well.** In January 2026 researchers showed Cursor, Windsurf, Antigravity and Trae recommending extensions that existed only on the Marketplace, so attackers could register the missing name on Open VSX. Claiming the same name on Open VSX removes that risk. The ownership request is an issue on the Open VSX GitHub; it needs a GitHub account over one year old and, for a name that matches a Microsoft publisher, evidence such as a matching GitHub organisation or a DNS record on a domain you own.
- Renames on Open VSX are done by an administrator and ownership transfers are not documented, so decide names before the first stable release.
- Cursor shows a "verified" checkmark for publishers with a verified Open VSX namespace whose website links to the listing. The request goes through the Cursor forum.
- The Marketplace "verified publisher" badge needs a listing at least six months old and a domain at least six months old. Do not promise it at launch.

## 4. Versions
- Pre-release and stable versions must differ. VS Code's documentation suggests an odd minor number for pre-release and an even one for stable.
- Plan: 0.3.x as the pre-release channel, 0.4.0 as the first stable release. Whether Open VSX supports pre-release flags is not verified.

## 5. Release gates (all must be true)
1. Full 26-theme accessibility audit green after the last change.
2. Unit tests, browser end-to-end tests, real-editor run (VS Code 1.145 and 1.75) and the browser-build run all green.
3. Clean install of the package in a fresh profile works. A smoke test runs in Cursor, Windsurf and Kiro.
4. Package contains no secrets, test files or review images (current package: 351 files, 7.9 MB); third-party notices and licence file included.
5. Licence and copyright holder set; `SECURITY.md` with a contact; README states offline use, no telemetry, hostile-file limits and the security policy of the webview.
6. Bengali either reviewed by a native speaker or labelled "beta". The review sheet is `documentation/Bengali-Review.csv`.
7. Display name and extension id are unique on both registries.

## 6. Steps
1. Move the repo from `MusfiqurTuhin/ultimate-viewer` into the HaorGrix organisation, public, with issues enabled, issue templates, contributing guide and `SECURITY.md`.
2. CI in GitHub Actions with pnpm: checks, unit tests, end-to-end tests, package build, with the package attached to each release. Registry credentials live in the secrets store, never in the repo.
3. Open VSX: Eclipse account, publisher agreement, token, publish the `musfiqurtuhin` package, then the `haorgrix` namespace claim.
4. Marketplace: create the publisher, set up Trusted Publishing for the repository, then publish with `vsce publish --oidc` from CI. Microsoft retires the old Azure DevOps personal access tokens on 1 December 2026 and recommends against them, so do not build the release process on a token. The first workflow run for a private repo must happen within 48 hours of creating the policy.
5. GitHub Release with the `.vsix` and a checksum.
6. Announce after the stable release is live: the haorgrix.com page, Show HN, communities.
7. Every upload is scanned by the registries for malware and secrets. Keep a record of where each bundled library and WebAssembly file came from (source, build command, licence, hash); `THIRD-PARTY-NOTICES.md` and `Dependency-Review.md` already do most of this.

## 7. Marketing assets
Build from the real editor, not the test page: about 15 hero screenshots (PDF with annotation, Word, Excel, PowerPoint, Markdown, SQLite, Parquet, archives, image/PSD, password prompt), a 4 to 6 theme comparison, three 5 to 10 second clips (locked file and password, print, damaged file ending on a clear message), samples that look like real work (not "Sample deck"), no hostile or bomb files. Place: marketplace listings, README, haorgrix.com. The existing `review-pack/` is for review only.

## 8. Open work
- Noto Serif Bengali as the default Bengali font (bundle a Bengali-only subset under the SIL Open Font Licence, setting to turn it off, document the licence).
- Native Bengali review (send `documentation/Bengali-Review.csv`, 738 strings) and apply corrections.
- A human screen-reader pass; smoke tests in Cursor, Windsurf, Kiro and Antigravity.
- Check that the browser build works on vscode.dev and github.dev (tested only in the test browser).
- Verify what cweijan and Omni Viewer do with passwords, archives, Parquet and security before any "only we" claim.
- Optional later: ODF 1.4 (Argon2) passwords, HEIC (LGPL, excluded by default), RAW images, 3D models, OCR, read-aloud, right-to-left interface, file compare, Explorer thumbnails, deeper Word and PDF editing.
- A separate paid add-on only if the owner decides on one.

### 8.1 Roadmap after the first release: working with AI agents
Details and verified findings are in [AI-Agent-Integration.md](AI-Agent-Integration.md); the evidence for demand is in [Competitor-Gap-Analysis.md](Competitor-Gap-Analysis.md). Order of work:
1. Live refresh and Refresh button (built, in final verification).
2. Click-to-open citations (`report.pdf#page=12`, `sales.xlsx#Sheet1!B7`).
3. Floating "Ask AI" button on any selection (Explain, Improve, Summarize, Translate, custom), sending the text with file path and location to the agent the person chooses. Extension-based agents first (Claude Code, GitHub Copilot Chat, Kilo Code, then Cline, Roo Code, Continue, Codex); built-in agents of Cursor, Antigravity, Windsurf and Kiro after research. Three transports: direct prompt, staging document, copy as prompt.
4. Probe script that checks agent extensions' commands for changes.
5. Hidden-content inspector (white-on-white text, hidden sheets, comments, metadata) against prompt injection.
6. Before-and-after review of what an agent changed.
7. A language model tool and an MCP server so agents can read PDF, Word, Excel and PowerPoint safely.
8. Search inside documents; rendered-page capture for agents; safe agent edit commands.
9. The top roadmap items from the gap analysis (archive extraction, CSV dialect controls, PDF view settings, Word viewer parity, PDF page tools, hex upgrades).


## 9. What not to do
- Do not publish while the audit is red or the licence is undecided.
- Do not publish only on the Marketplace.
- Do not rename the Open VSX id.
- Do not pick AGPL by default.
- Do not add trials or licence checks that call a server.
- Do not push, merge to main, tag or publish without the owner's yes.

## 10. Not verified
Trae's default registry and portal; Gitpod, Eclipse Che, Theia and Positron registries; Open VSX pre-release and licence-field rules; whether Open VSX's pre-publish checks announced for 2026 are enforced; typical Marketplace review time; Reddit, Product Hunt and awesome-list rules.

## 11. Sources
- VS Code publishing guide: https://code.visualstudio.com/api/working-with-extensions/publishing-extension
- VS Code FAQ (Marketplace terms): https://code.visualstudio.com/docs/supporting/faq
- Web extensions: https://code.visualstudio.com/api/extension-guides/web-extensions
- Open VSX wiki: Publishing Extensions, Managing Namespaces, Guidelines on Namespace Requests: https://github.com/EclipseFdn/open-vsx.org/wiki
- Open VSX supply chain security: https://blogs.eclipse.org/post/christopher-guindon/strengthening-supply-chain-security-open-vsx
- Koi Security report: https://www.koi.ai/blog/how-we-prevented-cursor-windsurf-google-antigravity-from-recommending-malware
- Marketplace security: https://developer.microsoft.com/blog/security-and-trust-in-visual-studio-marketplace/
- Azure DevOps publishing (Trusted Publishing, token retirement): https://learn.microsoft.com/en-us/azure/devops/extend/publish/overview
- Cursor publisher verification thread: https://forum.cursor.com/t/request-publisher-verification-muhammadyasirismail-coppice/171595.md
- Show HN guidelines: https://news.ycombinator.com/showhn.html
- Market data: Marketplace and Open VSX public APIs and the GitHub API, fetched 2026-11-08.
