import * as vscode from 'vscode';
import { limitsFromSettings } from './limits';
import type { ExtractSettingsSnapshot } from './service';

/** Reads the three `ultimateViewer.extract.*` settings. Pass this function as `ExtractServiceOptions.settings`. */
export function readExtractSettings(): ExtractSettingsSnapshot {
    const config = vscode.workspace.getConfiguration('ultimateViewer.extract');
    return limitsFromSettings({
        maxCharacters: config.get<number>('maxCharacters'),
        timeoutSeconds: config.get<number>('timeoutSeconds'),
        includeComments: config.get<boolean>('includeComments'),
    });
}
