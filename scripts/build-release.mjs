// Builds the two registry packages from one source tree. See documentation/Release-Runbook.md.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { toolRoot, checkBrand, loadConfig, transformReadmeImages, readJson } from './lib/brandCore.mjs';
import { SIZE_LIMIT, SIZE_WARN, formatSize, formatSums, parseVersion, preReleaseAdvice, scanPackage, sha256 } from './lib/releaseCore.mjs';

const HELP = `Usage: node scripts/build-release.mjs [options]

Compiles once, then packages two files into release-out/:
  <id>-<version>-openvsx.vsix       publisher = publisher.openVsx
  <id>-<version>-marketplace.vsix   publisher = publisher.vscodeMarketplace, README images made absolute
plus SHA256SUMS and build-manifest.json.

Options:
  --pre-release   package as a pre-release (passes --pre-release to vsce; warns when the version breaks the odd-minor rule)
  --allow-dirty   build although the git tree has uncommitted changes
  --dry-run       list the files that would ship and run every check, build nothing
  --skip-brand-check  with --dry-run only: do not stop on verify-brand failures
  --out-dir <d>   output folder (default release-out)
  --root <d>      project folder (default: this repository)
  --help          this text
Refuses to run when the git tree is dirty (unless --allow-dirty), when verify-brand fails, when a forbidden file or secret
would ship, or when a package exceeds ${formatSize(SIZE_LIMIT)}.
Exit codes: 0 ok, 1 refused or failed, 2 bad usage.
`;

const args = process.argv.slice(2);
const flags = new Set(['--pre-release', '--allow-dirty', '--dry-run', '--skip-brand-check', '--help', '-h']);
const valued = new Set(['--out-dir', '--root']);
const opts = { values: {} };
for (let i = 0; i < args.length; i += 1) {
    if (flags.has(args[i])) opts[args[i]] = true;
    else if (valued.has(args[i]) && i + 1 < args.length) { opts.values[args[i]] = args[i + 1]; i += 1; }
    else { process.stderr.write(`Unknown or incomplete argument: ${args[i]}\n${HELP}`); process.exit(2); }
}
if (opts['--help'] || opts['-h']) { process.stdout.write(HELP); process.exit(0); }
if (opts['--skip-brand-check'] && !opts['--dry-run']) { process.stderr.write('--skip-brand-check is only allowed with --dry-run.\n'); process.exit(2); }

const root = opts.values['--root'] ? resolve(opts.values['--root']) : toolRoot;
const outDir = resolve(root, opts.values['--out-dir'] ?? 'release-out');
// pnpm is a .cmd shim on Windows, which execFile only starts through a shell. The arguments are fixed strings.
const run = (cmd, argv, cwd) => execFileSync(cmd, argv, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024, shell: process.platform === 'win32' && cmd === 'pnpm' });
// vsce is started through node: node_modules/.bin/vsce is a .cmd shim on Windows.
const vsceScript = join(root, 'node_modules', '@vscode', 'vsce', 'vsce');
const runVsce = (argv, cwd) => run(process.execPath, [vsceScript, ...argv], cwd);
const fail = (message) => { process.stderr.write(`${message}\n`); process.exit(1); };

function gitState() {
    try {
        return { commit: run('git', ['rev-parse', 'HEAD'], root).trim(), dirty: run('git', ['status', '--porcelain'], root).trim() };
    } catch (e) {
        return fail(`Not a git work tree (or git failed): ${e.message}`);
    }
}

const git = gitState();
if (git.dirty && !opts['--allow-dirty']) fail(`Refusing to build: the git tree has uncommitted changes (use --allow-dirty to override).\n${git.dirty.split('\n').slice(0, 10).join('\n')}`);

const brandErrors = checkBrand(root);
if (brandErrors.length && !opts['--skip-brand-check']) fail(`Refusing to build: verify-brand failed.\n${brandErrors.map((e) => `  - ${e}`).join('\n')}`);
if (brandErrors.length) process.stdout.write(`Brand check skipped (dry run). It would fail with ${brandErrors.length} problem(s).\n`);

const pkg = readJson(join(root, 'package.json'));
const cfg = loadConfig(root);
try { parseVersion(pkg.version); } catch (e) { fail(e.message); }
const advice = preReleaseAdvice(pkg.version, Boolean(opts['--pre-release']));
for (const line of advice) process.stdout.write(`${line}\n`);

if (!opts['--dry-run']) {
    process.stdout.write('Compiling once (vscode:prepublish, the same minified bundle that vsce would build)...\n');
    try { run('pnpm', ['run', 'vscode:prepublish'], root); } catch (e) { fail(`Compile failed:\n${e.stderr || e.message}`); }
}

const listed = runVsce(['ls', '--no-dependencies'], root).split('\n').map((l) => l.trim()).filter((l) => l && statSync(join(root, l)).isFile()).sort();
const toolVersions = { node: process.version, vsce: readJson(join(root, 'node_modules', '@vscode', 'vsce', 'package.json')).version, pnpm: run('pnpm', ['--version'], root).trim() };

