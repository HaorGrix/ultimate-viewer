/* Names the host editor in button labels ("Open in Cursor editor"). Pure; window.UVEditorName in the page and module.exports in Node.
 * The host sends the editor's name in the init message. The page cleans it again, because it is only a label and must never be markup. */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.UVEditorName = api;
})(typeof self !== 'undefined' ? self : this, function () {
    const MAX = 40;

    /** The name as plain text of at most 40 characters, or '' when it is missing or not a string. */
    function clean(raw) {
        if (typeof raw !== 'string') return '';
        // eslint-disable-next-line no-control-regex -- stripping control characters is the point
        return raw.replace(/[\u0000-\u001f\u007f<>&"]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX);
    }

    /** The English label for the switch button; `t` translates a template that has an {app} slot. */
    function openLabel(appName, t) {
        const name = clean(appName);
        return name ? t('Open in {app} editor', { app: name }) : t('Open in the text editor');
    }

    return { clean, openLabel, MAX };
});
