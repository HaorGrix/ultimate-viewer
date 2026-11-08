import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { Core, H, scanFixture } from './helpers.js';

const require = createRequire(import.meta.url);
const M = require('../../src/webview/hidden/model.js');
const i18n = require('../../src/webview/i18n.js');
const web = join(import.meta.dirname, '..', '..', 'src', 'webview');
const t = (key, vars) => (vars ? key.replace(/\{(\w+)\}/g, (m, n) => String(vars[n])) : key);

describe('setting and scan decision', () => {
    it('reads the three modes and defaults to badge', () => {
        expect(M.parseMode('off')).toBe('off');
        expect(M.parseMode('banner')).toBe('banner');
        expect(M.parseMode('badge')).toBe('badge');
        for (const v of [undefined, null, 'x', 3]) expect(M.parseMode(v)).toBe('badge');
    });
    it('scans small files after load, waits for big ones, never scans when off, and cannot scan a streamed file', () => {
        expect(M.autoScanDecision({ mode: 'badge', size: 1000, hasBytes: true })).toBe('scan');
        expect(M.autoScanDecision({ mode: 'banner', size: 1000, hasBytes: true })).toBe('scan');
        expect(M.autoScanDecision({ mode: 'badge', size: M.AUTO_SCAN_MAX_BYTES + 1, hasBytes: true })).toBe('wait-large');
        expect(M.autoScanDecision({ mode: 'off', size: 10, hasBytes: true })).toBe('off');
        expect(M.autoScanDecision({ mode: 'badge', size: 0, hasBytes: false })).toBe('streamed');
    });
});

describe('badge, names and summary', () => {
    it('shows the number, the most serious colour and a plus sign when capped', async () => {
        const r = await scanFixture('hidden-content-agent.docx');
        expect(M.badge(r)).toEqual({ text: String(r.counts.total), severity: 'suspicious', count: r.counts.total });
        expect(M.badge({ counts: { suspicious: 0, warning: 2, info: 1, total: 3 }, capped: true })).toEqual({ text: '3+', severity: 'warning', count: 3 });
        expect(M.badge({ counts: { suspicious: 0, warning: 0, info: 0, total: 0 } }).text).toBe('');
        expect(M.badge(null).severity).toBe('none');
    });
    it('builds a name that starts with the visible word and carries the count', () => {
        expect(M.buttonName(t, 'idle', null)).toBe('Hidden');
        expect(M.buttonName(t, 'scanning', null)).toBe('Hidden scanning');
        expect(M.buttonName(t, 'done', { counts: { total: 0, suspicious: 0 } })).toBe('Hidden none found');
        expect(M.buttonName(t, 'done', { counts: { total: 7, suspicious: 2 }, capped: true })).toBe('Hidden 7+ found, 2 suspicious');
    });
    it('says in one line how many findings of each severity, and whether the list was capped or cancelled', () => {
        const r = { counts: { suspicious: 1, warning: 2, info: 3, total: 6 }, capped: true, maxFindings: 500, dropped: 40, cancelled: true };
        expect(M.summaryText(t, r)).toBe('1 suspicious, 2 warnings, 3 information The list shows the first 500 findings. At least 40 more were not listed. The scan was cancelled, so the list is incomplete.');
    });
    it('groups by severity then category in the documented order and lists what the check covers once', async () => {
        const r = await scanFixture('hidden-content-notes.md');
        const groups = M.groupFindings(r.findings);
        expect(groups.map((g) => g.severity)).toEqual(['suspicious', 'warning', 'info']);
        expect(groups.reduce((n, g) => n + g.count, 0)).toBe(r.findings.length);
        const order = Object.keys(Core.CATEGORIES);
        for (const g of groups) {
            const idx = g.categories.map((c) => order.indexOf(c.category));
            expect(idx).toEqual([...idx].sort((a, b) => a - b));
        }
        const covered = M.coveredList(r);
        expect(covered.length).toBe(new Set(covered).size);
        expect(covered.length).toBeGreaterThan(5);
    });
});

describe('report file name', () => {
    it('is a bare name that the host accepts', () => {
        expect(M.reportFileName('report.docx')).toBe('report-docx-hidden-content.md');
        expect(M.reportFileName('../../etc/passwd')).toBe('-..-etc-passwd-hidden-content.md');
        expect(M.reportFileName('a\u202Eb:c*?.pdf')).toBe('a-b-c---pdf-hidden-content.md');
        expect(M.reportFileName('.hidden')).toBe('-hidden-hidden-content.md');
        expect(M.reportFileName('')).toBe('document-hidden-content.md');
        expect(M.reportFileName('x'.repeat(300)).length).toBeLessThanOrEqual(130);
        expect(M.reportFileName('বাংলা.docx')).toMatch(/hidden-content\.md$/);
    });
});

describe('Bengali strings', () => {
    it('has a Bengali entry for every category, severity label and every string the panel shows', () => {
        const bn = i18n.DICTIONARY.bn;
        for (const label of Object.values(Core.CATEGORIES)) expect(bn[label], label).toBeTruthy();
        for (const label of Object.values(M.SEVERITY_LABEL)) expect(bn[label], label).toBeTruthy();
        const keys = new Set();
        for (const file of ['hiddenUi.js', 'hidden/model.js']) {
            const source = readFileSync(join(web, file), 'utf8');
            for (const m of source.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)) keys.add(m[1].replace(/\\'/g, "'"));
        }
        expect(keys.size).toBeGreaterThan(30);
        for (const key of keys) expect(bn[key], key).toBeTruthy();
    });
    it('keeps the variables of every translated sentence', () => {
        const bn = i18n.DICTIONARY.bn;
        for (const key of Object.keys(bn)) {
            const wanted = (key.match(/\{\w+\}/g) || []).sort();
            const got = (bn[key].match(/\{\w+\}/g) || []).sort();
            expect(got, key).toEqual(wanted);
        }
    });
});

describe('page wiring', () => {
    const manifest = JSON.parse(readFileSync(join(web, 'scripts.json'), 'utf8'));
    it('loads every scanner before the registry, the registry before the panel and the panel before the shell', () => {
        const list = manifest.scripts;
        const at = (f) => list.indexOf(f);
        for (const f of ['hidden/core.js', 'hidden/textScan.js', 'hidden/markupScan.js', 'hidden/wordScan.js', 'hidden/excelScan.js', 'hidden/pptxScan.js', 'hidden/pdfScan.js', 'hidden/archiveScan.js', 'hidden/imageScan.js', 'hidden/sqliteScan.js']) {
            expect(at(f), f).toBeGreaterThan(-1);
            expect(at(f), f).toBeLessThan(at('hidden/index.js'));
        }
        expect(at('hidden/instructionPatterns.js')).toBeLessThan(at('hidden/textScan.js'));
        expect(at('hidden/xmlLite.js')).toBeLessThan(at('hidden/markupScan.js'));
        expect(at('hidden/mdLinks.js')).toBeLessThan(at('hidden/markupScan.js'));
        expect(at('hidden/ooxmlShared.js')).toBeLessThan(at('hidden/wordScan.js'));
        expect(at('hidden/index.js')).toBeLessThan(at('hiddenUi.js'));
        expect(at('hidden/model.js')).toBeLessThan(at('hiddenUi.js'));
        expect(manifest.styles).toContain('hiddenView.css');
    });
    it('exposes the registry entry points the host features rely on', () => {
        expect(typeof H.scan).toBe('function');
        expect(typeof H.scanSnippet).toBe('function');
        expect(typeof H.detect).toBe('function');
    });
});
