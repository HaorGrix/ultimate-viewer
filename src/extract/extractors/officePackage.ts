import { isOle } from '../detect';
import type { Ctx } from '../context';
import { ExtractFault } from '../errors';
import { type XNode, decodeXmlBytes, findAll, findFirst, parseXml, textOf } from '../xml';
import { ZipArchive } from '../zip';

const MAX_XML_NODES = 3_000_000;

/** An Office or OpenDocument package opened with the hostile-input guards on. */
export interface OpenPackage {
    zip: ZipArchive;
}

/** UTF-16LE "EncryptionInfo", the stream name that marks a password-protected Office file. */
export function hasEncryptionStream(bytes: Uint8Array): boolean {
    const needle = 'EncryptionInfo';
    const limit = Math.min(bytes.length, 8 * 1024 * 1024);
    outer: for (let i = 0; i + needle.length * 2 <= limit; i++) {
        if (bytes[i] !== 0x45 || bytes[i + 1] !== 0) continue;
        for (let k = 0; k < needle.length; k++) {
            if (bytes[i + k * 2] !== needle.charCodeAt(k) || bytes[i + k * 2 + 1] !== 0) continue outer;
        }
        return true;
    }
    return false;
}

export function openPackage(ctx: Ctx, label: string): OpenPackage {
    if (isOle(ctx.bytes)) {
        if (hasEncryptionStream(ctx.bytes)) throw new ExtractFault('password-required', `The ${label} file is protected by a password. Passwords are never tried.`);
        throw new ExtractFault('unsupported', `The file is an old binary Office file, not a ${label} package.`);
    }
    const { archive, warnings } = ZipArchive.open(ctx.bytes, ctx.limits, true);
    for (const w of warnings) ctx.warn(w);
    if (archive.entries.some((e) => e.encrypted)) throw new ExtractFault('password-required', `The ${label} package is encrypted. Passwords are never tried.`);
    return { zip: archive };
}

export function readXml(ctx: Ctx, pkg: OpenPackage, name: string): XNode | undefined {
    const entry = pkg.zip.find(name);
    if (!entry) return undefined;
    ctx.check();
    const bytes = pkg.zip.read(entry, ctx.limits.maxEntryBytes);
    return parseXml(decodeXmlBytes(bytes), { maxDepth: ctx.limits.maxDepth, maxNodes: MAX_XML_NODES });
}

export function entryNames(pkg: OpenPackage, pattern: RegExp): string[] {
    return pkg.zip.entries.filter((e) => !e.directory && pattern.test(e.name)).map((e) => e.name).sort(naturalCompare);
}

export function naturalCompare(a: string, b: string): number {
    return a.localeCompare(b, 'en', { numeric: true });
}

export interface Relationship {
    target: string;
    external: boolean;
    type: string;
}

/** Reads a .rels part into an id map. */
export function readRels(ctx: Ctx, pkg: OpenPackage, relsName: string): Map<string, Relationship> {
    const out = new Map<string, Relationship>();
    const root = readXml(ctx, pkg, relsName);
    if (!root) return out;
    for (const r of findAll(root, 'Relationship', 20000)) {
        out.set(r.attrs.Id ?? '', { target: r.attrs.Target ?? '', external: r.attrs.TargetMode === 'External', type: r.attrs.Type ?? '' });
    }
    return out;
}

/** Resolves a relationship target against the folder of the part that owns the .rels file. */
export function resolveTarget(baseDir: string, target: string): string {
    if (target.startsWith('/')) return target.slice(1);
    const parts = (baseDir ? baseDir.split('/') : []).concat(target.split('/'));
    const out: string[] = [];
    for (const p of parts) {
        if (p === '..') out.pop();
        else if (p !== '.' && p !== '') out.push(p);
    }
    return out.join('/');
}

/** Dublin Core style properties from docProps/core.xml into metadata. */
export function readCoreProperties(ctx: Ctx, pkg: OpenPackage): void {
    const core = readXml(ctx, pkg, 'docProps/core.xml');
    if (!core) return;
    const map: Record<string, string> = { title: 'title', creator: 'author', lastModifiedBy: 'lastModifiedBy', created: 'created', modified: 'modified', subject: 'subject', keywords: 'keywords', description: 'description' };
    for (const [tag, key] of Object.entries(map)) {
        const n = findFirst(core, tag);
        if (n) ctx.meta(key, textOf(n).trim());
    }
}

/** OpenDocument encryption lives in the manifest, not in the ZIP flags. */
export function assertOdfNotEncrypted(ctx: Ctx, pkg: OpenPackage): void {
    const manifest = readXml(ctx, pkg, 'META-INF/manifest.xml');
    if (manifest && findFirst(manifest, 'encryption-data')) throw new ExtractFault('password-required', 'The OpenDocument file is encrypted. Passwords are never tried.');
}
