import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Aiff = require('../src/webview/aiffCore.js');

const be32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const be16 = (n) => [(n >> 8) & 255, n & 255];
const tag = (s) => [...s].map((c) => c.charCodeAt(0));
/** 44100 Hz as an 80-bit extended number: exponent 0x400E, mantissa 0xAC44 << 48. */
const RATE_44100 = [0x40, 0x0e, 0xac, 0x44, 0, 0, 0, 0, 0, 0];

function aiff({ channels = 1, bits = 16, samples = [1, 2, 3], type = 'AIFF', compression = null, declared = null }) {
    const width = bits / 8;
    const data = samples.flatMap((s) => (width === 1 ? [s & 255] : width === 2 ? be16(s) : be32(s).slice(4 - width)));
    const comm = [...be16(channels), ...be32(declared ?? samples.length / channels), ...be16(bits), ...RATE_44100, ...(compression ? [...tag(compression), 0, 0] : [])];
    const ssnd = [...be32(0), ...be32(0), ...data];
    const chunks = [...tag('COMM'), ...be32(comm.length), ...comm, ...tag('SSND'), ...be32(ssnd.length), ...ssnd];
    return new Uint8Array([...tag('FORM'), ...be32(4 + chunks.length), ...tag(type), ...chunks]);
}

describe('AIFF to WAV', () => {
    it('writes a PCM WAV with little endian samples', () => {
        const wav = Aiff.toWav(aiff({ samples: [0x0102, 0x0304, -2] }));
        const view = new DataView(wav.buffer);
        expect(String.fromCharCode(...wav.slice(0, 4))).toBe('RIFF');
        expect(view.getUint16(20, true)).toBe(1);
        expect(view.getUint32(24, true)).toBe(44100);
        expect(view.getUint16(34, true)).toBe(16);
        expect(view.getUint32(40, true)).toBe(6);
        expect(view.getInt16(44, true)).toBe(0x0102);
        expect(view.getInt16(46, true)).toBe(0x0304);
        expect(view.getInt16(48, true)).toBe(-2);
    });
    it('turns signed 8-bit samples into unsigned ones', () => {
        const wav = Aiff.toWav(aiff({ bits: 8, samples: [0, 127, -128] }));
        expect([...wav.slice(44)]).toEqual([128, 255, 0]);
    });
    it('keeps sowt (little endian) samples as they are', () => {
        const file = aiff({ type: 'AIFC', compression: 'sowt', samples: [0x0102] });
        const wav = Aiff.toWav(file);
        expect([...wav.slice(44)]).toEqual([0x01, 0x02]);
    });
    it('plays what an early-ending file holds', () => {
        const file = aiff({ samples: [1, 2, 3, 4], declared: 1000 });
        expect(new DataView(Aiff.toWav(file).buffer).getUint32(40, true)).toBe(8);
    });
    it('refuses compressed AIFC, a missing format chunk and other files with a plain sentence', () => {
        expect(() => Aiff.toWav(aiff({ type: 'AIFC', compression: 'ima4' }))).toThrow(/compression \(ima4\)/);
        expect(() => Aiff.toWav(new Uint8Array([...tag('FORM'), ...be32(4), ...tag('AIFF')]))).toThrow(/no format chunk/);
        expect(() => Aiff.toWav(new Uint8Array(40))).toThrow(/not an AIFF file/);
    });
    it('never throws anything but a sentence on damaged input', () => {
        const good = aiff({ samples: [1, 2, 3, 4, 5, 6] });
        for (let i = 0; i < 300; i++) {
            const copy = good.slice(0, (i * 7) % good.length + 1);
            copy[(i * 13) % copy.length] = (i * 31) & 255;
            try { Aiff.toWav(copy); } catch (error) { expect(error).toBeInstanceOf(Error); expect(error.message).toMatch(/AIFF/); }
        }
    });
});
