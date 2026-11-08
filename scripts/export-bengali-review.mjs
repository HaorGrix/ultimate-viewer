// Writes documentation/Bengali-Review.csv: every Bengali string next to its English text, for a native speaker to check.
// Columns: where, english, bengali, verdict, corrected_bengali (the last two are for the reviewer).
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';

const require = createRequire(import.meta.url);
const { DICTIONARY } = require('../src/webview/i18n.js');
const csv = (v) => `"${String(v).replace(/"/g, '""')}"`;
const rows = [['where', 'english', 'bengali', 'verdict (ok / change)', 'corrected_bengali']];
for (const [en, bn] of Object.entries(DICTIONARY.bn)) rows.push(['viewer text', en, bn, '', '']);
const nls = JSON.parse(readFileSync('package.nls.json', 'utf8'));
const nlsBn = JSON.parse(readFileSync('package.nls.bn.json', 'utf8'));
for (const [key, en] of Object.entries(nls)) if (nlsBn[key]) rows.push([`VS Code menu or setting (${key})`, en, nlsBn[key], '', '']);
writeFileSync('documentation/Bengali-Review.csv', '﻿' + rows.map((r) => r.map(csv).join(',')).join('\n') + '\n');
process.stdout.write(`${rows.length - 1} strings written to documentation/Bengali-Review.csv\n`);
