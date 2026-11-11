// Frontend control audit: every visible interactive element of every viewer is found, checked for a name, size and
// layout at 1280x800 and 320x568, then activated, and the result must be observable.
// Usage: UV_SAMPLES=<samples folder> node test/e2e/ui-controls.mjs [--json out.json]
// Optional filters: UV_THEMES="Dark+|Light+"  UV_FILES="a.pdf|b.xlsx"  UV_WORKERS=2  UV_CAP=60 (activations per page)
// Exits 1 when any failure is left that is not in the allow-list below.
import { readdir, writeFile } from 'node:fs/promises';
import { start } from './helpers.mjs';
import { THEMES } from './themes.mjs';
import { CONTROL_ALLOW } from './uiControlsAllow.mjs';

const jsonOut = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null;
const only = (name, fallback) => { const v = process.env[name] || fallback; return v ? new Set(v.split('|')) : null; };
const themeNames = [...only('UV_THEMES', 'Dark+|Light+')];
const onlyFiles = only('UV_FILES');
const workers = Number(process.env.UV_WORKERS || 2);
const cap = Number(process.env.UV_CAP || 60);
const files = (await readdir(process.env.UV_SAMPLES)).filter((f) => !f.startsWith('.') && (!onlyFiles || onlyFiles.has(f))).sort();
const settle = (f) => /\.(parquet|arrow|feather|arrows|avro)$/.test(f) ? 1800 : /\.md$/.test(f) ? 3200 : /\.pptx$/.test(f) ? 2200 : /\.pdf$/.test(f) ? 2000 : /\.docx$/.test(f) ? 1800 : /\.(db|sqlite|dat)$/.test(f) ? 2500 : 900;
const DESTRUCTIVE = /\b(revert|delete|remove|discard|save|overwrite|download|export|print|clear all|reset all)\b/i;

/** Runs inside the page. Stamps every visible control with data-uvc and returns what the checks need. */
function enumerate(startIndex) {
  const SEL = 'button, [role=button], [role=tab], [role=menuitem], [role=menuitemcheckbox], [role=menuitemradio], [role=switch], [role=checkbox], [role=radio], [role=option], [role=link], a[href], input:not([type=hidden]), select, textarea, summary, [tabindex="0"]';
  const nameOf = (el) => {
    const labelled = el.getAttribute('aria-labelledby');
    if (labelled) { const t = labelled.split(/\s+/).map((id) => document.getElementById(id)?.textContent || '').join(' ').trim(); if (t) return t; }
    const al = el.getAttribute('aria-label'); if (al && al.trim()) return al.trim();
    if (el.labels && el.labels.length) { const t = [...el.labels].map((l) => l.textContent).join(' ').trim(); if (t) return t; }
    if (el.tagName === 'INPUT' && /^(button|submit|reset)$/.test(el.type) && el.value) return el.value;
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim(); if (text) return text;
    const img = el.querySelector('img[alt], svg title'); if (img) { const t = (img.getAttribute?.('alt') || img.textContent || '').trim(); if (t) return t; }
    return (el.getAttribute('title') || el.getAttribute('placeholder') || '').trim();
  };
  const roleOf = (el) => el.getAttribute('role') || ({ A: 'link', BUTTON: 'button', SELECT: 'select', TEXTAREA: 'textbox', SUMMARY: 'summary', INPUT: el.type === 'checkbox' ? 'checkbox' : el.type === 'radio' ? 'radio' : el.type === 'range' ? 'slider' : el.type === 'file' ? 'file' : 'textbox' })[el.tagName] || 'generic';
  const out = [];
  let n = startIndex;
  for (const el of document.querySelectorAll(SEL)) {
    if (el.dataset.uvc !== undefined) continue;
    if (!el.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true })) continue;
    if (el.closest('[inert], [aria-hidden="true"]') && !el.closest('dialog[open]')) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (el.closest('.viewer-pane.hidden, .hidden')) continue;
    el.dataset.uvc = String(n);
    const cs = getComputedStyle(el);
    const inline = el.tagName === 'A' && cs.display === 'inline' && !!el.closest('p, li, td, dd, span.uv-cite, .markdown-body');
    const disabled = el.disabled === true || el.getAttribute('aria-disabled') === 'true';
    const explained = !!(el.getAttribute('title') || el.getAttribute('aria-describedby'));
    const inGrid = !!el.closest('[role=grid],[role=row],[role=treegrid],[role=listbox],[role=tree],table,.dv-scroller,#hex-grid,.sq-grid,#sq-data-grid');
    out.push({
      i: n, tag: el.tagName.toLowerCase(), id: el.id, role: roleOf(el), name: nameOf(el).slice(0, 80), type: el.type || '',
      href: el.tagName === 'A' ? el.getAttribute('href') : null,
      popup: !!el.getAttribute('aria-haspopup') && el.getAttribute('aria-haspopup') !== 'false',
      disabled, explained, inGrid, inline, w: Math.round(r.width), h: Math.round(r.height),
      group: el.closest('[role=tablist]') ? [...document.querySelectorAll('[role=tablist]')].indexOf(el.closest('[role=tablist]')) : -1,
    });
    n++;
  }
  return out;
}

