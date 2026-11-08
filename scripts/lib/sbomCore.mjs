// CycloneDX 1.5 SBOM building and validation. Offline: reads pnpm-lock.yaml, node_modules and the vendored-library manifest.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const unquote = (s) => s.replace(/^'(.*)'$/, '$1');
const purl = (name, version) => `pkg:npm/${name.startsWith('@') ? `%40${name.slice(1)}` : name}@${version}`;

/** Reads the root importer's dependencies and the integrity of each package from a pnpm v9 lockfile. */
export function parseLock(text) {
    const lines = text.split('\n');
    const deps = [];
    let section = '';
    let inRoot = false;
    let current = null;
    let top = '';
    const integrity = {};
    let pkgKey = '';
    for (const line of lines) {
        if (/^\S/.test(line)) { top = line.replace(/:.*$/, ''); inRoot = false; section = ''; continue; }
        if (top === 'importers') {
            if (/^ {2}\S/.test(line)) { inRoot = /^ {2}\.:/.test(line); continue; }
            if (!inRoot) continue;
            const sec = /^ {4}(dependencies|devDependencies|optionalDependencies):/.exec(line);
            if (sec) { section = sec[1]; continue; }
            if (!section) continue;
            const name = /^ {6}(\S.*):$/.exec(line);
            if (name) { current = { name: unquote(name[1]), scope: section, version: '' }; deps.push(current); continue; }
            const ver = /^ {8}version: (.+)$/.exec(line);
            if (ver && current) current.version = ver[1].replace(/\(.*$/, '');
        } else if (top === 'packages') {
            const key = /^ {2}(\S.*):$/.exec(line);
            if (key) { pkgKey = unquote(key[1]); continue; }
            const res = /^ {4}resolution: \{integrity: (sha512-[^,}\s]+)/.exec(line);
            if (res && pkgKey) integrity[pkgKey] = res[1];
        }
    }
    return { deps, integrity };
}

const hexFromIntegrity = (sri) => Buffer.from(sri.replace(/^sha512-/, ''), 'base64').toString('hex');

function installedLicense(root, name) {
    const file = join(root, 'node_modules', name, 'package.json');
    if (!existsSync(file)) return undefined;
    try {
        const p = JSON.parse(readFileSync(file, 'utf8'));
        if (typeof p.license === 'string') return p.license;
        if (p.license && typeof p.license.type === 'string') return p.license.type;
        if (Array.isArray(p.licenses)) return p.licenses.map((l) => l.type).filter(Boolean).join(' OR ') || undefined;
    } catch {
        return undefined;
    }
    return undefined;
}

const SPDX_EXPR = /^[A-Za-z0-9.+-]+(?: (?:AND|OR|WITH) [A-Za-z0-9.+-]+)*$/;
function licenseEntry(value) {
    if (!value) return undefined;
    const cleaned = value.replace(/^\(|\)$/g, '').trim();
    return SPDX_EXPR.test(cleaned) ? [{ expression: cleaned }] : [{ license: { name: value } }];
}

const slug = (s) => s.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');

export function buildSbom({ root, pkg, lockText, vendored, commit, timestamp }) {
    const { deps, integrity } = parseLock(lockText);
    const components = [];
    for (const d of deps) {
        const sri = integrity[`${d.name}@${d.version}`];
        const c = { type: 'library', 'bom-ref': `npm:${d.name}@${d.version}`, name: d.name, version: d.version, purl: purl(d.name, d.version), scope: d.scope === 'dependencies' ? 'required' : 'excluded', properties: [{ name: 'uv:origin', value: `pnpm-lock.yaml ${d.scope}` }] };
        if (sri) c.hashes = [{ alg: 'SHA-512', content: hexFromIntegrity(sri) }];
        const lic = licenseEntry(installedLicense(root, d.name));
        if (lic) c.licenses = lic;
        components.push(c);
    }
    for (const [file, e] of Object.entries(vendored.libraries ?? {})) {
        const lic = licenseEntry(e.license);
        components.push({
            type: 'library', 'bom-ref': `vendored:${slug(file)}`, name: e.name, version: String(e.version).split(' (')[0],
            ...(lic ? { licenses: lic } : {}),
            hashes: [{ alg: 'SHA-256', content: e.sha256 }],
            externalReferences: [{ type: 'vcs', url: e.source }],
            properties: [{ name: 'uv:origin', value: `src/webview/libs/${file}` }, { name: 'uv:vendored', value: 'true' }],
        });
    }
    for (const [file, e] of Object.entries(vendored.assets ?? {})) {
        if (!e || typeof e !== 'object' || !e.sha256) continue;
        const lic = licenseEntry(e.license);
        components.push({
            type: 'file', 'bom-ref': `asset:${slug(file)}`, name: e.name ?? `src/webview/libs/${file}`, ...(e.version ? { version: String(e.version).split(' (')[0] } : {}),
            ...(lic ? { licenses: lic } : {}),
            hashes: [{ alg: 'SHA-256', content: e.sha256 }],
            ...(e.source ? { externalReferences: [{ type: 'vcs', url: e.source }] } : {}),
            properties: [{ name: 'uv:origin', value: `src/webview/libs/${file}` }, { name: 'uv:vendored', value: 'true' }],
        });
    }
    const seed = createHash('sha256').update(`${commit}\n${pkg.name}@${pkg.version}`).digest('hex');
    const serial = `urn:uuid:${seed.slice(0, 8)}-${seed.slice(8, 12)}-4${seed.slice(13, 16)}-a${seed.slice(17, 20)}-${seed.slice(20, 32)}`;
    return {
        bomFormat: 'CycloneDX',
        specVersion: '1.5',
        serialNumber: serial,
        version: 1,
        metadata: {
            timestamp,
            tools: { components: [{ type: 'application', name: 'scripts/make-sbom.mjs', version: '1' }] },
            component: { type: 'application', 'bom-ref': `app:${pkg.name}@${pkg.version}`, name: pkg.name, version: pkg.version, ...(pkg.license ? { licenses: licenseEntry(pkg.license) } : {}) },
            properties: [{ name: 'uv:commit', value: commit }],
        },
        components,
    };
}

const TYPES = ['application', 'framework', 'library', 'container', 'platform', 'operating-system', 'device', 'device-driver', 'firmware', 'file', 'machine-learning-model', 'data'];
const HASH_LEN = { 'MD5': 32, 'SHA-1': 40, 'SHA-256': 64, 'SHA-384': 96, 'SHA-512': 128, 'SHA3-256': 64, 'SHA3-384': 96, 'SHA3-512': 128, 'BLAKE2b-256': 64, 'BLAKE2b-384': 96, 'BLAKE2b-512': 128, 'BLAKE3': 64 };

/** Structural check of the CycloneDX 1.5 fields this script emits. Returns a list of problems; empty means valid. */
export function validateSbom(bom) {
    const errors = [];
    const err = (m) => errors.push(m);
    if (bom?.bomFormat !== 'CycloneDX') err('bomFormat must be "CycloneDX"');
    if (bom?.specVersion !== '1.5') err('specVersion must be "1.5"');
    if (typeof bom?.serialNumber !== 'string' || !/^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(bom.serialNumber)) err('serialNumber must be a urn:uuid');
    if (!Number.isInteger(bom?.version) || bom.version < 1) err('version must be an integer >= 1');
    const meta = bom?.metadata;
    if (!meta || typeof meta.timestamp !== 'string' || Number.isNaN(Date.parse(meta.timestamp))) err('metadata.timestamp must be an ISO date-time');
    if (!meta?.component?.name || !TYPES.includes(meta.component.type)) err('metadata.component needs a name and a valid type');
    if (!Array.isArray(bom?.components)) { err('components must be an array'); return errors; }
    const refs = new Set();
    const check = (c, where) => {
        if (!TYPES.includes(c.type)) err(`${where}: invalid type "${c.type}"`);
        if (typeof c.name !== 'string' || !c.name) err(`${where}: name missing`);
        if (c['bom-ref'] !== undefined) {
            if (typeof c['bom-ref'] !== 'string' || !c['bom-ref']) err(`${where}: bom-ref must be a non-empty string`);
            else if (refs.has(c['bom-ref'])) err(`${where}: duplicate bom-ref ${c['bom-ref']}`);
            else refs.add(c['bom-ref']);
        }
        if (c.purl !== undefined && !/^pkg:[a-z][a-z0-9.+-]*\/\S+$/.test(c.purl)) err(`${where}: invalid purl "${c.purl}"`);
        if (c.scope !== undefined && !['required', 'optional', 'excluded'].includes(c.scope)) err(`${where}: invalid scope`);
        for (const h of c.hashes ?? []) {
            if (!(h.alg in HASH_LEN)) err(`${where}: unknown hash algorithm ${h.alg}`);
            else if (!new RegExp(`^[a-fA-F0-9]{${HASH_LEN[h.alg]}}$`).test(h.content ?? '')) err(`${where}: hash content is not ${HASH_LEN[h.alg]} hex characters`);
        }
        for (const l of c.licenses ?? []) {
            const ok = typeof l.expression === 'string' || (l.license && (typeof l.license.id === 'string' || typeof l.license.name === 'string'));
            if (!ok) err(`${where}: licence entry needs expression, license.id or license.name`);
        }
        for (const r of c.externalReferences ?? []) if (typeof r.url !== 'string' || !/^https?:\/\//.test(r.url)) err(`${where}: external reference needs an http(s) url`);
    };
    bom.components.forEach((c, i) => check(c, `components[${i}] ${c?.name ?? ''}`));
    return errors;
}
