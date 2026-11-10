/**
 * The sensitive-file rule: files that usually hold secrets (environment files, private keys, credential stores) are
 * refused by name or location before any byte is read, and by content when a file starts a private key block under
 * any name. Pure functions with no file system access, so the rule is easy to test and the same one serves the language
 * model tools, the MCP server and the viewer's own warnings.
 */

export type SensitiveReason =
    | 'environment file'
    | 'key or certificate store'
    | 'ssh private key'
    | 'credential file'
    | 'secrets folder'
    | 'terraform state'
    | 'file named secrets or credentials'
    | 'private key content';

/** Environment files that are templates by convention and hold no values. */
const ENV_TEMPLATE_SUFFIXES = new Set(['example', 'sample', 'template']);

const KEY_STORE_EXTENSIONS = new Set(['pem', 'key', 'p12', 'pfx', 'jks', 'keystore', 'kdbx']);

/** Exact file names (lowercase) that hold credentials. */
const CREDENTIAL_NAMES = new Set(['.npmrc', '.netrc', '_netrc', '.pypirc', '.git-credentials']);

/** Folders whose whole content is treated as secret. */
const SECRET_FOLDERS = new Set(['.ssh', '.gnupg']);

/** Ciphertext extensions a `.sops.` file may carry; a plaintext key named `x.sops.key` is not exempted. */
const SOPS_EXTENSIONS = new Set(['json', 'yaml', 'yml', 'ini', 'env', 'toml', 'txt', 'bin']);

const SSH_KEY_NAME = /^id_(rsa|dsa|ecdsa|ed25519)(_sk)?(\..*)?$/;

/** A PEM block that opens a private key: PRIVATE KEY, ENCRYPTED PRIVATE KEY, RSA/EC/DSA/OPENSSH PRIVATE KEY. */
const PRIVATE_KEY_BLOCK = /^[\t ]*-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/m;

/** How much of a file the content check reads. */
export const SNIFF_BYTES = 16 * 1024;

/**
 * Windows drops trailing dots and spaces from names, so `.env.` and `.env ` open the same file as `.env`; a
 * case-insensitive file system makes `.ENV` the same file too. Both are normalised before comparing.
 */
function normalisedName(name: string): string {
    return name.replace(/[. ]+$/, '').toLowerCase();
}

function segments(path: string): string[] {
    return path.split(/[\\/]+/).filter((s) => s.length > 0 && s !== '.');
}

function isSopsCiphertext(name: string): boolean {
    if (name.endsWith('.sops')) return true;
    const at = name.indexOf('.sops.');
    if (at < 0) return false;
    const ext = name.slice(name.lastIndexOf('.') + 1);
    return SOPS_EXTENSIONS.has(ext);
}

function nameReason(raw: string): SensitiveReason | undefined {
    const name = normalisedName(raw);
    if (name.length === 0) return undefined;
    if (isSopsCiphertext(name)) return undefined;
    if (name === '.env' || name.startsWith('.env.') || name.endsWith('.env')) {
        const last = name.slice(name.lastIndexOf('.') + 1);
        return name.startsWith('.env.') && ENV_TEMPLATE_SUFFIXES.has(last) ? undefined : 'environment file';
    }
    if (CREDENTIAL_NAMES.has(name)) return 'credential file';
    if (SSH_KEY_NAME.test(name) && !name.endsWith('.pub')) return 'ssh private key';
    const dot = name.lastIndexOf('.');
    if (dot > 0 && KEY_STORE_EXTENSIONS.has(name.slice(dot + 1))) return 'key or certificate store';
    if (name.endsWith('.tfstate') || name.includes('.tfstate.')) return 'terraform state';
    const stem = name.split('.')[0];
    if (stem === 'secrets' || stem === 'credentials') return 'file named secrets or credentials';
    return undefined;
}

/**
 * Why a path is sensitive by its name or place, or undefined. Pass the path as the caller wrote it and again after the
 * real path is known; a symbolic link is judged by both names.
 */
export function sensitivePathReason(path: string): SensitiveReason | undefined {
    const parts = segments(path);
    if (parts.length === 0) return undefined;
    const folders = parts.slice(0, -1).map(normalisedName);
    const file = normalisedName(parts[parts.length - 1]);
    if (folders.some((f) => SECRET_FOLDERS.has(f)) || SECRET_FOLDERS.has(file)) {
        return isSopsCiphertext(file) ? undefined : 'secrets folder';
    }
    if (folders[folders.length - 1] === '.aws' && file === 'credentials') return 'credential file';
    return nameReason(parts[parts.length - 1]);
}

/** True when the text opens a private key block. `head` is the start of the file (SNIFF_BYTES is enough). */
export function startsPrivateKeyBlock(head: string): boolean {
    return PRIVATE_KEY_BLOCK.test(head);
}

/** One sentence naming what was refused and why, never any file content. For a person and for the agent. */
export function refusalMessage(name: string, reason: SensitiveReason, surface: 'lm' | 'mcp'): string {
    const safe = Array.from(name.slice(0, 120), (ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? ' ' : ch)).join('');
    const how = surface === 'mcp'
        ? 'The person can allow it by starting the server with --allow-sensitive-files.'
        : 'The person can allow it with the setting ultimateViewer.agentTools.allowSensitiveFiles, and then confirms each read.';
    return `Refused to read ${safe}: it looks like a secrets file (${reason}). Its content could contain passwords, tokens or keys, and everything an agent reads goes to the model. Nothing from the file was read. Do not look for the secret by another route. ${how}`;
}
