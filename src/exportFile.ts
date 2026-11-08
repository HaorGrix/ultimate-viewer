import * as vscode from 'vscode';
import type { ExportFormat } from './messages';

const FILTER_LABELS: Record<ExportFormat, string> = {
    html: 'HTML page',
    pdf: 'PDF document',
    docx: 'Word document',
    csv: 'CSV file',
    svg: 'SVG image',
    json: 'JSON file',
    md: 'Markdown file',
};

export type ExportOutcome = { type: 'exportSaved'; name: string } | { type: 'exportCancelled' };

/**
 * Asks the user where to put an exported file and writes it. The webview cannot download files itself, so every
 * export (Markdown to HTML, PDF or Word) comes through here. The suggested location is next to the source file.
 */
export async function saveExport(source: vscode.Uri, name: string, format: ExportFormat, data: Uint8Array): Promise<ExportOutcome> {
    const target = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.joinPath(source, '..', name),
        filters: { [FILTER_LABELS[format]]: [format] },
        saveLabel: 'Export',
    });
    if (!target) return { type: 'exportCancelled' };
    await vscode.workspace.fs.writeFile(target, data);
    const saved = target.path.split('/').pop() ?? name;
    return { type: 'exportSaved', name: saved };
}
