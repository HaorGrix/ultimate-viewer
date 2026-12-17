import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { gzipSync } from 'zlib';
import * as vscode from 'vscode';
import type { Tdd } from './askAi';

const SAMPLES = path.resolve(__dirname, '..', '..', 'test', 'e2e', 'samples');
const LATEX_COMMANDS = ['build', 'preview', 'stop', 'showLog', 'clean', 'openPdf', 'wordCount', 'syncToPdf', 'syncFromPdf'].map((c) => `ultimateViewer.latex.${c}`);

/** A stand-in for latexmk: writes a PDF, a log with one error on line 3 and SyncTeX data, then fails like TeX does. */
function writeFakeLatexmk(dir: string, tex: string): string {
    const script = path.join(dir, 'latexmk');
    const log = '(paper.tex\\n! Undefined control sequence.\\nl.3 Hello \\\\foo\\n              {bar}\\n)\\n';
    fs.writeFileSync(script, [
        '#!/bin/sh',
        'for a in "$@"; do case "$a" in -outdir=*) out="${a#-outdir=}";; esac; done',
        'mkdir -p "$out"',
        `cp "${path.join(SAMPLES, 'report.pdf')}" "$out/paper.pdf"`,
        `printf '${log}' > "$out/paper.log"`,
        `cp "${path.join(dir, 'paper.synctex')}" "$out/paper.synctex.gz"`,
        'exit 1',
        '',
    ].join('\n'), { mode: 0o755 });
    fs.writeFileSync(path.join(dir, 'paper.synctex'), gzipSync(Buffer.from([
        'SyncTeX Version:1', `Input:1:${tex}`, 'Output:pdf', 'Magnification:1000', 'Unit:1', 'X Offset:0', 'Y Offset:0', 'Content:',
        '{1', '(1,3:6553600,13107200:3276800,500000,100000', ')', '',
    ].join('\n'))));
    return script;
}

async function waitFor<T>(what: string, read: () => T | undefined, ms = 20000): Promise<T> {
    const end = Date.now() + ms;
    for (;;) {
        const value = read();
        if (value !== undefined) return value;
        if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
}

export function registerLatexSuite(g: Tdd, closeAll: () => Promise<void>): void {
    // The stand-in latexmk is a POSIX shell script, which Windows cannot run as an executable. The engine lookup, build plan and
    // diagnostics are covered by the unit tests on every platform.
    if (process.platform === 'win32') return;
    g.suite('LaTeX papers in the real editor', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fg-latex-int-'));
        const tex = path.join(dir, 'paper.tex');
        const savedPath = process.env.PATH;

        g.suiteSetup(() => {
            fs.writeFileSync(tex, '\\documentclass{article}\n\\begin{document}\nHello \\foo{bar}\n\\end{document}\n');
            const script = writeFakeLatexmk(dir, tex);
            process.env.PATH = `${path.dirname(script)}${path.delimiter}${savedPath ?? ''}`;
        });

        g.suiteSetup(async () => { await vscode.extensions.all.find((e) => e.id.endsWith('.ultimate-viewer'))?.activate(); });

        g.teardown(async () => { await closeAll(); });

        g.suiteTeardown(() => {
            process.env.PATH = savedPath;
            fs.rmSync(dir, { recursive: true, force: true });
        });

        g.test('registers every LaTeX command', async () => {
            const commands = await vscode.commands.getCommands(true);
            for (const id of LATEX_COMMANDS) assert.ok(commands.includes(id), `${id} registered`);
        });

        g.test('building puts the error on its line and shows the PDF beside the source', async () => {
            const document = await vscode.workspace.openTextDocument(tex);
            await vscode.window.showTextDocument(document);
            await vscode.commands.executeCommand('ultimateViewer.latex.preview');
            const diagnostics = await waitFor('the error', () => {
                const list = vscode.languages.getDiagnostics(vscode.Uri.file(tex)).filter((d) => d.source === 'FileGrix LaTeX' && d.severity === vscode.DiagnosticSeverity.Error);
                return list.length > 0 ? list : undefined;
            });
            assert.strictEqual(diagnostics[0].range.start.line, 2, 'error is on line 3');
            assert.ok(diagnostics[0].message.includes('Unknown command'), diagnostics[0].message);
            const pdf = await waitFor('the PDF tab', () => vscode.window.tabGroups.all.flatMap((group) => group.tabs).find((tab) => (tab.input as { uri?: vscode.Uri; viewType?: string } | undefined)?.viewType === 'ultimateViewer.preview'));
            assert.ok((pdf.input as { uri: vscode.Uri }).uri.fsPath.endsWith('paper.pdf'));
        });

        g.test('a click on the PDF opens the source line that made that spot', async () => {
            await vscode.commands.executeCommand('workbench.action.closeAllEditors');
            const pdf = path.join(dir, '.filegrix-build', 'paper.pdf');
            assert.ok(fs.existsSync(pdf), 'the earlier build wrote the PDF');
            await vscode.commands.executeCommand('ultimateViewer.latex.syncFromPdf', { pdf, page: 1, x: 110, y: 195 });
            const editor = await waitFor('the source editor', () => vscode.window.activeTextEditor?.document.uri.fsPath === tex ? vscode.window.activeTextEditor : undefined);
            assert.strictEqual(editor.selection.active.line, 2);
        });

        g.test('a file that is not a paper gets a message, not a build', async () => {
            const loose = path.join(dir, 'part.tex');
            fs.writeFileSync(loose, 'only text, no document class\n');
            const document = await vscode.workspace.openTextDocument(loose);
            await vscode.window.showTextDocument(document);
            const before = fs.existsSync(path.join(dir, '.filegrix-build', 'part.pdf'));
            await vscode.commands.executeCommand('ultimateViewer.latex.build');
            assert.strictEqual(fs.existsSync(path.join(dir, '.filegrix-build', 'part.pdf')), before);
        });
    });
}
