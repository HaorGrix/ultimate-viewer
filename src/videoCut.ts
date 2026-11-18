import * as vscode from 'vscode';
import { type ExportPicker, freeSuggestion, showSaveDialogFor } from './exportFile';
import { writeLocalOrRemote } from './writeTarget';
import { CopyCancelled, copyRangesAtomic, planSize } from './streamCopy';
import { MAX_VIDEO_CUT_PARTS, checkRanges, type VideoCutPart, type VideoCutRequest } from './videoCutCheck';
import type { MediaSources } from './mediaSources';

export type { VideoCutFormat, VideoCutPart, VideoCutRequest } from './videoCutCheck';

export type VideoCutOutcome =
    | { type: 'exportSaved'; name: string; count: number; bytes: number }
    | { type: 'exportCancelled' }
    | { type: 'exportFailed'; message: string };

/** The largest video that is cut in memory, for file systems the editor reaches only through its own API. */
const MAX_IN_MEMORY_BYTES = 1024 * 1024 * 1024;

function deriveName(base: vscode.Uri, name: string): vscode.Uri {
    return vscode.Uri.joinPath(base, '..', name);
}

/** The plain sentence for a failed cut. Nothing was written. */
function failure(message: string): VideoCutOutcome {
    return { type: 'exportFailed', message };
}

function assemble(part: VideoCutPart, wholes: readonly Uint8Array[]): Uint8Array {
    const out = new Uint8Array(planSize(part));
    out.set(part.head, 0);
    let at = part.head.byteLength;
    for (let i = 0; i + 2 < part.ranges.length; i += 3) {
        const slice = part.ranges[i] === -1 && part.inline ? part.inline.subarray(part.ranges[i + 1], part.ranges[i + 2]) : wholes[part.ranges[i]].subarray(part.ranges[i + 1], part.ranges[i + 2]);
        out.set(slice, at);
        at += slice.byteLength;
    }
    return out;
}

/**
 * Writes the cut that the page planned. The page has read only the index of the video; the video itself is copied here,
 * piece by piece, from the original file to the new one, so a video of any size works and nothing is decoded or encoded.
 * The Save dialog asks where the first file goes (and before it replaces a file); the other parts go beside it under names
 * that are free. A cancel or a failure removes the file that was being written; parts that were already finished stay.
 */
export async function saveVideoCut(source: vscode.Uri, request: VideoCutRequest, pick: ExportPicker = showSaveDialogFor, added?: MediaSources): Promise<VideoCutOutcome> {
    const l = vscode.l10n.t;
    if (request.parts.length === 0 || request.parts.length > MAX_VIDEO_CUT_PARTS) return failure(l('The cut has no parts or too many.'));
    let size: number;
    try {
        size = (await vscode.workspace.fs.stat(source)).size;
    } catch (error) {
        return failure(l('The video could not be read: {0}', error instanceof Error ? error.message : String(error)));
    }
    if (size !== request.sourceSize) {
        return failure(l('The video changed on disk after it was opened. Close this tab, open the video again and cut it again.'));
    }
    const sources: vscode.Uri[] = [source];
    const sizes: number[] = [size];
    for (const extra of request.extra) {
        const uri = added?.resolve(extra.token);
        if (!uri) return failure(l('A file in the cut was not added in this editor. Add it again.'));
        try {
            sizes.push((await vscode.workspace.fs.stat(uri)).size);
        } catch (error) {
            return failure(l('A file in the cut could not be read: {0}', error instanceof Error ? error.message : String(error)));
        }
        if (sizes[sizes.length - 1] !== extra.size) return failure(l('A file in the cut changed on disk after it was added. Add it again.'));
        sources.push(uri);
    }
    for (const part of request.parts) {
        if (checkRanges(part.ranges, sizes, part.inline ? part.inline.byteLength : 0) === null) return failure(l('The cut points at bytes that are not in the videos.'));
    }

    const first = request.parts[0];
    const firstTarget = await pick(await freeSuggestion(deriveName(source, first.name)), request.format);
    if (!firstTarget) return { type: 'exportCancelled' };

    const fileToFile = sources.every((uri) => uri.scheme === 'file') && firstTarget.scheme === 'file';
    const total = request.parts.reduce((sum, part) => sum + planSize(part), 0);
    if (!fileToFile && sizes.reduce((sum, n) => sum + n, 0) > MAX_IN_MEMORY_BYTES) {
        return failure(l('This video is too large to cut on this kind of file system. Copy it to a local folder first.'));
    }

    let written = 0;
    let savedName = '';
    try {
        const outcome = await vscode.window.withProgress<VideoCutOutcome>({
            location: vscode.ProgressLocation.Notification,
            title: l('Cutting {0}', first.name),
            cancellable: true,
        }, async (progress, token) => {
            let reported = 0;
            let wholes: Uint8Array[] | undefined;
            for (let index = 0; index < request.parts.length; index += 1) {
                const part = request.parts[index];
                const target = index === 0 ? firstTarget : await freeSuggestion(deriveName(firstTarget, part.name));
                const baseDone = written;
                if (fileToFile) {
                    await copyRangesAtomic(sources.map((uri) => uri.fsPath), target.fsPath, part, {
                        isCancelled: () => token.isCancellationRequested,
                        onProgress: (done) => {
                            const percent = Math.floor(((baseDone + done) / total) * 100);
                            if (percent > reported) {
                                progress.report({ increment: percent - reported, message: l('{0} of {1}', index + 1, request.parts.length) });
                                reported = percent;
                            }
                        },
                    });
                } else {
                    wholes ??= await Promise.all(sources.map((uri) => vscode.workspace.fs.readFile(uri)));
                    if (token.isCancellationRequested) throw new CopyCancelled();
                    await writeLocalOrRemote(target, assemble(part, wholes));
                }
                written += planSize(part);
                if (index === 0) savedName = target.path.split('/').pop() ?? first.name;
            }
            return { type: 'exportSaved', name: savedName, count: request.parts.length, bytes: written };
        });
        return outcome;
    } catch (error) {
        if (error instanceof CopyCancelled) return { type: 'exportCancelled' };
        return failure(error instanceof Error ? error.message : String(error));
    }
}
