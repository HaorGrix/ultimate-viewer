// Writes the generated `when` clause into every "Open in FileGrix" entry of package.json.
// `node scripts/sync-switch-when.mjs` rewrites it; `--check` only fails when it is out of date.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expectedWhen, SWITCH_COMMANDS } from './lib/switchWhen.mjs';

const file = join(fileURLToPath(new URL('..', import.meta.url)), 'package.json');
const text = readFileSync(file, 'utf8');
const pkg = JSON.parse(text);
const when = expectedWhen(pkg);
let stale = 0;
for (const menu of ['editor/title', 'editor/title/context']) {
    for (const entry of pkg.contributes.menus[menu] ?? []) {
        if (!SWITCH_COMMANDS.includes(entry.command)) continue;
        if (entry.when !== when) { entry.when = when; stale++; }
    }
}
if (process.argv.includes('--check')) {
    if (stale) { process.stderr.write('package.json "Open in FileGrix" when clause is out of date. Run: node scripts/sync-switch-when.mjs\n'); process.exit(1); }
} else if (stale) {
    writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
}
