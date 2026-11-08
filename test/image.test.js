import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const I = require('../src/webview/imageView.js');
const photo = new Uint8Array(readFileSync(join(import.meta.dirname, 'e2e', 'samples', 'photo.jpg')));

describe('zoom maths', () => {
    it('clamps and fits without upscaling', () => {
        expect(I.clampZoom(0)).toBe(I.MIN_ZOOM);
        expect(I.clampZoom(1000)).toBe(I.MAX_ZOOM);
        expect(I.fitZoom({ width: 2000, height: 1000 }, { width: 500, height: 500 })).toBeCloseTo(0.25);
        expect(I.fitZoom({ width: 100, height: 100 }, { width: 500, height: 500 })).toBe(1);
        expect(I.fitZoom({ width: 0, height: 0 }, { width: 500, height: 500 })).toBe(1);
    });
});

describe('EXIF', () => {
    it('reads camera details from a real JPEG', () => {
        const exif = I.readExif(photo);
        expect(exif.Make).toBe('HaorGrix');
        expect(exif.Model).toBe('Test Camera 1');
        expect(exif.ISO).toBe(400);
        expect(exif.DateTimeOriginal).toBe('2026:11:06 10:30:00');
        expect(exif.ExposureTime).toBeCloseTo(0.008, 4);
    });
    it('formats values for people', () => {
        const rows = Object.fromEntries(I.formatExif(I.readExif(photo)));
        expect(rows.Camera).toBe('HaorGrix Test Camera 1');
        expect(rows.Exposure).toBe('1/125 s');
        expect(rows.Aperture).toBe('f/2.8');
        expect(rows['Focal length']).toBe('35 mm');
    });
    it('returns nothing, without throwing, for other or damaged data', () => {
        expect(I.readExif(new Uint8Array([1, 2, 3]))).toEqual({});
        expect(I.readExif(new Uint8Array(0))).toEqual({});
        const damaged = photo.slice(0, 60);
        expect(() => I.readExif(damaged)).not.toThrow();
        const noise = new Uint8Array(500).map((_, i) => (i * 37) % 256);
        noise[0] = 0xff; noise[1] = 0xd8;
        expect(() => I.readExif(noise)).not.toThrow();
    });
});

describe('sharpness on high density screens', () => {
    it('draws picture pixels exactly once each picture pixel covers two or more device pixels', () => {
        expect(I.renderingFor(1, 2)).toBe('pixelated');
        expect(I.renderingFor(1, 1)).toBe('auto');
        expect(I.renderingFor(0.5, 2)).toBe('auto');
        expect(I.renderingFor(3, 1)).toBe('pixelated');
        expect(I.renderingFor(1, undefined)).toBe('auto');
    });
});
