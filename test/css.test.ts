import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(__dirname, '..', 'src', 'webview');
const sheets = readdirSync(dir).filter((f) => f.endsWith('.css'));

/** Lines that use color-mix(), with whether each sits inside an @supports block and what the previous declaration was. */
function colorMixUses(css: string): { line: number; text: string; guarded: boolean; custom: boolean; previous: string }[] {
    const uses: { line: number; text: string; guarded: boolean; custom: boolean; previous: string }[] = [];
    const stack: boolean[] = [];
    const lines = css.split('\n');
    lines.forEach((text, index) => {
        const opens = (text.match(/\{/g) ?? []).length;
        const closes = (text.match(/\}/g) ?? []).length;
        const trimmed = text.trim();
        if (text.includes('color-mix(') && !trimmed.startsWith('@supports') && !trimmed.startsWith('/*') && !trimmed.startsWith('*')) {
            const property = (/(-{0,2}[a-z-]+)\s*:[^;{}]*color-mix\(/.exec(text) ?? [])[1] ?? text.trim().split(':')[0];
            const previous = lines.slice(0, index).reverse().find((l) => l.trim() !== '' && !l.trim().startsWith('/*')) ?? '';
            uses.push({ line: index + 1, text: text.trim(), guarded: stack.some(Boolean), custom: property.startsWith('--'), previous: previous.trim() });
        }
        for (let i = 0; i < opens; i++) stack.push(/@supports/.test(text));
        for (let i = 0; i < closes; i++) stack.pop();
    });
    return uses;
}

describe('color-mix() never ships without a fallback (VS Code 1.75 runs Chromium 102, which lacks it)', () => {
    it.each(sheets)('%s', (sheet) => {
        for (const use of colorMixUses(readFileSync(join(dir, sheet), 'utf8'))) {
            if (use.guarded) continue;
            // A custom property cannot fall back by repeating it, so it must sit inside @supports.
            expect(use.custom, `${sheet}:${use.line} sets a custom property with color-mix() outside @supports`).toBe(false);
            // A normal property falls back when the line before declares the same property with a plain colour.
            const property = (/(-{0,2}[a-z-]+)\s*:[^;{}]*color-mix\(/.exec(use.text) ?? [])[1] ?? '';
            const sameLine = use.text.split(property + ':').length > 2 && !/^[^;]*color-mix\(/.test(use.text.slice(use.text.indexOf(property + ':') + property.length));
            const lineBefore = use.previous.startsWith(property + ':') && !use.previous.includes('color-mix(');
            expect(sameLine || lineBefore, `${sheet}:${use.line} needs a plain ${property} declaration just before it`).toBe(true);
        }
    });

    it('finds the guarded uses', () => {
        const all = sheets.flatMap((s) => colorMixUses(readFileSync(join(dir, s), 'utf8')));
        expect(all.length).toBeGreaterThan(10);
        expect(all.some((u) => u.guarded)).toBe(true);
    });
});
