import * as vscode from 'vscode';

/** Chooses a file to add to a cut. The editor's Open dialog by default; the real-editor tests replace it because they cannot click a dialog. */
export type MediaSourcePicker = (kind: 'video' | 'audio') => PromiseLike<vscode.Uri | undefined>;

const VIDEO_FILTERS: Record<string, string[]> = { 'MP4, MOV and M4A': ['mp4', 'm4v', 'mov', 'm4a'] };

export const showOpenDialogForMedia: MediaSourcePicker = async (kind) => {
    const picked = await vscode.window.showOpenDialog({
        canSelectMany: false,
        canSelectFiles: true,
        canSelectFolders: false,
        openLabel: kind === 'audio' ? vscode.l10n.t('Use this sound') : vscode.l10n.t('Add this clip'),
        filters: VIDEO_FILTERS,
    });
    return picked?.[0];
};

export type MediaSourceOutcome =
    | { type: 'mediaSourcePicked'; id: number; token: string; name: string; size: number }
    | { type: 'mediaSourceCancelled'; id: number }
    | { type: 'mediaSourceRefused'; id: number; reason: string };

export type MediaBytesOutcome =
    | { type: 'mediaSourceBytes'; id: number; data: Uint8Array }
    | { type: 'mediaSourceFailed'; id: number; reason: string };

function newToken(): string {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The files a person added to the cut of one video. The page never names a path: it holds a token that only this object
 * hands out for a file the person chose in the Open dialog, so a page can read nothing but those files, and only as bytes.
 */
export class MediaSources {
    private readonly files = new Map<string, vscode.Uri>();

    async pick(id: number, kind: 'video' | 'audio', pick: MediaSourcePicker = showOpenDialogForMedia): Promise<MediaSourceOutcome> {
        const uri = await pick(kind);
        if (!uri) return { type: 'mediaSourceCancelled', id };
        const name = uri.path.split('/').pop() ?? '';
        if (name === '') return { type: 'mediaSourceRefused', id, reason: vscode.l10n.t('The chosen item has no file name.') };
        const stat = await vscode.workspace.fs.stat(uri);
        if (stat.type & vscode.FileType.Directory) return { type: 'mediaSourceRefused', id, reason: vscode.l10n.t('Folders cannot be added. Choose a single file.') };
        if (stat.size === 0) return { type: 'mediaSourceRefused', id, reason: vscode.l10n.t('That file is empty.') };
        const token = newToken();
        this.files.set(token, uri);
        return { type: 'mediaSourcePicked', id, token, name, size: stat.size };
    }

    /** The file a token stands for, or undefined for a token this object did not hand out. */
    resolve(token: string): vscode.Uri | undefined {
        return this.files.get(token);
    }

    async read(id: number, token: string, start: number, end: number): Promise<MediaBytesOutcome> {
        const uri = this.files.get(token);
        if (!uri) return { type: 'mediaSourceFailed', id, reason: vscode.l10n.t('That file was not added to this cut.') };
        try {
            if (uri.scheme === 'file') {
                const fs = await import('fs/promises');
                const handle = await fs.open(uri.fsPath, 'r');
                try {
                    const buffer = new Uint8Array(end - start);
                    let done = 0;
                    while (done < buffer.length) {
                        const { bytesRead } = await handle.read(buffer, done, buffer.length - done, start + done);
                        if (bytesRead <= 0) break;
                        done += bytesRead;
                    }
                    return { type: 'mediaSourceBytes', id, data: buffer.subarray(0, done) };
                } finally {
                    await handle.close();
                }
            }
            const whole = await vscode.workspace.fs.readFile(uri);
            return { type: 'mediaSourceBytes', id, data: whole.subarray(start, end) };
        } catch (error) {
            return { type: 'mediaSourceFailed', id, reason: error instanceof Error ? error.message : String(error) };
        }
    }
}
