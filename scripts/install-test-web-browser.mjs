// Installs the Chromium build that @vscode/test-web drives. It uses the Playwright version test-web depends on,
// which can differ from the project's own playwright-core, so the browser revision always matches.
//
// Usage: node scripts/install-test-web-browser.mjs [--with-deps]
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const testWebDir = dirname(require.resolve('@vscode/test-web/package.json'));
const playwrightDir = dirname(createRequire(join(testWebDir, 'package.json')).resolve('playwright/package.json'));
const args = [join(playwrightDir, 'cli.js'), 'install', ...process.argv.slice(2), 'chromium'];
const run = spawnSync(process.execPath, args, { stdio: 'inherit' });
if (run.error) {
    process.stderr.write(`could not run the Playwright installer: ${run.error.message}\n`);
    process.exitCode = 1;
} else {
    process.exitCode = run.status ?? 1;
}
