import { existsSync } from 'node:fs';
import * as vscode from 'vscode';
import type { Logger } from '../../logger';
import { buildSnippets, type ClientSnippet } from '../mcpConfig';
import { agentToolsEnabled, readAgentLimits, workspaceRoots } from './settings';

export interface AgentStatusInput {
    logger: Logger;
    serverPath: string;
    toolNames: readonly string[];
    mcpStatus: string;
}

function verificationLabel(s: ClientSnippet): string {
    return s.verification === 'verified' ? vscode.l10n.t('checked against vendor documentation') : s.verification === 'partly-verified' ? vscode.l10n.t('partly checked against vendor documentation') : vscode.l10n.t('not verified');
}

export async function copyMcpConfiguration(serverPath: string): Promise<void> {
    if (!existsSync(serverPath)) {
        void vscode.window.showErrorMessage(vscode.l10n.t('The MCP server file was not found at {0}. Reinstall the extension.', serverPath));
        return;
    }
    const snippets = buildSnippets({ serverPath, roots: workspaceRoots() });
    const picked = await vscode.window.showQuickPick(
        snippets.map((s) => ({ label: s.label, description: verificationLabel(s), detail: s.where, snippet: s })),
        { title: vscode.l10n.t('Copy MCP Server Configuration'), placeHolder: vscode.l10n.t('Choose the AI client to configure'), matchOnDetail: true }
    );
    if (!picked) return;
    await vscode.env.clipboard.writeText(picked.snippet.text);
    void vscode.window.showInformationMessage(vscode.l10n.t('Copied the configuration for {0}. {1}', picked.snippet.label, picked.snippet.note));
}

export function showAgentToolsStatus(input: AgentStatusInput): void {
    const limits = readAgentLimits();
    const lines = [
        `Agent tools setting: ${agentToolsEnabled() ? 'on' : 'off'}`,
        `Language model tools registered: ${input.toolNames.length > 0 ? input.toolNames.join(', ') : 'none (this editor has no language model tool API)'}`,
        `MCP server file: ${input.serverPath} (${existsSync(input.serverPath) ? 'found' : 'missing'})`,
        `MCP registration with the editor: ${input.mcpStatus}`,
        `Readable folders: ${workspaceRoots().join(', ') || 'none (open a folder)'}`,
        `Limits: ${limits.maxCharacters} characters per call, ${Math.round(limits.timeoutMs / 1000)} seconds, ${Math.round(limits.maxFileBytes / 1024 / 1024)} MiB per file, comments ${limits.includeComments ? 'included' : 'left out'}`,
    ];
    for (const line of lines) input.logger.info(`Agent tools: ${line}`);
    input.logger.show();
}
