// Builds the `when` clause of the "Open in FileGrix" buttons from the selector list of the main editor in package.json.
export const MAIN_VIEW_TYPE = 'ultimateViewer.preview';
export const SWITCH_COMMANDS = ['ultimateViewer.openInFileGrix', 'ultimateViewer.alwaysUseFileGrix'];

/** The extensions (without the dot, lower case) of every `*.ext` pattern of the main editor. */
export function registeredExtensions(pkg) {
    const editor = pkg.contributes.customEditors.find((e) => e.viewType === MAIN_VIEW_TYPE);
    if (!editor) throw new Error(`${MAIN_VIEW_TYPE} is not registered in package.json`);
    return editor.selector.map((s) => {
        const match = /^\*\.([A-Za-z0-9._]+)$/.exec(s.filenamePattern);
        const match = /^\*\.([A-Za-z0-9.-]+)$/.exec(s.filenamePattern);
        if (!match) throw new Error(`Unsupported selector pattern: ${s.filenamePattern}`);
        return match[1].toLowerCase();
    });
}

/** One context-key expression that is true for a text editor tab whose file name ends in a registered extension. */
export function buildWhen(extensions) {
    const alternatives = [...new Set(extensions)].sort().map((e) => e.replace(/\./g, '\\.')).join('|');
    return `activeEditor == 'workbench.editors.files.textFileEditor' && resourceFilename =~ /\\.(${alternatives})$/i`;
}

/** The `when` the package.json entries must carry. */
export function expectedWhen(pkg) {
    return buildWhen(registeredExtensions(pkg));
}
