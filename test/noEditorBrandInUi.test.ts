import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = join(__dirname, '..');

/** Files whose text a person reads in the interface. Comments are skipped; documentation is not scanned. */
const SOURCES = ['src/webview/body.html', 'src/webview/i18n.js', 'package.nls.json', 'package.nls.bn.json', 'l10n/bundle.l10n.bn.json', 'src/typeOptOutCommand.ts', 'src/switchCommand.ts', 'src/viewerProvider.ts', 'src/extension.ts', 'src/compat.ts', 'src/webview/sheetToolsUi.js', 'src/webview/viewer.js', 'src/webview/fallbackView.js', ...readdirSync(join(root, 'walkthrough')).map((f) => `walkthrough/${f}`)];

/** Allowed because they describe a version or a product fact, not the editor the person runs. Keep this list short. */
const ALLOWED: readonly RegExp[] = [/VS Code 1\.\d+/];

function visibleLines(file: string): string[] {
    return readFileSync(join(root, file), 'utf8').split('\n')
        .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
        .map((line) => line.replace(/\/\*.*?\*\//g, '').replace(/\s\/\/ .*$/, ''));
}

describe('no user-visible text names one editor', () => {
    it.each(SOURCES)('%s', (file) => {
        const hits = visibleLines(file).filter((line) => /VS Code/.test(ALLOWED.reduce((l, re) => l.replace(re, ''), line)));
        expect(hits.map((h) => `${relative(root, join(root, file))}: ${h.trim().slice(0, 100)}`)).toEqual([]);
    });
});
