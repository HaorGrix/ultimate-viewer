import { createRequire } from 'node:module';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

export const require = createRequire(import.meta.url);
export const W = (...p) => join(process.cwd(), 'src', 'webview', ...p);
export const JSZip = require(W('libs', 'jszip.min.js'));
export const fflate = require(W('libs', 'fflate.min.js'));
export const work = mkdtempSync(join(tmpdir(), 'uv-editors-'));
export const put = (name, bytes) => { const f = join(work, name); writeFileSync(f, bytes); return f; };

/** SCRIPTS: text in every script the product must keep intact. */
export const SCRIPTS = {
    bengali: 'বাংলা ভাষা আমার মাতৃভাষা',
    arabic: 'مرحبا بالعالم هذا نص عربي',
    hindi: 'नमस्ते दुनिया हिन्दी पाठ',
    cjk: '日本語のテキスト 中文文本 한국어',
    thai: 'สวัสดีชาวโลก ภาษาไทย',
    emoji: 'ok \u{1F600}\u{1F680} \u{1F1E7}\u{1F1E9} \u{1F468}‍\u{1F469}‍\u{1F467}',
};
export const ALL_SCRIPTS = Object.values(SCRIPTS).join(' | ');

/** True when a command exists, so a missing independent tool skips (and is reported) instead of passing silently. */
export const has = (cmd) => spawnSync('which', [cmd]).status === 0;
export const run = (cmd, args, opts) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000, ...opts });
export const py = (code, ...args) => run('python3', ['-I', '-X', 'utf8', '-c', code, ...args]);
export const bytesEqual = (a, b) => a.length === b.length && Buffer.from(a).equals(Buffer.from(b));
export const read = (file) => new Uint8Array(readFileSync(file));

let profile = 0;
/** LibreOffice with its own profile folder, so two runs never fight over one lock. */
export const soffice = (args) => run('soffice', [`-env:UserInstallation=file://${work}/lo-profile-${process.pid}-${profile++}`, '--headless', ...args]);
