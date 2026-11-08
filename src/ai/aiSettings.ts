import * as vscode from 'vscode';
import { DEFAULT_MAX_CHARS, clampMaxChars } from '../webview/aiContext';

export interface AiSettings {
    enabled: boolean;
    /** The id of the target used last, or '' for none. */
    defaultTarget: string;
    confirmBeforeSend: boolean;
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
        maxChars: clampMaxChars(config.get<number>('maxChars', DEFAULT_MAX_CHARS)),
        customTargets: config.get<unknown>('customTargets', []),
    };
}