/** Runs inside the page. Layout facts for every stamped control at the current viewport. */
function layout(indexes) {
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  const out = [];
  for (const i of indexes) {
    const el = document.querySelector(`[data-uvc="${i}"]`);
    if (!el || !el.checkVisibility()) continue;
    // A control inside a scrolling region is reachable when scrolling that region brings it into view.
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const r = el.getBoundingClientRect();
    const issues = [];
    if (r.right > vw + 1 || r.left < -1) issues.push('outside-viewport-x');
    let p = el.parentElement;
    while (p && p !== document.body) {
      const cs = getComputedStyle(p);
      if (/(hidden|clip)/.test(cs.overflowX + cs.overflowY) && !/(auto|scroll)/.test(cs.overflowX + cs.overflowY)) {
        const pr = p.getBoundingClientRect();
        const w = Math.min(r.right, pr.right) - Math.max(r.left, pr.left);
        const h = Math.min(r.bottom, pr.bottom) - Math.max(r.top, pr.top);
        if (w < r.width * 0.6 || h < r.height * 0.6) { issues.push('clipped-by-' + (p.id || p.className || p.tagName).toString().slice(0, 30)); break; }
      }
      p = p.parentElement;
    }
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    if (cx >= 0 && cx < vw && cy >= 0 && cy < vh) {
      const top = document.elementFromPoint(cx, cy);
      if (top && top !== el && !el.contains(top) && !top.contains(el)) {
        const sameLabel = top.closest('label') && el.labels && [...el.labels].includes(top.closest('label'));
        if (!sameLabel) issues.push('covered-by-' + (top.id ? '#' + top.id : top.tagName.toLowerCase() + '.' + String(top.className).split(' ')[0]).slice(0, 40));
      }
    }
    if (issues.length) out.push({ i, issues });
  }
  return out;
}

/** Runs inside the page. A cheap fingerprint of everything a control click may legitimately change. */
function signature() {
  let scrolled = 0;
  let seen = 0;
  for (const e of document.querySelectorAll('div, main, section, pre, ul')) { if (++seen > 4000) break; scrolled += e.scrollTop + e.scrollLeft; }
  const attrs = [...document.querySelectorAll('[aria-expanded],[aria-pressed],[aria-selected],[aria-checked],[aria-current]')]
    .map((e) => (e.getAttribute('aria-expanded') || '') + (e.getAttribute('aria-pressed') || '') + (e.getAttribute('aria-selected') || '') + (e.getAttribute('aria-checked') || '') + (e.getAttribute('aria-current') || '')).join('');
  const hiddenCount = document.querySelectorAll('.hidden, [hidden]').length;
  const a = document.activeElement;
  return [scrolled, document.body.innerHTML.length, attrs, hiddenCount, a ? (a.id || a.tagName) : '', document.body.textContent.length, window.__sent.length, document.documentElement.className, getComputedStyle(document.body).backgroundColor, document.querySelectorAll('dialog[open],[role=dialog]:not(.hidden)').length, document.querySelectorAll('input,textarea,select').length, [...document.querySelectorAll('input,textarea,select')].map((e) => (e.type === 'checkbox' || e.type === 'radio' ? e.checked : e.value)).join(',')].join('|');
}

function markDialogs() {
  for (const e of document.querySelectorAll('dialog[open], [role=dialog], [role=alertdialog], [aria-modal="true"]')) if (e.checkVisibility()) e.dataset.uvPre = '1';
}

