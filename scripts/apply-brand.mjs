// Applies brand.config.json to the tree. Dry run by default.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import process from 'node:process';
import { toolRoot } from './lib/brandCore.mjs';
import { planBrand, formatPlan } from './lib/brandApply.mjs';

const HELP = `Usage: node scripts/apply-brand.mjs [--write] [--check] [--root <dir>]

Brings the product name, licence, copyright holder, contacts and package metadata in line with brand.config.json.
  (default)  dry run: prints a diff-style report and changes nothing
  --write    applies the changes
  --check    dry run that exits 1 when anything would change
  --root     project folder (default: this repository)
Exit codes: 0 ok, 1 changes pending with --check, 2 error or bad usage.
`;

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
    process.stdout.write(HELP);
    process.exit(0);
}
const known = new Set(['--write', '--check', '--root']);
const rootIdx = args.indexOf('--root');
const bad = args.filter((a, i) => a.startsWith('-') && !known.has(a) || (!a.startsWith('-') && i !== rootIdx + 1));
if (bad.length) {
    process.stderr.write(`Unknown argument: ${bad[0]}\n${HELP}`);
    process.exit(2);
}
const root = rootIdx >= 0 ? resolve(args[rootIdx + 1] ?? '') : toolRoot;

try {
    const plan = planBrand(root);
    process.stdout.write(formatPlan(plan));
    if (args.includes('--write')) {
        for (const p of plan) {
            const target = join(root, p.file);
            mkdirSync(dirname(target), { recursive: true });
            writeFileSync(target, p.after);
        }
        process.stdout.write(`Wrote ${plan.length} file(s). Next: node scripts/verify-brand.mjs\n`);
    } else if (plan.length) {
        process.stdout.write('Dry run only. Re-run with --write to apply.\n');
        if (args.includes('--check')) process.exit(1);
    }
} catch (e) {
    process.stderr.write(`apply-brand failed: ${e.message}\n`);
    process.exit(2);
}
