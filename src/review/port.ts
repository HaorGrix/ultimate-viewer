/**
 * What the comparison needs from the document extraction core, described here so that nothing in the shared source
 * imports the Node-only core (the web build must not contain it). The real service is loaded at run time by
 * extractBridge.ts; its results are structurally compatible with these shapes.
 */

export type DocKind =
    | 'pdf' | 'docx' | 'doc' | 'rtf' | 'odt' | 'epub' | 'eml' | 'xlsx' | 'xls' | 'ods' | 'csv' | 'tsv' | 'pptx' | 'odp'
    | 'markdown' | 'text' | 'code' | 'json' | 'yaml' | 'xml' | 'html' | 'drawio' | 'ipynb'
    | 'zip' | 'tar' | 'gz' | '7z' | 'sqlite' | 'image' | 'binary';

export type TextResult =
    | { readonly ok: true; readonly text: string; readonly truncated: boolean }
    | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } };

export type StructureResult =
    | { readonly ok: true; readonly structure: { readonly entries?: readonly { name: string; size: number; directory: boolean }[]; readonly tables?: readonly { name: string; rows: number }[] } }
    | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } };

export interface ExtractPort {
    text(bytes: Uint8Array, name: string, kind: DocKind): Promise<TextResult>;
    describe(bytes: Uint8Array, name: string, kind: DocKind): Promise<StructureResult>;
}

/** Limits used for a comparison: the text may be long, time stays bounded by the service. */
export const REVIEW_EXTRACT_LIMITS = { maxCharacters: 2_000_000, maxRowsPerSheet: 200_000 } as const;
