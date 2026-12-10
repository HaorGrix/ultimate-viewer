import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BINARY_VIEWER_EXTENSIONS, TEXT_VIEWER_EXTENSIONS, shouldTakeOver } from '../src/takeoverRules';
import { EDITABLE_EXTENSIONS, LOSSY_EXTENSIONS, ALWAYS_STREAMED_EXTENSIONS, STREAMED_EXTENSIONS, STREAM_THRESHOLD_BYTES, canStream, isEditable, needsEval } from '../src/formats';

interface PackageJson {
    contributes: { customEditors: { viewType: string; selector: { filenamePattern: string }[] }[]; configuration: { properties: Record<string, { default: unknown; enum?: string[] }> } };
}
const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')) as PackageJson;
const registered = pkg.contributes.customEditors
    .find((e) => e.viewType === 'ultimateViewer.preview')!
    .selector.map((s) => s.filenamePattern.replace('*.', ''));

describe('every registered extension is handled consistently', () => {
    it('registers each extension once', () => {
        expect(new Set(registered).size).toBe(registered.length);
    });

    it.each(registered)('%s is covered by the takeover rules (binary or text, never both)', (ext) => {
        const binary = BINARY_VIEWER_EXTENSIONS.has(ext);
        const text = TEXT_VIEWER_EXTENSIONS.has(ext);
        expect(binary !== text, `${ext} must be in exactly one takeover set`).toBe(true);
    });

    it('the takeover rules name no extension that is not registered', () => {
        for (const ext of [...BINARY_VIEWER_EXTENSIONS, ...TEXT_VIEWER_EXTENSIONS]) expect(registered).toContain(ext);
    });

    it('every editable, lossy and streamed extension is registered', () => {
        for (const ext of [...EDITABLE_EXTENSIONS, ...LOSSY_EXTENSIONS, ...STREAMED_EXTENSIONS]) expect(registered).toContain(ext);
    });
});

describe('editing and streaming by extension and setting', () => {
    const settingCombos = [true, false].flatMap((allowEditing) => [true, false].map((editWordDocuments) => ({ allowEditing, editWordDocuments })));

    it.each(registered.flatMap((ext) => settingCombos.map((s) => [ext, s] as const)))('%s with %j', (ext, s) => {
        const expected = s.allowEditing && EDITABLE_EXTENSIONS.has(ext) && (ext !== 'docx' || s.editWordDocuments);
        expect(isEditable(ext, s)).toBe(expected);
    });

    it('only these extensions can ever be edited', () => {
        const editable = registered.filter((ext) => isEditable(ext, { allowEditing: true, editWordDocuments: true })).sort();
        expect(editable).toEqual(['afm', 'atom', 'csv', 'db', 'db3', 'docx', 'eml', 'gcode', 'gpkg', 'gpx', 'ics', 'ipynb', 'kml', 'markdown', 'mbox', 'md', 'mermaid', 'mmd', 'pdf', 'rss', 's3db', 'sdb', 'sl3', 'sqlite', 'sqlite3', 'svg', 'tsv', 'url', 'vcf', 'xlsx']);
    });

    it('Word is read-only unless the setting is on', () => {
        expect(isEditable('docx', { allowEditing: true, editWordDocuments: false })).toBe(false);
        expect(isEditable('docx', { allowEditing: true, editWordDocuments: true })).toBe(true);
    });

    it.each(registered)('%s streams only from local and remote-workspace files, and only when needed', (ext) => {
        const big = STREAM_THRESHOLD_BYTES + 1;
        for (const scheme of ['file', 'vscode-remote']) {
            expect(canStream(ext, scheme, big)).toBe(STREAMED_EXTENSIONS.has(ext));
            expect(canStream(ext, scheme, 1024)).toBe(ALWAYS_STREAMED_EXTENSIONS.has(ext));
        }
        for (const scheme of ['vscode-vfs', 'vscode-test-web', 'untitled']) expect(canStream(ext, scheme, big)).toBe(false);
    });

    it('always-streamed formats are all streamed formats', () => {
        for (const ext of ALWAYS_STREAMED_EXTENSIONS) expect(STREAMED_EXTENSIONS.has(ext)).toBe(true);
    });

    it('allows unsafe-eval only for spreadsheet formats, never for PDF', () => {
        const withEval = registered.filter((ext) => needsEval(ext)).sort();
        expect(withEval).toEqual(['csv', 'ods', 'tsv', 'xls', 'xlsm', 'xlsx', 'xltm', 'xltx']);
        expect(needsEval('pdf')).toBe(false);
    });
});

