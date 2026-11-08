/** The ultimateViewer.bengaliFont setting: the bundled Noto Serif Bengali, or the editor's own font stack. */
export type BengaliFontChoice = 'notoSerif' | 'editor';

/** Any stored value as a valid choice. An unknown value falls back to the bundled font. */
export function parseBengaliFont(value: unknown): BengaliFontChoice {
    return value === 'editor' ? 'editor' : 'notoSerif';
}
