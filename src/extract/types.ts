/** Public shapes of the headless extraction core. Pure types, no runtime code, safe to import anywhere. */

export type ExtractKind =
    | 'pdf' | 'docx' | 'doc' | 'rtf' | 'odt' | 'epub' | 'eml'
    | 'xlsx' | 'xls' | 'ods' | 'csv' | 'tsv'
    | 'pptx' | 'odp'
    | 'markdown' | 'text' | 'code' | 'json' | 'yaml' | 'xml' | 'html'
    | 'zip' | 'tar' | 'gz' | '7z'
    | 'sqlite' | 'image' | 'parquet' | 'arrow' | 'avro' | 'ipynb' | 'drawio' | 'font' | 'binary';

export type ExtractErrorCode =
    | 'corrupt' | 'unsupported' | 'password-required' | 'too-large' | 'timeout'
    | 'not-found' | 'cancelled' | 'invalid-argument';

export interface ExtractError {
    code: ExtractErrorCode;
    message: string;
}

export type MetadataValue = string | number | boolean | null;

export interface ExtractLimits {
    /** Largest input in bytes. */
    maxFileBytes: number;
    /** Characters of text returned by one call. */
    maxCharacters: number;
    maxPages: number;
    maxSheets: number;
    maxRowsPerSheet: number;
    maxColumns: number;
    maxSlides: number;
    maxEntries: number;
    maxTableRows: number;
    /** Wall-clock time for one extraction. */
    timeoutMs: number;
    /** Sum of declared uncompressed sizes of an archive or Office package. */
    maxUncompressedBytes: number;
    /** One archive entry or package part. */
    maxEntryBytes: number;
    /** Declared compression ratio above which an entry of at least 1 MiB is refused. */
    maxCompressionRatio: number;
    /** Nesting limit for XML, JSON and table structures. */
    maxDepth: number;
}

export interface OutlineItem {
    level: number;
    title: string;
    /** Page, slide or paragraph number when known. */
    target?: number;
}

export interface SheetInfo {
    name: string;
    rows: number;
    columns: number;
    hidden: boolean;
}

export interface EntryInfo {
    name: string;
    size: number;
    directory: boolean;
    encrypted: boolean;
    /** Set when the name is absolute, contains "..", a backslash or a NUL. Such names are listed, never used as paths. */
    unsafeName: boolean;
}

export interface TableInfo {
    /** Zero-based index used by the `table` selector. */
    index: number;
    name: string;
    rows: number;
    columns: number;
}

export interface Structure {
    pages?: number;
    sheets?: SheetInfo[];
    slides?: number;
    entries?: EntryInfo[];
    tables?: TableInfo[];
    outline?: OutlineItem[];
    chapters?: string[];
    /** Number of text lines in the full extracted text (set for text formats). */
    lines?: number;
}

export interface Selector {
    /** Inclusive, one-based page range. */
    pages?: [number, number];
    /** Sheet name or zero-based index. */
    sheet?: string | number;
    /** A1-style range such as "B2:D20", read inside `sheet`. */
    range?: string;
    /** Inclusive, one-based slide range. */
    slides?: [number, number];
    /** Entry name inside an archive, or part name inside a package. */
    entry?: string;
    /** Zero-based table index (documents, SQLite tables, Parquet row groups are not tables). */
    table?: number;
    /** Inclusive, one-based row range inside a table, sheet or data file. */
    rows?: [number, number];
    /** Inclusive, one-based line range of the extracted text. */
    lines?: [number, number];
}

export interface ExtractOptions {
    limits?: Partial<ExtractLimits>;
    /** Show comments and tracked changes, marked as such. Default true. */
    includeComments?: boolean;
    signal?: AbortSignal;
    /** Name shown in results and in the untrusted header when bytes are passed instead of a path. */
    name?: string;
    /** Overrides detection ("pdf", "docx"...) when the name has no useful extension. */
    kind?: ExtractKind;
    /** Directory with the vendored libraries. Detected automatically in the packaged extension and in the repo. */
    libDir?: string;
}

export interface ExtractSuccess {
    ok: true;
    kind: ExtractKind;
    name: string;
    bytes: number;
    metadata: Record<string, MetadataValue>;
    structure: Structure;
    text: string;
    truncated: boolean;
    limits: ExtractLimits;
    warnings: string[];
    /** Machine-readable lines such as "comments: yes" or "embedded images: no". */
    coverage: string[];
}

export interface ExtractFailure {
    ok: false;
    error: ExtractError;
}

export type ExtractOutcome = ExtractSuccess | ExtractFailure;

export interface DescribeSuccess {
    ok: true;
    kind: ExtractKind;
    name: string;
    bytes: number;
    metadata: Record<string, MetadataValue>;
    structure: Structure;
    warnings: string[];
    limits: ExtractLimits;
}

export type DescribeOutcome = DescribeSuccess | ExtractFailure;
