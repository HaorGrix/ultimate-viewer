import * as vscode from 'vscode';

/** A setting that was renamed between builds: its old key and the key that replaced it. */
export interface RenamedSetting {
    oldKey: string;
    newKey: string;
}

/** `bengaliFont` became `contentFont` when the font choice was widened to every script. The values are the same. */
export const RENAMED_SETTINGS: readonly RenamedSetting[] = [{ oldKey: 'bengaliFont', newKey: 'contentFont' }];

type ScopedValue = Pick<vscode.WorkspaceConfiguration, 'inspect'>;

interface Scope {
    target: vscode.ConfigurationTarget;
    pick: (value: NonNullable<ReturnType<ScopedValue['inspect']>>) => unknown;
}

const SCOPES: readonly Scope[] = [
    { target: vscode.ConfigurationTarget.Global, pick: (v) => v.globalValue },
    { target: vscode.ConfigurationTarget.Workspace, pick: (v) => v.workspaceValue },
    { target: vscode.ConfigurationTarget.WorkspaceFolder, pick: (v) => v.workspaceFolderValue },
];

/**
 * Copies a value saved under a renamed setting to its new key, once per scope, only where the new key is unset.
 * The old key is left in place (it is no longer registered, so the editor cannot rewrite it) and is simply ignored.
 * Returns the number of values copied.
 */
export async function migrateRenamedSettings(config: vscode.WorkspaceConfiguration, renamed: readonly RenamedSetting[] = RENAMED_SETTINGS): Promise<number> {
    let copied = 0;
    for (const { oldKey, newKey } of renamed) {
        const before = config.inspect(oldKey);
        if (!before) continue;
        const after = config.inspect(newKey);
        for (const scope of SCOPES) {
            const oldValue = scope.pick(before);
            if (oldValue === undefined || (after && scope.pick(after) !== undefined)) continue;
            await config.update(newKey, oldValue, scope.target);
            copied += 1;
        }
    }
    return copied;
}
