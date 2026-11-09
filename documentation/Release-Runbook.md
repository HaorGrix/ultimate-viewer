# Release runbook

Written 2026-11-08. It covers the morning of the first release, every manual step the owner must do, and how to undo a release. Registry rules come from `Publishing-Plan.md` and `Roadmap-Decisions.md`. Items marked "not verified" were not confirmed against the vendor's current documentation: check them on the day.

Nothing in this repository pushes, tags or publishes by itself. The three workflows in `.github/workflows/` do nothing until someone pushes them to GitHub. Every command marked **OWNER RUNS** is one only the owner runs.

Terms: a **VSIX** is the extension package file. A **namespace** (Open VSX) or **publisher** (Marketplace) is the account name in the extension id `publisher.name`. **Trusted Publishing** lets a GitHub Actions run publish to the Marketplace without a stored password. A **pre-release** is a version users must opt in to. An **SBOM** is a machine-readable list of every component in the package. See `Glossary.md`.

## 1. Decisions, with recommended values

**Decided by the owner on 2026-11-09:** licence MIT; copyright holder "HaorGrix" (the owner gave this as the exact legal name); product name "Ultimate Viewer" kept after the name check below (no exact-name clash on Open VSX or the Marketplace; no trademark search was done). Still open: security mailbox, conduct mailbox, codeowner team, pre-release or stable.

| Decision | Recommended value | Reason |
|---|---|---|
| Product name | Keep "Ultimate Viewer" unless the owner chooses another on the morning | The name must be unique on both registries (section 2, step 1 below). Changing it later costs users: the extension id is permanent. |
| Extension id slug | `ultimate-viewer`, unchanged even if the product name changes | Open VSX keeps `musfiqurtuhin.ultimate-viewer` with 2,424 downloads and automatic updates. A new id starts from zero. |
| Licence | MIT | Every competitor is free and the largest is MIT. Choose FSL-1.1-MIT only if a paid core is a firm plan. Avoid AGPL. |
| Copyright holder | The registered HaorGrix legal name | A company, not a person, so ownership survives staff changes. Needs the exact legal name. |
| Security contact | A role mailbox such as security@ on a domain the company owns | A personal mailbox is a single point of failure. |
| Conduct contact | A different role mailbox or a named person other than the maintainer who is the subject of a report | A conduct report must not go to the person it may be about. |
| Codeowner | A GitHub team in the organisation, for example `@HaorGrix/maintainers` | Reviews survive staff changes. |
| Marketplace publisher | `haorgrix` | The id is permanent once created. |
| Open VSX namespaces | Keep `musfiqurtuhin`, also claim `haorgrix` | Claiming the same name on Open VSX stops name squatting (Publishing-Plan section 3). |
| Repository publisher in `package.json` | The Marketplace value (`haorgrix`), `repoPublisher` in the config | The Open VSX build overrides it. A repo file must carry one value, and the build never changes the source file. |
| First release channel | Pre-release 0.3.x on both registries for one week, then 0.4.0 stable | VS Code convention: odd minor for pre-release, even for stable. |
| Bengali | Label "beta" until a native speaker has reviewed `Bengali-Review.csv` | 738 strings are unreviewed. |

## 2. One-time manual steps (not on the morning)

Each step needs the owner's own accounts. Never put a token in the repository, a commit or a chat. Tokens go only where stated.

### 2.1 Name check
Search both registries for the final display name and extension id: https://marketplace.visualstudio.com/search?term=ULTIMATE%20VIEWER and https://open-vsx.org/?search=ultimate%20viewer. The brand check only compares against `scripts/data/known-extension-names.json`; it cannot see the live registries.

### 2.2 Move the repository into the organisation
```sh
# OWNER RUNS (GitHub web): Settings, General, Transfer ownership, to the HaorGrix organisation.
# Then set the real URL everywhere:
#   edit brand.config.json: repositoryUrl, bugsUrl, homepage
node scripts/apply-brand.mjs --write
```
Make the repository public, switch on issues, and switch on private vulnerability reporting (Settings, Code security).

