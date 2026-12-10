import * as vscode from 'vscode';
import type { LatexEnginePreference } from '../engine';

export interface LatexSettings {
    readonly engine: LatexEnginePreference;
    readonly buildOnSave: boolean;
    readonly openPreviewAfterBuild: boolean;
    readonly timeoutMs: number;
    readonly outputFolder: string;
}

export function readLatexSettings(): LatexSettings {
    const config = vscode.workspace.getConfiguration('ultimateViewer.latex');
    const engine = config.get<string>('engine');
    const seconds = Number(config.get<number>('timeoutSeconds', 300));
    const folder = (config.get<string>('outputFolder', '.filegrix-build') ?? '').trim();
    return {
        engine: engine === 'tectonic' || engine === 'latexmk' ? engine : 'auto',
        buildOnSave: config.get<boolean>('buildOnSave', true),
        openPreviewAfterBuild: config.get<boolean>('openPreviewAfterBuild', true),
        timeoutMs: (Number.isFinite(seconds) ? Math.min(Math.max(seconds, 10), 1800) : 300) * 1000,
        outputFolder: /^[\w.-]+$/.test(folder) && folder !== '.' && folder !== '..' ? folder : '.filegrix-build',
    };
}