describe('takeover by extension, scheme and the user setting', () => {
    const base = { associations: {}, ownViewTypes: ['ultimateViewer.preview', 'ultimateViewer.any'], exempt: false, enabled: true };

    it.each(registered)('%s opened as text on a local file is handed to the viewer', (ext) => {
        expect(shouldTakeOver({ ...base, extension: ext, scheme: 'file', fileName: `sample.${ext}` })).toBe(true);
    });

    it.each(registered)('%s is left alone when takeover is off or the user chose Open as Text', (ext) => {
        expect(shouldTakeOver({ ...base, enabled: false, extension: ext, scheme: 'file', fileName: `sample.${ext}` })).toBe(false);
        expect(shouldTakeOver({ ...base, exempt: true, extension: ext, scheme: 'file', fileName: `sample.${ext}` })).toBe(false);
    });

    it.each(registered)('%s respects a different editor chosen in workbench.editorAssociations', (ext) => {
        const associations = { [`*.${ext}`]: 'someOther.editor' };
        expect(shouldTakeOver({ ...base, associations, extension: ext, scheme: 'file', fileName: `sample.${ext}` })).toBe(false);
    });

    it('ignores schemes it does not know', () => {
        expect(shouldTakeOver({ ...base, extension: 'pdf', scheme: 'ftp', fileName: 'a.pdf' })).toBe(false);
    });
});

describe('settings defaults in package.json', () => {
    it('match the documented defaults', () => {
        const p = pkg.contributes.configuration.properties;
        expect(p['ultimateViewer.maxFileSizeMB'].default).toBe(100);
        expect(p['ultimateViewer.allowEditing'].default).toBe(true);
        expect(p['ultimateViewer.confirmLossySave'].default).toBe(true);
        expect(p['ultimateViewer.editWordDocuments'].default).toBe(false);
        expect(p['ultimateViewer.openFromChatsAndAgents'].default).toBe(true);
        expect(p['ultimateViewer.pageAppearance'].default).toBe('original');
        expect(p['ultimateViewer.autoRefresh'].default).toBe('unlessEdited');
        expect(p['ultimateViewer.review.enabled'].default).toBe(true);
        expect(p['ultimateViewer.review.maxBaselineMB'].default).toBe(50);
        expect(p['ultimateViewer.review.autoShowChip'].default).toBe(true);
        expect(p['ultimateViewer.contentFont'].default).toBe('notoSerif');
        expect(p['ultimateViewer.contentFont'].enum).toEqual(['notoSerif', 'editor']);
        expect(p['ultimateViewer.extract.maxCharacters'].default).toBe(400000);
        expect(p['ultimateViewer.extract.timeoutSeconds'].default).toBe(30);
        expect(p['ultimateViewer.extract.includeComments'].default).toBe(true);
        expect(p['ultimateViewer.ai.enabled'].default).toBe(true);
        expect(p['ultimateViewer.ai.defaultTarget'].default).toBe('');
        expect(p['ultimateViewer.ai.confirmBeforeSend'].default).toBe(true);
        expect(p['ultimateViewer.ai.maxChars'].default).toBe(20000);
        expect(p['ultimateViewer.ai.customTargets'].default).toEqual([]);
        expect(p['ultimateViewer.ai.allowAutoRun'].default).toBe(false);
        expect(p['ultimateViewer.links.enabled'].default).toBe(true);
        expect(p['ultimateViewer.links.copyFormat'].default).toBe('path');
        expect(p['ultimateViewer.hiddenContent.autoScan'].default).toBe('badge');
        expect(p['ultimateViewer.agentTools.enabled'].default).toBe(true);
        expect(p['ultimateViewer.agentTools.mcpAutoRegister'].default).toBe(false);
        expect(p['ultimateViewer.agentTools.allowSensitiveFiles'].default).toBe(false);
        expect(p['ultimateViewer.pdf.defaultZoom'].default).toBe('actual');
        expect(p['ultimateViewer.pdf.defaultSidebar'].default).toBe('none');
        expect(p['ultimateViewer.pdf.scrollMode'].default).toBe('vertical');
        expect(p['ultimateViewer.pdf.spreadMode'].default).toBe('none');
        expect(Object.keys(p)).toHaveLength(36);
        expect(p['ultimateViewer.ai.conversation'].default).toBe('current');
        expect(p['ultimateViewer.ai.conversation'].enum).toEqual(['current', 'new']);
    });
});
