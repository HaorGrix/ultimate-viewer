/* Fills in the newer built-ins pdf.js 6 expects, so the oldest supported editor (VS Code 1.75, Chromium 102)
 * can open PDFs. Every block only runs when the browser lacks the feature. The same file is placed in front
 * of the PDF worker, so it must not touch window or document. */
(function () {
    if (typeof Promise.withResolvers !== 'function') {
        Promise.withResolvers = function () {
            let resolve;
            let reject;
            const promise = new Promise(function (res, rej) { resolve = res; reject = rej; });
            return { promise: promise, resolve: resolve, reject: reject };
        };
    }
})();
