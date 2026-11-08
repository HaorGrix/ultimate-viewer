/** The location model shared with the webview: one grammar for places inside a file. See webview/location.js for the syntax. */
import * as model from './webview/location';

export type { Location, LocationKind, ParseResult, PageLocation, SheetLocation, LineLocation, CsvLocation, OffsetLocation } from './webview/location';
export const { parse: parseLocation, validate: validateLocation, format: formatLocation, kindOf: locationKind, MAX_FRAGMENT } = model;
