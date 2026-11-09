import { describe, it, expect, vi } from 'vitest';
import { parsePdfViewSettings } from '../src/pdfSettings';

// The module imports vscode only for the reader, which this test does not call.
vi.mock('vscode', () => ({ workspace: { getConfiguration: () => ({ get: () => undefined }) } }));

describe('parsePdfViewSettings', () => {
    it('keeps valid values', () => {
        expect(parsePdfViewSettings({ zoom: 'fitPage', sidebar: 'thumbnails', scroll: 'horizontal', spread: 'odd' })).toEqual({ zoom: 'fitPage', sidebar: 'thumbnails', scroll: 'horizontal', spread: 'odd' });
    });
    it('falls back to the defaults for unknown or missing values', () => {
        expect(parsePdfViewSettings({ zoom: '300', sidebar: 5, scroll: undefined })).toEqual({ zoom: 'actual', sidebar: 'none', scroll: 'vertical', spread: 'none' });
    });
});
