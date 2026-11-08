/* global MessageEvent */
// Shared by the Ask AI browser tests and the theme audit: the host's answers, a selection helper and the real
// message validator (src/messages.ts bundled on the fly), so a message the page posts is checked by the host's own code.
import { buildSync } from 'esbuild';
import { join } from 'node:path';
import { root } from './helpers.mjs';

export const TARGETS = [
  { id: 'claude-code', label: 'Claude Code', available: true, transport: 'command', reason: '' },
  { id: 'kilo-code', label: 'Kilo Code', available: true, transport: 'staging', reason: '' },
  { id: 'gemini-cli', label: 'Gemini CLI companion', available: true, transport: 'clipboard', reason: '' },
  { id: 'cline', label: 'Cline', available: false, transport: 'clipboard', reason: 'not installed' },
  { id: 'copy', label: 'Copy as prompt', available: true, transport: 'clipboard', reason: '' },
];

/** The extension host's reply to the page's aiTargets request. */
export async function hostReply(page, over = {}) {
  await page.evaluate((message) => window.dispatchEvent(new MessageEvent('message', { data: message })), {
    type: 'aiTargets', targets: TARGETS, defaultId: 'claude-code', lastAction: '', enabled: true, confirmBeforeSend: true, maxChars: 20000, relativePath: 'docs/guide.md', ...over,
  });
}

/** The host's answer after a send. */
export async function hostResult(page, over = {}) {
  await page.evaluate((message) => window.dispatchEvent(new MessageEvent('message', { data: message })), { type: 'askAiResult', ok: true, targetId: 'claude-code', transport: 'command', message: 'Opened Claude Code with your prompt.', ...over });
}

/** The host's "Ask AI About Selection" command. */
export async function hostOpenCommand(page) {
  await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'askAiOpen' } })));
}

/** Selects the whole text of the first element that matches. */
export async function selectText(page, selector, nth = 0) {
  await page.evaluate(([sel, n]) => {
    const el = document.querySelectorAll(sel)[n];
    const range = document.createRange();
    range.selectNodeContents(el);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }, [selector, nth]);
}

export const clearSelection = (page) => page.evaluate(() => window.getSelection().removeAllRanges());
export const toolbar = (page) => page.locator('.uv-ai:not(.hidden)');
export const posted = (page, type) => page.evaluate((t) => (window.__posted || []).filter((m) => m.type === t), type);

let parse;
/** The host's validator for messages from the page. */
export function hostValidator() {
  if (!parse) {
    const out = buildSync({ entryPoints: [join(root, 'src', 'messages.ts')], bundle: true, format: 'cjs', platform: 'node', write: false });
    const module = { exports: {} };
    new Function('module', 'exports', out.outputFiles[0].text)(module, module.exports);
    parse = module.exports.parseWebviewMessage;
  }
  return (message) => parse(message, 100 * 1024 * 1024);
}

/** Theme audit states: the toolbar with its target menu open, and the preview dialog. */
export const auditStates = (selector) => [
  ['Ask AI toolbar with target menu', async (p) => {
    await p.waitForTimeout(500);
    await hostReply(p);
    await selectText(p, selector);
    await p.waitForSelector('.uv-ai:not(.hidden)');
    await p.click('.uv-ai-target');
    await p.waitForSelector('.uv-ai-menu:not(.hidden)');
    await p.waitForTimeout(250);
  }],
  ['Ask AI preview dialog', async (p) => {
    await p.waitForTimeout(500);
    await hostReply(p);
    await selectText(p, selector);
    await p.waitForSelector('.uv-ai:not(.hidden)');
    await p.click('.uv-ai-btn[data-action="explain"]');
    await p.waitForSelector('.uv-ai-dialog');
    await p.waitForTimeout(250);
  }],
];
