/** Types for aiContext.js, which the extension host imports (see the file header there). */
export type AiKind = 'pdf' | 'word' | 'spreadsheet' | 'csv' | 'markdown' | 'text' | 'hex' | 'image' | 'pptx' | 'archive' | 'sqlite' | 'data' | 'notebook' | 'document';
export type AiAction = 'explain' | 'improve' | 'summarize' | 'translate' | 'ask';
export type AiLocation = Record<string, string | number>;
export interface AiContext {
    text: string;
    kind: AiKind;
    location: AiLocation;
    originalChars?: number;
    relativePath?: string;
}
export const START_MARKER: string;
export const END_MARKER: string;
export const DEFAULT_MAX_CHARS: number;
export const MIN_MAX_CHARS: number;
export const MAX_MAX_CHARS: number;
export const MAX_CUSTOM_PROMPT: number;
export const KINDS: readonly AiKind[];
export const ACTIONS: readonly AiAction[];
export const TYPE_LABELS: Record<AiKind, string>;
export function clampMaxChars(value: unknown): number;
export function neutralizeMarkers(text: string): string;
export function truncate(text: string, max: number): { text: string; truncated: boolean; boundary: 'line' | 'word' | 'character' | null; originalChars: number };
export function describeLocation(kind: AiKind, location: AiLocation): string;
export function columnLetter(column: number): string;
export function cellRange(firstRow: number, firstColumn: number, lastRow: number, lastColumn: number): string;
export function hexDump(bytes: ArrayLike<number> & { slice(a: number, b: number): ArrayLike<number> }, startOffset: number): string;
export function hexOffset(n: number): string;
export function lineSpan(text: string, start: number, end: number): { startLine: number; endLine: number };
export function buildContext(selection: { text: string; kind: string; location?: AiLocation }, maxChars: number): AiContext;
export function taskFor(action: AiAction, detail?: string): string;
export function buildPrompt(context: AiContext, task: string, path?: string): string;
export function validateContext(raw: unknown, hardMax?: number): AiContext | null;
export function oneLine(value: string, max: number): string;
