import type { LatexDiagnostic } from './diagnostics';

/** Plain-words versions of the TeX messages people meet most. Anything not listed keeps TeX's own wording. */
const FRIENDLY: readonly { readonly match: RegExp; readonly text: (m: RegExpExecArray) => string }[] = [
    { match: /^Undefined control sequence/i, text: () => 'Unknown command. Check the spelling, or add the package that defines it.' },
    { match: /^LaTeX Error: File `([^']+)' not found/i, text: (m) => `File "${m[1]}" was not found. Check the name and path, or install the package.` },
    { match: /^LaTeX Error: Environment (\S+) undefined/i, text: (m) => `Unknown environment "${m[1]}". A package may be missing.` },
    { match: /^LaTeX Error: \\begin\{(\S+)\} on input line \d+ ended by \\end\{(\S+)\}/i, text: (m) => `\\begin{${m[1]}} is closed by \\end{${m[2]}}. They must match.` },
    { match: /^Missing \$ inserted/i, text: () => 'Math symbol outside math mode. Wrap it in $ ... $.' },
    { match: /^Missing \\begin\{document\}/i, text: () => 'Text before \\begin{document}. Check the preamble for a typo.' },
    { match: /^Emergency stop/i, text: () => 'TeX stopped because it could not continue. Fix the first error above.' },
    { match: /^Runaway argument/i, text: () => 'A { was opened and never closed.' },
    { match: /^Extra \}, or forgotten \$/i, text: () => 'An extra } or a missing $ was found.' },
    { match: /^Paragraph ended before (\\\S+) was complete/i, text: (m) => `A blank line appeared inside the argument of ${m[1]}.` },
];

export function friendlyMessage(raw: string): string {
    const text = raw.trim();
    for (const rule of FRIENDLY) {
        const m = rule.match.exec(text);
        if (m) return rule.text(m);
    }
    return text;
}

const toDiagnostic = (severity: LatexDiagnostic['severity'], message: string, file: string, line: number, endLine = line, context?: string): LatexDiagnostic =>
    ({ severity, message, file, line, endLine, ...(context ? { context } : {}) });

/**
 * Reads the text a TeX engine wrote to its log (main.log).
 * - "! message" followed by "l.12 source text" is an error on line 12.
 * - "LaTeX Warning: ... on input line 12." and "Package x Warning: ..." are warnings.
 * - "Overfull \hbox ... at lines 12--14" is a layout warning.
 * Files are tracked through the "(file" and ")" markers so a problem in an \input file points to that file.
 */
export function parseTexLog(log: string, mainFile: string): LatexDiagnostic[] {
    const lines = log.split(/\r?\n/);
    const out: LatexDiagnostic[] = [];
    const stack: string[] = [mainFile];
    const current = (): string => stack[stack.length - 1] ?? mainFile;
    for (let i = 0; i < lines.length; i++) {
        const raw = lines[i];
        trackFiles(raw, stack);
        if (raw.startsWith('! ')) {
            let message = raw.slice(2);
            let lineNo = 0;
            let context: string | undefined;
            for (let j = i + 1; j < Math.min(lines.length, i + 14); j++) {
                const at = /^l\.(\d+)\s?(.*)$/.exec(lines[j]);
                if (at) {
                    lineNo = Number(at[1]);
                    context = [at[2], lines[j + 1]?.trim()].filter(Boolean).join(' ').trim() || undefined;
                    break;
                }
                if (lines[j].startsWith('! ')) break;
            }
            const given = /^(.*) on input line (\d+)\.?$/.exec(message);
            if (lineNo === 0 && given) { message = given[1]; lineNo = Number(given[2]); }
            out.push(toDiagnostic('error', friendlyMessage(message), current(), lineNo, lineNo, context));
            continue;
        }
        const overfull = /^(Overfull|Underfull) \\[hv]box \((.*?)\).* (?:at lines (\d+)--(\d+)|at line (\d+)|in paragraph at lines (\d+)--(\d+))/.exec(raw);
        if (overfull) {
            const start = Number(overfull[3] ?? overfull[5] ?? overfull[6]);
            const end = Number(overfull[4] ?? overfull[5] ?? overfull[7]);
            out.push(toDiagnostic('info', `${overfull[1]} box (${overfull[2]}). The text sticks out of or does not fill its line.`, current(), start, end));
            continue;
        }
        const warn = /^((?:LaTeX|Package \S+|Class \S+) Warning|LaTeX Font Warning):\s*(.*)$/.exec(raw);
        if (warn) {
            let message = warn[2];
            let next = i + 1;
            while (!/ on input line \d+\.?\s*$/.test(message) && next < lines.length && lines[next].startsWith('(') === false && /^\S/.test(lines[next]) === false && lines[next].trim() !== '') {
                message += ` ${lines[next].trim()}`;
                next++;
            }
            const at = / on input line (\d+)\.?\s*$/.exec(message);
            const lineNo = at ? Number(at[1]) : 0;
            const cleaned = message.replace(/\s+on input line \d+\.?\s*$/, '').replace(/\s+/g, ' ').trim();
            out.push(toDiagnostic('warning', cleaned.startsWith('Package') ? cleaned : `${warn[1].replace(' Warning', '')}: ${cleaned}`, current(), lineNo));
        }
    }
    return out;
}

/** Follows "(path/to/file.tex" and ")" in a log line. Package and class files are pushed too so their ")" stay balanced. */
function trackFiles(line: string, stack: string[]): void {
    const re = /\(((?:\.{0,2}\/)?[^\s()]+\.(?:tex|sty|cls|def|cfg|clo|fd|aux|bbl|ltx|dtx))|\)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line)) !== null) {
        if (m[0] === ')') { if (stack.length > 1) stack.pop(); } else stack.push(m[1]);
    }
}

/**
 * Tectonic prints "error: main.tex:12: message" and "warning: message" on stderr. This gives the file and line
 * even when the log is missing.
 */
export function parseTectonicOutput(output: string): LatexDiagnostic[] {
    const out: LatexDiagnostic[] = [];
    for (const raw of output.split(/\r?\n/)) {
        const m = /^(error|warning): (?:(.+?\.(?:tex|sty|cls|bib)):(\d+): )?(.*)$/.exec(raw);
        if (!m) continue;
        if (m[1] === 'error' && !m[2] && /^(something bad happened|the XeTeX engine|caused by|halted)/.test(m[4])) continue;
        const lineNo = m[3] ? Number(m[3]) : 0;
        out.push(toDiagnostic(m[1] as 'error' | 'warning', friendlyMessage(m[4]), m[2] ?? '', lineNo));
    }
    return out;
}

/** Merges two readings of one build. A log error wins over the same error read from stderr (it has context). */
export function mergeDiagnostics(primary: readonly LatexDiagnostic[], secondary: readonly LatexDiagnostic[]): LatexDiagnostic[] {
    const key = (d: LatexDiagnostic): string => `${d.severity}|${d.line}|${d.message.slice(0, 40).toLowerCase()}`;
    const seen = new Set(primary.map(key));
    const out = [...primary];
    for (const d of secondary) {
        const file = d.file || primary.find((p) => p.line === d.line)?.file || '';
        const sameLine = primary.some((p) => p.severity === d.severity && p.line === d.line && d.line > 0);
        if (!seen.has(key(d)) && !sameLine) out.push({ ...d, file });
    }
    return out;
}
