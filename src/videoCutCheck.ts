// The parts of a video cut that need no editor: the shape of the request and the check of its byte ranges.
// Kept apart from videoCut.ts (which uses the editor's API) so that message parsing can be tested without an editor.

export type VideoCutFormat = 'mp4' | 'mov' | 'm4a' | 'webm';
export const VIDEO_CUT_FORMATS: readonly string[] = ['mp4', 'mov', 'm4a', 'webm'];

/** One file to write: its name, the new header bytes, and the byte ranges that follow them: source, start, end, source, start, end ... (source 0 is the open video, the others are the files added to the cut, in order). */
export interface VideoCutPart {
    name: string;
    head: Uint8Array;
    ranges: ArrayLike<number>;
    /** Bytes the plan carries itself (the clusters of a WebM file need new bytes of their own). A range whose source is -1 points into them. */
    inline?: Uint8Array;
}

/** A file added to the cut: the token the host gave when the person chose it, and its size when the page planned the cut. */
export interface VideoCutExtra {
    token: string;
    size: number;
}

export interface VideoCutRequest {
    format: VideoCutFormat;
    /** The size of the video when the page planned the cut. A different size now means the file changed. */
    sourceSize: number;
    /** The other files the parts copy from, as source 1, 2, ... */
    extra: VideoCutExtra[];
    parts: VideoCutPart[];
}

export const MAX_VIDEO_CUT_EXTRA = 8;
export const MEDIA_TOKEN_PATTERN = /^[0-9a-f]{32}$/;

export const MAX_VIDEO_CUT_PARTS = 50;
export const MAX_VIDEO_CUT_RANGES = 2000000;

/** Checks that every range lies inside the file it names (`sizes[source]` bytes; source -1 is the `inlineLength` bytes the plan carries). Returns the bytes the ranges cover, or null when a range is not valid. */
export function checkRanges(ranges: ArrayLike<number>, sizes: readonly number[], inlineLength = 0): number | null {
    if (ranges.length === 0 || ranges.length % 3 !== 0 || ranges.length > MAX_VIDEO_CUT_RANGES * 3) return null;
    let total = 0;
    for (let i = 0; i < ranges.length; i += 3) {
        const source = ranges[i];
        const start = ranges[i + 1];
        const end = ranges[i + 2];
        if (!Number.isSafeInteger(source) || source < -1 || source >= sizes.length) return null;
        const limit = source === -1 ? inlineLength : sizes[source];
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start || end > limit) return null;
        total += end - start;
    }
    return total;
}
