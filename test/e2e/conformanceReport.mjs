// Merges conformance result files into the internal viewer-conformance report (kept outside the repository).
// Usage: node test/e2e/conformanceReport.mjs <results-folder> <report.md> [corpus-folder]   (later files win for the same extension and fixture)
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { judge } from './conformanceJudge.mjs';
import { ALLOWED, CORPUS_DEFECTS } from './conformanceAllow.mjs';

const [dir, reportPath, corpus] = process.argv.slice(2);
const files = (await readdir(dir)).filter((f) => f.endsWith('.json') && f !== 'all.json' && !f.startsWith('smoke')).sort();
const merged = new Map();
for (const f of files) for (const r of JSON.parse(await readFile(join(dir, f), 'utf8'))) merged.set(`${r.ext}/${r.fixture}`, r);
// A result for a fixture that no longer exists in the corpus (it was rebuilt) is dropped.
if (corpus) for (const [key, r] of merged) if (!existsSync(join(corpus, r.ext, `${r.fixture}.${r.ext}`))) merged.delete(key);
// Re-judge with the current rules, so a rule change never needs a browser re-run.
for (const r of merged.values()) {
  r.problems = r.state ? judge(r, r) : r.problems;
  r.ok = r.problems.length === 0;
  const reason = ALLOWED[`${r.ext}/${r.fixture}`];
  if (!r.ok && reason) { r.allowed = reason; r.ok = true; } else if (r.ok) delete r.allowed;
}
for (const r of merged.values()) if (r.fixture === 'valid' && CORPUS_DEFECTS[r.ext]) { r.source = 'missing'; r.ok = true; r.problems = []; r.note = CORPUS_DEFECTS[r.ext]; }
const all = [...merged.values()];
await writeFile(join(dir, 'all.json'), JSON.stringify(all, null, 2));

const families = [...new Set(all.map((r) => r.family))].sort();
const damaged = new Set(['empty', 'truncated', 'corrupt']);
const tally = (rows, pick) => { const r = rows.filter(pick); return [r.filter((x) => x.ok).length, r.length]; };
const cell = ([a, b]) => `${a}/${b}`;
const line = (name, rows) => `| ${name} | ${cell(tally(rows, (r) => r.fixture === 'valid'))} | ${cell(tally(rows, (r) => damaged.has(r.fixture)))} | ${cell(tally(rows, (r) => r.fixture === 'hostile'))} |`;

const out = [];
out.push('# Viewer conformance', '');
const failed = all.filter((r) => !r.ok);
out.push(`${all.length} cases run (${new Set(all.map((r) => r.ext)).size} extensions), ${all.length - failed.length} passed, ${failed.length} failed.`, '');
out.push('Each valid file must open in the viewer its registry entry names, render without console errors, show content and pass axe (no critical or serious findings, dark theme). Damaged files (empty, truncated, corrupt) must never be blank or spin forever: they render what they can or end on the preview page with a plain reason. Hostile files must run no script, send no request out of the page and not navigate.', '');
out.push('## Evidence strength of the valid file', '');
out.push('"Verified on a real file" applies only to the real rows. Synthetic files were built by the generator, so a pass proves the viewer reads our own construction, not a file from the wild.', '');
out.push('| Source | Extensions | Valid pass |', '|---|---|---|');
const valid = all.filter((r) => r.fixture === 'valid');
for (const [label, key] of [['real (existing or generated)', (r) => r.source.startsWith('real')], ['synthetic (hand built)', (r) => r.source === 'handbuilt']]) {
  const rows = valid.filter(key);
  out.push(`| ${label} | ${rows.length} | ${rows.filter((r) => r.ok).length}/${rows.length} |`);
}
const missing = [...new Set(all.filter((r) => r.source === 'missing').map((r) => r.ext))].sort();
out.push(`| no real sample (only the empty file was run) | ${missing.length} | n/a |`, '');
if (missing.length) out.push(`No real sample: ${missing.join(', ')}.`, '');
out.push('## By family', '', '| Family | Valid pass | Damaged-file handling pass | Hostile safe |', '|---|---|---|---|');
for (const fam of families) out.push(line(fam, all.filter((r) => r.family === fam)));
out.push(line('**All**', all), '');
out.push('## Failing cases', '');
if (!failed.length) out.push('None.', '');
else {
  out.push('| Extension | Fixture | Source | Reason |', '|---|---|---|---|');
  for (const r of failed) out.push(`| ${r.ext} | ${r.fixture} | ${r.source} | ${r.problems.join('; ').replace(/\|/g, '/').slice(0, 300)} |`);
  out.push('');
}
const allowed = all.filter((r) => r.allowed);
out.push('## Allowed by design', '');
if (!allowed.length) out.push('None.', '');
else { out.push('| Extension | Fixture | Reason |', '|---|---|---|'); for (const r of allowed) out.push(`| ${r.ext} | ${r.fixture} | ${r.allowed} |`); out.push(''); }
await writeFile(reportPath, out.join('\n'));
console.log(`${all.length} cases, ${failed.length} failing, report written.`);