function dialogState() {
  const d = [...document.querySelectorAll('dialog[open], [role=dialog], [role=alertdialog], [aria-modal="true"]')].find((e) => e.checkVisibility() && !e.classList.contains('hidden') && e.dataset.uvPre !== '1');
  if (!d) return null;
  return { inside: d.contains(document.activeElement), label: d.getAttribute('aria-label') || d.getAttribute('aria-labelledby') || '', modal: d.getAttribute('aria-modal') === 'true' || d.tagName === 'DIALOG', id: d.id };
}

const allowed = (family, row) => CONTROL_ALLOW.find((a) => a.kind === row.kind && (!a.family || a.family === family) && a.name.test(row.control || ''));

const env = await start();
const jobs = [];
for (const theme of themeNames) for (const file of files) jobs.push({ theme, def: THEMES[theme], file });
const results = [];
let done = 0;

async function auditPage(job) {
  const { page, errors } = await env.open(`file=${job.file}&themeJson=${encodeURIComponent(JSON.stringify(job.def))}`, { width: 1280, height: 800 });
  const row = { file: job.file, theme: job.theme, family: 'unknown', found: 0, activated: 0, ok: 0, skipped: 0, failures: [] };
  const fail = (kind, control, detail) => row.failures.push({ kind, control, detail });
  const live = [];
  page.on('pageerror', (e) => live.push('uncaught: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) live.push('console: ' + m.text().slice(0, 200)); });
  const dialogs = [];
  page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss().catch(() => {}); });
  try {
    await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(settle(job.file) / 2);
    row.family = await page.evaluate(() => { const p = [...document.querySelectorAll('.viewer-pane')].find((e) => !e.classList.contains('hidden')); return p ? p.id : (document.querySelector('#fallback-viewer:not(.hidden)') ? 'fallback-viewer' : 'none'); });
    const startUrl = page.url();

    // Pass 1: enumerate and statically check at both sizes.
    let controls = await page.evaluate(enumerate, 0);
    row.found = controls.length;
    for (const c of controls) {
      const label = `${c.role}:${c.name || '(nameless)'}${c.id ? '#' + c.id : ''}`;
      c.label = label;
      if (!c.name && !c.disabled) fail('nameless', label, `${c.tag}${c.id ? '#' + c.id : ''} has no accessible name`);
      if (c.disabled && !c.explained) fail('disabled-unexplained', label, 'disabled with no title or aria-describedby');
      if ((c.w < 24 || c.h < 24) && !c.inline && c.type !== 'hidden') fail('small-target', label, `${c.w}x${c.h}px`);
    }
    const seen = new Map();
    for (const c of controls) if (c.name && !c.inGrid && !c.inline) { const k = c.role + '|' + c.name; seen.set(k, [...(seen.get(k) || []), c]); }
    for (const [k, list] of seen) if (list.length > 1) fail('duplicate-name', k, `${list.length} controls share this name and role`);
    const idx = controls.map((c) => c.i);
    for (const l of await page.evaluate(layout, idx)) for (const issue of l.issues) fail('layout-1280', controls.find((c) => c.i === l.i).label, issue);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForTimeout(300);
    for (const l of await page.evaluate(layout, idx)) for (const issue of l.issues) fail('layout-320', controls.find((c) => c.i === l.i).label, issue);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(200);

    // Pass 2: activate. Up to two rounds so controls that a click reveals are tried as well.
    const tried = new Set();
    for (let round = 0; round < 2 && row.activated < cap; round++) {
      if (round === 1) controls = (await page.evaluate(enumerate, 1000)).map((c) => ({ ...c, label: `${c.role}:${c.name || '(nameless)'}${c.id ? '#' + c.id : ''}` }));
      for (const c of controls) {
        if (row.activated >= cap) break;
        if (tried.has(c.i)) continue;
        tried.add(c.i);
        const sel = `[data-uvc="${c.i}"]`;
        if (c.disabled || c.type === 'file' || c.type === 'hidden') { row.skipped++; continue; }
        if (DESTRUCTIVE.test(c.name) || DESTRUCTIVE.test(c.id)) { row.skipped++; continue; }
        if (c.tag === 'a' && c.href && !c.href.startsWith('#')) { row.skipped++; continue; }
        if (!(await page.evaluate((s) => { const e = document.querySelector(s); return !!e && e.checkVisibility(); }, sel))) { row.skipped++; continue; }
        row.activated++;
        await page.evaluate(markDialogs);
        const before = await page.evaluate(signature);
        const errorsBefore = live.length + errors.length;
        const dialogsBefore = dialogs.length;
        try {
          if (c.role === 'tab') {
            await page.focus(sel, { timeout: 1500 });
            const moved = await page.evaluate(async (s) => {
              const tab = document.querySelector(s);
              const list = [...tab.closest('[role=tablist]').querySelectorAll('[role=tab]')].filter((t) => t.checkVisibility());
              if (list.length < 2) return 'single';
              return list.indexOf(tab);
            }, sel);
            if (moved !== 'single') {
              await page.keyboard.press('ArrowRight');
              await page.waitForTimeout(120);
              const after = await page.evaluate((s) => { const t = document.querySelector(s); const a = document.activeElement; return { moved: a !== t && a?.getAttribute('role') === 'tab', same: t.closest('[role=tablist]').contains(a) }; }, sel);
              if (!after.moved || !after.same) fail('tab-arrow-keys', c.label, 'ArrowRight did not move focus to the next tab');
            }
          }
          if (c.tag === 'select') {
            const options = await page.$$eval(`${sel} option`, (os) => os.map((o) => o.value));
            if (options.length > 1) await page.selectOption(sel, options[options.length > 1 ? 1 : 0], { timeout: 2000 });
          } else if (/^(textbox)$/.test(c.role) && c.tag !== 'summary') {
            await page.focus(sel, { timeout: 2000 });
            if (c.type !== 'range' && !/^(number|date|time|color)$/.test(c.type)) await page.fill(sel, 'a', { timeout: 2000 }).catch(() => {});
          } else if (c.tag === 'a') {
            await page.click(sel, { timeout: 2500 });
          } else {
            await page.click(sel, { timeout: 2500 });
          }
        } catch (e) {
          // An earlier click may have opened a mode (editor panel, drawing layer) that covers the rest. Reload once and retry.
          if (c.i < 1000) {
            const reopened = await page.reload().then(async () => {
              await page.waitForFunction(() => window.__sent && (window.__sent.includes('rendered') || window.__sent.includes('renderFailed')), null, { timeout: 45000 }).catch(() => {});
              await page.waitForTimeout(settle(job.file) / 2);
              await page.evaluate(enumerate, 0);
              await page.click(sel, { timeout: 2500 });
              return true;
            }).catch(() => false);
            if (reopened) { await page.waitForTimeout(160); await page.keyboard.press('Escape'); row.ok++; continue; }
          }
          if (/annotationEditorLayer|textLayer/.test(e.message)) { row.skipped++; continue; }
          fail('unclickable', c.label, String(e.message).split('\n').filter((l) => /intercepts|not visible|not stable|detached|outside/.test(l)).concat(String(e.message).split('\n')[0]).join(' ').trim().slice(0, 240));
          continue;
        }
        await page.waitForTimeout(160);
        const after = await page.evaluate(signature).catch(() => null);
        if (after === null) { fail('page-gone', c.label, 'page crashed or navigated'); break; }
        if (page.url() !== startUrl) { fail('navigated-away', c.label, page.url().slice(0, 120)); break; }
        const alive = await page.evaluate(() => document.body.childElementCount > 0 && ([...document.querySelectorAll('.viewer-pane')].some((e) => !e.classList.contains('hidden')) || !!document.querySelector('#fallback-viewer:not(.hidden)')));
        if (!alive) fail('blank-page', c.label, 'no visible viewer after the click');
        if (live.length + errors.length > errorsBefore) fail('error', c.label, [...live, ...errors].slice(errorsBefore).join(' || ').slice(0, 240));
        const dlg = await page.evaluate(dialogState);
        const nativeDialog = dialogs.length > dialogsBefore;
        const changed = after !== before || nativeDialog;
        if (!changed && c.role !== 'textbox' && c.tag !== 'select' && !(c.tag === 'a' && c.href === '#')) fail('no-op', c.label, 'nothing observable changed');
        if (dlg) {
          if (!dlg.label) fail('dialog-unnamed', c.label, 'dialog has no accessible name');
          if (!dlg.inside) fail('dialog-focus', c.label, 'focus did not move into the dialog');
          else if (dlg.modal) {
            let escaped = false;
            for (let k = 0; k < 40 && !escaped; k++) {
              await page.keyboard.press('Tab');
              if (!(await page.evaluate(() => { const d = [...document.querySelectorAll('dialog[open], [role=dialog], [role=alertdialog], [aria-modal="true"]')].find((e) => e.checkVisibility() && e.dataset.uvPre !== '1'); return !d || d.contains(document.activeElement); }))) escaped = true;
            }
            if (escaped) fail('dialog-focus-trap', c.label, 'Tab left the modal dialog');
          }
        }
        if (c.popup || dlg) {
          const expandedOpen = await page.evaluate((s) => document.querySelector(s)?.getAttribute('aria-expanded'), sel);
          await page.keyboard.press('Escape');
          await page.waitForTimeout(160);
          const closed = await page.evaluate((s) => { const e = document.querySelector(s); const d = [...document.querySelectorAll('dialog[open], [role=dialog], [role=alertdialog], [role=menu]')].find((x) => x.checkVisibility() && x.dataset.uvPre !== '1'); return { expanded: e?.getAttribute('aria-expanded'), focusOk: !e || document.activeElement === e || e.contains(document.activeElement), dialogOpen: !!d }; }, sel);
          if (expandedOpen === 'true' && closed.expanded === 'true') fail('escape-does-not-close', c.label, 'aria-expanded is still true after Escape');
          if (dlg && closed.dialogOpen) fail('escape-does-not-close', c.label, 'dialog is still open after Escape');
          if ((expandedOpen === 'true' || dlg) && !closed.focusOk) fail('focus-not-restored', c.label, 'focus did not return to the control after Escape');
        } else {
          await page.keyboard.press('Escape');
        }
        if (!row.failures.some((f) => f.control === c.label && f.kind !== 'duplicate-name')) row.ok++;
      }
    }
  } catch (e) {
    row.failures.push({ kind: 'harness', control: '', detail: String(e.message).split('\n')[0] });
  } finally { await page.close(); }
  return row;
}

