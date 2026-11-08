import * as vscode from 'vscode';

/**
 * The language model tool and MCP definition APIs arrived after the oldest supported editor (1.75), so the typings in
 * @types/vscode 1.75 do not have them. These are the parts used here, checked at run time before any call.
 */

export interface LmInvocation<T> {
    input: T;
    toolInvocationToken?: unknown;
}

export interface LmPrepared {
    invocationMessage?: string;
    confirmationMessages?: { title: string; message: string };
}

export interface LmTool<T> {
    invoke(options: LmInvocation<T>, token: vscode.CancellationToken): Thenable<unknown>;
    prepareInvocation?(options: { input: T }, token: vscode.CancellationToken): Thenable<LmPrepared | undefined>;
}

export interface McpProvider {
    onDidChangeMcpServerDefinitions?: vscode.Event<void>;
    provideMcpServerDefinitions(token: vscode.CancellationToken): Thenable<unknown[]>;
}

interface LmNamespace {
    registerTool<T>(name: string, tool: LmTool<T>): vscode.Disposable;
    registerMcpServerDefinitionProvider?(id: string, provider: McpProvider): vscode.Disposable;
}

interface LmClasses {
    LanguageModelToolResult: new (parts: unknown[]) => unknown;
    LanguageModelTextPart: new (value: string) => unknown;
    McpStdioServerDefinition?: new (label: string, command: string, args?: string[], env?: Record<string, string | number | null>, version?: string) => unknown;
}

export interface LmSupport {
    registerTool: LmNamespace['registerTool'];
    registerMcpProvider?: (id: string, provider: McpProvider) => vscode.Disposable;
    textResult(texts: string[]): unknown;
    mcpStdioDefinition?: (label: string, command: string, args: string[], env: Record<string, string>) => unknown;
}

/** Undefined when the editor has no language model tools (older editors, web) so the caller simply skips registration. */
export function detectLm(): LmSupport | undefined {
    if (vscode.env.uiKind !== vscode.UIKind.Desktop) return undefined;
    const api = vscode as unknown as { lm?: Partial<LmNamespace> } & Partial<LmClasses>;
    if (!api.lm || typeof api.lm.registerTool !== 'function' || !api.LanguageModelToolResult || !api.LanguageModelTextPart) return undefined;
    const lm = api.lm as LmNamespace;
    const { LanguageModelToolResult: Result, LanguageModelTextPart: Text, McpStdioServerDefinition: Stdio } = api as LmClasses;
    return {
        registerTool: (name, tool) => lm.registerTool(name, tool),
        registerMcpProvider: lm.registerMcpServerDefinitionProvider && Stdio ? (id, provider) => (lm.registerMcpServerDefinitionProvider as NonNullable<LmNamespace['registerMcpServerDefinitionProvider']>)(id, provider) : undefined,
        textResult: (texts) => new Result(texts.map((t) => new Text(t))),
        mcpStdioDefinition: Stdio ? (label, command, args, env) => new Stdio(label, command, args, env) : undefined,
    };
}
