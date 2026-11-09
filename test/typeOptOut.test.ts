import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TYPE_FAMILIES, optedOutFamilies, planOptOut } from '../src/typeOptOut';

interface PackageJson { contributes: { customEditors: { viewType: string; selector: { filenamePattern: string }[] }[] } }
const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')) as PackageJson;
const registered = pkg.contributes.customEditors.find((e) => e.viewType === 'ultimateViewer.preview')!.selector.map((s) => s.filenamePattern.replace('*.', ''));

describe('file type families', () => {
    it('cover every registered extension exactly once and name no other', () => {
        const listed = TYPE_FAMILIES.flatMap((f) => f.extensions);
        expect(new Set(listed).size).toBe(listed.length);
        expect([...listed].sort()).toEqual([...registered].sort());
    });
});

describe('opting out of a family', () => {
    it('sends every extension of the chosen family to the text editor and keeps other entries', () => {
        const plan = planOptOut({ '*.foo': 'other.editor' }, ['word']);
        const word = TYPE_FAMILIES.find((f) => f.id === 'word')!;
        expect(plan.added.sort()).toEqual(word.extensions.map((e) => `*.${e}`).sort());
        expect(plan.next['*.docx']).toBe('default');
        expect(plan.next['*.foo']).toBe('other.editor');
        expect(plan.removed).toEqual([]);
    });

    it('does not overwrite an extension the person sent to another editor', () => {
        const plan = planOptOut({ '*.docx': 'some.other.editor' }, ['word']);
        expect(plan.next['*.docx']).toBe('some.other.editor');
        expect(plan.added).not.toContain('*.docx');
    });

    it('turns a family back on by removing only its text-editor entries', () => {
        const start = planOptOut({ '*.pdf': 'other.pdf.editor' }, ['word', 'pdf']).next;
        const plan = planOptOut(start, ['pdf']);
        expect(plan.next['*.docx']).toBeUndefined();
        expect(plan.next['*.pdf']).toBe('other.pdf.editor');
        expect(plan.removed).toContain('*.docx');
    });

    it('reports which families are fully opted out and changes nothing when asked for the same state', () => {
        const state = planOptOut({}, ['fonts', 'pdf']).next;
        expect(optedOutFamilies(state).sort()).toEqual(['fonts', 'pdf']);
        const again = planOptOut(state, ['fonts', 'pdf']);
        expect(again.added).toEqual([]);
        expect(again.removed).toEqual([]);
        expect(again.next).toEqual(state);
    });

    it('does not count a half opted-out family as opted out', () => {
        expect(optedOutFamilies({ '*.docx': 'default' })).toEqual([]);
    });
});
