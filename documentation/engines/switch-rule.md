# The switch rule: FileGrix and the normal text editor

FileGrix runs inside many editors (VS Code, VSCodium, Cursor, Windsurf, Kiro, Antigravity and others). This page says which editor opens a file by default and how a person switches. Every label names the editor that is running, read from `vscode.env.appName`, so nothing in the interface assumes one product.

## The rule

1. By default FileGrix opens the types a text editor cannot show: PDF, Office, images, audio and video, archives, databases, fonts and other binary formats.
2. Text and code types (the "Text and Code" editor, `ultimateViewer.text`) also open in FileGrix by default. Every one has a button to switch to the normal text editor, and the title bar of a normal text tab has "Open in FileGrix" for them.
3. A person can change either default for one file extension, and the choice is remembered in `workbench.editorAssociations` (see Glossary.md for the term).

Text based types (Markdown, CSV, notebooks, source code, configuration files) are covered the same way. The family picker (**Choose File Types**) and the per-extension commands below move any of them to the text editor.

## From a FileGrix viewer to the text editor

- Every viewer has the button **Open in {app} editor** in the shared header (for example "Open in Antigravity editor"). When the editor reports no name it reads "Open in the text editor". It is a normal button: Tab to it, Enter or Space to press it, 24 px high, theme colours only.
- It reopens the same file with the default text editor (`vscode.openWith` with `default`) in the same editor group, then closes the old tab, so the file ends up in one tab.
- Unsaved changes are never dropped. If the viewer has edits, a modal asks **Save** or **Discard Changes**, or Cancel. Save goes through the normal save path and the save coordinator; Discard goes through revert. If saving fails the switch stops and the error is shown.
- Right click the button (or Shift+F10, or the menu key) to remember the choice for this extension, which runs **Always Open This File Type in the Text Editor**.
- The command palette entry is **Open in the Text Editor** (the same action for the viewer in front).

## From the text editor to FileGrix

- A button **Open in FileGrix** appears in the title bar of a text editor tab, and in the tab context menu, only for files FileGrix has a viewer for.
- It reopens the file with `ultimateViewer.preview` for a registered type and `ultimateViewer.any` otherwise. A text tab with unsaved changes asks to save first.
- The tab context menu also has **Always Open This File Type in FileGrix**.

## Remembering the choice

The two **Always** commands reuse `typeOptOut.ts` (`planExtensionChoice`) and the confirmation of **Choose File Types** (`confirmAndWriteAssociations`). The modal shows the pattern with its entry before and after, and the user setting is written only after **Change Settings** is pressed.

| Choice | Registered extension | Other extension |
|---|---|---|
| Text editor | sets `"*.ext": "default"` | sets `"*.ext": "default"` |
| FileGrix | removes the `default` entry | sets `"*.ext": "ultimateViewer.any"` |

Files that are already open keep their current editor until reopened.

## Keeping the `when` clause honest

The title bar button must show only for registered types. Its `when` clause is generated from the selector list of `ultimateViewer.preview` in `package.json`:

- `node scripts/sync-switch-when.mjs` rewrites the clause; `--check` only reports drift.
- `test/switchRule.test.ts` fails when the clause and the selector list differ, so adding a viewer without running the script is caught by `pnpm run check`.

## The editor name in labels

The host sends `appName` in the init message after `sanitizeAppName` (control characters and markup removed, 40 characters at most). The page cleans it again in `src/webview/editorName.js` and writes it with `textContent`. Command titles in `package.nls.json` cannot change at run time, so they use the generic "Open in the Text Editor". `test/noEditorBrandInUi.test.ts` fails when a user-visible string source names one editor.
