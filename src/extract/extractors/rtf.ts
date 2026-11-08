import type { Ctx } from '../context';
import { ExtractFault } from '../errors';
import { asciiAt } from '../bytes';
import type { Extractor } from './types';

const SKIP_DESTINATIONS = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'footer', 'headerl', 'headerr', 'headerf', 'footerl', 'footerr', 'footerf', 'themedata', 'colorschememapping', 'datastore', 'latentstyles', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'xmlnstbl', 'fldinst', 'bkmkstart', 'bkmkend', 'private', 'nonshppict', 'shpinst', 'falt', 'panose', 'themedata', 'revtbl', 'protusertbl', 'wgrffmtfilter', 'operator']);
const SYMBOLS: Record<string, string> = { par: '\n', line: '\n', tab: '\t', emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', emspace: ' ', enspace: ' ', page: '\n', sect: '\n\n', row: '\n' };
const MAX_GROUP_DEPTH = 256;
const CP1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';

function byteChar(b: number): string {
    return b >= 0x80 && b <= 0x9f ? CP1252[b - 0x80] : String.fromCharCode(b);
}

/**
 * A hardened RTF text reader: one pass over the bytes, an explicit group stack with a depth limit, destinations that
 * hold no body text are skipped, pictures and embedded objects are never decoded or run.
 */
function rtfToText(ctx: Ctx): string {
    const b = ctx.bytes;
    const out: string[] = [];
    let chars = 0;
    const cap = ctx.sink.cap * 2;
    const stack: { skip: boolean; uc: number }[] = [];
    let skip = false;
    let uc = 1;
    let skipBytes = 0;
    let i = 0;
    const n = b.length;
    const emit = (s: string): void => { if (!skip && chars < cap) { out.push(s); chars += s.length; } };
    while (i < n && chars < cap) {
        if ((i & 0xffff) === 0) ctx.check();
        const c = b[i];
        if (c === 0x7b) {
            if (stack.length >= MAX_GROUP_DEPTH) throw new ExtractFault('too-large', `The RTF nests groups deeper than ${MAX_GROUP_DEPTH} levels.`);
            stack.push({ skip, uc });
            i++;
            continue;
        }
        if (c === 0x7d) {
            const top = stack.pop();
            if (top) { skip = top.skip; uc = top.uc; }
            i++;
            continue;
        }
        if (c === 0x5c) {
            const next = b[i + 1];
            if (next === undefined) break;
            if (next === 0x27) {
                const hex = String.fromCharCode(b[i + 2] ?? 0, b[i + 3] ?? 0);
                if (/^[0-9a-fA-F]{2}$/.test(hex)) { if (skipBytes > 0) skipBytes--; else emit(byteChar(parseInt(hex, 16))); i += 4; } else i += 2;
                continue;
            }
            if (next === 0x2a) { skip = true; i += 2; continue; }
            if (next === 0x5c || next === 0x7b || next === 0x7d) { emit(String.fromCharCode(next)); i += 2; continue; }
            if (next === 0x7e) { emit(' '); i += 2; continue; }
            if (next === 0x5f) { emit('-'); i += 2; continue; }
            if (next === 0x0a || next === 0x0d) { emit('\n'); i += 2; continue; }
            if ((next >= 0x41 && next <= 0x5a) || (next >= 0x61 && next <= 0x7a)) {
                let j = i + 1;
                while (j < n && ((b[j] >= 0x41 && b[j] <= 0x5a) || (b[j] >= 0x61 && b[j] <= 0x7a))) j++;
                const word = asciiAt(b, i + 1, j - i - 1);
                let sign = 1;
                if (b[j] === 0x2d) { sign = -1; j++; }
                let digits = '';
                while (j < n && b[j] >= 0x30 && b[j] <= 0x39 && digits.length < 10) digits += String.fromCharCode(b[j++]);
                if (b[j] === 0x20) j++;
                const num = digits === '' ? undefined : sign * parseInt(digits, 10);
                if (SKIP_DESTINATIONS.has(word)) skip = true;
                else if (word === 'uc' && num !== undefined) uc = Math.max(0, Math.min(8, num));
                else if (word === 'u' && num !== undefined) { emit(String.fromCharCode(num < 0 ? num + 65536 : num)); skipBytes = uc; }
                else if (SYMBOLS[word] !== undefined) emit(SYMBOLS[word]);
                i = j;
                continue;
            }
            i += 2;
            continue;
        }
        if (c === 0x0a || c === 0x0d) { i++; continue; }
        if (skipBytes > 0) { skipBytes--; i++; continue; }
        emit(byteChar(c));
        i++;
    }
    return out.join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function check(ctx: Ctx): void {
    if (asciiAt(ctx.bytes, 0, 5) !== '{\\rtf') throw new ExtractFault('corrupt', 'The file does not start with {\\rtf, so it is not an RTF document.');
}

export const rtfExtractor: Extractor = {
    async describe(ctx) { check(ctx); ctx.meta('format', 'rtf'); },
    async read(ctx) {
        check(ctx);
        if (!ctx.sink.add(rtfToText(ctx))) ctx.sink.truncated = true;
        ctx.cover('body text', 'yes');
        ctx.cover('tables', 'partial');
        ctx.cover('headers and footers', 'no');
        ctx.cover('pictures and embedded objects', 'no');
    },
};
