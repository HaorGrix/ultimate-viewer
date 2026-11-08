# Claiming the Open VSX namespaces (removes the "not a verified publisher" warning)

Written 2026-11-09 for the owner. Prepared from the Open VSX wiki pages "Managing Namespaces" and "Guidelines on Namespace Requests", read on that date. Nothing in this file has been filed or changed on any site: filing an issue and changing DNS are done by the owner.

## What the warning means
The listing `musfiqurtuhin/ultimate-viewer` shows "That user account is not a verified publisher of the namespace". A namespace on Open VSX is only a name. Until its owner is confirmed, every extension in it shows this warning. Ownership is granted by the Open VSX administrators after a request issue.

## What was checked on 2026-11-09 (public data only)
| Item | Finding |
|---|---|
| Namespace `musfiqurtuhin` on Open VSX | exists, `verified: false`, holds one extension (`ultimate-viewer`) |
| GitHub user `MusfiqurTuhin` | personal account created 2020-09-08, so it meets the "at least one year of history" rule |
| Namespace `haorgrix` on Open VSX | exists, `verified: true`, no extensions yet. The public data does not say who owns it: check on the Open VSX user settings page that it is your account |
| GitHub organisation `HaorGrix` | exists, created 2026-03-29 |
| VS Code Marketplace publisher `haorgrix` | the public lookup returned "not found", which is not conclusive. Check at https://marketplace.visualstudio.com/manage |
| DNS for haorgrix.com | has TXT records for Brevo, Google site verification and SPF; DNS is on Cloudflare |

## Step 1: claim `musfiqurtuhin` (needed now)
Prerequisites (all true or checkable): you logged in to https://open-vsx.org with the GitHub account `MusfiqurTuhin` at least once; you signed the Publisher Agreement (Profile page, "Show Publisher Agreement"); the namespace exists and has no owner; the GitHub account is over a year old (yes).

Evidence rule from the wiki: when the namespace is not also a VS Code Marketplace publisher account, and it lines up with your GitHub ID, "nothing more is required". `musfiqurtuhin` equals your GitHub login, so the request needs only a short justification.

1. Open https://github.com/EclipseFdn/open-vsx.org/issues/new/choose and pick the namespace issue template (it guides you through the fields).
2. Paste this into the justification field, adjusting if the template asks for different fields:

```
Namespace: musfiqurtuhin
Request: ownership of the namespace "musfiqurtuhin"
GitHub ID: MusfiqurTuhin (account created 2020-09-08)
Open VSX login: GitHub MusfiqurTuhin, Publisher Agreement signed
Extension in the namespace: musfiqurtuhin.ultimate-viewer (https://open-vsx.org/extension/musfiqurtuhin/ultimate-viewer)
Justification: the namespace is my own GitHub login. It is not a VS Code Marketplace publisher account. I published the extension above under it and want the "not a verified publisher" warning removed.
```

3. Wait for the `granted` label. The warning disappears from the listing after that.

## Status of the two requests (2026-11-09)
| Request | Namespace | Evidence chosen | State |
|---|---|---|---|
| #15319 | `haorgrix` | a TXT record on haorgrix.com holding the issue URL | open; the Open VSX administrator asked twice (2026-11-05 and 2026-11-06) for the TXT record, and it is not in the DNS yet (checked in Cloudflare) |
| #15441 | `musfiqurtuhin` | the namespace matches the GitHub ID | open, in triage |

**Done 2026-11-09 00:57 (Bangladesh time):** the TXT record `haorgrix.com` = `https://github.com/EclipseFdn/open-vsx.org/issues/15319` was added in Cloudflare through the governed Cloudflare MCP (record id 7081a8e8...), with a comment naming the issue. The remaining step is the reply on issue #15319 (text in the owner's chat).

**How it was to be done by hand:** in Cloudflare, zone haorgrix.com, add a TXT record named `@` with the content `https://github.com/EclipseFdn/open-vsx.org/issues/15319` (TTL Auto, keep the existing TXT records), then comment on the issue that the record is in place.

## Step 2: `haorgrix` (check first)
The namespace already exists and is marked verified, so it probably already belongs to you. To confirm: sign in at https://open-vsx.org, open Settings, Namespaces, and look for `haorgrix`. If it is listed, nothing more is needed. If it is not listed, someone else owns it: stop and tell the maintainers before publishing anything under that name.

If you ever need to prove `haorgrix` matches the HaorGrix GitHub organisation or domain, the wiki accepts: a GitHub organisation that matches, or "a TXT record on your DNS with the URL of the namespace request GitHub issue". For that, after the issue exists, add this record in Cloudflare for haorgrix.com:

| Type | Name | Content |
|---|---|---|
| TXT | `@` (haorgrix.com) | the URL of the request issue, for example `https://github.com/EclipseFdn/open-vsx.org/issues/NNNN` |

The record content is the issue URL itself, so it cannot be created before the issue is filed. Keep the existing TXT records (Brevo, Google, SPF) unchanged: a domain can have several TXT records.

## Step 3: VS Code Marketplace verified publisher (later)
This is a separate badge, not the Open VSX warning. The VS Code publishing documentation requires an extension listed for at least six months, a domain registered for at least six months that is not a subdomain, an HTTPS site, and a TXT record the Marketplace gives you. A new `haorgrix` publisher cannot get it at launch. See `Publishing-Plan.md`.

## After the claim
1. Check the listing no longer shows the orange warning.
2. For Cursor's "verified" checkmark, the verified namespace and a website that links to the listing are required; the request goes to the Cursor forum category "Extension Verification" (see `Publishing-Plan.md`).
3. Keep `musfiqurtuhin` for continuity (2,424 existing users). Publish future versions to it with the package built for that publisher (`scripts/build-release.mjs` builds both packages).

## What only you can do
- Sign in and file the issue under your own GitHub login.
- Confirm that `haorgrix` is listed under your account on Open VSX.
- Add the DNS record in Cloudflare once an issue URL exists.
