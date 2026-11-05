import { describe, it, expect } from 'vitest';
import { associationMatches, shouldTakeOver, TakeoverContext } from '../src/takeoverRules';

const base: TakeoverContext = {
    extension: 'xlsx', scheme: 'file', enabled: true, associations: {},
    ownViewTypes: ['ultimateViewer.preview', 'ultimateViewer.any'], fileName: 'a.xlsx', exempt: false,
};

describe('shouldTakeOver', () => {
    it('hands binary formats and viewer text formats to the viewer', () => {
        for (const extension of ['xlsx', 'pdf', 'docx', 'pptx', 'png', 'mp4', 'zip', 'md', 'csv']) {
            expect(shouldTakeOver({ ...base, extension, fileName: `a.${extension}` })).toBe(true);
        }
    });
    it('leaves other files, other schemes, disabled setting and exempt tabs alone', () => {
        expect(shouldTakeOver({ ...base, extension: 'ts' })).toBe(false);
        expect(shouldTakeOver({ ...base, extension: 'json' })).toBe(false);
        expect(shouldTakeOver({ ...base, scheme: 'git' })).toBe(false);
        expect(shouldTakeOver({ ...base, enabled: false })).toBe(false);
        expect(shouldTakeOver({ ...base, exempt: true })).toBe(false);
    });
    it('respects an editor association the user chose, but not one that names this extension', () => {
        expect(shouldTakeOver({ ...base, extension: 'md', fileName: 'x.md', associations: { '*.md': 'default' } })).toBe(false);
        expect(shouldTakeOver({ ...base, extension: 'md', fileName: 'x.md', associations: { '*.md': 'ultimateViewer.preview' } })).toBe(true);
        expect(shouldTakeOver({ ...base, extension: 'md', fileName: 'x.md', associations: { '*.txt': 'default' } })).toBe(true);
        expect(shouldTakeOver({ ...base, extension: 'md', fileName: 'notes.md', associations: { '**/notes.md': 'default' } })).toBe(false);
    });
});

describe('associationMatches', () => {
    it('matches extension globs and exact names case-insensitively', () => {
        expect(associationMatches('*.PDF', 'A.pdf', 'pdf')).toBe(true);
        expect(associationMatches('*.pdf', 'a.docx', 'docx')).toBe(false);
        expect(associationMatches('**/README.md', 'readme.md', 'md')).toBe(true);
    });
});
