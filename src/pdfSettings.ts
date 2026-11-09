import * as vscode from 'vscode';

/** How a PDF opens: the zoom, the sidebar and the page layout. Each can be set per folder (resource scope). */
export interface PdfViewSettings {
    zoom: string;
    sidebar: string;
    scroll: string;
    spread: string;
}

const ALLOWED = {
    zoom: ['actual', 'fitWidth', 'fitPage', '75', '125', '150', '200'],
    sidebar: ['none', 'thumbnails', 'outline'],
    scroll: ['vertical', 'horizontal', 'wrapped', 'page'],
    spread: ['none', 'odd', 'even'],
} as const;

function pick(value: unknown, allowed: readonly string[]): string {
    return typeof value === 'string' && allowed.includes(value) ? value : allowed[0];
}

/** Turns raw setting values into a valid set; anything unknown becomes the default (the first allowed value). */
export function parsePdfViewSettings(raw: Partial<Record<keyof PdfViewSettings, unknown>>): PdfViewSettings {
    return {
        zoom: pick(raw.zoom, ALLOWED.zoom),
        sidebar: pick(raw.sidebar, ALLOWED.sidebar),
        scroll: pick(raw.scroll, ALLOWED.scroll),
        spread: pick(raw.spread, ALLOWED.spread),
    };
}

/** Reads the PDF view settings as they apply to the folder that holds the file. */
export function readPdfViewSettings(resource: vscode.Uri): PdfViewSettings {
    const config = vscode.workspace.getConfiguration('ultimateViewer', resource);
    return parsePdfViewSettings({
        zoom: config.get('pdf.defaultZoom'),
        sidebar: config.get('pdf.defaultSidebar'),
        scroll: config.get('pdf.scrollMode'),
        spread: config.get('pdf.spreadMode'),
    });
}
