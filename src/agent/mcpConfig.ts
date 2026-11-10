/** Ready-to-paste MCP configuration for the clients people use. Pure text building, no vscode import, no secrets: the server needs none. */

export type Verification = 'verified' | 'partly-verified' | 'unverified';

export interface ClientSnippet {
    id: string;
    label: string;
    verification: Verification;
    /** Where the text goes, in one sentence. */
    where: string;
    /** What was checked against the vendor documentation and what was not. */
    note: string;
    text: string;
}

export interface SnippetInput {
    /** Absolute path of dist/mcp/server.js. */
    serverPath: string;
    /** Folders the server may read. Empty gives a placeholder the person must replace. */
    roots: readonly string[];
    platform?: NodeJS.Platform;
    /** Adds --allow-sensitive-files. Only the editor's own registration sets it, from the person's setting. */
    allowSensitive?: boolean;
}

export const SERVER_NAME = 'ultimate-viewer';
export const ROOT_PLACEHOLDER = '/path/to/folder-the-agent-may-read';

export function shellQuote(value: string, platform: NodeJS.Platform = process.platform): string {
    if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(value)) return value;
    if (platform === 'win32') return `"${value.replace(/"/g, '\\"')}"`;
    return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function serverArgs(input: SnippetInput): string[] {
    const roots = input.roots.length > 0 ? input.roots : [ROOT_PLACEHOLDER];
    return [input.serverPath, ...roots.flatMap((r) => ['--root', r]), ...(input.allowSensitive ? ['--allow-sensitive-files'] : [])];
}

function mcpServersJson(input: SnippetInput, extra: Record<string, unknown> = {}): string {
    return JSON.stringify({ mcpServers: { [SERVER_NAME]: { ...extra, command: 'node', args: serverArgs(input) } } }, null, 2);
}

function yamlQuote(value: string): string {
    return JSON.stringify(value);
}

export function buildSnippets(input: SnippetInput): ClientSnippet[] {
    const platform = input.platform ?? process.platform;
    const args = serverArgs(input);
    const cli = `claude mcp add --transport stdio ${SERVER_NAME} -- node ${args.map((a) => shellQuote(a, platform)).join(' ')}`;
    const placeholderNote = input.roots.length === 0 ? ' No workspace folder is open, so replace the placeholder after --root with the folder the agent may read.' : '';
    return [
        { id: 'claude-code', label: 'Claude Code (command line)', verification: 'verified', where: 'Run in a terminal inside your project. Add --scope user to make it available in all projects, or --scope project to share it through .mcp.json.', note: `Syntax checked against the Claude Code documentation (claude mcp add ... -- command args).${placeholderNote}`, text: cli },
        { id: 'claude-desktop', label: 'Claude Desktop', verification: 'verified', where: 'Merge into claude_desktop_config.json (macOS ~/Library/Application Support/Claude, Windows %APPDATA%\\Claude), then restart Claude Desktop.', note: `Format checked against the MCP quickstart.${placeholderNote}`, text: mcpServersJson(input) },
        { id: 'vscode', label: 'VS Code (GitHub Copilot agent mode)', verification: 'verified', where: 'Save as .vscode/mcp.json in the workspace, or use "MCP: Open User Configuration". FileGrix can also register the server itself: turn on ultimateViewer.agentTools.mcpAutoRegister.', note: `Top-level key servers with type stdio checked against the VS Code documentation.${placeholderNote}`, text: JSON.stringify({ servers: { [SERVER_NAME]: { type: 'stdio', command: 'node', args } } }, null, 2) },
        { id: 'cursor', label: 'Cursor', verification: 'verified', where: 'Save as .cursor/mcp.json in the project, or merge into ~/.cursor/mcp.json for all projects.', note: `Locations and format checked against the Cursor documentation.${placeholderNote}`, text: mcpServersJson(input, { type: 'stdio' }) },
        { id: 'windsurf', label: 'Windsurf', verification: 'unverified', where: 'Merge into ~/.codeium/windsurf/mcp_config.json (the Cascade "Manage MCP servers" view opens it).', note: `The mcpServers format is common to most clients, but the Windsurf documentation moved and the path could not be confirmed on this date.${placeholderNote}`, text: mcpServersJson(input) },
        { id: 'cline', label: 'Cline', verification: 'verified', where: 'In the Cline panel open MCP Servers, Configure, "Configure MCP Servers", and merge into cline_mcp_settings.json.', note: `Format (command, args, disabled, autoApprove) checked against the Cline documentation. The file path is reached through the UI.${placeholderNote}`, text: mcpServersJson(input, { disabled: false, autoApprove: [] }) },
        { id: 'roo', label: 'Roo Code', verification: 'verified', where: 'Save as .roo/mcp.json in the project root (project level), or add through Roo Code settings, MCP Servers, Edit Global MCP.', note: `Project file and format checked against the Roo Code documentation.${placeholderNote}`, text: mcpServersJson(input, { disabled: false, alwaysAllow: [] }) },
        { id: 'continue', label: 'Continue', verification: 'partly-verified', where: 'Save as .continue/mcpServers/ultimate-viewer.yaml in the workspace.', note: `Folder and the mcpServers list with name, type, command and args checked against the Continue documentation. The value "v1" for schema is from memory and the documentation only says to add name, version and schema.${placeholderNote}`, text: ['name: FileGrix document reader', 'version: 0.0.1', 'schema: v1', 'mcpServers:', `  - name: ${SERVER_NAME}`, '    type: stdio', '    command: node', '    args:', ...args.map((a) => `      - ${yamlQuote(a)}`)].join('\n') },
        { id: 'kiro', label: 'Kiro', verification: 'verified', where: 'Save as .kiro/settings/mcp.json in the workspace, or merge into ~/.kiro/settings/mcp.json for all workspaces.', note: `Locations and format checked against the Kiro documentation.${placeholderNote}`, text: mcpServersJson(input, { disabled: false }) },
        { id: 'antigravity', label: 'Antigravity', verification: 'verified', where: 'Merge into mcp_config.json: ~/.gemini/config/mcp_config.json for all projects, or <workspace>/.agents/mcp_config.json for one. In the IDE: agent panel menu, MCP Servers, Manage MCP Servers, View raw config.', note: `Locations and format checked against the Antigravity documentation.${placeholderNote}`, text: mcpServersJson(input) },
        { id: 'generic', label: 'Other client (generic)', verification: 'unverified', where: 'Use for any client that reads an mcpServers JSON object. Otherwise give the client this command: node followed by the arguments.', note: `The mcpServers shape is the most common convention, not a standard. Check your client's documentation.${placeholderNote}`, text: mcpServersJson(input) },
    ];
}
