import * as vscode from 'vscode';
import { type ExtractEntry, type PlannedFile, type SkippedEntry, planExtraction, safeFolderName } from './archivePaths';

/** How an existing target folder is treated by "extract all". Merge keeps other files and overwrites same-named ones; replace removes the old folder first. */
export type ConflictChoice = 'merge' | 'replace';

/** The questions extraction asks the person. A seam, so the real-editor tests can answer without a dialog. */
export interface ExtractUi {
    pickFile(defaultUri: vscode.Uri): Thenable<vscode.Uri | undefined>;
    pickFolder(defaultUri: vscode.Uri): Thenable<vscode.Uri | undefined>;
    chooseConflict(folderName: string, existingFiles: number): Thenable<ConflictChoice | undefined>;
}

export interface ExtractOutcome {
    type: 'extractResult';
    status: 'done' | 'cancelled' | 'failed';
    written: number;
    skipped: number;
    /** The first few skipped entries and why, so the page can show them. */
    skippedDetail: SkippedEntry[];
    /** Name of the file or folder that was written. */
    destination?: string;
    message?: string;
}

const MAX_SKIPPED_DETAIL = 20;

export const defaultExtractUi: ExtractUi = {
    pickFile: (defaultUri) => vscode.window.showSaveDialog({ defaultUri, saveLabel: vscode.l10n.t('Extract') }),
    pickFolder: async (defaultUri) => (await vscode.window.showOpenDialog({
        defaultUri, canSelectFiles: false, canSelectFolders: true, canSelectMany: false, openLabel: vscode.l10n.t('Extract here'),
    }))?.[0],
    chooseConflict: async (folderName, existingFiles) => {
        const merge = vscode.l10n.t('Merge');
        const replace = vscode.l10n.t('Replace');
        const answer = await vscode.window.showWarningMessage(
            vscode.l10n.t('The folder "{0}" already exists.', folderName),
            {
                modal: true,
                detail: vscode.l10n.t('Merge keeps the other files in the folder and overwrites the {0} file(s) that have the same name. Replace moves the whole existing folder to the trash first, then extracts.', existingFiles),
            },
            merge,
            replace,
        );
        return answer === merge ? 'merge' : answer === replace ? 'replace' : undefined;
    },
};

const result = (status: ExtractOutcome['status'], skipped: SkippedEntry[], extra: Partial<ExtractOutcome> = {}): ExtractOutcome => ({
    type: 'extractResult', status, written: 0, skipped: skipped.length, skippedDetail: skipped.slice(0, MAX_SKIPPED_DETAIL), ...extra,
});

const isLink = (type: vscode.FileType): boolean => (type & vscode.FileType.SymbolicLink) !== 0;

async function statOrUndefined(fs: vscode.FileSystem, uri: vscode.Uri): Promise<vscode.FileStat | undefined> {
    try {
        return await fs.stat(uri);
    } catch (error) {
        if (error instanceof vscode.FileSystemError && error.code === 'FileNotFound') return undefined;
        throw error;
    }
}

/**
 * Writes one chosen file. The name comes from the archive but the place comes from the Save dialog, so the name only
 * suggests a default. A target that is a symbolic link is refused: writing through it could change a file elsewhere.
 */
async function writeOne(source: vscode.Uri, file: PlannedFile, skipped: SkippedEntry[], ui: ExtractUi, fs: vscode.FileSystem): Promise<ExtractOutcome> {
    const target = await ui.pickFile(vscode.Uri.joinPath(source, '..', file.parts[file.parts.length - 1]));
    if (!target) return result('cancelled', skipped);
    const existing = await statOrUndefined(fs, target);
    if (existing && (isLink(existing.type) || existing.type & vscode.FileType.Directory)) {
        return result('failed', skipped, { message: vscode.l10n.t('The chosen place is a symbolic link or a folder, so nothing was written.') });
    }
    await fs.writeFile(target, file.data);
    return result('done', skipped, { written: 1, destination: target.path.split('/').pop() ?? file.parts[file.parts.length - 1] });
}

/** Makes every folder of `parts` under `root`, refusing a path that crosses a symbolic link or a file. Returns the reason it cannot, or undefined. */
async function prepareFolders(root: vscode.Uri, parts: string[], made: Set<string>, fs: vscode.FileSystem): Promise<string | undefined> {
    let current = root;
    for (let i = 0; i < parts.length - 1; i++) {
        current = vscode.Uri.joinPath(current, parts[i]);
        if (made.has(current.path)) continue;
        const found = await statOrUndefined(fs, current);
        if (found) {
            if (isLink(found.type)) return 'a folder on the way is a symbolic link';
            if (!(found.type & vscode.FileType.Directory)) return 'a file is in the way of a folder';
        } else {
            await fs.createDirectory(current);
        }
        made.add(current.path);
    }
    return undefined;
}

