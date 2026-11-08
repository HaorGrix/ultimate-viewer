export type Rect = [number, number, number, number];
export interface PageLocation { page: number; search?: string; rect?: Rect }
export interface SheetLocation { sheet: string; cell: string }
export interface LineLocation { line: number; column?: number; endLine?: number }
export interface HeadingLocation { heading: string }
export interface SlideLocation { slide: number }
export interface OffsetLocation { offset: number; length?: number }
export interface CsvLocation { row: number; column: number }
export interface EntryLocation { entry: string }
export interface TableLocation { table: string; row?: number }
export interface ParagraphLocation { paragraph: number }
export type Location =
    | PageLocation | SheetLocation | LineLocation | HeadingLocation | SlideLocation
    | OffsetLocation | CsvLocation | EntryLocation | TableLocation | ParagraphLocation;
export type LocationKind = 'page' | 'sheet' | 'line' | 'heading' | 'slide' | 'offset' | 'csv' | 'entry' | 'table' | 'paragraph';
export type ParseResult = { ok: true; location: Location } | { ok: false; error: string };
export interface CellBounds { row: number; col: number; endRow: number; endCol: number }
export function parse(input: string): ParseResult;
export function validate(value: unknown): Location | null;
export function format(location: Location, options?: { friendly?: boolean }): string;
export function kindOf(location: unknown): LocationKind | null;
export function cellBounds(cell: string): CellBounds | null;
export function columnLetters(index: number): string;
export function columnNumber(letters: string): number;
export const MAX_FRAGMENT: number;
export const MAX_PATH: number;
