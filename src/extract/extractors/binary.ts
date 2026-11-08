import { asciiAt, hexPreview, startsWith } from '../bytes';
import type { Ctx } from '../context';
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

function run(ctx: Ctx, describeOnly: boolean): void {
    ctx.meta('bytes', ctx.bytes.length);
    ctx.cover('content', 'no');
    ctx.cover('hex preview of the first 256 bytes', 'yes');
    const known = SIGNATURES.find((s) => s.test(ctx.bytes));
    if (known) ctx.meta('identifiedAs', known.name);
    ctx.warn(known ? `This is a ${known.name}. Its content is not read by the headless extractor; only metadata and a hex preview are returned.` : 'Binary file of unknown type: only metadata and a hex preview are returned.');
    if (describeOnly) return;
    ctx.sink.line(`Binary file ${ctx.name}, ${ctx.bytes.length} bytes. Hex preview of the first 256 bytes:`);
    ctx.sink.line(hexPreview(ctx.bytes, 256));
}

export const binaryExtractor: Extractor = {
    async describe(ctx) { run(ctx, true); },
    async read(ctx) { run(ctx, false); },
};
