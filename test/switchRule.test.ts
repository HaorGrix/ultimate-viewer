import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { planExtensionChoice } from '../src/typeOptOut';
import { sanitizeAppName, MAX_APP_NAME } from '../src/appName';
import { parseWebviewMessage } from '../src/messages';
// @ts-expect-error plain ESM script helper without type declarations
import { buildWhen, expectedWhen, registeredExtensions, SWITCH_COMMANDS } from '../scripts/lib/switchWhen.mjs';

interface MenuEntry { command: string; when?: string }
interface PackageJson {
    contributes: {
        customEditors: { viewType: string; selector: { filenamePattern: string }[] }[];
        commands: { command: string; title: string }[];
        menus: Record<string, MenuEntry[]>;
    };
}
const root = join(__dirname, '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as PackageJson;
const nls = JSON.parse(readFileSync(join(root, 'package.nls.json'), 'utf8')) as Record<string, string>;
const editorName = createRequire(__filename)('../src/webview/editorName.js') as { clean(v: unknown): string; openLabel(app: unknown, t: (k: string, v?: Record<string, string>) => string): string };

describe('the Open in FileGrix when clause', () => {
    it('is built from the selector list and does not drift', () => {
        const expected = expectedWhen(pkg) as string;
        const entries = Object.values(pkg.contributes.menus).flat().filter((e) => (SWITCH_COMMANDS as string[]).includes(e.command));
        expect(entries.length).toBeGreaterThanOrEqual(3);
        for (const entry of entries) expect(entry.when, entry.command).toBe(expected);
    });

    it('the check script agrees', () => {
        expect(spawnSync(process.execPath, [join(root, 'scripts', 'sync-switch-when.mjs'), '--check']).status).toBe(0);
    });

    it('matches exactly the registered extensions', () => {
        const when = buildWhen(registeredExtensions(pkg)) as string;
        const re = new RegExp(/resourceFilename =~ \/(.*)\/i$/.exec(when)![1], 'i');
        for (const ext of registeredExtensions(pkg) as string[]) expect(re.test(`file.${ext}`), ext).toBe(true);
        for (const name of ['a.unknownext', 'pdf', 'a.pdfx', 'a.xlsxx', 'a.tsx2']) expect(re.test(name), name).toBe(false);
        for (const name of ['a.ts', 'a.json', 'a.txt']) expect(re.test(name), name).toBe(true);
        expect(re.test('Report.PDF')).toBe(true);
    });

    it('changes when a selector is added', () => {
        const more = { contributes: { customEditors: [{ viewType: 'ultimateViewer.preview', selector: [{ filenamePattern: '*.pdf' }, { filenamePattern: '*.zzz' }] }, { viewType: 'ultimateViewer.text', selector: [{ filenamePattern: '*.yyy' }] }, { viewType: 'ultimateViewer.html', selector: [{ filenamePattern: '*.html' }] }] } };
        expect(expectedWhen(more)).toContain('zzz');
        expect(expectedWhen(more)).toContain('yyy');
    });

    it('every switch command has a %key% title in package.nls.json', () => {
        for (const id of ['openInTextEditor', 'openInFileGrix', 'alwaysUseTextEditor', 'alwaysUseFileGrix']) {
            const command = pkg.contributes.commands.find((c) => c.command === `ultimateViewer.${id}`);
            expect(command, id).toBeDefined();
            expect(command!.title).toBe(`%ultimateViewer.${id}.title%`);
            expect(nls[`ultimateViewer.${id}.title`]).toBeTruthy();
        }
    });
});

describe('remembering the editor for one extension', () => {
    const registered = ['pdf', 'md'];
    const any = 'ultimateViewer.any';
    it('sends a registered extension to the text editor', () => {
        const plan = planExtensionChoice({ '*.foo': 'x' }, 'pdf', 'text', registered, any);
        expect(plan).toMatchObject({ pattern: '*.pdf', before: undefined, after: 'default' });
        expect(plan.next).toEqual({ '*.foo': 'x', '*.pdf': 'default' });
    });
    it('FileGrix for a registered extension removes the text-editor entry only', () => {
        expect(planExtensionChoice({ '*.pdf': 'default', '*.foo': 'x' }, 'pdf', 'filegrix', registered, any).next).toEqual({ '*.foo': 'x' });
    });
    it('FileGrix for any other extension names the any-file editor', () => {
        expect(planExtensionChoice({}, 'log', 'filegrix', registered, any)).toMatchObject({ after: any, next: { '*.log': any } });
    });
    it('does not change the input', () => {
        const current = { '*.pdf': 'default' };
        planExtensionChoice(current, 'pdf', 'filegrix', registered, any);
        expect(current).toEqual({ '*.pdf': 'default' });
    });
});

describe('the editor name in the button', () => {
    const t = (key: string, vars?: Record<string, string>): string => key.replace(/\{(\w+)\}/g, (m, n: string) => vars?.[n] ?? m);
    it('names the running editor', () => expect(editorName.openLabel('Antigravity', t)).toBe('Open in Antigravity editor'));
    it('falls back when the name is empty or not text', () => {
        for (const bad of ['', '   ', undefined, 7, null]) expect(editorName.openLabel(bad, t)).toBe('Open in the text editor');
    });
    it('strips markup and limits the length on both sides', () => {
        expect(sanitizeAppName('<b>Cur"sor</b>\n')).toBe('bCursor/b');
        expect(sanitizeAppName('x'.repeat(500))).toHaveLength(MAX_APP_NAME);
        expect(editorName.clean('y'.repeat(500))).toHaveLength(MAX_APP_NAME);
        expect(sanitizeAppName(42)).toBe('');
    });
});

describe('switch messages from the page', () => {
    it.each(['openInTextEditor', 'rememberTextEditor'])('%s is accepted without a payload', (type) => {
        expect(parseWebviewMessage({ type }, 10)).toEqual({ type });
    });
});
