import * as vscode from 'vscode';
import { buildFileLink, buildOpenUri } from './linkUri';
import { type Location, locationKind } from './location';
import type { Logger } from './logger';
import { readSettings } from './settings';

/** The path to write in a link: relative to its workspace folder when the file is inside one, otherwise the full path. */
export function linkPathFor(uri: vscode.Uri): string {
    if (vscode.workspace.getWorkspaceFolder(uri)) return vscode.workspace.asRelativePath(uri, false).replace(/\\/g, '/');
    return uri.scheme === 'file' ? uri.fsPath.replace(/\\/g, '/') : uri.path;
}

/** The text to put on the clipboard for a place in a file, in the format the settings choose. */
export function linkTextFor(uri: vscode.Uri, location: Location, format: 'path' | 'uri' | 'both'): string {
    const path = linkPathFor(uri);
    const short = buildFileLink(path, location);
    const full = buildOpenUri(vscode.env.uriScheme, path, location);
    return format === 'uri' ? full : format === 'both' ? `${short}\n${full}` : short;
}

/** Copies a link to a place in a file and says so in the status bar. Returns the text copied. Only the kind of place is logged. */
export async function copyPlaceLink(uri: vscode.Uri, location: Location, logger: Logger): Promise<string> {
    const text = linkTextFor(uri, location, readSettings().copyLinkFormat);
    await vscode.env.clipboard.writeText(text);
    vscode.window.setStatusBarMessage(vscode.l10n.t('Link copied'), 3000);
    logger.info(`Copied a link to a ${locationKind(location) ?? 'place'} place.`);
    return text.length > 160 ? text.slice(0, 157) + '...' : text.split('\n')[0];
}
