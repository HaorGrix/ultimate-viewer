import { join } from 'node:path';
import * as vscode from 'vscode';
import { ExtractService } from '../../extract/service';
import type { Logger } from '../../logger';
import { copyMcpConfiguration, showAgentToolsStatus } from './commands';
import { detectLm } from './lmApi';
import { registerMcpProvider } from './mcpRegistration';
import { registerLanguageModelTools, type RegisteredTools } from './registerTools';
import { readAgentSettings } from './settings';

export interface AgentToolsHandle {
    /** Present for the integration test only. */
    tools?: RegisteredTools;
}

/** Desktop only. Loaded by src/agentLoader.ts from dist/agent/register.js, never bundled into the web build. */
export function activateAgentTools(context: vscode.ExtensionContext, logger: Logger): AgentToolsHandle {
    const root = context.extensionUri.fsPath;
    const serverPath = join(root, 'dist', 'mcp', 'server.js');
    let service: ExtractService | undefined;
    const getService = (): ExtractService => {
        service ??= new ExtractService({ workers: 2, workerPath: join(root, 'dist', 'extract', 'worker.js'), settings: readAgentSettings });
        return service;
    };
    const support = detectLm();
    const lm = registerLanguageModelTools(getService, (m) => logger.info(m), support);
    const mcp = support ? registerMcpProvider(support, serverPath) : undefined;
    context.subscriptions.push(
        ...lm.disposables,
        ...(mcp ? [mcp.disposable] : []),
        { dispose: () => { void service?.dispose(); } },
        vscode.commands.registerCommand('ultimateViewer.copyMcpConfig', () => copyMcpConfiguration(serverPath)),
        vscode.commands.registerCommand('ultimateViewer.showAgentToolsStatus', () => showAgentToolsStatus({
            logger, serverPath, toolNames: lm.tools?.names ?? [], mcpStatus: mcp ? mcp.status() : 'not available in this editor',
        }))
    );
    logger.info(`Agent tools: ${lm.tools ? `${lm.tools.names.length} language model tools registered` : 'language model tool API not available in this editor'}; MCP provider ${mcp ? 'registered' : 'not available'}.`);
    return { tools: lm.tools };
}
