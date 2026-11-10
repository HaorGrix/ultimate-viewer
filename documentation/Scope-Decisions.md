# FileGrix scope decisions (owner, going through the plan one capability at a time)

Scope of the product: Viewer, Editor and Converter only. Decisions are recorded here as the owner gives them. Source list: the 11 capabilities in plan.md section 1.

| # | Capability | Decision | Date | Note |
|---|---|---|---|---|
| 1 | Identify (format, version, signature, technical identity) | Not needed as a feature | 2026-11-10 | No separate identify panel, no version or signature report, no file hash feature. The existing silent detection from the first bytes stays, because the viewer needs it to choose the right viewer and to show why a file cannot open. |
| 2 | View (open and interact through specialized viewers inside the IDE) | Needed | 2026-11-10 | Core of the Viewer section. Today: 107 extensions in 12 families, any-file editor, hex view, preview page. |
| 3 | Explore | pending | | |
| 4 | Inspect | pending | | |
| 5 | Understand | pending | | |
| 6 | Search | pending | | |
| 7 | Compare | pending | | |
| 8 | Convert | pending | | |
| 9 | Transform | pending | | |
| 10 | Automate | pending | | |
| 11 | Integrate | pending | | |

## Viewer file type list: LOCKED 2026-11-10

The viewer list is locked at 314 file types: the 107 built extensions plus 207 to build. See `FileGrix-Viewer-File-Types-LOCKED.md` and `.csv`. Any addition or removal needs an explicit owner decision.

## Scope pushed to the full set: decided 2026-11-10

Owner decision: take the current version from 107 types to the full set of file types found across our extension, the Documents folder and the marketplaces (602 names, of which 504 are real file types; 98 are words or fragments that look like extensions and are ignored).

| Area | Decision |
|---|---|
| Viewer | Every real file type is reachable. 312 types have a real FileGrix viewer (the locked list). 56 code and text types stay in VS Code by default and open in FileGrix on request. 136 more types get the fallback viewer (text, hex, metadata) and a real viewer where it adds value. |
| Editor | MUST cover every type that an existing marketplace editor extension names: 228 types. Then as many more as possible: 44 more are feasible. |
| Converter | MUST cover every type that an existing marketplace converter extension names: 243 types. Then as many more as possible: 63 more are feasible. |
| Switch rule | A button in every FileGrix viewer opens the file in the normal VS Code editor, and a button on a normal editor tab opens it in FileGrix. The choice can be remembered per type. Text and code types are never taken over by default. |

Source file: `FileGrix-Scope-602-Viewer-Editor-Converter.csv` (every type with its viewer, editor and converter plan). Proof counts come from name and tag matching on the marketplace data and were not tested.

