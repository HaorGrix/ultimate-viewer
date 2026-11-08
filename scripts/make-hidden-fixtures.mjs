// Writes the crafted hidden-content fixtures (see scripts/hidden-fixtures.mjs) to test/fixtures/hidden, or to the folder given as the first argument.
// Usage: node scripts/make-hidden-fixtures.mjs [outputFolder]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import { allHiddenFixtures } from './hidden-fixtures.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] || join(root, 'test', 'fixtures', 'hidden');
mkdirSync(out, { recursive: true });
const files = await allHiddenFixtures();
for (const [name, data] of Object.entries(files)) writeFileSync(join(out, name), data);
console.log(`Wrote ${Object.keys(files).length} hidden-content fixtures to ${out}`);
