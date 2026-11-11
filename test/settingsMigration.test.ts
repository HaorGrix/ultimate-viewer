import { describe, it, expect, vi } from 'vitest';

vi.mock('vscode', () => ({ ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 } }));

import { migrateRenamedSettings } from '../src/settingsMigration';

interface Inspect { globalValue?: unknown; workspaceValue?: unknown; workspaceFolderValue?: unknown }

function fakeConfig(values: Record<string, Inspect>) {
    const updates: { key: string; value: unknown; target: number }[] = [];
    const config = {
        inspect: (key: string) => values[key],
        update: async (key: string, value: unknown, target: number) => { updates.push({ key, value, target }); },
    };
    return { config: config as unknown as Parameters<typeof migrateRenamedSettings>[0], updates };
}

describe('renamed settings migration', () => {
    it('copies the old bengaliFont value to contentFont when the new one is unset', async () => {
        const { config, updates } = fakeConfig({ bengaliFont: { globalValue: 'editor' }, contentFont: {} });
        expect(await migrateRenamedSettings(config)).toBe(1);
        expect(updates).toEqual([{ key: 'contentFont', value: 'editor', target: 1 }]);
    });

    it('keeps a value the person already set on the new key', async () => {
        const { config, updates } = fakeConfig({ bengaliFont: { globalValue: 'editor' }, contentFont: { globalValue: 'notoSerif' } });
        expect(await migrateRenamedSettings(config)).toBe(0);
        expect(updates).toEqual([]);
    });

    it('migrates each scope on its own', async () => {
        const { config, updates } = fakeConfig({ bengaliFont: { globalValue: 'editor', workspaceValue: 'notoSerif' }, contentFont: { workspaceValue: 'editor' } });
        expect(await migrateRenamedSettings(config)).toBe(1);
        expect(updates).toEqual([{ key: 'contentFont', value: 'editor', target: 1 }]);
    });

    it('does nothing when the old key was never set, and is idempotent after a copy', async () => {
        const { config, updates } = fakeConfig({ bengaliFont: undefined as unknown as Inspect, contentFont: {} });
        expect(await migrateRenamedSettings(config)).toBe(0);
        const second = fakeConfig({ bengaliFont: { globalValue: 'editor' }, contentFont: { globalValue: 'editor' } });
        expect(await migrateRenamedSettings(second.config)).toBe(0);
        expect(updates).toEqual([]);
    });
});
