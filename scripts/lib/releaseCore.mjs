// Pure helpers for scripts/build-release.mjs: version rules, package content checks, checksum files.
import { createHash } from 'node:crypto';

export const SIZE_WARN = 25 * 1024 * 1024;
export const SIZE_LIMIT = 50 * 1024 * 1024;

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

export function parseVersion(version) {
    const m = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/.exec(version);
    if (!m) throw new Error(`version "${version}" is not major.minor.patch`);
    return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

/** Warnings about the odd-minor pre-release convention. The check is advice, never a failure. */
export function preReleaseAdvice(version, preRelease) {
    const { minor } = parseVersion(version);
    const odd = minor % 2 === 1;
    const rule = 'Rule: VS Code recommends an odd minor version for pre-releases and an even one for stable releases (plan: 0.3.x pre-release, 0.4.0 first stable). The Marketplace needs the two channels to use different versions.';
    if (preRelease && !odd) return [`Warning: --pre-release with even minor version ${version}. ${rule}`];
    if (!preRelease && odd) return [`Warning: stable build with odd minor version ${version}. ${rule}`];
    return [];
}

const FORBIDDEN_PATH = [
    [/(^|\/)review-pack(\/|$)/, 'review pack'],
    [/(^|\/)\.env(\.|$)/, 'environment file'],
    [/\.(pem|key|p12|pfx)$/i, 'key file'],
    [/secret/i, 'file name containing "secret"'],
    [/(^|\/)test(s)?(\/|$)/, 'test folder'],
    [/(^|\/)(fixtures?|__snapshots__)(\/|$)/, 'test fixture'],
    [/(^|\/)(\.git|\.github|\.vscode-test|node_modules|dist-test|release-out)(\/|$)/, 'tooling folder'],
    [/\.vsix$/i, 'nested package'],
];
const SECRET_CONTENT = [
    [/-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/, 'private key block'],
    [/\bgh[pousr]_[A-Za-z0-9]{36,}\b/, 'GitHub token'],
    [/\bxox[abposr]-[A-Za-z0-9-]{10,}\b/, 'Slack token'],
    [/\bAKIA[0-9A-Z]{16}\b/, 'AWS access key id'],
];

/**
 * Checks the files that would be packaged. `read(path)` returns a Buffer. Returns a list of problems.
 * Source maps are checked for absolute paths in their `sources`.
 */
export function scanPackage(files, read) {
    const problems = [];
    for (const f of files) {
        for (const [re, label] of FORBIDDEN_PATH) {
            if (re.test(f)) problems.push(`${f}: ${label} must not ship`);
        }
        const buf = read(f);
        if (/\.map$/i.test(f)) {
            let sources = [];
            try {
                sources = JSON.parse(buf.toString('utf8')).sources ?? [];
            } catch {
                problems.push(`${f}: source map is not valid JSON`);
            }
            if (sources.some((s) => /^(\/|[A-Za-z]:[\\/]|file:)/.test(s))) problems.push(`${f}: source map contains absolute paths`);
        }
        if (buf.length <= 8 * 1024 * 1024 && !buf.subarray(0, 4096).includes(0)) {
            const text = buf.toString('utf8');
            for (const [re, label] of SECRET_CONTENT) {
                if (re.test(text)) problems.push(`${f}: looks like a ${label}`);
            }
        }
    }
    return problems;
}

/** SHA256SUMS content: `<hash>  <name>` lines, sorted by name. */
export function formatSums(entries) {
    return `${Object.entries(entries).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([name, hash]) => `${hash}  ${name}`).join('\n')}\n`;
}

export function parseSums(text) {
    const out = {};
    for (const line of text.split('\n')) {
        const m = /^([0-9a-f]{64}) {2}(.+)$/.exec(line);
        if (m) out[m[2]] = m[1];
    }
    return out;
}

export const formatSize = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${(bytes / 1024).toFixed(1)} KB`);
