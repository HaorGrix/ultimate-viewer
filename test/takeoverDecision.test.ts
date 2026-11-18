import { describe, expect, it } from 'vitest';
import { decideTakeover, shouldTakeOver } from '../src/takeoverRules';

const base = { ownViewTypes: ['ultimateViewer.preview', 'ultimateViewer.any'], exempt: false, enabled: true, scheme: 'file' };
const pdf = { ...base, extension: 'pdf', fileName: 'Report.pdf' };
const csv = { ...base, extension: 'csv', fileName: 'people.csv' };

describe('a file opened as plain text', () => {
    it('goes to the viewer when nothing was chosen', () => {
        expect(decideTakeover({ ...pdf, associations: {} })).toEqual({ to: 'viewer' });
        expect(decideTakeover({ ...csv, associations: {} })).toEqual({ to: 'viewer' });
    });

    it('goes to the viewer when the person chose this extension for the type', () => {
        expect(decideTakeover({ ...pdf, associations: { '*.pdf': 'ultimateViewer.preview' } })).toEqual({ to: 'viewer' });
    });

    it('goes to the viewer when the editor chosen for the type is not installed (a stale association must not leave raw bytes)', () => {
        const installedEditors = new Set(['ultimateViewer.preview', 'jupyter-notebook']);
        expect(decideTakeover({ ...pdf, associations: { '*.pdf': 'pdf.preview' }, installedEditors })).toEqual({ to: 'viewer' });
        expect(shouldTakeOver({ ...pdf, associations: { '*.pdf': 'pdf.preview' }, installedEditors })).toBe(true);
    });

    it('goes to the editor the person chose when it is installed and the file cannot be shown as text', () => {
        const installedEditors = new Set(['pdf.preview']);
        expect(decideTakeover({ ...pdf, associations: { '*.pdf': 'pdf.preview' }, installedEditors })).toEqual({ to: 'editor', editor: 'pdf.preview' });
        expect(shouldTakeOver({ ...pdf, associations: { '*.pdf': 'pdf.preview' }, installedEditors })).toBe(false);
    });

    it('is left alone when it is a text format and the person chose another installed editor', () => {
        const installedEditors = new Set(['my.csv.editor']);
        expect(decideTakeover({ ...csv, associations: { '*.csv': 'my.csv.editor' }, installedEditors })).toBeNull();
    });

    it('is left alone when the person chose the plain text editor on purpose', () => {
        expect(decideTakeover({ ...pdf, associations: { '*.pdf': 'default' }, installedEditors: new Set() })).toBeNull();
        expect(decideTakeover({ ...csv, associations: { '*.csv': 'default' } })).toBeNull();
    });

    it('treats every association as real when the installed editors are not known', () => {
        expect(decideTakeover({ ...pdf, associations: { '*.pdf': 'pdf.preview' } })).toEqual({ to: 'editor', editor: 'pdf.preview' });
    });

    it('still honours the off switch, Open as Text and unknown schemes', () => {
        expect(decideTakeover({ ...pdf, associations: {}, enabled: false })).toBeNull();
        expect(decideTakeover({ ...pdf, associations: {}, exempt: true })).toBeNull();
        expect(decideTakeover({ ...pdf, associations: {}, scheme: 'untitled' })).toBeNull();
    });

    it('only an association that names this file counts', () => {
        expect(decideTakeover({ ...pdf, associations: { '*.docx': 'pdf.preview' }, installedEditors: new Set(['pdf.preview']) })).toEqual({ to: 'viewer' });
        expect(decideTakeover({ ...pdf, associations: { 'Report.pdf': 'pdf.preview' }, installedEditors: new Set(['pdf.preview']) })).toEqual({ to: 'editor', editor: 'pdf.preview' });
    });
});
