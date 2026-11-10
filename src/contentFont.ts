/** The ultimateViewer.contentFont setting: the bundled Noto Serif Bengali, or the editor's own font stack. */
export type ContentFontChoice = 'notoSerif' | 'editor';

/** Any stored value as a valid choice. An unknown value falls back to the bundled font. */
export function parseContentFont(value: unknown): ContentFontChoice {
    return value === 'editor' ? 'editor' : 'notoSerif';
}
