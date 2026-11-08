// Writes a CycloneDX 1.5 SBOM to release-out/ and validates it. Offline.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { toolRoot, readJson, sha256 } from './lib/brandCore.mjs';
import { buildSbom, validateSbom } from './lib/sbomCore.mjs';
import { formatSums, parseSums } from './lib/releaseCore.mjs';

const HELP = `Usage: node scripts/make-sbom.mjs [--out-dir <d>] [--root <d>] [--validate <file>]

Builds <id>-<version>-sbom.cdx.json (CycloneDX 1.5) from pnpm-lock.yaml (licences from node_modules when installed)
and src/webview/libs/MANIFEST.json (every vendored library and asset with SHA-256), validates it, and adds it to
SHA256SUMS in the output folder when that file exists.
  --validate <file>  only validate an existing SBOM
Exit codes: 0 ok, 1 invalid or failed, 2 bad usage.
`;
const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) { process.stdout.write(HELP); process.exit(0); }
const val = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
const known = new Set(['--out-dir', '--root', '--validate']);
for (let i = 0; i < args.length; i += 2) if (!known.has(args[i]) || args[i + 1] === undefined) { process.stderr.write(`Bad argument: ${args[i]}\n${HELP}`); process.exit(2); }

const report = (errors) => { process.stderr.write(`SBOM is invalid (${errors.length}):\n${errors.slice(0, 30).map((e) => `  - ${e}`).join('\n')}\n`); process.exit(1); };
if (val('--validate')) {
    const errors = validateSbom(JSON.parse(readFileSync(resolve(val('--validate')), 'utf8')));
    if (errors.length) report(errors);
    process.stdout.write('SBOM is valid CycloneDX 1.5 (structural check).\n');
    process.exit(0);
}

const root = val('--root') ? resolve(val('--root')) : toolRoot;
const outDir = resolve(root, val('--out-dir') ?? 'release-out');
const git = (a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
try {
    const pkg = readJson(join(root, 'package.json'));
    const bom = buildSbom({
        root, pkg,
        lockText: readFileSync(join(root, 'pnpm-lock.yaml'), 'utf8'),
        vendored: readJson(join(root, 'src', 'webview', 'libs', 'MANIFEST.json')),
        commit: git(['rev-parse', 'HEAD']),
        timestamp: new Date(git(['log', '-1', '--format=%cI'])).toISOString(),
    });
    const errors = validateSbom(bom);
    if (errors.length) report(errors);
    mkdirSync(outDir, { recursive: true });
    const name = `${pkg.name}-${pkg.version}-sbom.cdx.json`;
    const text = `${JSON.stringify(bom, null, 2)}\n`;
    writeFileSync(join(outDir, name), text);
    const sums = join(outDir, 'SHA256SUMS');
    if (existsSync(sums)) writeFileSync(sums, formatSums({ ...parseSums(readFileSync(sums, 'utf8')), [name]: sha256(Buffer.from(text)) }));
    process.stdout.write(`Wrote ${name}: ${bom.components.length} components, valid CycloneDX 1.5 (structural check).\n`);
} catch (e) {
    process.stderr.write(`make-sbom failed: ${e.message}\n`);
    process.exit(1);
}
