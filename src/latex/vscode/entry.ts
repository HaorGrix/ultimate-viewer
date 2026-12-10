import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import * as vscode from 'vscode';
import type { Logger } from '../../logger';
import type { LatexDiagnostic } from '../diagnostics';
import { chooseEngine, findExecutable, installHint } from '../engine';
import { type BuildResult, runBuild } from '../compiler';
import { bibliographyFiles, findRoot, projectFiles, type ProjectFs } from '../project';
import { checkProject, outline, wordCount } from '../analysis';
import { forwardSearch, inverseSearch, readSyncTexFile, type SyncIndex } from '../synctex';
import { readLatexSettings } from './settings';

const PDF_VIEW_TYPE = 'ultimateViewer.preview';
const LATEX_EXTENSIONS = /\.(tex|ltx|latex)$/i;

export function isLatexDocument(document: vscode.TextDocument): boolean {
    return document.uri.scheme === 'file' && (LATEX_EXTENSIONS.test(document.fileName) || document.languageId === 'latex' || document.languageId === 'tex');
}

/** Reads project files, preferring the editor's unsaved text so a build sees what the author sees. */
const projectFs: ProjectFs = {
    read(path) {
        const open = vscode.workspace.textDocuments.find((d) => d.uri.scheme === 'file' && d.uri.fsPath === path);
        if (open) return open.getText();
        try { return readFileSync(path, 'utf8'); } catch { return undefined; }
    },
    list(dir) {
        try { return readdirSync(dir); } catch { return []; }
    },
};

const SEVERITY: Record<LatexDiagnostic['severity'], vscode.DiagnosticSeverity> = {
    error: vscode.DiagnosticSeverity.Error,
    warning: vscode.DiagnosticSeverity.Warning,
    info: vscode.DiagnosticSeverity.Information,
};

