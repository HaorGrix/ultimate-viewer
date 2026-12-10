export type LatexSeverity = 'error' | 'warning' | 'info';

/** One problem found in a LaTeX build. `line` is 1-based; 0 means the build did not say where. */
export interface LatexDiagnostic {
    readonly severity: LatexSeverity;
    readonly message: string;
    /** The file as the engine printed it (relative to the build folder or absolute). Empty when unknown. */
    readonly file: string;
    readonly line: number;
    /** Last line of a range, for overfull box warnings. Equal to `line` otherwise. */
    readonly endLine: number;
    /** The source text TeX showed after the error, when it showed any. */
    readonly context?: string;
}
