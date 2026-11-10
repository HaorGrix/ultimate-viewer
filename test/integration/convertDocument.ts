import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import type { Tdd } from './askAi';

export interface ConvertApi {
    testing: {
        dispatch(uri: vscode.Uri, message: unknown): Promise<void>;
        converter: {
            setConfirm(confirm: ((title: string, notes: readonly string[]) => PromiseLike<boolean>) | undefined): void;
            setPicker(pick: ((suggested: vscode.Uri, format: string) => PromiseLike<vscode.Uri | undefined>) | undefined): void;
        };
    };
}

interface Shared {
    activateApi: () => Promise<ConvertApi>;
    openWithViewer: (name: string) => Promise<vscode.Tab | undefined>;
    closeAll: () => Promise<void>;
    uri: (name: string) => vscode.Uri;
}

/** Host side of document conversion: the loss dialog, the worker extraction, and the Save dialog. */
export function registerConvertSuite(g: Tdd, shared: Shared): void {
    g.suite('Document conversion in the real editor', () => {
        const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'uv-convert-'));

        g.teardown(() => {
            void shared.activateApi().then((api) => { api.testing.converter.setConfirm(undefined); api.testing.converter.setPicker(undefined); });
        });

        for (const [file, target] of [['report.pdf', 'md'], ['sales.xlsx', 'md'], ['deck.pptx', 'txt']] as const) {
            g.test(`${file} converts to ${target} through the Save dialog after the loss is shown`, async () => {
                await shared.closeAll();
                const api = await shared.activateApi();
                await shared.openWithViewer(file);
                const out = vscode.Uri.file(path.join(folder, `${file}.${target}`));
                const shown: { title: string; notes: readonly string[] }[] = [];
                api.testing.converter.setConfirm(async (title, notes) => { shown.push({ title, notes }); return true; });
                api.testing.converter.setPicker(async (suggested, format) => {
                    assert.strictEqual(format, target);
                    assert.strictEqual(path.dirname(suggested.fsPath), path.dirname(shared.uri(file).fsPath), 'suggested next to the source, not written there');
                    return out;
                });
                await api.testing.dispatch(shared.uri(file), { type: 'convertDocument', target, destination: 'save' });
                assert.strictEqual(shown.length, 1, 'the loss was shown once');
                assert.ok(shown[0].notes.length > 0, 'the loss list is not empty');
                const text = fs.readFileSync(out.fsPath, 'utf8');
                assert.ok(text.trim().length > 20, 'the converted file has text');
                assert.ok(text.endsWith('\n'));
                await shared.closeAll();
            });
        }

        g.test('declining the loss dialog writes nothing and never reaches the Save dialog', async () => {
            await shared.closeAll();
            const api = await shared.activateApi();
            await shared.openWithViewer('report.pdf');
            let picked = 0;
            api.testing.converter.setConfirm(async () => false);
            api.testing.converter.setPicker(async () => { picked++; return undefined; });
            await api.testing.dispatch(shared.uri('report.pdf'), { type: 'convertDocument', target: 'md', destination: 'save' });
            assert.strictEqual(picked, 0);
            await shared.closeAll();
        });

        g.test('cancelling the Save dialog writes nothing, and an invalid request is dropped', async () => {
            await shared.closeAll();
            const api = await shared.activateApi();
            await shared.openWithViewer('report.pdf');
            let picked = 0;
            let confirmed = 0;
            api.testing.converter.setConfirm(async () => { confirmed++; return true; });
            api.testing.converter.setPicker(async () => { picked++; return undefined; });
            await api.testing.dispatch(shared.uri('report.pdf'), { type: 'convertDocument', target: 'md', destination: 'save' });
            assert.strictEqual(picked, 1);
            await api.testing.dispatch(shared.uri('report.pdf'), { type: 'convertDocument', target: 'exe', destination: 'save' });
            assert.strictEqual(confirmed, 1, 'the invalid request never reached the converter');
            await shared.closeAll();
        });
    });
}
