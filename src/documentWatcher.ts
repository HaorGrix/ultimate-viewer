import * as vscode from 'vscode';
import { documentKey } from './uriKey';
import { type FileStamp, RefreshScheduler, type SchedulerDeps, watchPatternFor } from './liveRefresh';

/** Stamp of a file through the editor's file system (so remote and virtual files work), or null when it does not exist. */
export async function statStamp(uri: vscode.Uri): Promise<FileStamp | null> {
    try {
        const stat = await vscode.workspace.fs.stat(uri);
        return { size: stat.size, mtime: stat.mtime };
    } catch (error) {
        if (error instanceof vscode.FileSystemError && error.code === 'FileNotFound') return null;
        throw error;
    }
}

export type WatchHandlers = Pick<SchedulerDeps, 'onChange' | 'onMissing' | 'onError'>;

/**
 * Watches exactly one file, even outside the workspace, by listening to its folder with a pattern that names the
 * file. Events are coalesced and the file is checked for stability before `onChange` runs (see RefreshScheduler).
 * Dispose it with the panel.
 */
export function watchDocument(uri: vscode.Uri, handlers: WatchHandlers): vscode.Disposable {
    const folder = vscode.Uri.joinPath(uri, '..');
    const fileName = uri.path.split('/').pop() ?? uri.path;
    const target = documentKey(uri);
    const scheduler = new RefreshScheduler({ stat: () => statStamp(uri), ...handlers });
    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder, watchPatternFor(fileName)));
    const forward = (changed: vscode.Uri): void => {
        if (documentKey(changed) === target) scheduler.notify();
    };
    return vscode.Disposable.from(
        watcher,
        watcher.onDidChange(forward),
        watcher.onDidCreate(forward),
        watcher.onDidDelete(forward),
        { dispose: () => scheduler.dispose() }
    );
}
