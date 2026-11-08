// Fails when the brand state is not ready to release.
import { resolve } from 'node:path';
import process from 'node:process';
import { toolRoot, checkBrand } from './lib/brandCore.mjs';

const HELP = `Usage: node scripts/verify-brand.mjs [--root <dir>]

Checks brand.config.json and the tree: placeholders, publisher and namespace, SPDX id, LICENSE text, keywords,
icon, README images, display name length and clashes, SECURITY.md contact.
Exit codes: 0 ready, 1 problems found, 2 bad usage.
`;

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
    process.stdout.write(HELP);
    process.exit(0);
}
const rootIdx = args.indexOf('--root');
if (args.length && rootIdx !== 0 || args.length > 2) {
    process.stderr.write(HELP);
    process.exit(2);
}
const root = rootIdx >= 0 ? resolve(args[1] ?? '') : toolRoot;
const errors = checkBrand(root);
if (errors.length) {
    process.stderr.write(`Brand verification failed (${errors.length}):\n${errors.map((e) => `  - ${e}`).join('\n')}\n`);
    process.exit(1);
}
process.stdout.write('Brand verification passed.\n');
