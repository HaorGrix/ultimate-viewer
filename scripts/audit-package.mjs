// Scans a built .vsix for things that must never ship: secrets, private keys, absolute paths of a developer machine, personal
// addresses, environment files and source maps. Usage: node scripts/audit-package.mjs <file.vsix> [--json]
// Exit codes: 0 clean, 1 findings, 2 bad usage.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import process from 'node:process';

const require = createRequire(import.meta.url);
const JSZip = require('jszip');

/** Addresses that may appear in the package: the owner's public contact and the project's support and security addresses. */
export const ALLOWED_EMAILS = new Set(['musfiqurrahmantuhin@gmail.com', 'security@haorgrix.com', 'support@haorgrix.com', 'hello@haorgrix.com']);
const BINARY = /\.(wasm|woff2?|ttf|otf|png|jpe?g|gif|webp|ico|icns|bcmap|pfb|bin|zst|gz|xz|7z|zip|mp[34]|webm|pdf|ttc|dat)$/i;
const FORBIDDEN_NAMES = /(^|\/)(\.env[^/]*|[^/]*\.pem|[^/]*\.key|[^/]*\.p12|id_rsa[^/]*|[^/]*secret[^/]*|[^/]*\.map|\.npmrc|\.DS_Store)$/i;
const RULES = [
    ['absolute path of a developer machine', /\/Users\/[A-Za-z0-9._-]+\/|\/home\/[a-z][a-z0-9._-]*\/(?:Documents|Desktop|Downloads|projects)|[A-Z]:\\Users\\[A-Za-z0-9._ -]+\\/],
    ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}\b/],
    ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/],
    ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
    ['private key block', /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/],
    ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
    ['bearer or API secret literal', /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b|\bsk-[A-Za-z0-9]{32,}\b/],
    ['npm or open-vsx token', /\bnpm_[A-Za-z0-9]{36}\b/],
];
const VENDORED = /\/src\/webview\/libs\/|\/THIRD-PARTY-LICENSES\.txt$/;
const EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/g;
/** Placeholder and example domains that appear in documentation and test strings, and are not personal data. */
const EXAMPLE_DOMAIN = /@(?:example\.(?:com|org|net)|test\.invalid|localhost|[a-z0-9.-]*\.invalid)$/i;

export async function auditPackage(file) {
    const zip = await JSZip.loadAsync(readFileSync(file));
    const findings = [];
    let scanned = 0;
    for (const name of Object.keys(zip.files).sort()) {
        const entry = zip.files[name];
        if (entry.dir) continue;
        if (FORBIDDEN_NAMES.test(name)) findings.push({ file: name, rule: 'file that must not ship', sample: name });
        if (BINARY.test(name)) continue;
        const text = Buffer.from(await entry.async('uint8array')).toString('latin1');
        scanned++;
        for (const [rule, pattern] of RULES) {
            const m = pattern.exec(text);
            if (m) findings.push({ file: name, rule, sample: m[0].slice(0, 60) });
        }
        for (const m of text.matchAll(EMAIL)) {
            const address = m[0].toLowerCase();
            if (ALLOWED_EMAILS.has(address) || EXAMPLE_DOMAIN.test(address) || address.endsWith('@openssh.com')) continue;
            // Vendored libraries carry their authors' addresses in licence headers and embedded binary data; only a forbidden address counts there.
            if (VENDORED.test(name) && !address.includes('zennpsi')) continue;
            findings.push({ file: name, rule: address.includes('zennpsi') ? 'forbidden personal address' : 'unlisted email address', sample: m[0] });
        }
    }
    return { files: Object.keys(zip.files).length, scanned, findings };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
    const file = process.argv[2];
    if (!file || file.startsWith('--')) { process.stderr.write('Usage: node scripts/audit-package.mjs <file.vsix> [--json]\n'); process.exit(2); }
    const result = await auditPackage(file);
    if (process.argv.includes('--json')) process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    else {
        process.stdout.write(`${result.files} files, ${result.scanned} text files scanned, ${result.findings.length} findings\n`);
        for (const f of result.findings.slice(0, 80)) process.stdout.write(`  ${f.rule}: ${f.file}: ${f.sample}\n`);
    }
    process.exit(result.findings.length ? 1 : 0);
}