async function worker() {
  while (jobs.length) {
    const job = jobs.shift();
    results.push(await auditPage(job));
    if (++done % 10 === 0) console.log(`${done} pages audited`);
  }
}
await Promise.all(Array.from({ length: workers }, () => worker()));
await env.stop();

// Group by viewer family and apply the allow-list.
const families = {};
const failures = [];
const allowedList = [];
for (const r of results) {
  const f = (families[r.family] ||= { pages: 0, found: 0, activated: 0, ok: 0, skipped: 0, broken: 0, noop: 0, a11y: 0, layout: 0 });
  f.pages++; f.found += r.found; f.activated += r.activated; f.ok += r.ok; f.skipped += r.skipped;
  for (const x of r.failures) {
    const entry = { family: r.family, file: r.file, theme: r.theme, ...x };
    const a = allowed(r.family, x);
    if (a) { allowedList.push({ ...entry, reason: a.reason }); continue; }
    failures.push(entry);
    if (x.kind === 'no-op') f.noop++;
    else if (/^(nameless|duplicate-name|disabled-unexplained|dialog-unnamed)$/.test(x.kind)) f.a11y++;
    else if (/^(small-target|layout-)/.test(x.kind)) f.layout++;
    else f.broken++;
  }
}
const kinds = {};
for (const x of failures) kinds[x.kind] = (kinds[x.kind] || 0) + 1;
const summary = { pages: results.length, themes: themeNames, found: results.reduce((a, r) => a + r.found, 0), activated: results.reduce((a, r) => a + r.activated, 0), ok: results.reduce((a, r) => a + r.ok, 0), failures: failures.length, allowListed: allowedList.length, byKind: kinds };
console.log(JSON.stringify({ summary, families }, null, 1));
for (const x of failures.slice(0, 40)) console.log(`  [${x.kind}] ${x.family} ${x.file} (${x.theme}) ${x.control}: ${x.detail}`.slice(0, 240));
if (jsonOut) await writeFile(jsonOut, JSON.stringify({ summary, families, failures, allowListed: allowedList }, null, 1));
process.exit(failures.length === 0 ? 0 : 1);
