// Regression checks for the defects found by test/e2e/ui-controls.mjs. The browser audit proves behaviour; these keep the causes from returning.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p) => readFileSync(new URL('../src/webview/' + p, import.meta.url), 'utf8');

describe('pane heights', () => {
  it('no viewer pane overrides the card height with height: 100% (it pushed the bottom bar out of view)', () => {
    const css = read('viewer.css') + read('hexNotebook.css');
    for (const id of ['spreadsheet-viewer', 'fallback-viewer', 'pdf-viewer', 'notebook-viewer', 'hex-viewer']) {
      const rule = new RegExp('#' + id + '\\s*\\{[^}]*\\}').exec(css);
      expect(rule, id).not.toBeNull();
      expect(rule[0], id).not.toMatch(/height:\s*100%/);
    }
  });
});

describe('target size', () => {
  it('pdf colour swatches, formula bar and sheet search are at least 24 css px', () => {
    expect(read('pdfAnnotate.css')).toMatch(/\.pdf-swatch \{ width: 24px; height: 24px;/);
    expect(read('viewer.css')).toMatch(/#formula-input \{[^}]*height: 24px/);
    expect(read('viewer.css')).toMatch(/#sheet-search-input \{[^}]*min-height: 24px/);
    expect(read('viewer.css')).toContain('#docx-viewer input[type="checkbox"] { width: 24px; height: 24px; margin: 0 -4px 0 0;');
    expect(read('dataView.css')).toMatch(/\.dv-sort \{\s*min-height: 24px/);
  });
});

describe('keyboard and explanations', () => {
  it('data viewer Columns menu closes on Escape and returns focus to its button', () => {
    const js = read('dataView.js');
    expect(js).toContain("e.key === 'Escape'");
    expect(js).toMatch(/function closeColumnsMenu\(\) \{[^}]*ui\.columnsBtn\.focus\(\)/);
  });
  it('sqlite tab arrow keys start from the focused tab', () => {
    expect(read('sqliteView.js')).toContain('keys.findIndex((k) => tabs[k] === event.target)');
  });
  it('disabled buttons explain themselves', () => {
    expect(read('sqliteView.js')).toContain('function syncReasons');
    expect(read('archiveExtractUi.js')).toContain('zip-extract-hint');
    expect(read('body.html')).toContain('aria-describedby="zip-extract-hint"');
  });
  it('code viewer Next, Undo and Redo always give feedback', () => {
    const js = read('engines/text/codeView.js');
    expect(js).toContain("t('Type text to find')");
    expect(js).toContain("'Nothing to undo'");
  });
  it('notebook output toggles name their cell', () => {
    expect(read('notebookView.js')).toContain("t('Hide output of cell {n}'");
  });
  it('failures of the normal view and of reading a row are reported, not left as unhandled rejections', () => {
    expect(read('hexView.js')).toContain('This file cannot be shown in the normal view');
    expect(read('dataView.js')).toContain('Could not read this row');
  });

  it('the hidden-content button lays its label and count out in a row', () => {
    expect(read('hiddenView.css')).toContain('#global-tb-hidden { flex-direction: row;');
  });

  it('the pdf annotation layer is only attached while the page wrap still holds its text layer', () => {
    expect(read('pdfView.js')).toContain('annotate && layer.parentNode === entry.wrap');
  });
});
