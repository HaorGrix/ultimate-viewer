// Controls that are deliberately exempt from a check in ui-controls.mjs. Every entry needs a written reason.
// { kind, name: RegExp matched on "role:name#id", family?: viewer pane id, reason }
export const CONTROL_ALLOW = [
  { kind: 'small-target', name: /#tb-(text|fill)-color$/, family: 'spreadsheet-viewer', reason: 'Zero-size native colour input that only receives the picker result; the visible button next to it (#tb-text-color-btn, #tb-fill-color-btn) is the control, is in the tab order and is large enough.' },
  { kind: 'no-op', name: /^button:(Next|Next error)$/, reason: 'With a single match (or only one error) Next lands on the match that is already shown, so nothing changes on screen.' },
  { kind: 'no-op', name: /^group:/, family: 'notebook-viewer', reason: 'Focusable read-only text regions (tabindex 0 so the keyboard can scroll them). Clicking only focuses them.' },
  { kind: 'duplicate-name', name: /^group\|(Stream|Text|Error stream) output$/, family: 'notebook-viewer', reason: 'Repeated outputs of one type inside a cell; each sits in its own "Output of cell N" group and is reached in reading order.' },
  { kind: 'duplicate-name', name: /^radio\|/, family: 'pdf-viewer', reason: 'Radio buttons of one PDF form group share the group name by definition.' },
  { kind: 'layout-320', name: /^(textbox|select|generic|checkbox|radio):/, family: 'pdf-viewer', reason: 'Form fields and text are part of the fixed-size PDF page, which scrolls horizontally inside its container at 320 px. They are page content, not viewer controls.' },
  { kind: 'layout-320', name: /^link:/, reason: 'Multi-line inline link whose bounding-box centre falls on adjacent inline text; the link itself is not covered.' },
  { kind: 'duplicate-name', name: /^button\|/, family: 'zip-viewer', reason: 'The same file name in different folders; the tree nests each row under its folder, which gives the context.' },
];
