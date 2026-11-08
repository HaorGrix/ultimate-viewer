// Computes the file changes that bring a tree in line with brand.config.json. Used by scripts/apply-brand.mjs.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig, loadData, detectCurrent, replacePhrase, renderLicense, renderCodeOfConduct, renderCodeowners, renderIssueConfig, applyMarkers, squash } from './brandCore.mjs';

const read = (root, rel) => readFileSync(join(root, rel), 'utf8');

/** Applies the structured package.json fields from the config. Returns the new text. */
function structurePackage(text, cfg) {
    const pkg = JSON.parse(text);
    pkg.name = cfg.extensionId;
    pkg.publisher = cfg.publisher[cfg.repoPublisher];
    pkg.engines = { ...pkg.engines, vscode: `^${cfg.minimumEditorVersion}` };
    pkg.categories = cfg.categories;
    pkg.keywords = cfg.keywords;
    pkg.icon = cfg.icon;
    pkg.galleryBanner = cfg.galleryBanner;
    pkg.repository = { ...pkg.repository, url: cfg.repositoryUrl };
    pkg.bugs = { ...pkg.bugs, url: cfg.bugsUrl };
    pkg.license = cfg.license;
    pkg.homepage = cfg.homepage;
    pkg.qna = cfg.bugsUrl;
    return `${JSON.stringify(pkg, null, 2)}\n`;
}

function structureNls(text, values) {
    const obj = JSON.parse(text);
    for (const [k, v] of Object.entries(values)) obj[k] = v;
    return `${JSON.stringify(obj, null, 2)}\n`;
}

/** Returns [{ file, before, after, replacements }] for every file whose content would change. */
export function planBrand(root) {
    const cfg = loadConfig(root);
    const cur = detectCurrent(root);
    const files = loadData('brand-files.json');
    const plan = [];
    const push = (file, before, after, replacements) => {
        if (before !== after) plan.push({ file, before, after, replacements });
    };

    for (const file of files.phraseFiles) {
        if (!existsSync(join(root, file))) continue;
        const before = read(root, file);
        let text = before;
        let count = 0;
        for (const [from, to] of [[cur.documentViewerName, cfg.documentViewerName], [cur.productName, cfg.productName]]) {
            const r = replacePhrase(text, from, to);
            text = r.text;
            count += r.count;
        }
        if (file === 'package.json') text = structurePackage(text, cfg);
        if (file === 'package.nls.json') text = structureNls(text, { displayName: cfg.displayName, description: cfg.description, category: cfg.productName });
        if (file === 'package.nls.bn.json') text = structureNls(text, { displayName: cfg.displayNameBn, category: cfg.productName });
        push(file, before, text, count);
    }

    for (const file of files.docHeaderFiles) {
        if (!existsSync(join(root, file))) continue;
        const before = read(root, file);
        const nl = before.indexOf('\n');
        const head = nl === -1 ? before : before.slice(0, nl);
        const r = replacePhrase(head, cur.productName, cfg.productName);
        push(file, before, r.text + (nl === -1 ? '' : before.slice(nl)), r.count);
    }

    if (existsSync(join(root, 'SECURITY.md'))) {
        const before = read(root, 'SECURITY.md');
        push('SECURITY.md', before, applyMarkers(before, { securityEmail: cfg.securityEmail }), 1);
    }

    const spdx = loadData('spdx-ids.json');
    if (spdx.templates.includes(cfg.license)) {
        const wanted = renderLicense(cfg.license, cfg.copyrightYear, cfg.copyrightHolder);
        const before = existsSync(join(root, 'LICENSE')) ? read(root, 'LICENSE') : '';
        if (squash(before) !== squash(wanted)) push('LICENSE', before, wanted, 1);
    }
    for (const [file, wanted] of [['CODE_OF_CONDUCT.md', renderCodeOfConduct(cfg.conductEmail)], ['.github/CODEOWNERS', renderCodeowners(cfg.codeowner)], ['.github/ISSUE_TEMPLATE/config.yml', renderIssueConfig(cfg.repositoryUrl)]]) {
        const before = existsSync(join(root, file)) ? read(root, file) : '';
        push(file, before, wanted, 1);
    }
    return plan;
}

/** Diff-style report: one block per file with the changed lines. */
export function formatPlan(plan) {
    if (plan.length === 0) return 'No changes: the tree already matches brand.config.json.\n';
    const cut = (s) => (s.length > 150 ? `${s.slice(0, 147)}...` : s);
    const out = [];
    for (const p of plan) {
        const a = p.before.split('\n');
        const b = p.after.split('\n');
        const lines = [];
        if (a.length === b.length) {
            a.forEach((line, i) => { if (line !== b[i]) lines.push(`  ${String(i + 1).padStart(5)} - ${cut(line)}`, `  ${String(i + 1).padStart(5)} + ${cut(b[i])}`); });
        } else {
            lines.push(`  ${a.length} lines -> ${b.length} lines (whole file regenerated)`);
        }
        out.push(`${p.file}${p.before === '' ? ' (new file)' : ''}`, ...lines.slice(0, 40), ...(lines.length > 40 ? [`  ... ${lines.length - 40} more changed lines`] : []), '');
    }
    out.push(`${plan.length} file(s) would change.`, '');
    return out.join('\n');
}
