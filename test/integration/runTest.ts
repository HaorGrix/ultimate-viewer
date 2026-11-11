import * as path from 'path';
import { runTests } from '@vscode/test-electron';

async function main(): Promise<void> {
    const root = path.resolve(__dirname, '..', '..');
    // ULTIMATE_VIEWER_TEST_VSCODE=1.75.0 runs the same suite on the oldest supported editor.
    const version = process.env.ULTIMATE_VIEWER_TEST_VSCODE;
    // ULTIMATE_VIEWER_ALL_SAMPLES=<folder> opens every file of that folder in the real editor instead of the normal suite.
    const allSamples = process.env.ULTIMATE_VIEWER_ALL_SAMPLES;
    await runTests({
        ...(version ? { version } : {}),
        // The second path is a stand-in AI agent extension, used only by the Ask AI tests.
        extensionDevelopmentPath: [process.env.ULTIMATE_VIEWER_PACKAGE_DIR ? path.resolve(process.env.ULTIMATE_VIEWER_PACKAGE_DIR) : root, path.resolve(root, 'test', 'integration', 'fixtures', 'fake-agent')],
        extensionTestsPath: path.resolve(root, 'dist-test', 'integration', allSamples ? 'allSamples.js' : 'suite.js'),
        extensionTestsEnv: { ULTIMATE_VIEWER_TESTING: '1' },
        // A short user-data-dir keeps VS Code's IPC socket path under the 103 character limit.
        launchArgs: [allSamples ? path.resolve(allSamples) : path.resolve(root, 'test', 'e2e', 'samples'), `--user-data-dir=/tmp/uv-ud-${process.pid}`, '--disable-extensions', '--disable-workspace-trust'],
    });
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
