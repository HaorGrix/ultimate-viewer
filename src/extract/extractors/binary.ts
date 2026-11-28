import { asciiAt, hexPreview, startsWith } from '../bytes';
import type { Ctx } from '../context';
import { loadUmd, webviewDir } from '../libs';
import type { Extractor } from './types';

const SIGNATURES: { name: string; test(b: Uint8Array): boolean }[] = [
    { name: 'RAR archive', test: (b) => asciiAt(b, 0, 4) === 'Rar!' },
    { name: 'bzip2 compressed data', test: (b) => asciiAt(b, 0, 3) === 'BZh' },
    { name: 'XZ compressed data', test: (b) => startsWith(b, [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00]) },
    { name: 'Zstandard compressed data', test: (b) => startsWith(b, [0x28, 0xb5, 0x2f, 0xfd]) },
    { name: 'Microsoft Cabinet archive', test: (b) => asciiAt(b, 0, 4) === 'MSCF' },
    { name: 'Photoshop document', test: (b) => asciiAt(b, 0, 4) === '8BPS' },
    { name: 'Apple icon', test: (b) => asciiAt(b, 0, 4) === 'icns' },
    { name: 'MP4 or QuickTime video', test: (b) => asciiAt(b, 4, 4) === 'ftyp' || asciiAt(b, 4, 4) === 'moov' },
    { name: 'WebM or Matroska video', test: (b) => startsWith(b, [0x1a, 0x45, 0xdf, 0xa3]) },
    { name: 'WAV audio', test: (b) => asciiAt(b, 0, 4) === 'RIFF' && asciiAt(b, 8, 4) === 'WAVE' },
    { name: 'MP3 audio', test: (b) => asciiAt(b, 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) },
    { name: 'Arrow IPC stream', test: (b) => startsWith(b, [0xff, 0xff, 0xff, 0xff]) },
];

interface MediaTrack { handler?: string; sampleEntry?: string; codec?: string; type?: number; width?: number; height?: number; tkhd?: { width: number; height: number } }
interface MediaMovie { duration: number; tracks: MediaTrack[] }
interface MediaReader { size: number; read(start: number, end: number): Promise<Uint8Array> }
interface Mp4Module { open(reader: MediaReader): Promise<MediaMovie>; bytesReader(bytes: Uint8Array): MediaReader }
interface MkvModule { open(reader: MediaReader): Promise<MediaMovie> }

/** A short name for a video or sound format code in an MP4 sample entry or a Matroska codec id. */
function codecName(code: string): string {
    const known: Record<string, string> = {
        avc1: 'H.264', avc3: 'H.264', hvc1: 'H.265', hev1: 'H.265', av01: 'AV1', vp09: 'VP9', mp4v: 'MPEG-4 Visual', mp4a: 'AAC', 'ac-3': 'AC-3', 'ec-3': 'E-AC-3', opus: 'Opus', alac: 'ALAC', '.mp3': 'MP3',
        V_VP8: 'VP8', V_VP9: 'VP9', V_AV1: 'AV1', 'V_MPEG4/ISO/AVC': 'H.264', 'V_MPEGH/ISO/HEVC': 'H.265', 'V_MPEG4/ISO/ASP': 'MPEG-4 Visual', A_OPUS: 'Opus', A_VORBIS: 'Vorbis', A_AAC: 'AAC', A_FLAC: 'FLAC', A_AC3: 'AC-3',
    };
    return known[code] ?? code;
}

/** Duration, picture size and codecs of an MP4, MOV, WebM or Matroska file, from its index only. Failure is reported as a warning, never thrown. */
async function describeMedia(ctx: Ctx, kind: 'mp4' | 'mkv'): Promise<void> {
    try {
        const dir = webviewDir(ctx.libDir);
        const mp4 = loadUmd<Mp4Module>(dir, 'mp4Core.js');
        const reader = mp4.bytesReader(ctx.bytes);
        const movie = kind === 'mp4' ? await mp4.open(reader) : await loadUmd<MkvModule>(dir, 'mkvCut.js').open(reader);
        ctx.meta('durationSeconds', Math.round(movie.duration * 1000) / 1000);
        const video = movie.tracks.find((t) => t.handler === 'vide' || t.type === 1);
        const audio = movie.tracks.filter((t) => t.handler === 'soun' || t.type === 2);
        if (video) {
            const width = video.tkhd?.width ?? video.width;
            const height = video.tkhd?.height ?? video.height;
            if (width && height) ctx.meta('videoSize', `${Math.round(width)}x${Math.round(height)}`);
            ctx.meta('videoCodec', codecName(video.sampleEntry ?? video.codec ?? ''));
        }
        ctx.meta('audioTracks', audio.length);
        if (audio[0]) ctx.meta('audioCodec', codecName(audio[0].sampleEntry ?? audio[0].codec ?? ''));
        ctx.cover('duration, size and codecs', 'yes');
    } catch (error) {
        ctx.warn(`The duration and codecs could not be read: ${error instanceof Error ? error.message : String(error)}`);
    }
}

async function run(ctx: Ctx, describeOnly: boolean): Promise<void> {
    ctx.meta('bytes', ctx.bytes.length);
    ctx.cover('content', 'no');
    ctx.cover('hex preview of the first 256 bytes', 'yes');
    const known = SIGNATURES.find((s) => s.test(ctx.bytes));
    if (known) ctx.meta('identifiedAs', known.name);
    if (known?.name === 'MP4 or QuickTime video') await describeMedia(ctx, 'mp4');
    else if (known?.name === 'WebM or Matroska video') await describeMedia(ctx, 'mkv');
    ctx.warn(known ? `This is a ${known.name}. Its content is not read by the headless extractor; only metadata and a hex preview are returned.` : 'Binary file of unknown type: only metadata and a hex preview are returned.');
    if (describeOnly) return;
    ctx.sink.line(`Binary file ${ctx.name}, ${ctx.bytes.length} bytes. Hex preview of the first 256 bytes:`);
    ctx.sink.line(hexPreview(ctx.bytes, 256));
}

export const binaryExtractor: Extractor = {
    async describe(ctx) { await run(ctx, true); },
    async read(ctx) { await run(ctx, false); },
};
