import * as vscode from 'vscode';
import { readExtractSettings } from '../../extract/vscodeSettings';
import type { ExtractSettingsSnapshot } from '../../extract/service';
import { clampAgentLimits, type AgentLimits } from '../limits';

const MIB = 1024 * 1024;

export function agentToolsEnabled(): boolean {
    return vscode.workspace.getConfiguration('ultimateViewer.agentTools').get<boolean>('enabled', true);
}

export function mcpAutoRegisterEnabled(): boolean {
    return vscode.workspace.getConfiguration('ultimateViewer.agentTools').get<boolean>('mcpAutoRegister', false);
}

export function allowSensitiveFilesEnabled(): boolean {
    return vscode.workspace.getConfiguration('ultimateViewer.agentTools').get<boolean>('allowSensitiveFiles', false);
}

/** The extract settings plus the file size cap from `ultimateViewer.maxFileSizeMB`. */
export function readAgentSettings(): ExtractSettingsSnapshot {
    const base = readExtractSettings();
    const mb = vscode.workspace.getConfiguration('ultimateViewer').get<number>('maxFileSizeMB', 100);
    return { ...base, limits: { ...base.limits, maxFileBytes: Math.max(1, mb) * MIB } };
}

export function readAgentLimits(): AgentLimits {
    const s = readAgentSettings();
    return clampAgentLimits({ ...s.limits, includeComments: s.includeComments });
}

/** Local file folders of the open workspace. Remote and virtual folders are not readable by the extractor. */
export function workspaceRoots(): string[] {
    return (vscode.workspace.workspaceFolders ?? []).filter((f) => f.uri.scheme === 'file').map((f) => f.uri.fsPath);
}