/** True when `candidate` is `root` or inside it, comparing whole path parts (so "/a/bc" is not inside "/a/b"). */
export function isInside(root: vscode.Uri, candidate: vscode.Uri): boolean {
    return candidate.scheme === root.scheme && candidate.authority === root.authority
        && (candidate.path === root.path || candidate.path.startsWith(root.path.endsWith('/') ? root.path : root.path + '/'));
}

async function writeMany(source: vscode.Uri, archiveName: string, files: PlannedFile[], skipped: SkippedEntry[], ui: ExtractUi, fs: vscode.FileSystem): Promise<ExtractOutcome> {
    const parent = await ui.pickFolder(vscode.Uri.joinPath(source, '..'));
    if (!parent) return result('cancelled', skipped);
    const folderName = safeFolderName(archiveName);
    const root = vscode.Uri.joinPath(parent, folderName);
    const found = await statOrUndefined(fs, root);
    if (found) {
        if (isLink(found.type) || !(found.type & vscode.FileType.Directory)) {
            return result('failed', skipped, { message: vscode.l10n.t('"{0}" already exists and is not a plain folder, so nothing was written.', folderName) });
        }
        let existingFiles = 0;
        for (const file of files) {
            if (await statOrUndefined(fs, vscode.Uri.joinPath(root, ...file.parts))) existingFiles += 1;
        }
        const children = await fs.readDirectory(root);
        if (children.length > 0) {
            const choice = await ui.chooseConflict(folderName, existingFiles);
            if (!choice) return result('cancelled', skipped);
            if (choice === 'replace') await fs.delete(root, { recursive: true, useTrash: true });
        }
    }
    await fs.createDirectory(root);
    const made = new Set<string>();
    let written = 0;
    for (const file of files) {
        const target = vscode.Uri.joinPath(root, ...file.parts);
        if (!isInside(root, target)) {
            skipped.push({ path: file.path, reason: 'the place is outside the chosen folder' });
            continue;
        }
        try {
            const blocked = await prepareFolders(root, file.parts, made, fs);
            if (blocked) { skipped.push({ path: file.path, reason: blocked }); continue; }
            const existing = await statOrUndefined(fs, target);
            if (existing && (isLink(existing.type) || existing.type & vscode.FileType.Directory)) {
                skipped.push({ path: file.path, reason: 'a symbolic link or a folder already has this name' });
                continue;
            }
            await fs.writeFile(target, file.data);
            written += 1;
        } catch (error) {
            skipped.push({ path: file.path, reason: error instanceof Error ? error.message : String(error) });
        }
    }
    return result(written > 0 ? 'done' : 'failed', skipped, { written, destination: folderName, ...(written === 0 ? { message: vscode.l10n.t('No file could be written.') } : {}) });
}

/**
 * Writes entries read from an archive. The viewer in the page reads the entries (it holds the archive); this host side
 * checks every name again, asks where to put the result, and writes. One entry gets a Save dialog. Several go into a
 * folder named after the archive, inside a folder the person picks, and an existing folder of that name asks merge or replace.
 */
export async function extractArchive(
    source: vscode.Uri,
    request: { archiveName: string; entries: readonly ExtractEntry[] },
    ui: ExtractUi = defaultExtractUi,
    fs: vscode.FileSystem = vscode.workspace.fs,
): Promise<ExtractOutcome> {
    const plan = planExtraction(request.entries);
    if (plan.files.length === 0) {
        return result('failed', plan.skipped, { message: vscode.l10n.t('None of the selected items can be written safely.') });
    }
    const skipped = plan.skipped.slice();
    return request.entries.length === 1
        ? writeOne(source, plan.files[0], skipped, ui, fs)
        : writeMany(source, request.archiveName, plan.files, skipped, ui, fs);
}

/** The answer for a request that could not be carried out (refused as malformed or too large, or failed before writing). */
export function extractRefused(reason?: string): ExtractOutcome {
    return result('failed', [], { message: reason ?? vscode.l10n.t('The request was refused. Select fewer or smaller items and try again.') });
}
