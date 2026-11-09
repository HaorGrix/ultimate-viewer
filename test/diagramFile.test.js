import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Diagram = require('../src/webview/diagramFile.js');

describe('standalone diagram files', () => {
    it('names the Mermaid extensions case-insensitively', () => {
        expect(Diagram.isDiagramExtension('mmd')).toBe(true);
        expect(Diagram.isDiagramExtension('MERMAID')).toBe(true);
        expect(Diagram.isDiagramExtension('md')).toBe(false);
        expect(Diagram.isDiagramExtension(undefined)).toBe(false);
    });

    it('wraps the file text in one Mermaid block', () => {
        expect(Diagram.asMarkdown('graph TD\n  A --> B\n\n')).toBe('```mermaid\ngraph TD\n  A --> B\n```\n');
    });

    it('uses a longer fence when the diagram contains backticks', () => {
        const out = Diagram.asMarkdown('graph TD\n  A["```"] --> B');
        expect(out.startsWith('````mermaid\n')).toBe(true);
        expect(out.endsWith('\n````\n')).toBe(true);
    });
});