/** Desktop only. Loaded by src/latexLoader.ts from dist/latex/register.js, never bundled into the web build. */
export function activateLatex(context: vscode.ExtensionContext, logger: Logger): void {
    const problems = vscode.languages.createDiagnosticCollection('FileGrix LaTeX');
    const output = vscode.window.createOutputChannel('FileGrix LaTeX');
    const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
    status.command = 'ultimateViewer.latex.showLog';
    const running = new Map<string, AbortController>();
    const queued = new Set<string>();
    let lastPdf: string | undefined;
    const lastPdfByRoot = new Map<string, string>();

    const loadSyncIndex = (pdf: string): SyncIndex | undefined => {
        try { return readSyncTexFile(readFileSync(pdf.replace(/\.pdf$/i, '.synctex.gz'))); } catch (error) { logger.warn(`SyncTeX data could not be read: ${error instanceof Error ? error.message : String(error)}`); return undefined; }
    };

    const setStatus = (text: string, tooltip: string, error = false): void => {
        status.text = text;
        status.tooltip = tooltip;
        status.backgroundColor = error ? new vscode.ThemeColor('statusBarItem.errorBackground') : undefined;
        status.show();
    };

    /** Label, citation and bibliography checks over the whole paper. They run without TeX, so they also work when the build fails. */
    const projectChecks = (rootFile: string): LatexDiagnostic[] => {
        const rootDir = dirname(rootFile);
        const files = projectFiles(rootFile, projectFs);
        const sources = files.map((file) => ({ file, text: projectFs.read(file) ?? '' }));
        const bibPaths = new Set(sources.flatMap((s) => bibliographyFiles(s.text, rootDir)));
        const bibs = [...bibPaths].flatMap((file) => { const text = projectFs.read(file); return text === undefined ? [] : [{ file, text }]; });
        return checkProject(sources, bibs);
    };

    const publish = (rootFile: string, result: BuildResult): void => {
        problems.clear();
        const rootDir = dirname(rootFile);
        const byFile = new Map<string, vscode.Diagnostic[]>();
        for (const d of [...result.diagnostics, ...projectChecks(rootFile)]) {
            const path = !d.file ? rootFile : isAbsolute(d.file) ? d.file : resolve(rootDir, d.file);
            const document = vscode.workspace.textDocuments.find((t) => t.uri.fsPath === path);
            const first = Math.max(0, d.line - 1);
            const last = Math.max(first, d.endLine - 1);
            const range = document && d.line > 0
                ? new vscode.Range(first, 0, Math.min(last, document.lineCount - 1), document.lineAt(Math.min(last, document.lineCount - 1)).text.length)
                : new vscode.Range(first, 0, last, 200);
            const diagnostic = new vscode.Diagnostic(range, d.message, SEVERITY[d.severity]);
            diagnostic.source = 'FileGrix LaTeX';
            const list = byFile.get(path) ?? [];
            list.push(diagnostic);
            byFile.set(path, list);
        }
        for (const [path, list] of byFile) problems.set(vscode.Uri.file(path), list);
    };

    const showPreview = async (pdf: string, focus: boolean): Promise<void> => {
        const target = vscode.Uri.file(pdf);
        const open = vscode.window.tabGroups.all.flatMap((g) => g.tabs).some((tab) => (tab.input as { uri?: vscode.Uri } | undefined)?.uri?.fsPath === pdf);
        if (open && !focus) return;
        await vscode.commands.executeCommand('vscode.openWith', target, PDF_VIEW_TYPE, { viewColumn: vscode.ViewColumn.Beside, preserveFocus: !focus });
    };

    const build = async (document: vscode.TextDocument, options: { preview: boolean; focusPreview: boolean }): Promise<BuildResult | undefined> => {
        if (!vscode.workspace.isTrusted) {
            void vscode.window.showWarningMessage(vscode.l10n.t('Building LaTeX runs a program on this computer. Trust this workspace first.'));
            return undefined;
        }
        const settings = readLatexSettings();
        const rootFile = findRoot(document.uri.fsPath, projectFs);
        if (!rootFile) {
            void vscode.window.showWarningMessage(vscode.l10n.t('This file is not a complete paper and no main file was found. Add "% !TEX root = main.tex" at the top, or open the main .tex file.'));
            return undefined;
        }
        const engine = chooseEngine(settings.engine, (name) => findExecutable(name, process.env.PATH));
        if (!engine) {
            const message = vscode.l10n.t('No LaTeX engine was found. {0}', installHint(process.platform));
            setStatus('$(warning) LaTeX: no engine', message, true);
            void vscode.window.showWarningMessage(message);
            return undefined;
        }
        running.get(rootFile)?.abort();
        const controller = new AbortController();
        running.set(rootFile, controller);
        setStatus('$(sync~spin) LaTeX: building', vscode.l10n.t('Building {0} with {1}', basename(rootFile), engine.id));
        output.appendLine(`--- ${new Date().toLocaleTimeString()} building ${rootFile} with ${engine.id}`);
        try {
            const result = await runBuild({
                engine,
                mainFile: rootFile,
                outDir: join(dirname(rootFile), settings.outputFolder),
                timeoutMs: settings.timeoutMs,
                signal: controller.signal,
                onOutput: (chunk) => output.append(chunk),
            });
            if (result.cancelled) return result;
            publish(rootFile, result);
            const errors = result.diagnostics.filter((d) => d.severity === 'error').length;
            const warnings = result.diagnostics.filter((d) => d.severity === 'warning').length;
            const seconds = (result.durationMs / 1000).toFixed(1);
            if (result.timedOut) setStatus('$(error) LaTeX: timed out', vscode.l10n.t('The build ran longer than the limit and was stopped.'), true);
            else if (result.ok) setStatus(`$(check) LaTeX: ${seconds}s${warnings ? `, ${warnings} warning${warnings === 1 ? '' : 's'}` : ''}`, vscode.l10n.t('Built {0}. Click for the build log.', basename(rootFile)));
            else setStatus(`$(error) LaTeX: ${errors} error${errors === 1 ? '' : 's'}`, vscode.l10n.t('The build failed. Click for the build log.'), true);
            logger.info(`LaTeX build of ${basename(rootFile)} with ${engine.id}: ${result.ok ? 'ok' : 'failed'} in ${seconds}s, ${errors} errors, ${warnings} warnings.`);
            if (result.pdf) {
                lastPdf = result.pdf;
                lastPdfByRoot.set(rootFile, result.pdf);
                if (options.preview) await showPreview(result.pdf, options.focusPreview);
            } else if (!result.ok) {
                void vscode.commands.executeCommand('workbench.actions.view.problems');
            }
            return result;
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            setStatus('$(error) LaTeX: could not start', message, true);
            logger.error('LaTeX engine could not be started.', error);
            void vscode.window.showErrorMessage(vscode.l10n.t('The LaTeX engine could not be started: {0}', message));
            return undefined;
        } finally {
            if (running.get(rootFile) === controller) running.delete(rootFile);
            if (queued.delete(rootFile)) void build(document, { preview: options.preview, focusPreview: false });
        }
    };

    const activeLatexDocument = (): vscode.TextDocument | undefined => {
        const document = vscode.window.activeTextEditor?.document;
        return document && isLatexDocument(document) ? document : undefined;
    };

    const runCommand = async (focus: boolean): Promise<void> => {
        const document = activeLatexDocument();
        if (!document) {
            void vscode.window.showInformationMessage(vscode.l10n.t('Open a .tex file first.'));
            return;
        }
        if (document.isDirty) await document.save();
        await build(document, { preview: true, focusPreview: focus });
    };

    context.subscriptions.push(
        problems, output, status,
        vscode.commands.registerCommand('ultimateViewer.latex.build', () => runCommand(false)),
        vscode.commands.registerCommand('ultimateViewer.latex.preview', () => runCommand(true)),
        vscode.commands.registerCommand('ultimateViewer.latex.stop', () => { for (const c of running.values()) c.abort(); running.clear(); setStatus('$(circle-slash) LaTeX: stopped', vscode.l10n.t('The build was stopped.')); }),
        vscode.commands.registerCommand('ultimateViewer.latex.showLog', () => output.show(true)),
        vscode.commands.registerCommand('ultimateViewer.latex.clean', () => {
            const document = activeLatexDocument();
            const root = document && findRoot(document.uri.fsPath, projectFs);
            if (!root) return;
            rmSync(join(dirname(root), readLatexSettings().outputFolder), { recursive: true, force: true });
            problems.clear();
            setStatus('$(trash) LaTeX: cleaned', vscode.l10n.t('The build folder was removed.'));
        }),
        vscode.commands.registerCommand('ultimateViewer.latex.wordCount', () => {
            const document = activeLatexDocument();
            const root = document && findRoot(document.uri.fsPath, projectFs);
            if (!document || !root) { void vscode.window.showInformationMessage(vscode.l10n.t('Open a .tex file first.')); return; }
            const files = projectFiles(root, projectFs);
            const counts = files.map((file) => ({ file, words: wordCount(projectFs.read(file) ?? '') }));
            const total = counts.reduce((sum, c) => sum + c.words, 0);
            const detail = counts.length > 1 ? counts.map((c) => `${basename(c.file)}: ${c.words}`).join(', ') : '';
            void vscode.window.showInformationMessage(vscode.l10n.t('{0}: {1} words{2}', basename(root), total.toLocaleString(), detail ? ` (${detail})` : ''));
        }),
        vscode.languages.registerDocumentSymbolProvider({ scheme: 'file', pattern: '**/*.{tex,ltx,latex}' }, {
            provideDocumentSymbols(document) {
                const items = outline(document.getText());
                return items.map((item, index) => {
                    const next = items.slice(index + 1).find((later) => later.level <= item.level);
                    const end = Math.max(item.line, (next ? next.line - 1 : document.lineCount) - 1);
                    return new vscode.DocumentSymbol(item.title || '(untitled)', '', vscode.SymbolKind.String,
                        new vscode.Range(item.line - 1, 0, Math.min(end, document.lineCount - 1), 0), new vscode.Range(item.line - 1, 0, item.line - 1, document.lineAt(item.line - 1).text.length));
                });
            },
        }),
        vscode.commands.registerCommand('ultimateViewer.latex.syncToPdf', async () => {
            const editor = vscode.window.activeTextEditor;
            const document = editor && isLatexDocument(editor.document) ? editor.document : undefined;
            const root = document && findRoot(document.uri.fsPath, projectFs);
            if (!editor || !document || !root) { void vscode.window.showInformationMessage(vscode.l10n.t('Open a .tex file first.')); return; }
            const pdf = lastPdfByRoot.get(root) ?? join(dirname(root), readLatexSettings().outputFolder, `${basename(root).replace(/\.tex$/i, '')}.pdf`);
            const index = loadSyncIndex(pdf);
            const hit = index && forwardSearch(index, document.uri.fsPath, editor.selection.active.line + 1);
            if (!hit) { void vscode.window.showInformationMessage(vscode.l10n.t('Build the paper first. FileGrix cannot find this line in the PDF yet.')); return; }
            await vscode.commands.executeCommand('ultimateViewer.openAt', { path: pdf, location: { page: hit.page, rect: [hit.x, hit.y, hit.w, hit.h] } });
        }),
        vscode.commands.registerCommand('ultimateViewer.latex.syncFromPdf', async (args?: { pdf?: unknown; page?: unknown; x?: unknown; y?: unknown }) => {
            if (!args || typeof args.pdf !== 'string' || typeof args.page !== 'number' || typeof args.x !== 'number' || typeof args.y !== 'number') return;
            const index = loadSyncIndex(args.pdf);
            const hit = index && inverseSearch(index, args.page, args.x, args.y);
            if (!hit) return;
            const target = isAbsolute(hit.file) ? hit.file : resolve(dirname(args.pdf), '..', hit.file);
            const uri = vscode.Uri.file(target);
            const shown = vscode.window.visibleTextEditors.find((e) => e.document.uri.fsPath === uri.fsPath);
            const position = new vscode.Position(Math.max(0, hit.line - 1), 0);
            await vscode.window.showTextDocument(uri, { viewColumn: shown?.viewColumn ?? vscode.ViewColumn.One, selection: new vscode.Range(position, position), preserveFocus: false });
            vscode.window.activeTextEditor?.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
        }),
        vscode.commands.registerCommand('ultimateViewer.latex.openPdf', async () => { if (lastPdf) await showPreview(lastPdf, true); }),
        vscode.workspace.onDidSaveTextDocument((document) => {
            if (!isLatexDocument(document) || !readLatexSettings().buildOnSave) return;
            const root = findRoot(document.uri.fsPath, projectFs);
            if (!root) return;
            if (running.has(root)) { queued.add(root); running.get(root)?.abort(); return; }
            void build(document, { preview: readLatexSettings().openPreviewAfterBuild, focusPreview: false });
        }),
        vscode.window.onDidChangeActiveTextEditor((editor) => {
            if (editor && isLatexDocument(editor.document)) status.show(); else status.hide();
        })
    );
}
