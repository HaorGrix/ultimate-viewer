import * as path from 'path';
import { runTests } from '@vscode/test-electron';

async function main(): Promise<void> {
    const root = path.resolve(__dirname, '..', '..');
    await runTests({
        extensionDevelopmentPath: root,
        extensionTestsPath: path.resolve(root, 'dist-test', 'integration', 'suite.js'),
        // A short user-data-dir keeps VS Code's IPC socket path under the 103 character limit.
        launchArgs: [path.resolve(root, 'test', 'e2e', 'samples'), '--user-data-dir=/tmp/uv-vscode-ud', '--disable-extensions', '--disable-workspace-trust'],
    });
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
