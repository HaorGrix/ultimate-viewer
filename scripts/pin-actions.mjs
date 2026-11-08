// Pins every GitHub Action in .github/workflows to a full commit SHA.
//   node scripts/pin-actions.mjs          verify (offline); exit 1 when anything is unpinned
//   node scripts/pin-actions.mjs --write  resolve tags through the public GitHub API and rewrite the files
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { toolRoot } from './lib/brandCore.mjs';
import { pinText, unpinnedProblems } from './lib/workflowCore.mjs';

const HELP = `Usage: node scripts/pin-actions.mjs [--write] [--root <dir>]

Without --write: checks that every "uses:" in .github/workflows is pinned to a 40-character commit SHA followed by a
"# vX.Y.Z" comment. Offline. CI runs this and fails until the actions are pinned.
With --write: replaces "owner/action@vX.Y.Z" by "owner/action@<sha> # vX.Y.Z". This is the only network use: it reads
public data from https://api.github.com (set GITHUB_TOKEN to raise the rate limit). Review the diff, then commit.
Exit codes: 0 ok, 1 unpinned actions or lookup failure, 2 bad usage.
`;
const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) { process.stdout.write(HELP); process.exit(0); }
const rootIdx = args.indexOf('--root');
const rest = args.filter((a, i) => rootIdx < 0 || (i !== rootIdx && i !== rootIdx + 1));
if (rest.some((a) => a !== '--write')) { process.stderr.write(HELP); process.exit(2); }
const root = rootIdx >= 0 ? resolve(args[rootIdx + 1] ?? '') : toolRoot;
const dir = join(root, '.github', 'workflows');
const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort();

async function api(path) {
    const headers = { accept: 'application/vnd.github+json', 'user-agent': 'pin-actions' };
    if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    const res = await globalThis.fetch(`https://api.github.com/${path}`, { headers });
    if (!res.ok) throw new Error(`GitHub API ${res.status} for ${path}`);
    return res.json();
}

async function resolveSha(action, ref) {
    const repo = action.split('/').slice(0, 2).join('/');
    const r = await api(`repos/${repo}/git/ref/tags/${ref}`);
    if (r.object.type === 'tag') return (await api(`repos/${repo}/git/tags/${r.object.sha}`)).object.sha;
    return r.object.sha;
}

try {
    if (rest.includes('--write')) {
        const cache = new Map();
        const cached = async (action, ref) => {
            const key = `${action}@${ref}`;
            if (!cache.has(key)) cache.set(key, await resolveSha(action, ref));
            return cache.get(key);
        };
        for (const f of files) {
            const text = readFileSync(join(dir, f), 'utf8');
            const r = await pinText(text, cached);
            if (r.changed) writeFileSync(join(dir, f), r.text);
            process.stdout.write(`${f}: ${r.changed} action(s) pinned\n`);
        }
    }
    const problems = files.flatMap((f) => unpinnedProblems(`.github/workflows/${f}`, readFileSync(join(dir, f), 'utf8')));
    if (problems.length) {
        process.stderr.write(`${problems.join('\n')}\n`);
        process.exit(1);
    }
    process.stdout.write('All actions are pinned to full commit SHAs.\n');
} catch (e) {
    process.stderr.write(`pin-actions failed: ${e.message}\n`);
    process.exit(1);
}