### 2.3 Eclipse account and Open VSX
1. Create an Eclipse account at https://accounts.eclipse.org and link the GitHub username (the GitHub account must be more than one year old).
2. Sign the Eclipse Open VSX Publisher Agreement: log in at https://open-vsx.org, open the profile menu, Settings, "Log in with Eclipse" and "Show Publisher Agreement".
3. Create an access token: https://open-vsx.org, Settings, Access Tokens, Generate New Token. Copy it once. It is stored only as the GitHub secret `OVSX_PAT` (section 2.6).
4. Check the token and the namespace you already own:
```sh
# OWNER RUNS (token in the environment, never on the command line history)
export OVSX_PAT='...'
pnpm dlx ovsx@1.3.0 verify-pat musfiqurtuhin -p "$OVSX_PAT"
```
5. Create and claim the `haorgrix` namespace:
```sh
# OWNER RUNS
pnpm dlx ovsx@1.3.0 create-namespace haorgrix -p "$OVSX_PAT"
```
Creating it makes it public but unverified. To own it, open an issue in https://github.com/EclipseFdn/open-vsx.org with the "Namespace ownership" template. Evidence that fits this name: the GitHub organisation `HaorGrix` (link it), and a DNS TXT record or a page on haorgrix.com that names the namespace (the exact record format is in the Open VSX wiki page "Guidelines on Namespace Requests", not verified here). The requester's GitHub account must be older than one year.

### 2.4 Visual Studio Marketplace
1. Sign in at https://marketplace.visualstudio.com/manage with a Microsoft account and create the publisher with id `haorgrix` (permanent).
2. Add a publisher email, logo and display name.
3. Trusted Publishing: in the publisher's management page open the extension's or publisher's publishing settings and add a trusted publisher policy for GitHub: owner `HaorGrix`, repository the extension repository, workflow file `release.yml`, environment `marketplace`. The exact menu names are not verified; the policy fields are the four values above. Microsoft's overview: https://learn.microsoft.com/en-us/azure/devops/extend/publish/overview.
4. For a private repository the first workflow run must happen within 48 hours of creating the policy. A public repository has no such limit (per the vendor note recorded in Publishing-Plan section 6).
5. Fallback if Trusted Publishing cannot be used: create an Azure DevOps personal access token (scope Marketplace, Manage) and store it as the environment secret `VSCE_PAT` of the `marketplace` environment, then change `--oidc` to `--pat "$VSCE_PAT"` in `release.yml`. Microsoft retires these tokens on 2026-12-01, so use this only for the first publish.

### 2.5 GitHub environments
Settings, Environments, New environment. Create `openvsx` and `marketplace`. In each: Required reviewers (the owner, and one other person if possible), Deployment branches and tags: "Selected" with the tag rule `v*`. Without required reviewers the publish jobs would run without approval, so do not skip this.

### 2.6 Secrets
| Secret | Where it goes | Used by |
|---|---|---|
| `OVSX_PAT` | Environment secret of `openvsx` | Open VSX publish job only |
| `VSCE_PAT` (fallback only) | Environment secret of `marketplace` | Marketplace publish job only |
| None for Trusted Publishing | n/a | The Marketplace job gets a short-lived identity token (`id-token: write`) |

Never use repository-level secrets for these: an environment secret is available only after approval.

### 2.7 Pin the actions
The workflows were pinned on 2026-11-08 (full commit SHA plus a version comment). Dependabot proposes updates weekly. To re-pin after editing a workflow: `node scripts/pin-actions.mjs --write` (reads public data from api.github.com), review the diff, commit. CI fails if any action is unpinned.

## 3. MORNING CHECKLIST

Run everything from a clean checkout of the branch you intend to release.

