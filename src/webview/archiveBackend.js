/* The libarchive.js backend for the archive viewer (see the contract at the top of archiveCore.js).
 *
 * libarchive.js 2.0.2 is a thin wrapper around libarchive 3.7.2 compiled to WebAssembly. It runs in a Worker, so a
 * hostile archive cannot freeze the page, and it can be stopped with worker.terminate(). The worker is started from a
 * blob URL (a webview cannot start a worker from its resource URL) and its wasm location is rewritten to the extension's
 * own file. Only the worker's raw client (listFiles, extractSingleFile, hasEncryptedData) is used: the library's file
 * object layer (getFilesObject) builds nested objects from entry names and writes "__proto__" names into Object.prototype.
 *
 * The library has had no release since January 2024. If it has to be replaced, only this file changes.
 * Browser only. Loaded as a classic script (window.UVArchiveBackend).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./archiveCore.js'));
    else root.UVArchiveBackend = factory(root.UVArchiveCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
    'use strict';

    const { ArchiveError, LIMITS } = Core;

    /**
     * @param {Window} win the page's global object
     * @param {{ main: string, worker: string, wasm: string, shim: string }} urls extension file URLs
     * @param {{ loadModule?: (url: string) => Promise<any> }} [overrides] for tests
     */
    function createLibarchiveBackend(win, urls, overrides) {
        let worker = null;
        let blobUrl = null;
        let wasmUrl = null;
        let reader = null;
        let closed = false;
        let rejectCancelled = null;
        const cancelled = new Promise((resolve, reject) => { rejectCancelled = reject; });
        cancelled.catch(() => {});
        let encrypted = null;

        function close(reason) {
            if (closed) return;
            closed = true;
            if (worker) worker.terminate();
            worker = null;
            reader = null;
            if (blobUrl) win.URL.revokeObjectURL(blobUrl);
            blobUrl = null;
            if (wasmUrl) win.URL.revokeObjectURL(wasmUrl);
            wasmUrl = null;
            rejectCancelled(reason || new ArchiveError('cancelled', 'Reading the archive was cancelled.'));
        }

        const guard = (promise, ms) => Core.withDeadline(promise, { ms, onStop: () => close(), cancelled });

        async function fetchText(url) {
            const response = await win.fetch(url);
            if (!response.ok) throw new ArchiveError('unsupported', 'The archive library could not be loaded');
            return response.text();
        }

        async function start() {
            const [workerText, shimText] = await Promise.all([fetchText(urls.worker), fetchText(urls.shim)]);
            if (closed) throw new ArchiveError('cancelled', 'Reading the archive was cancelled.');
            const wasmResponse = await win.fetch(urls.wasm);
            if (!wasmResponse.ok) throw new ArchiveError('unsupported', 'The archive library could not be loaded');
            // The page fetches the wasm itself: newer webviews do not serve extension files to workers.
            wasmUrl = win.URL.createObjectURL(new win.Blob([await wasmResponse.arrayBuffer()], { type: 'application/wasm' }));
            if (closed) throw new ArchiveError('cancelled', 'Reading the archive was cancelled.');
            const source = Core.buildWorkerSource(shimText, workerText, wasmUrl);
            blobUrl = win.URL.createObjectURL(new win.Blob([source], { type: 'text/javascript' }));
            const module = await (overrides && overrides.loadModule ? overrides.loadModule(urls.main) : import(urls.main));
            // init() and open() run in the same tick: open() asks getWorker() synchronously.
            module.Archive.init({
                getWorker: () => {
                    worker = new win.Worker(blobUrl, { type: 'module' });
                    // A worker that cannot start (blocked script, missing wasm) reports here at once instead of after the timeout.
                    worker.addEventListener('error', () => close(new ArchiveError('unsupported', 'The archive reader could not be started in this editor.')));
                    return worker;
                },
            });
            return module.Archive;
        }

        return {
            async open(bytes, hooks) {
                if (bytes.length > LIMITS.maxInputBytes) {
                    throw new ArchiveError('too-large', `This archive is larger than ${LIMITS.maxInputBytes / (1024 * 1024)} MB and is too big to open here`);
                }
                try {
                    const status = hooks && hooks.onStatus ? hooks.onStatus : () => {};
                    status('Loading the archive reader...');
                    const Archive = await guard(start(), LIMITS.openTimeoutMs);
                    status('Reading the archive...');
                    // Copies the file into the page's Blob, then into the worker; the original stays with the viewer.
                    const opened = await guard(Archive.open(new win.File([bytes], 'archive')), LIMITS.openTimeoutMs);
                    reader = opened;
                    try {
                        encrypted = await guard(reader.client.hasEncryptedData(), LIMITS.openTimeoutMs);
                    } catch (error) {
                        if (error instanceof ArchiveError && error.code !== 'corrupt') throw error;
                        encrypted = null;
                    }
                    const raw = await guard(reader.client.listFiles(), LIMITS.openTimeoutMs);
                    return { entries: raw.map((e) => ({ path: e.path, type: e.type, size: e.size })), encrypted };
                } catch (error) {
                    const mapped = Core.describeBackendError(error, encrypted);
                    close();
                    throw mapped;
                }
            },
            async read(path) {
                if (closed || !reader) throw new ArchiveError('closed', 'The archive is closed.');
                try {
                    const entry = await guard(reader.client.extractSingleFile(path), LIMITS.readTimeoutMs);
                    if (!entry || !entry.fileData) throw new ArchiveError('corrupt', 'This item could not be read from the archive.');
                    return entry.fileData instanceof Uint8Array ? entry.fileData : new Uint8Array(entry.fileData);
                } catch (error) {
                    throw Core.describeBackendError(error, encrypted);
                }
            },
            close,
        };
    }

    return { createLibarchiveBackend };
});
