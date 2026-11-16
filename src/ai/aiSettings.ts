import * as vscode from 'vscode';
import { DEFAULT_MAX_CHARS, clampMaxChars } from '../webview/aiContext';

export interface AiSettings {
    enabled: boolean;
    /** The id of the target used last, or '' for none. */
    defaultTarget: string;
    confirmBeforeSend: boolean;
    /** Allow routes that start the agent working at once (default false: fill the agent's input only). */
    allowAutoRun: boolean;
    /** Where a prompt goes: into the conversation that is already open ('current') or into a new one each time ('new'). */
    conversation: 'current' | 'new';
    maxChars: number;
    /** The raw setting; targets.ts validates it. */
    customTargets: unknown;
}

export const AI_SECTION = 'ultimateViewer.ai';

export function readAiSettings(): AiSettings {
    const config = vscode.workspace.getConfiguration(AI_SECTION);
    return {
        enabled: config.get<boolean>('enabled', true),
        defaultTarget: config.get<string>('defaultTarget', ''),
        confirmBeforeSend: config.get<boolean>('confirmBeforeSend', true),
        allowAutoRun: config.get<boolean>('allowAutoRun', false),
        conversation: config.get<string>('conversation', 'current') === 'new' ? 'new' : 'current',
        maxChars: clampMaxChars(config.get<number>('maxChars', DEFAULT_MAX_CHARS)),
        customTargets: config.get<unknown>('customTargets', []),
    };
}
