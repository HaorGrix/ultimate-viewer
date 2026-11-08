import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = join(import.meta.dirname, '..', '..');
export const H = require('../../src/webview/hidden/index.js');
export const Core = require('../../src/webview/hidden/core.js');
export const Text = require('../../src/webview/hidden/textScan.js');
export const Patterns = require('../../src/webview/hidden/instructionPatterns.js');
export const Report = require('../../src/webview/hidden/report.js');
export const libs = {
    JSZip: require('jszip'),
    fflate: require('../../src/webview/libs/fflate.min.js'),
    XLSX: require('../../src/webview/libs/xlsx.full.min.js'),
};

export const fixturesDir = join(root, 'test', 'fixtures', 'hidden');
export const samplesDir = join(root, 'test', 'e2e', 'samples');
export const fixture = (name) => new Uint8Array(readFileSync(join(fixturesDir, name)));
export const sample = (name) => new Uint8Array(readFileSync(join(samplesDir, name)));
export const listFiles = (dir) => readdirSync(dir).filter((f) => !f.startsWith('.')).sort();

/** Scans bytes the way the page does. */
export const scan = (bytes, name, options) => H.scan({ bytes, name, libs }, options);
export const scanFixture = (name, options) => scan(fixture(name), name, options);

/** The findings of one category (and optionally one severity). */
export const of = (result, category, severity) => result.findings.filter((f) => f.category === category && (!severity || f.severity === severity));
export const has = (result, category, severity, pattern) => of(result, category, severity).some((f) => !pattern || pattern.test(f.summary + ' ' + f.excerpt + ' ' + f.where));

/** A scan run for the text-level tests. */
export function textRun(options) { return Core.createRun(options); }
export async function scanText(text, context) {
    const run = Core.createRun();
    await Text.scanText(text, run, context || {});
    return run.findings;
}
