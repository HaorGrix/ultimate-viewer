/* Lists the bad-input rows that break the rule: empty, truncated and corrupt files must end in a plain refusal sentence (or, for a
 * result that is written, a file the independent validator accepts), with no hang, no stack trace and no garbage file. Usage: node badReport.mjs <dir> [--json] */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const dir = process.argv[2];
const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
const v = JSON.parse(readFileSync(join(dir, 'validation.json'), 'utf8'));
const dirty = /\bat \S+:\d+|undefined|\[object|Error:|TypeError|RangeError|node_modules|\.js:\d/;
const c = {};
for (const r of m) { const k = `${r.kind} ${r.status}`; c[k] = (c[k] || 0) + 1; }
const bad = new Map();
const add = (kind, r, why) => bad.set(`${kind} | ${r.group} .${r.ext} ${r.kind} > ${r.format} | ${String(why).slice(0, 100)}`, r);
for (const r of m) {
    if (r.status === 'throw') add('THROW', r, r.error);
    else if (r.status === 'refused' && (dirty.test(r.error || '') || !r.error || r.error.length < 12)) add('MESSAGE', r, r.error);
    else if (r.status === 'ok' && r.kind === 'empty') add('EMPTY-GIVES-OUTPUT', r, r.outBytes + ' bytes');
    else if (r.status === 'ok') { const x = v.validation[r.outFile]; if (x && x.ok === false) add('GARBAGE', r, x.validator + ': ' + x.detail); }
    if (r.ms > 15000) add('SLOW', r, r.ms + ' ms');
}
console.log(JSON.stringify(c));
for (const k of bad.keys()) console.log(k);
console.log('violations:', bad.size);
