/* Viewer registry: every format registers itself here and the shell dispatches through it.
 * Loaded as a classic script (window.UVRegistry) and in Node tests through module.exports.
 *
 * A viewer entry:
 *   {
 *     id:         unique name, for example 'spreadsheet'
 *     extensions: file extensions it opens (lower case, no dot)
 *     kinds:      content kinds (from UVFormats.sniff) it opens
 *     paneId:     id of the element in body.html that holds its UI
 *     render(ctx):          draws the file; returns a promise. Throw to fall back to the preview.
 *     save?(ctx):           produces the bytes and calls ctx.postSave(bytes); only for editable formats
 *     destroy?():           releases object URLs, observers, listeners and workers. Called before every render and on re-init
 *     reset?():             forgets edit history (called on every init, so a revert never undoes into old content)
 *     claim?(ctx): returns one of its kinds when it opens this file by extension, before the content is sniffed (for formats stored in a zip or a database); null otherwise
 *     claim?(ctx): for a format the file name decides (a Sketch file is a zip, a .wma is ASF): returns one of its kinds when the extension and the content agree, otherwise null. Asked before the content kind is used, for every file
 *     detect?(ctx): for a format that UVFormats.sniff does not recognise: returns one of its kinds for the file in ctx.fileData, or null. Only asked when the content is otherwise unknown
 *     claims?:    { extensions, overKinds }: files with one of these extensions are opened by this viewer even when the content is sniffed as one of those kinds (for example a .pth file is a zip, a .pkl in protocol 0 is plain text)
 *     containerExtensions?: extensions whose files are normally compressed (for example .rds is gzip), so the viewer is chosen over the archive viewer when the content is a gzip, bzip2 or xz container
 *     detectText?(ctx): like detect, for a format stored as XML text (for example draw.io): asked for plain text files, returns one of its kinds or null
 *     extensionFor?(kind, currentExt): the file extension to record for a detected kind (default: the kind)
 *     toolbar?:   which global toolbar buttons its pane shows: any of 'edit', 'save', 'pdf'
 *     appearance?: true to show the "match theme colours" button (pages with a fixed white colour)
 *     toggleEdit?(ctx), exportPdf?(ctx), undoRedo?(kind, ctx): optional hooks for the global toolbar and host undo/redo
 *     print?(ctx): the source to print: { kind: 'pdf', bytes }, or a layout (see printUi.js); a promise or a value
 *     printData?(ctx, limits): for a spreadsheet, the rows on screen to print (see printProviders.js)
 *     themeChanged?(): redraw what depends on theme colours
 *     captureState?(): plain object to remember scroll, zoom, page or selection; restoreState?(state) applies it
 *     locations?: the location kinds goTo understands (UVLocation.KINDS lists them); required when goTo is present, so a link the viewer cannot use is refused before goTo is called
 *     goTo?(ctx, location): moves to a place in the file; location is a validated UVLocation (see location.js: { page }, { sheet, cell },
 *                 { line }, { heading }, { slide }, { offset }, { row, column }, { entry }, { table, row }, { paragraph }). Returns true or a
 *                 promise of true when it got there. When the place does not exist it calls ctx.say(plain sentence) and returns false: never throw
 *     currentLocation?(): the place the person is at as a UVLocation, or null; it makes the "Copy link to this place" button appear
 *   }
 *
 * The ctx object every hook receives (built once by viewer.js):
 *   fileData     { name, ext, originalExt, bytes, resourceUri, readOnly, textFormat }; mutated in place by the shell
 *   kind         the detected content kind being rendered (for entries that serve several kinds)
 *   readOnly     boolean shortcut for fileData.readOnly
 *   showPane(p)  shows one pane (element or id) and hides the others
 *   t(key, vars) translation through UVI18n
 *   postMessage(message)  message to the extension host (validated there)
 *   postSave(bytes)       sends document bytes to the host as a save answer
 *   settings     { language, pageAppearance, hiddenAutoScan } from the latest init
 *   showFallback(err, kind, options)  shows the preview page instead of the viewer
 *   showDocumentPane(note)            shows the plain document pane (used when a richer viewer cannot draw the file)
 *   detectKind() / renderAs(kind)     detect again or hand the file to another viewer (used by .gz)
 *   say(message)  shows a calm status message under the header (used by goTo when a place cannot be found)
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVRegistry = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const lower = (list) => (Array.isArray(list) ? list.map((x) => String(x).toLowerCase()) : []);

    /** Creates an isolated registry (tests use this; the page uses the shared one). */
    function createRegistry() {
        const entries = [];

        function register(entry) {
            if (!entry || typeof entry.id !== 'string' || !entry.id) throw new Error('A viewer needs an id');
            if (typeof entry.render !== 'function') throw new Error('Viewer ' + entry.id + ' needs a render function');
            if (typeof entry.paneId !== 'string' || !entry.paneId) throw new Error('Viewer ' + entry.id + ' needs a paneId');
            if (entry.goTo !== undefined && (typeof entry.goTo !== 'function' || !Array.isArray(entry.locations) || entry.locations.length === 0)) throw new Error('Viewer ' + entry.id + ' needs a locations list with goTo');
            if (entries.some((e) => e.id === entry.id)) throw new Error('Viewer ' + entry.id + ' is already registered');
            const normalised = Object.assign({}, entry, { extensions: lower(entry.extensions), kinds: lower(entry.kinds) });
            entries.push(normalised);
            return normalised;
        }

        const get = (id) => entries.find((e) => e.id === id) || null;
        const forKind = (kind) => entries.find((e) => e.kinds.includes(String(kind).toLowerCase())) || null;
        const forExtension = (ext) => entries.find((e) => e.extensions.includes(String(ext).toLowerCase())) || null;
        /** The viewer for a detected kind, falling back to the file extension. */
        const resolve = (kind, ext) => forKind(kind || '') || (ext ? forExtension(ext) : null);

        return { register, get, forKind, forExtension, resolve, all: () => entries.slice() };
    }

    const shared = createRegistry();
    return Object.assign({ createRegistry }, shared);
});
