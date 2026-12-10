import type { LatexDiagnostic } from './diagnostics';

/** Removes comments (an unescaped % to the end of the line) but keeps line numbers. */
export function stripComments(text: string): string {
    return text.replace(/(^|[^\\])%.*$/gm, '$1');
}

export interface OutlineItem {
    readonly level: number;
    readonly title: string;
    readonly line: number;
}

const LEVELS: Record<string, number> = { part: 0, chapter: 1, section: 2, subsection: 3, subsubsection: 4, paragraph: 5 };

/** Chapter, section and subsection headings of one file, in order. */
export function outline(text: string): OutlineItem[] {
    const items: OutlineItem[] = [];
    stripComments(text).split('\n').forEach((line, index) => {
        for (const m of line.matchAll(/\\(part|chapter|section|subsection|subsubsection|paragraph)\*?(?:\[[^\]]*\])?\{/g)) {
            const start = (m.index ?? 0) + m[0].length;
            let depth = 1;
            let end = start;
            while (end < line.length && depth > 0) {
                if (line[end] === '{') depth++;
                else if (line[end] === '}') depth--;
                end++;
            }
            const title = line.slice(start, depth === 0 ? end - 1 : end).replace(/\\[a-zA-Z]+\*?/g, '').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
            items.push({ level: LEVELS[m[1]], title, line: index + 1 });
        }
    });
    return items;
}

export interface Occurrence { readonly key: string; readonly line: number; readonly file: string }

function collect(text: string, file: string, pattern: RegExp): Occurrence[] {
    const out: Occurrence[] = [];
    stripComments(text).split('\n').forEach((line, index) => {
        for (const m of line.matchAll(pattern)) for (const key of m[1].split(',')) if (key.trim()) out.push({ key: key.trim(), line: index + 1, file });
    });
    return out;
}

export const labelsIn = (text: string, file: string): Occurrence[] => collect(text, file, /\\label\{([^}]+)\}/g);
export const referencesIn = (text: string, file: string): Occurrence[] => collect(text, file, /\\(?:eqref|[cC]?ref|autoref|nameref|pageref|vref|cpageref)\*?\{([^}]+)\}/g);
export const citationsIn = (text: string, file: string): Occurrence[] => collect(text, file, /\\(?:[a-zA-Z]*cite[a-zA-Z]*|nocite)\*?(?:\[[^\]]*\]){0,2}\{([^}]+)\}/g);

/** Keys defined in a .bib file, with the line each starts on. */
export function bibKeys(text: string, file: string): Occurrence[] {
    const out: Occurrence[] = [];
    text.split('\n').forEach((line, index) => {
        const m = /^\s*@(?!comment|string|preamble)[a-zA-Z]+\s*[{(]\s*([^,\s]+)\s*,/i.exec(line);
        if (m) out.push({ key: m[1], line: index + 1, file });
    });
    return out;
}

export interface ProjectText { readonly file: string; readonly text: string }

/**
 * Cross-file checks that save a build to find: references to labels that do not exist, labels defined twice,
 * citations with no .bib entry, and bibliography entries nobody cites. Diagnostics carry the file and line.
 */
export function checkProject(sources: readonly ProjectText[], bibs: readonly ProjectText[]): LatexDiagnostic[] {
    const labels = sources.flatMap((s) => labelsIn(s.text, s.file));
    const refs = sources.flatMap((s) => referencesIn(s.text, s.file));
    const cites = sources.flatMap((s) => citationsIn(s.text, s.file));
    const keys = bibs.flatMap((b) => bibKeys(b.text, b.file));
    const out: LatexDiagnostic[] = [];
    const mk = (severity: LatexDiagnostic['severity'], o: Occurrence, message: string): LatexDiagnostic => ({ severity, message, file: o.file, line: o.line, endLine: o.line });
    const defined = new Set(labels.map((l) => l.key));
    const seen = new Set<string>();
    for (const l of labels) {
        if (seen.has(l.key)) out.push(mk('warning', l, `Label "${l.key}" is defined more than once.`));
        seen.add(l.key);
    }
    for (const r of refs) if (!defined.has(r.key)) out.push(mk('warning', r, `Reference to "${r.key}" has no matching \\label.`));
    if (keys.length > 0 || bibs.length > 0) {
        const known = new Set(keys.map((k) => k.key));
        for (const c of cites) if (c.key !== '*' && !known.has(c.key)) out.push(mk('warning', c, `Citation "${c.key}" is not in the bibliography.`));
        const cited = new Set(cites.map((c) => c.key));
        const everything = cites.some((c) => c.key === '*');
        if (!everything) for (const k of keys) if (!cited.has(k.key)) out.push(mk('info', k, `Bibliography entry "${k.key}" is never cited.`));
        const dup = new Set<string>();
        for (const k of keys) {
            if (dup.has(k.key)) out.push(mk('warning', k, `Bibliography key "${k.key}" appears more than once.`));
            dup.add(k.key);
        }
    }
    return out;
}

/** Counts words the way a journal does: body text only, with commands, math, comments and the bibliography left out. */
export function wordCount(text: string): number {
    let body = stripComments(text);
    const begin = body.indexOf('\\begin{document}');
    if (begin >= 0) body = body.slice(begin + '\\begin{document}'.length);
    const end = body.indexOf('\\end{document}');
    if (end >= 0) body = body.slice(0, end);
    body = body
        .replace(/\\begin\{(equation|align|gather|multline|eqnarray|displaymath|math|verbatim|lstlisting|thebibliography|tikzpicture)\*?\}[\s\S]*?\\end\{\1\*?\}/g, ' ')
        .replace(/\\\[[\s\S]*?\\\]/g, ' ')
        .replace(/\$\$[\s\S]*?\$\$/g, ' ')
        .replace(/\$[^$]*\$/g, ' ')
        .replace(/\\(?:cite|ref|eqref|label|autoref|cref|Cref|input|include|usepackage|bibliography|bibliographystyle|includegraphics|url|href)[a-zA-Z]*\*?(?:\[[^\]]*\])*\{[^}]*\}/g, ' ')
        .replace(/\\[a-zA-Z]+\*?/g, ' ')
        .replace(/[{}\\[\]~&^_#]/g, ' ');
    const words = body.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu);
    return words ? words.length : 0;
}
