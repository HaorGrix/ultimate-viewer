// Builds the `when` clause of the "Open in FileGrix" buttons from the selector list of the main editor in package.json.
export const MAIN_VIEW_TYPE = 'ultimateViewer.preview';
export const TEXT_VIEW_TYPE = 'ultimateViewer.text';
export const HTML_VIEW_TYPE = 'ultimateViewer.html';
export const SWITCH_COMMANDS = ['ultimateViewer.openInFileGrix', 'ultimateViewer.alwaysUseFileGrix'];

/** The extensions (without the dot, lower case) of every `*.ext` pattern of the main editor, of the text and code editor and of the HTML preview. */
export function registeredExtensions(pkg) {
    const editors = [MAIN_VIEW_TYPE, TEXT_VIEW_TYPE, HTML_VIEW_TYPE].map((viewType) => {
        const editor = pkg.contributes.customEditors.find((e) => e.viewType === viewType);
        if (!editor) throw new Error(`${viewType} is not registered in package.json`);
        return editor;
    });
    return editors.flatMap((editor) => editor.selector.map((s) => {
        const match = /^\*\.([A-Za-z0-9._-]+)$/.exec(s.filenamePattern);
        if (!match) throw new Error(`Unsupported selector pattern: ${s.filenamePattern}`);
        return match[1].toLowerCase();
    }));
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
