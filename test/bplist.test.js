import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const B = require('../src/webview/engines/text/bplistCore.js');

// Written by Python's plistlib (binary format): strings, ints, real, bool, date, uid, data, nested array and dict, empty dict.
const SAMPLE = '62706c6973743030da0102030405060708090a0b0c0d0e0f1011171819536269675164516551665169516c516e51735174517512000111703341c1deca92800000d0233ff800000000000013fffffffffffffffb5f102878787878787878787878787878787878787878787878787878787878787878787878787878787878a312131410011002d11516516b4300010267006800e9006c006c006f00202603098007081d21232527292b2d2f31333841424b547f8385878a8c909fa00000000000000101000000000000001a000000000000000000000000000000a2';
const bytes = (hex) => new Uint8Array(hex.match(/../g).map((h) => parseInt(h, 16)));

/** Builds a bplist with one-byte offsets and references from already encoded objects (the first is the top object). */
function build(objects, refSize = 1, offsetSize = 2) {
    const head = [...'bplist00'].map((c) => c.charCodeAt(0));
    const body = [];
    const offsets = [];
    for (const o of objects) { offsets.push(head.length + body.length); body.push(...o); }
    const tableAt = head.length + body.length;
    const table = offsets.flatMap((o) => (offsetSize === 2 ? [o >> 8, o & 0xff] : [o]));
    const trailer = new Array(32).fill(0);
    trailer[6] = offsetSize; trailer[7] = refSize; trailer[14] = objects.length >> 8; trailer[15] = objects.length & 0xff; trailer[30] = tableAt >> 8; trailer[31] = tableAt & 0xff;
    return new Uint8Array([...head, ...body, ...table, ...trailer]);
}

describe('binary property list', () => {
    it('reads every object type written by plistlib', () => {
        const xml = B.toXmlText(bytes(SAMPLE));
        expect(xml).toContain('<key>s</key>\n\t<string>héllo ☃</string>');
        expect(xml).toContain('<key>big</key>');
        expect(xml).toContain('<integer>70000</integer>');
        expect(xml).toContain('<real>1.5</real>');
        expect(xml).toContain('<true/>');
        expect(xml).toContain('<date>2020-01-02T03:04:05Z</date>');
        expect(xml).toContain('<key>CF$UID</key>');
        expect(xml).toContain('<data>AAEC</data>');
        expect(xml).toContain('<dict/>');
        expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    });

    it('recognises the signature only when the trailer fits', () => {
        expect(B.isBplist(bytes(SAMPLE))).toBe(true);
        expect(B.isBplist(new TextEncoder().encode('bplist00'))).toBe(false);
        expect(B.isBplist(new TextEncoder().encode('<?xml version="1.0"?>'.padEnd(80, ' ')))).toBe(false);
    });

    it('refuses a reference loop and a too deeply nested list', () => {
        // Array whose only item is itself.
        const loop = build([[0xa1, 0x00]]);
        expect(() => B.parse(loop)).toThrow(/reference loop/);
        // 250 nested arrays, each holding the next (references are one byte), deeper than the limit of 200.
        const objects = [];
        for (let i = 0; i < 250; i++) objects.push(i + 1 < 250 ? [0xa1, i + 1] : [0x09]);
        expect(() => B.parse(build(objects))).toThrow(/nested too deeply/);
    });

    it('limits a shared sub-tree that would expand without end', () => {
        // Object i is an array of two references to object i+1: 2^40 expansions unless capped.
        const objects = [];
        const n = 40;
        for (let i = 0; i < n; i++) objects.push([0xa2, i + 1, i + 1]);
        objects.push([0x09]);
        expect(() => B.parse(build(objects))).toThrow(/more than/);
    });

    it('rejects malformed input with a plain sentence and never anything else', () => {
        const good = bytes(SAMPLE);
        const cases = [];
        for (let cut = 0; cut < good.length; cut += 7) cases.push(good.slice(0, cut));
        for (let i = 0; i < 400; i++) {
            const copy = good.slice();
            copy[(i * 37) % copy.length] ^= 1 << (i % 8);
            copy[(i * 91 + 5) % copy.length] = (i * 53) & 0xff;
            cases.push(copy);
        }
        for (const input of cases) {
            try { B.toXmlText(input); } catch (error) {
                expect(error).toBeInstanceOf(B.BplistError);
                expect(error.message).toMatch(/^This binary property list /);
            }
        }
    });

    it('rejects an offset table, length or trailer that points outside the file', () => {
        const good = bytes(SAMPLE);
        const bad = good.slice();
        bad[bad.length - 1] = 0xff; // offset table position
        expect(() => B.parse(bad)).toThrow(/damaged/);
        const noObjects = good.slice();
        noObjects[noObjects.length - 17] = 0; noObjects[noObjects.length - 18] = 0; // object count
        for (let i = 9; i < 16; i++) noObjects[noObjects.length - 32 + i] = 0;
        noObjects[noObjects.length - 32 + 8 + 7] = 0;
        expect(() => B.parse(noObjects)).toThrow(/damaged/);
        const hugeString = build([[0x5f, 0x12, 0xff, 0xff, 0xff, 0xff]]);
        expect(() => B.parse(hugeString)).toThrow(/damaged/);
    });

    it('escapes markup and control characters in strings', () => {
        const xml = B.toXmlText(build([[0x55, ...[...'a<&>\u0001'].map((c) => c.charCodeAt(0))]]));
        expect(xml).toContain('<string>a&lt;&amp;&gt;&#1;</string>');
    });

    it('shows the first bytes of long binary data and says how long it is', () => {
        const len = 5000;
        const data = build([[0x4f, 0x11, len >> 8, len & 0xff, ...new Array(len).fill(1)]]);
        const xml = B.toXmlText(data);
        expect(xml).toContain('5,000 bytes, the first 4,096 are shown');
    });
});
