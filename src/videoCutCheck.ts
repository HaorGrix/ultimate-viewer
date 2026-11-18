// The parts of a video cut that need no editor: the shape of the request and the check of its byte ranges.
// Kept apart from videoCut.ts (which uses the editor's API) so that message parsing can be tested without an editor.

export type VideoCutFormat = 'mp4' | 'mov' | 'm4a';

/** One file to write: its name, the new header bytes, and the byte ranges of the original (start, end, start, end ...) that follow them. */
export interface VideoCutPart {
    name: string;
    head: Uint8Array;
    ranges: ArrayLike<number>;
}

export interface VideoCutRequest {
    format: VideoCutFormat;
    /** The size of the video when the page planned the cut. A different size now means the file changed. */
    sourceSize: number;
    parts: VideoCutPart[];
}

export const MAX_VIDEO_CUT_PARTS = 50;
export const MAX_VIDEO_CUT_RANGES = 2000000;

/** Checks that every range lies inside a file of `sourceSize` bytes. Returns the bytes the ranges cover, or null when a range is not valid. */
export function checkRanges(ranges: ArrayLike<number>, sourceSize: number): number | null {
    if (ranges.length === 0 || ranges.length % 2 !== 0 || ranges.length > MAX_VIDEO_CUT_RANGES * 2) return null;
    let total = 0;
    for (let i = 0; i < ranges.length; i += 2) {
        const start = ranges[i];
        const end = ranges[i + 1];
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start || end > sourceSize) return null;
        total += end - start;
    }
    return total;
}
