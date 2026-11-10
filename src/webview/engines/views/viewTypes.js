/* Special text views: which file types each separate viewer opens. These types belong to the text engine's editor entry
 * (package.json selector, TEXT_ENGINE_EXTENSIONS) but are drawn by their own viewers, so none of them is in textTypes.js.
 * Loaded as a classic script (window.UVViewTypes) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVViewTypes = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const BY_VIEW = {
        html: ['html', 'htm'],
        diff: ['diff', 'patch'],
        log: ['log', 'trace', 'err', 'out'],
        subtitle: ['srt', 'vtt', 'ass', 'lrc', 'sub'],
        http: ['http', 'rest'],
        profile: ['cpuprofile', 'heapprofile', 'heapsnapshot'],
    };
    const ALL = Object.values(BY_VIEW).flat();

    return { BY_VIEW, ALL };
});
