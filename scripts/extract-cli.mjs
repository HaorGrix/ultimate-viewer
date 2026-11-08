// Developer and tool entry point for the headless extractor.
// Usage: node scripts/extract-cli.mjs <file> [--describe] [--pages 1-3] [--sheet NAME|N] [--range B2:D20] [--slides 2-4]
//        [--entry NAME] [--table N] [--rows 1-50] [--lines 10-80] [--no-comments] [--max-chars N] [--timeout SECONDS] [--wrap]
// Prints one JSON document. Needs the compiled module (pnpm run compile). Refuses paths that do not exist and never
// follows a symbolic link (the extractor opens the file with O_NOFOLLOW).
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const compiled = join(root, 'dist', 'extract', 'index.js');

function fail(code, message) {
    process.stdout.write(`${JSON.stringify({ ok: false, error: { code, message } }, null, 2)}\n`);
    process.exit(1);
}

function range(flag, value) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(value ?? '');
    if (!m) fail('invalid-argument', `${flag} needs a number or a range such as 3 or 3-9.`);
    return [Number(m[1]), Number(m[2] ?? m[1])];
}

const args = process.argv.slice(2);
const file = args[0];
if (!file || file.startsWith('--')) fail('invalid-argument', 'Usage: node scripts/extract-cli.mjs <file> [--describe | --pages 1-3 | --sheet NAME | --range B2:D20 | --slides 2-4 | --entry NAME | --table N | --rows 1-50 | --lines 10-80]');

const selector = {};
const options = {};
let describeOnly = false;
let wrap = false;
for (let i = 1; i < args.length; i++) {
    const a = args[i];
    const next = () => { const v = args[++i]; if (v === undefined) fail('invalid-argument', `${a} needs a value.`); return v; };
    switch (a) {
        case '--describe': describeOnly = true; break;
        case '--pages': selector.pages = range(a, next()); break;
        case '--slides': selector.slides = range(a, next()); break;
        case '--rows': selector.rows = range(a, next()); break;
        case '--lines': selector.lines = range(a, next()); break;
        case '--sheet': { const v = next(); selector.sheet = /^\d+$/.test(v) ? Number(v) : v; break; }
        case '--range': selector.range = next(); break;
        case '--entry': selector.entry = next(); break;
        case '--table': selector.table = Number(next()); break;
        case '--no-comments': options.includeComments = false; break;
        case '--max-chars': options.limits = { ...options.limits, maxCharacters: Number(next()) }; break;
        case '--timeout': options.limits = { ...options.limits, timeoutMs: Number(next()) * 1000 }; break;
        case '--wrap': wrap = true; break;
        default: fail('invalid-argument', `Unknown option ${a}.`);
    }
}

let mod;
try {
    mod = createRequire(import.meta.url)(compiled);
} catch {
    fail('unsupported', 'The compiled extractor (dist/extract/index.js) is missing. Run "pnpm run compile" first.');
}

const outcome = describeOnly ? await mod.describe(file, options) : await mod.extract(file, { ...options, selector });
if (outcome.ok && wrap && typeof outcome.text === 'string') outcome.text = mod.untrusted(outcome.text, outcome.name);
process.stdout.write(`${JSON.stringify(outcome, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 2)}\n`);
process.exit(outcome.ok ? 0 : 1);