const problems = scanPackage(listed, (f) => readFileSync(join(root, f)));
if (!opts['--dry-run'] && !listed.includes('dist/extension.js')) problems.push('dist/extension.js is missing from the package');
if (problems.length) fail(`Refusing to build: package content problems.\n${problems.map((p) => `  - ${p}`).join('\n')}`);

const treeSize = listed.reduce((n, f) => n + statSync(join(root, f)).size, 0);
process.stdout.write(`Files to package: ${listed.length}, uncompressed ${formatSize(treeSize)}.\n`);
if (opts['--dry-run']) {
    process.stdout.write(`${listed.join('\n')}\nDry run complete: nothing was built.\n`);
    process.exit(0);
}
if (treeSize > SIZE_LIMIT) fail(`Refusing to build: ${formatSize(treeSize)} exceeds the ${formatSize(SIZE_LIMIT)} limit.`);
if (treeSize > SIZE_WARN) process.stdout.write(`Warning: ${formatSize(treeSize)} is above ${formatSize(SIZE_WARN)}.\n`);

mkdirSync(outDir, { recursive: true });
const targets = [
    { registry: 'openvsx', publisher: cfg.publisher.openVsx, transformReadme: false },
    { registry: 'marketplace', publisher: cfg.publisher.vscodeMarketplace, transformReadme: true },
];
const manifest = { commit: git.commit, dirty: Boolean(git.dirty), version: pkg.version, preRelease: Boolean(opts['--pre-release']), tools: toolVersions, packages: {} };
const sums = {};

for (const t of targets) {
    const stage = mkdtempSync(join(tmpdir(), `uv-stage-${t.registry}-`));
    const fileHashes = {};
    try {
        for (const f of listed) {
            const dest = join(stage, f);
            mkdirSync(dirname(dest), { recursive: true });
            copyFileSync(join(root, f), dest);
        }
        const stagedPkg = readJson(join(stage, 'package.json'));
        stagedPkg.publisher = t.publisher;
        // Registries read the name and description straight from package.json, so a %key% placeholder would be shown literally. Resolve those two from package.nls.json.
        const nls = readJson(join(stage, 'package.nls.json'));
        for (const field of ['displayName', 'description']) {
            const key = /^%(.+)%$/.exec(stagedPkg[field] ?? '')?.[1];
            if (key) {
                if (typeof nls[key] !== 'string') fail(`package.json ${field} uses %${key}% but package.nls.json has no such string.`);
                stagedPkg[field] = nls[key];
            }
        }
        delete stagedPkg.scripts?.['vscode:prepublish'];
        writeFileSync(join(stage, 'package.json'), `${JSON.stringify(stagedPkg, null, 2)}\n`);
        if (t.transformReadme) writeFileSync(join(stage, 'README.md'), transformReadmeImages(readFileSync(join(stage, 'README.md'), 'utf8'), cfg.repositoryUrl));
        for (const f of listed) fileHashes[f] = sha256(readFileSync(join(stage, f)));
        const name = `${pkg.name}-${pkg.version}-${t.registry}.vsix`;
        const target = join(outDir, name);
        if (existsSync(target)) unlinkSync(target);
        const vsceArgs = ['package', '--no-dependencies', '--out', target, ...(opts['--pre-release'] ? ['--pre-release'] : [])];
        try { runVsce(vsceArgs, stage); } catch (e) { fail(`vsce package failed for ${t.registry}:\n${e.stderr || e.message}`); }
        const size = statSync(target).size;
        if (size > SIZE_LIMIT) fail(`${name} is ${formatSize(size)}, over the ${formatSize(SIZE_LIMIT)} limit.`);
        const hash = sha256(readFileSync(target));
        sums[name] = hash;
        manifest.packages[t.registry] = { file: name, publisher: t.publisher, size, sha256: hash, fileCount: listed.length, files: fileHashes };
        process.stdout.write(`Built ${name}  ${formatSize(size)}  publisher=${t.publisher}\n`);
    } finally {
        for (const f of listed) rmSync(join(stage, f), { force: true });
        rmSync(join(stage, 'package.json'), { force: true });
        removeTree(stage);
    }
}

/** Removes the empty staging folders left after the files were deleted one by one. */
function removeTree(dir) {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir)) {
        const p = join(dir, entry);
        if (statSync(p).isDirectory()) removeTree(p);
    }
    try { rmSync(dir, { recursive: false }); } catch { /* a non-empty folder means an unexpected file; leave it in the OS temp folder */ }
}

writeFileSync(join(outDir, 'SHA256SUMS'), formatSums(sums));
writeFileSync(join(outDir, 'build-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
process.stdout.write(`Wrote SHA256SUMS and build-manifest.json to ${outDir}\nCommit ${git.commit}${git.dirty ? ' (dirty tree)' : ''}.\n`);
