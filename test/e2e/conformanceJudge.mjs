// Pass or fail rules for one conformance case. Pure, so the rules can be unit tested.

const BAD_REASON = /undefined|\[object|\bnull\b|\bNaN\b|\bat\s+\S+\s*\(|\.js:\d+|\w*Error\b|Exception|\bERR_\w+|\bE(NOENT|ACCES|PERM|INVAL|ISDIR|EXIST|NOMEM|PIPE)\b|0x[0-9a-f]+|typed array|outside the bounds|out of bounds|JSON at position|THREE\.|stack trace|Unknown file/;

/** The problems found for a case; an empty list means it passed. */
export function judge(job, r) {
  const p = [];
  const s = r.state || {};
  if (s.unresponsive) return [`page stopped responding: ${s.unresponsive}`];
  if (r.crashed) p.push('the page crashed');
  if (r.dialog || s.pwned) p.push('a script ran (dialog or canary)');
  if (r.external.length) p.push(`request left the page: ${r.external[0]}`);
  if (r.navigations.length) p.push(`the page navigated: ${r.navigations[0]}`);
  if (!r.finished) p.push('never finished (no rendered or renderFailed within 20 s)');
  if (r.finished) {
    const blank = !s.onFallback && s.textLength === 0 && !s.media;
    if (blank) p.push('blank page');
    if (s.spinner) p.push('a spinner is still showing');
    if (s.onFallback) {
      const reason = (s.reason || '').trim();
      if (reason && (BAD_REASON.test(reason) || reason.length < 12)) p.push(`reason is not plain: "${reason.slice(0, 100)}"`);
    }
  }
  if (job.fixture === 'valid') {
    if (s.onFallback) p.push(`valid file shows the preview page: "${(s.reason || 'no reason').slice(0, 100)}"`);
    else if (job.viewer === 'text' && s.panes && s.panes.includes('hex')) p.push('a text type opened in the hex view');
    if (r.consoleErrors.length) p.push(`console error: ${r.consoleErrors[0]}`);
    for (const v of r.axe || []) p.push(`axe ${v}`);
  }
  return p;
}
