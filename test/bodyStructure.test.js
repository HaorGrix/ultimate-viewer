import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';

const html = readFileSync(join(import.meta.dirname, '..', 'src', 'webview', 'body.html'), 'utf8');
const dom = new JSDOM(`<!DOCTYPE html><html>${html}</body></html>`);
const doc = dom.window.document;
const panes = [...doc.querySelectorAll('.viewer-pane')];

describe('page structure (src/webview/body.html)', () => {
    it('has the viewer panes', () => {
        expect(panes.length).toBeGreaterThan(15);
    });

    it.each(panes.map((p) => p.id))('%s is a direct child of #viewer-body, never inside another pane', (id) => {
        const pane = doc.getElementById(id);
        expect(pane.parentElement.id).toBe('viewer-body');
        expect(pane.parentElement.closest('.viewer-pane')).toBeNull();
    });

    it('has no duplicate ids', () => {
        const ids = [...doc.querySelectorAll('[id]')].map((e) => e.id);
        const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
        expect(dupes).toEqual([]);
    });

    it('opens and closes every div, so a merge cannot swallow the panes after it', () => {
        const opens = (html.match(/<div\b/g) || []).length;
        const closes = (html.match(/<\/div>/g) || []).length;
        expect(closes).toBe(opens);
    });

    it('keeps the preview and error panes reachable', () => {
        for (const id of ['fallback-viewer', 'error-pane', 'hex-viewer', 'notebook-viewer', 'data-viewer']) {
            expect(doc.getElementById(id), id).not.toBeNull();
        }
    });
});
