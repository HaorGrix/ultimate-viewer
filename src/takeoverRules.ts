/** Pure rules for deciding when a tab opened as plain text should be handed to the viewer. */

/** Formats a text editor cannot show at all. Always handed to the viewer. */
export const BINARY_VIEWER_EXTENSIONS: ReadonlySet<string> = new Set([
    'pdf', 'xlsx', 'xls', 'docx', 'pptx', 'odt', 'ods', 'odp', 'epub', 'zip', 'tar', 'gz', 'tgz',
    '7z', 'rar', 'cab', 'xz', 'txz', 'bz2', 'tbz2', 'tbz', 'zst', 'tzst', 'jar', 'war', 'apk', 'vsix', 'whl', 'nupkg', 'xpi',
    'mp3', 'wav', 'mp4', 'mov', 'webm', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'avif',
    'db', 'sqlite', 'sqlite3', 'db3', 's3db', 'sl3',
]);

/** Text formats the viewer renders nicely. Handed over only when the setting allows it. */
export const TEXT_VIEWER_EXTENSIONS: ReadonlySet<string> = new Set([
    'md', 'markdown', 'csv', 'tsv', 'svg', 'rtf', 'eml',
]);

const ALLOWED_SCHEMES: ReadonlySet<string> = new Set(['file', 'vscode-remote', 'vscode-vfs', 'vscode-test-web', 'vscode-userdata']);

export interface TakeoverContext {
    extension: string;
    scheme: string;
    enabled: boolean;
    /** The user's `workbench.editorAssociations`: pattern -> editor id. */
    associations: Readonly<Record<string, string>>;
    /** Editor ids that belong to this extension. */
    ownViewTypes: readonly string[];
    fileName: string;
    /** True when the user just chose "Open as Text" for this file. */
    exempt: boolean;
}

/** True when an association pattern such as "*.md" or "**\/notes.md" names this file. */
export function associationMatches(pattern: string, fileName: string, extension: string): boolean {
    const p = pattern.toLowerCase();
    if (p.startsWith('*.')) return p.slice(2) === extension;
    const tail = p.replace(/^\*\*\//, '');
    return tail === fileName.toLowerCase();
}

/** Decides whether to reopen a text tab in the viewer. */
export function shouldTakeOver(ctx: TakeoverContext): boolean {
    if (!ctx.enabled || ctx.exempt) return false;
    if (!ALLOWED_SCHEMES.has(ctx.scheme)) return false;
    const supported = BINARY_VIEWER_EXTENSIONS.has(ctx.extension) || TEXT_VIEWER_EXTENSIONS.has(ctx.extension);
    if (!supported) return false;
    // A deliberate choice in the user's settings always wins over this convenience.
    for (const [pattern, editor] of Object.entries(ctx.associations)) {
        if (associationMatches(pattern, ctx.fileName, ctx.extension) && !ctx.ownViewTypes.includes(editor)) return false;
    }
    return true;
}
