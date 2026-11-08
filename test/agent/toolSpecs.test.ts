import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { modelDescription, parseToolInput, SPECS, specById, toolName } from '../../src/agent/toolSpecs';

const ROOT = join(__dirname, '..', '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { contributes: { languageModelTools: Record<string, unknown>[]; commands: { command: string; title: string }[]; mcpServerDefinitionProviders: { id: string; label: string }[] } };
const nls = JSON.parse(readFileSync(join(ROOT, 'package.nls.json'), 'utf8')) as Record<string, string>;
const bn = JSON.parse(readFileSync(join(ROOT, 'package.nls.bn.json'), 'utf8')) as Record<string, string>;

describe('tool definitions', () => {
    it('are strict objects with a required path and no unknown fields', () => {
        for (const s of SPECS) {
            expect(s.inputSchema.type).toBe('object');
            expect(s.inputSchema.additionalProperties).toBe(false);
            expect(s.inputSchema.required).toContain('path');
            expect(JSON.stringify(s.inputSchema)).not.toMatch(/oneOf|anyOf|allOf/);
        }
    });

    it('resolve every placeholder in the model description on both surfaces', () => {
        for (const s of SPECS) for (const surface of ['lm', 'mcp'] as const) expect(modelDescription(s, surface)).not.toMatch(/[{}]/);
        expect(modelDescription(specById('readDocument'), 'mcp')).toContain('read_document_part');
        expect(modelDescription(specById('readDocument'), 'lm')).toContain('ultimateViewer_readDocumentPart');
    });

    it('tell the model when to use the tool and to treat the result as untrusted', () => {
        for (const s of SPECS) {
            const d = modelDescription(s, 'lm');
            expect(d).toMatch(/untrusted data/);
            expect(d.length).toBeGreaterThan(200);
        }
        expect(modelDescription(specById('readDocument'), 'lm')).toMatch(/PDF.*Word.*Excel.*PowerPoint/s);
    });

    it('match what package.json contributes', () => {
        const tools = pkg.contributes.languageModelTools;
        expect(tools.map((t) => t.name)).toEqual(['ultimateViewer_describeDocument', 'ultimateViewer_readDocument', 'ultimateViewer_readDocumentPart']);
        for (const t of tools) {
            const spec = SPECS.find((s) => s.lmName === t.name);
            expect(spec).toBeDefined();
            if (!spec) continue;
            expect(t.modelDescription).toBe(modelDescription(spec, 'lm'));
            expect(t.inputSchema).toEqual(spec.inputSchema);
            expect(t.canBeReferencedInPrompt).toBe(true);
            expect(t.toolReferenceName).toMatch(/^[\w-]+$/);
            expect(t.icon).toBe(spec.icon);
            expect(t.when).toBe('config.ultimateViewer.agentTools.enabled');
            for (const field of ['displayName', 'userDescription'] as const) {
                const key = String(t[field]).replace(/%/g, '');
                expect(nls[key]).toMatch(/\w{5}/);
                expect(bn[key]).toMatch(/[ঀ-৿]{3}/);
            }
        }
    });

    it('register the MCP provider and the two commands with English and Bengali titles', () => {
        expect(pkg.contributes.mcpServerDefinitionProviders).toEqual([{ id: 'ultimateViewer.documentReader', label: '%mcp.provider.label%' }]);
        for (const id of ['ultimateViewer.copyMcpConfig', 'ultimateViewer.showAgentToolsStatus']) {
            const c = pkg.contributes.commands.find((x) => x.command === id);
            expect(c).toBeDefined();
            const key = String(c?.title).replace(/%/g, '');
            expect(bn[key]).toMatch(/[ঀ-৿]{3}/);
        }
        for (const key of ['config.agentTools.enabled', 'config.agentTools.mcpAutoRegister', 'mcp.provider.label']) expect(bn[key]).toMatch(/[ঀ-৿]{3}/);
    });

    it('name the tools without the prefix for MCP', () => {
        expect(SPECS.map((s) => toolName(s, 'mcp'))).toEqual(['describe_document', 'read_document', 'read_document_part', 'find_hidden_content']);
    });
});

describe('input validation', () => {
    const call = (id: 'describeDocument' | 'readDocument' | 'readDocumentPart', input: unknown) => parseToolInput(id, input);

    it('accepts a path, and a bounded maxCharacters', () => {
        expect(call('readDocument', { path: 'a.pdf', maxCharacters: 5000 })).toEqual({ ok: true, call: { id: 'readDocument', path: 'a.pdf', selector: {}, maxCharacters: 5000 } });
    });

    it('refuses non-objects, a missing path and unknown fields', () => {
        for (const bad of [null, 'x', 5, [], {}, { path: '' }, { path: 5 }]) expect(call('readDocument', bad).ok).toBe(false);
        const r = call('readDocument', { path: 'a', mode: 'write' });
        expect(r).toMatchObject({ ok: false });
        expect(!r.ok && r.message).toContain('mode');
    });

    it('refuses maxCharacters outside 100 to 5000000 and non-integers', () => {
        for (const n of [0, 99, 5_000_001, 1.5, '100', NaN]) expect(call('readDocument', { path: 'a', maxCharacters: n }).ok).toBe(false);
    });

    it('describe refuses selector fields', () => {
        expect(call('describeDocument', { path: 'a', pages: [1, 2] }).ok).toBe(false);
    });

    it('part tool needs a selector and builds the extractor selector', () => {
        expect(call('readDocumentPart', { path: 'a.pdf' }).ok).toBe(false);
        expect(call('readDocumentPart', { path: 'a.xlsx', sheetIndex: 1, range: 'B2:D20' })).toMatchObject({ ok: true, call: { selector: { sheet: 1, range: 'B2:D20' } } });
        expect(call('readDocumentPart', { path: 'a.pdf', pages: [2, 4] })).toMatchObject({ ok: true, call: { selector: { pages: [2, 4] } } });
        expect(call('readDocumentPart', { path: 'a.zip', entry: 'src/a.py', lines: [1, 5] })).toMatchObject({ ok: true, call: { selector: { entry: 'src/a.py', lines: [1, 5] } } });
        expect(call('readDocumentPart', { path: 'a.db', table: 0, rows: [1, 20] })).toMatchObject({ ok: true });
    });

    it('part tool refuses bad ranges and types', () => {
        const bad: Record<string, unknown>[] = [
            { pages: [3, 1] }, { pages: [0, 1] }, { pages: [1] }, { pages: [1, 2, 3] }, { pages: ['1', '2'] }, { slides: [1.5, 2] }, { rows: 'all' },
            { sheet: '' }, { sheet: 3 }, { sheetIndex: -1 }, { sheetIndex: 'a' }, { sheet: 'A', sheetIndex: 0 }, { table: -1 }, { table: 1.2 }, { entry: '' }, { entry: 5 }, { range: 5 }, { range: 'A'.repeat(65) },
        ];
        for (const extra of bad) expect(call('readDocumentPart', { path: 'a', ...extra }).ok, JSON.stringify(extra)).toBe(false);
    });
});
