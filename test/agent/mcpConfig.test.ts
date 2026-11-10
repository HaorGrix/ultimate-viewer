import { describe, expect, it } from 'vitest';
import { buildSnippets, serverArgs, ROOT_PLACEHOLDER, shellQuote } from '../../src/agent/mcpConfig';

const input = { serverPath: '/ext/dist/mcp/server.js', roots: ['/work/one', '/work/two words'], platform: 'darwin' as const };

describe('MCP client snippets', () => {
    const snippets = buildSnippets(input);
    const get = (id: string) => snippets.find((s) => s.id === id);

    it('cover the clients and mark each honestly', () => {
        expect(snippets.map((s) => s.id)).toEqual(['claude-code', 'claude-desktop', 'vscode', 'cursor', 'windsurf', 'cline', 'roo', 'continue', 'kiro', 'antigravity', 'generic']);
        expect(snippets.filter((s) => s.verification === 'unverified').map((s) => s.id)).toEqual(['windsurf', 'generic']);
        expect(get('continue')?.verification).toBe('partly-verified');
        for (const s of snippets) { expect(s.where.length).toBeGreaterThan(20); expect(s.note.length).toBeGreaterThan(20); }
    });

    it('builds a Claude Code command with every root and shell quoting', () => {
        expect(get('claude-code')?.text).toBe("claude mcp add --transport stdio ultimate-viewer -- node /ext/dist/mcp/server.js --root /work/one --root '/work/two words'");
    });

    it('builds JSON that parses and holds the absolute server path and roots', () => {
        for (const id of ['claude-desktop', 'cursor', 'windsurf', 'cline', 'roo', 'kiro', 'antigravity', 'generic']) {
            const j = JSON.parse(get(id)?.text ?? '') as { mcpServers: Record<string, { command: string; args: string[] }> };
            expect(j.mcpServers['ultimate-viewer'].command).toBe('node');
            expect(j.mcpServers['ultimate-viewer'].args).toEqual(['/ext/dist/mcp/server.js', '--root', '/work/one', '--root', '/work/two words']);
        }
        const vs = JSON.parse(get('vscode')?.text ?? '') as { servers: Record<string, { type: string }> };
        expect(vs.servers['ultimate-viewer'].type).toBe('stdio');
        expect(JSON.parse(get('cursor')?.text ?? '').mcpServers['ultimate-viewer'].type).toBe('stdio');
    });

    it('builds the Continue YAML with quoted arguments', () => {
        const y = get('continue')?.text ?? '';
        expect(y).toContain('schema: v1');
        expect(y).toContain('      - "/work/two words"');
    });

    it('uses a placeholder and says so when no folder is open', () => {
        const none = buildSnippets({ serverPath: '/s.js', roots: [] });
        expect(none[0].text).toContain(ROOT_PLACEHOLDER);
        expect(none.every((s) => s.note.includes('No workspace folder is open'))).toBe(true);
    });

    it('contains no secret-looking text and no environment block', () => {
        for (const s of snippets) expect(s.text).not.toMatch(/token|secret|password|api[_-]?key|"env"/i);
    });

    it('quotes for the shell', () => {
        expect(shellQuote("it's here", 'linux')).toBe("'it'\\''s here'");
        expect(shellQuote('C:\\Program Files\\x', 'win32')).toBe('"C:\\Program Files\\x"');
        expect(shellQuote('/plain/path', 'linux')).toBe('/plain/path');
    });
});

describe('sensitive-file flag', () => {
    it('is absent by default and added only when asked', () => {
        expect(serverArgs({ serverPath: '/s.js', roots: ['/r'] })).not.toContain('--allow-sensitive-files');
        expect(serverArgs({ serverPath: '/s.js', roots: ['/r'], allowSensitive: true })).toContain('--allow-sensitive-files');
        for (const snippet of buildSnippets({ serverPath: '/s.js', roots: ['/r'] })) expect(snippet.text).not.toContain('allow-sensitive-files');
    });
});
