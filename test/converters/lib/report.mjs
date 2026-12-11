/* Builds the per-group tables of the internal converters audit report (kept outside the repository) from a run folder. Usage: node report.mjs <outDir> */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const dir = process.argv[2];
const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
const v = JSON.parse(readFileSync(join(dir, 'validation.json'), 'utf8'));
const groups = [...new Set(m.map((r) => r.group))];
const lines = ['| Group | Source types converted | Pairs converted | Passed independent check | Failed | Refused with a plain message | Source types with no sample |', '| --- | ---: | ---: | ---: | ---: | ---: | ---: |'];
const validators = {};
for (const g of groups) {
    const rows = m.filter((r) => r.group === g);
    const okRows = rows.filter((r) => r.status === 'ok');
    const pass = okRows.filter((r) => v.validation[r.outFile]?.ok === true).length;
    const fail = okRows.filter((r) => v.validation[r.outFile]?.ok === false).length;
    for (const r of okRows) { const x = v.validation[r.outFile]; if (x) (validators[g] ||= new Set()).add(x.validator); }
    lines.push(`| ${g} | ${new Set(okRows.map((r) => r.ext)).size} | ${okRows.length} | ${pass} | ${fail} | ${rows.filter((r) => r.status === 'refused').length} | ${rows.filter((r) => r.status === 'no-sample').length} |`);
}
lines.push('', 'Validators that ran, per group:', '');
for (const g of groups) if (validators[g]) lines.push(`- ${g}: ${[...validators[g]].sort().join(', ')}`);
lines.push('', 'Refusals (each is a plain message from the converter; the input was an encrypted, damaged or unsupported file, or a backend only the page has):', '');
const ref = {};
for (const r of m.filter((x) => x.status === 'refused')) { const k = `${r.group} .${r.ext}: ${String(r.error).slice(0, 110)}`; ref[k] = (ref[k] || 0) + 1; }
for (const [k, n] of Object.entries(ref)) lines.push(`- ${k} (${n})`);
lines.push('', 'Source types with no sample file and no builder (not converted in this run):', '');
for (const g of groups) { const e = [...new Set(m.filter((r) => r.group === g && r.status === 'no-sample').map((r) => r.ext))]; if (e.length) lines.push(`- ${g} (${e.length}): ${e.join(' ')}`); }
lines.push('', 'Fidelity checks:', '');
const f = v.fidelity; lines.push(`- ${f.length} checks (row counts against the source, and Bengali, Arabic, Hindi, Chinese, Japanese and emoji text surviving into the output), ${f.filter((x) => x.ok === true).length} passed.`);
for (const x of f.filter((y) => y.ok !== true)) lines.push(`  - not passed: ${x.file} (${x.check})`);
console.log(lines.join('\n'));
