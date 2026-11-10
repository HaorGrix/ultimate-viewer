import * as vscode from 'vscode';
import type { LmSupport } from './lmApi';
import { allowSensitiveFilesEnabled, mcpAutoRegisterEnabled, workspaceRoots } from './settings';
import { serverArgs } from '../mcpConfig';

export const MCP_PROVIDER_ID = 'ultimateViewer.documentReader';

export interface McpRegistration {
    disposable: vscode.Disposable;
    /** One sentence for the status log. */
    status(): string;
}

/**
 * Offers the MCP server to the editor's own agent. The provider is always registered but returns no server until the
 * setting `ultimateViewer.agentTools.mcpAutoRegister` is on, so nothing starts by itself. The server is launched with the
 * editor's own runtime in Node mode, so no separate Node install is needed.
 */
export function registerMcpProvider(support: LmSupport, serverPath: string): McpRegistration | undefined {
    if (!support.registerMcpProvider || !support.mcpStdioDefinition) return undefined;
    const define = support.mcpStdioDefinition;
    const changed = new vscode.EventEmitter<void>();
    const provider = {
        onDidChangeMcpServerDefinitions: changed.event,
        provideMcpServerDefinitions: async (): Promise<unknown[]> => {
            const roots = workspaceRoots();
            if (!mcpAutoRegisterEnabled() || roots.length === 0) return [];
            return [define('FileGrix document reader', process.execPath, serverArgs({ serverPath, roots, allowSensitive: allowSensitiveFilesEnabled() }), { ELECTRON_RUN_AS_NODE: '1' })];
        },
    };
    const registration = support.registerMcpProvider(MCP_PROVIDER_ID, provider);
    const subs = [
        vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration('ultimateViewer.agentTools.mcpAutoRegister') || e.affectsConfiguration('ultimateViewer.agentTools.allowSensitiveFiles')) changed.fire(); }),
        vscode.workspace.onDidChangeWorkspaceFolders(() => changed.fire()),
    ];
    return {
        disposable: vscode.Disposable.from(registration, changed, ...subs),
        status: () => !mcpAutoRegisterEnabled() ? 'registered with the editor, offering no server (ultimateViewer.agentTools.mcpAutoRegister is off)' : workspaceRoots().length === 0 ? 'on, but no workspace folder is open, so no server is offered' : `offering the server for ${workspaceRoots().length} workspace folder(s)`,
    };
}