1. **Edit `brand.config.json`**: `productName`, `documentViewerName`, `displayName`, `displayNameBn`, `description` if the name changes; `copyrightHolder`, `copyrightYear`, `license` (`MIT`, `Apache-2.0` or `FSL-1.1-MIT`), `securityEmail`, `conductEmail`, `codeowner`, and the repository, bugs and homepage URLs. Leave `extensionId` alone unless you accept a new extension id. Keep at most 30 keywords. Keep `displayName` at 60 characters or fewer.
2. **Preview, then apply:**
```sh
node scripts/apply-brand.mjs            # dry run: diff-style report, changes nothing
node scripts/apply-brand.mjs --write
```
   The dry run lists every changed line. It rewrites only the files in `scripts/data/brand-files.json`, the first line of seven documentation files, SECURITY.md (contact), LICENSE, CODE_OF_CONDUCT.md, `.github/CODEOWNERS` and the issue-template link. It never touches `CHANGELOG.md`, competitor documents, third-party notices, test fixtures or the `ultimateViewer.*` command and setting ids (changing those would reset users' settings).
3. **Verify the brand:** `node scripts/verify-brand.mjs`. It must print "Brand verification passed." It fails on placeholders, a publisher that does not match, an unknown SPDX id, a LICENSE that does not match the id and holder, more than 30 keywords, a missing or non-PNG icon, README images that are not https or are SVG, a display name over 60 characters or equal to a well-known extension name.
4. **Full verification:**
```sh
pnpm install --frozen-lockfile
pnpm run check                                   # typecheck, lint, unit tests, library integrity, notices, build
pnpm audit --audit-level high
pnpm run libs:audit
pnpm run e2e                                     # needs Google Chrome
env -u ELECTRON_RUN_AS_NODE pnpm run test:integration
pnpm run test:integration:old                    # editor 1.75
pnpm run test:web
UV_SAMPLES=$HOME/Desktop/UltimateViewer-Review/samples pnpm run audit:a11y   # 26-theme audit, run once
```
   Commit the brand changes (`git commit -s -m "chore(brand): apply release identity"`). The build refuses a dirty tree.
5. **Build both packages:**
```sh
node scripts/build-release.mjs --pre-release     # pre-release first; drop the flag for the stable build
node scripts/make-sbom.mjs                       # adds the SBOM to release-out/SHA256SUMS
```
   Output in `release-out/` (git-ignored): `<id>-<version>-openvsx.vsix`, `<id>-<version>-marketplace.vsix`, `SHA256SUMS`, `build-manifest.json`, `<id>-<version>-sbom.cdx.json`. The build refuses a dirty tree, a failing brand check, a forbidden file or secret in the package, and a package over 50 MB. Use `--dry-run --skip-brand-check --allow-dirty` to only list the files. The version check is a warning: pre-release builds should use an odd minor (0.3.x), stable an even one (0.4.0).
6. **Test-install each package in a clean profile.** A clean profile means an empty user-data folder and extensions folder, so nothing from earlier installs interferes.
```sh
cd release-out
shasum -a 256 -c SHA256SUMS
# VS Code (use the Marketplace package)
code --user-data-dir /tmp/uv-clean-code --extensions-dir /tmp/uv-clean-code-ext \
  --install-extension ultimate-viewer-0.3.0-marketplace.vsix
code --user-data-dir /tmp/uv-clean-code --extensions-dir /tmp/uv-clean-code-ext ~/Desktop/UltimateViewer-Review/samples
# Antigravity (use the Open VSX package; the antigravity command accepts the same flags, not verified)
antigravity --user-data-dir /tmp/uv-clean-ag --extensions-dir /tmp/uv-clean-ag-ext \
  --install-extension ultimate-viewer-0.3.0-openvsx.vsix
antigravity --user-data-dir /tmp/uv-clean-ag --extensions-dir /tmp/uv-clean-ag-ext ~/Desktop/UltimateViewer-Review/samples
```
   Open a PDF, a spreadsheet, a Word file, a Markdown file and a password-protected file in each editor. Check the Extensions view shows the right publisher, name and icon, and that the output channel has no errors.
7. **Publish the pre-release. OWNER RUNS.** Preferred: let the workflow do it (it waits for your approval in each environment).
```sh
# OWNER RUNS: tag and push (the only push)
git tag -s v0.3.0 -m "v0.3.0"        # or an unsigned: git tag v0.3.0
git push origin v0.3.0
```
   Then in GitHub, Actions, the "Release" run: check the verify and build jobs, open the draft release and compare its files with your local `SHA256SUMS`, approve the `openvsx` environment, then approve the `marketplace` environment. Publish the draft GitHub Release by hand when both are live.

   Manual fallback (same artifacts, by hand):
```sh
# OWNER RUNS, Open VSX (token in the environment)
pnpm dlx ovsx@1.3.0 publish release-out/ultimate-viewer-0.3.0-openvsx.vsix --pre-release -p "$OVSX_PAT"
# OWNER RUNS, Marketplace, only from a machine with a valid login or token
pnpm exec vsce publish --packagePath release-out/ultimate-viewer-0.3.0-marketplace.vsix --pre-release --pat "$VSCE_PAT"
```
   **Verify afterwards:** the listing page opens with the right name, icon, README images and licence; the install count and version show; `code --install-extension haorgrix.ultimate-viewer --pre-release` (or `openvsx` equivalent in Antigravity) installs the published build, whose hash equals the one in `SHA256SUMS` for Open VSX (`pnpm dlx ovsx@1.3.0 get musfiqurtuhin.ultimate-viewer -o /tmp/uv-check.vsix` then `shasum -a 256`); an existing install of `musfiqurtuhin.ultimate-viewer` updates to the new version; the Open VSX scan status is passed (new uploads are scanned, can take minutes); the SBOM and `SHA256SUMS` are attached to the GitHub Release.
8. **Rollback.**
   - **Visual Studio Marketplace:** `pnpm exec vsce unpublish haorgrix.ultimate-viewer` removes the extension and all its versions, or use Manage extensions, Unpublish / Remove a version in the portal. The extension name stays reserved to the publisher permanently, so it cannot be reused by anyone else, and users who have it installed keep the installed copy. Prefer shipping a fixed higher version over unpublishing.
   - **Open VSX:** publishers cannot delete a version with `ovsx`; deletion of a version or an extension is done by the registry administrators (open an issue at https://github.com/EclipseFdn/open-vsx.org) and is not verified as self-service. A published version number is never reused. Ship a fixed higher version, and for a bad release mark the issue in the next CHANGELOG entry.
   - **GitHub:** delete the draft release and the tag (`git push origin :refs/tags/v0.3.0`, OWNER RUNS). Never move a tag that was published.
   - A leaked token: revoke it at once in the registry (Open VSX Access Tokens, Azure DevOps), then publish a fixed version.

## 4. What the workflows do

| File | Trigger | What it does |
|---|---|---|
| `ci.yml` | push to main, pull requests | actions-pinned check; typecheck, lint, unit tests, library check and compile on ubuntu, macOS and Windows; browser tests, web build tests and the real-editor run on ubuntu under xvfb; builds one VSIX artifact |
| `audit.yml` | every Monday and by hand | `pnpm audit`, `pnpm run libs:audit`, `pnpm run probe:agents`; opens an issue when one fails |
| `release.yml` | tag `v*` | verify (tag equals version, CHANGELOG entry, pins, brand, full checks), build both packages and the SBOM, draft GitHub Release, then the two publish jobs, each behind its protected environment. A pre-release is chosen when the tag contains `-pre` or the minor version is odd |

Not verified: the workflows were checked with `actionlint` and structure tests, and the pinned commit SHAs were resolved from the public GitHub API, but no workflow has run on GitHub. The Windows job of `ci.yml` has never run; expect a first-run fix for path or shell differences.
