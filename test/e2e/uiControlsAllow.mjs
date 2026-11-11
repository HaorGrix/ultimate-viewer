// Controls that are deliberately exempt from a check in ui-controls.mjs. Every entry needs a written reason.
// { kind, name: RegExp matched on "role:name#id", family?: viewer pane id, reason }
export const CONTROL_ALLOW = [
  { kind: 'small-target', name: /#tb-(text|fill)-color$/, family: 'spreadsheet-viewer', reason: 'Zero-size native colour input that only receives the picker result; the visible button next to it (#tb-text-color-btn, #tb-fill-color-btn) is the control, is in the tab order and is large enough.' },
];
