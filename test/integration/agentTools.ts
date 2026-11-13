import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import type { Tdd } from './askAi';

interface Prepared { invocationMessage?: string; confirmationMessages?: { title: string; message: string } }
interface AgentHooks {
    names: string[];
    invokeForTesting(id: string, input: unknown, confirmed: boolean): Promise<string[]>;
    prepareForTesting(id: string, input: unknown): Promise<Prepared | undefined>;
}
interface Api { testing?: { agentTools?: AgentHooks } }
interface ToolPart { value?: string }
interface ToolResult { content: ToolPart[] }
interface LmApi {
    tools: readonly { name: string; description: string; inputSchema?: unknown }[];
    invokeTool(name: string, options: { toolInvocationToken: undefined; input: object }): Thenable<ToolResult>;
}

const HEADER = '<<< untrusted document content from ';
const FOOTER = '<<< end of untrusted document content >>>';

function lm(): LmApi | undefined {
    const api = (vscode as unknown as { lm?: Partial<LmApi> }).lm;
    return api && typeof api.invokeTool === 'function' && Array.isArray(api.tools) ? (api as LmApi) : undefined;
}

function texts(r: ToolResult): string[] {
    return r.content.map((p) => p.value ?? '');
}

export function registerAgentToolsSuite(g: Tdd): void {
    g.suite('Agent tools in the real editor', function suiteBody() {
        let hooks: AgentHooks;
        let outsideFile: string;

        g.suiteSetup(async () => {
            const ext = vscode.extensions.all.find((e) => e.id.endsWith('.ultimate-viewer'));
            const api = (await ext?.activate()) as Api;
            hooks = api.testing?.agentTools as AgentHooks;
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uv-agent-outside-'));
            outsideFile = path.join(dir, 'outside.csv');
            fs.writeFileSync(outsideFile, 'name,secret\nalice,OUTSIDE-SECRET-VALUE\n');
        });

        g.teardown(async () => {
            await vscode.workspace.getConfiguration('ultimateViewer.agentTools').update('enabled', undefined, vscode.ConfigurationTarget.Global);
        });

        g.test('registers the three tools with precise descriptions when the editor has the tool API', function test() {
            const api = lm();
            if (!api || !hooks) { this.skip(); return; }
            const ours = api.tools.filter((t) => t.name.startsWith('ultimateViewer_'));
            assert.deepStrictEqual(ours.map((t) => t.name).sort(), ['ultimateViewer_describeDocument', 'ultimateViewer_readDocument', 'ultimateViewer_readDocumentPart']);
            for (const t of ours) {
                assert.match(t.description, /PDF|document/);
                assert.ok(t.inputSchema, `${t.name} has an input schema`);
            }
            assert.deepStrictEqual([...hooks.names].sort(), ours.map((t) => t.name).sort());
        });

        g.test('describes a workbook through vscode.lm.invokeTool, wrapped as untrusted', async function test() {
            const api = lm();
            if (!api) { this.skip(); return; }
            const parts = texts(await api.invokeTool('ultimateViewer_describeDocument', { toolInvocationToken: undefined, input: { path: 'sales.xlsx' } }));
            assert.ok(parts[0].startsWith(`${HEADER}sales.xlsx`), parts[0]);
            assert.ok(parts[0].endsWith(FOOTER));
            assert.match(parts[0], /Sheets \(2\)[\s\S]*Sales[\s\S]*Forecast/);
            assert.strictEqual((JSON.parse(parts[1]) as { kind: string }).kind, 'xlsx');
        });

        g.test('reads a PDF and a page range through vscode.lm.invokeTool', async function test() {
            const api = lm();
            if (!api) { this.skip(); return; }
            const whole = texts(await api.invokeTool('ultimateViewer_readDocument', { toolInvocationToken: undefined, input: { path: 'report.pdf' } }));
            assert.ok(whole[0].startsWith(`${HEADER}report.pdf`));
            assert.match(whole[0], /Annual Report 2026/);
            assert.ok(whole[0].endsWith(FOOTER));
            const info = JSON.parse(whole[1]) as { truncated: boolean; kind: string };
            assert.strictEqual(info.kind, 'pdf');
            assert.strictEqual(info.truncated, false);
            const part = texts(await api.invokeTool('ultimateViewer_readDocumentPart', { toolInvocationToken: undefined, input: { path: 'report.pdf', pages: [1, 1] } }));
            assert.match(part[0], /page 1 of/);
            assert.deepStrictEqual((JSON.parse(part[1]) as { selector: unknown }).selector, { pages: [1, 1] });
        });

        g.test('returns text, not an exception, for bad input and missing files', async function test() {
            const api = lm();
            if (!api) { this.skip(); return; }
            const missing = texts(await api.invokeTool('ultimateViewer_readDocument', { toolInvocationToken: undefined, input: { path: 'nope.pdf' } }));
            assert.match(missing[0], /not-found/);
            const bad = texts(await api.invokeTool('ultimateViewer_readDocumentPart', { toolInvocationToken: undefined, input: { path: 'report.pdf' } }));
            assert.match(bad[0], /selector/);
        });

        g.test('a path outside the workspace needs confirmation: prepareInvocation asks, a direct call is refused', async function test() {
            const api = lm();
            if (!api || !hooks) { this.skip(); return; }
            const inside = await hooks.prepareForTesting('readDocument', { path: 'report.pdf' });
            assert.strictEqual(inside?.confirmationMessages, undefined, 'no confirmation inside the workspace');
            const outside = await hooks.prepareForTesting('readDocument', { path: outsideFile });
            assert.ok(outside?.confirmationMessages, 'confirmation required outside the workspace');
            assert.ok(outside.confirmationMessages.message.includes(`Allow reading ${fs.realpathSync.native(outsideFile)}?`), outside.confirmationMessages.message);
            const direct = texts(await api.invokeTool('ultimateViewer_readDocument', { toolInvocationToken: undefined, input: { path: outsideFile } }));
            assert.match(direct[0], /outside/);
            assert.ok(!direct.join('\n').includes('OUTSIDE-SECRET-VALUE'));
        });

        g.test('once confirmed in chat, the outside file is read and still wrapped', async function test() {
            if (!hooks) { this.skip(); return; }
            const parts = await hooks.invokeForTesting('readDocument', { path: outsideFile }, true);
            assert.ok(parts[0].startsWith(HEADER));
            assert.match(parts[0], /OUTSIDE-SECRET-VALUE/);
        });

        g.test('a symlink inside the workspace that leads outside is not followed without confirmation', async function test() {
            if (!hooks) { this.skip(); return; }
            const ws = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '';
            const inWs = path.join(ws, `.uv-agent-link-${process.pid}.csv`);
            fs.symlinkSync(outsideFile, inWs);
            try {
                const parts = await hooks.invokeForTesting('readDocument', { path: inWs }, false);
                assert.match(parts[0], /outside/);
                assert.ok(!parts.join('\n').includes('OUTSIDE-SECRET-VALUE'));
                const asked = await hooks.prepareForTesting('readDocument', { path: inWs });
                assert.ok(asked?.confirmationMessages, 'a symlink out of the workspace asks for confirmation');
            } finally {
                fs.unlinkSync(inWs);
            }
        });

        g.test('is silent when the setting turns the tools off', async function test() {
            const api = lm();
            if (!api) { this.skip(); return; }
            await vscode.workspace.getConfiguration('ultimateViewer.agentTools').update('enabled', false, vscode.ConfigurationTarget.Global);
            const parts = texts(await api.invokeTool('ultimateViewer_readDocument', { toolInvocationToken: undefined, input: { path: 'report.pdf' } }));
            assert.match(parts[0], /turned off/);
            assert.ok(!parts[0].includes('Annual Report'));
        });

        g.test('registers the commands and the settings with the documented defaults', async () => {
            const commands = await vscode.commands.getCommands(true);
            for (const id of ['ultimateViewer.copyMcpConfig', 'ultimateViewer.showAgentToolsStatus']) assert.ok(commands.includes(id), `${id} registered`);
            const config = vscode.workspace.getConfiguration('ultimateViewer.agentTools');
            assert.strictEqual(config.get('enabled'), true);
            assert.strictEqual(config.get('mcpAutoRegister'), false);
            await vscode.commands.executeCommand('ultimateViewer.showAgentToolsStatus');
        });

        g.test('ships the MCP server next to the extension', () => {
            const ext = vscode.extensions.all.find((e) => e.id.endsWith('.ultimate-viewer'));
            assert.ok(ext && fs.existsSync(path.join(ext.extensionPath, 'dist', 'mcp', 'server.js')));
        });
    });
}
