// Text-level helpers for GitHub workflow files (no YAML dependency).
const USES = /^(\s*(?:-\s+)?uses:\s*)([^\s#]+)(\s*#\s*(\S.*))?$/;

/** Finds every `uses:` line that references a remote action. Returns [{ line, index, prefix, spec, action, ref, comment }]. */
export function findUses(text) {
    const out = [];
    text.split('\n').forEach((raw, index) => {
        const m = USES.exec(raw);
        if (!m) return;
        const spec = m[2];
        if (spec.startsWith('./') || spec.startsWith('docker://')) return;
        const at = spec.lastIndexOf('@');
        if (at === -1) { out.push({ line: raw, index, prefix: m[1], spec, action: spec, ref: '', comment: m[4] ?? '' }); return; }
        out.push({ line: raw, index, prefix: m[1], spec, action: spec.slice(0, at), ref: spec.slice(at + 1), comment: m[4] ?? '' });
    });
    return out;
}

export const isFullSha = (ref) => /^[0-9a-f]{40}$/.test(ref);

/** Problems with unpinned actions: every remote action must use a full commit SHA and carry a version comment. */
export function unpinnedProblems(file, text) {
    const problems = [];
    for (const u of findUses(text)) {
        if (!isFullSha(u.ref)) problems.push(`${file}:${u.index + 1}: ${u.action}@${u.ref || '(no ref)'} is not pinned to a full commit SHA (run: node scripts/pin-actions.mjs --write)`);
        else if (!/^v?\d/.test(u.comment)) problems.push(`${file}:${u.index + 1}: ${u.action} is pinned but has no "# vX.Y.Z" comment`);
    }
    return problems;
}

/** Rewrites unpinned `uses:` lines using `resolve(action, ref) -> sha`. Returns { text, changed }. */
export async function pinText(text, resolve) {
    const lines = text.split('\n');
    let changed = 0;
    for (const u of findUses(text)) {
        if (isFullSha(u.ref) || !u.ref) continue;
        const sha = await resolve(u.action, u.ref);
        lines[u.index] = `${u.prefix}${u.action}@${sha} # ${u.ref}`;
        changed += 1;
    }
    return { text: lines.join('\n'), changed };
}
