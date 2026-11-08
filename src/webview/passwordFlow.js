/* Opens a locked file by asking for its password: chooses the decryptor for the lock that protection.js found, shows the
 * shared password dialog, says so when the password is wrong and asks again, and hands back the plain bytes.
 *
 *   const result = await UVPasswordFlow.run({ lock, bytes, JSZip, doc, host, t });
 *   result.status: 'unlocked' (result.bytes is the plain file, held in memory only),
 *                  'cancelled' (the person closed the dialog),
 *                  'failed' (result.message explains: unsupported method, damaged file, too large)
 *
 * The password is read from the dialog, passed to the decryptor and dropped. It is never stored, logged or sent.
 * The caller treats the plain bytes as read-only (see viewer.js). Loaded as a classic script (window.UVPasswordFlow).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./cryptoCore.js'), require('./cryptoOffice.js'), require('./cryptoOdf.js'), require('./cryptoZip.js'), require('./passwordPrompt.js'));
    else root.UVPasswordFlow = factory(root.UVCryptoCore, root.UVCryptoOffice, root.UVCryptoOdf, root.UVCryptoZip, root.UVPasswordPrompt);
})(typeof self !== 'undefined' ? self : this, function (Core, Office, Odf, Zip, Prompt) {
    'use strict';

    /** The families protection.js reports that this module can open. */
    const FAMILIES = new Set(['office', 'opendocument', 'zip']);

    function canUnlock(lock) {
        return Boolean(lock && FAMILIES.has(lock.family) && Core && Prompt);
    }

    async function prepare(lock, bytes, JSZip) {
        if (lock.family === 'office') return Office.open(bytes);
        if (lock.family === 'opendocument') return Odf.open(JSZip, bytes);
        return Zip.open(bytes);
    }

    /**
     * @param {{ lock: { family: string, app: string }, bytes: Uint8Array, JSZip: object, doc: Document, host: Element,
     *           t: (key: string, vars?: object) => string }} o
     * @returns {Promise<{ status: 'unlocked', bytes: Uint8Array } | { status: 'cancelled' } | { status: 'failed', message: string }>}
     */
    async function run(o) {
        const { t } = o;
        const failure = (error) => ({ status: 'failed', message: t(error instanceof Core.CryptoError ? error.message : 'The file could not be opened with a password.') });
        let unlocker;
        try {
            unlocker = await prepare(o.lock, o.bytes, o.JSZip);
        } catch (error) {
            return failure(error);
        }
        const dialog = Prompt.create({
            doc: o.doc,
            host: o.host,
            t,
            titleText: t('This {app} is password-protected', { app: t(o.lock.app) }),
            className: 'uv-password',
            idPrefix: 'uv-password',
        });
        let message = '';
        try {
            for (;;) {
                const password = await dialog.ask(message);
                if (password === null) return { status: 'cancelled' };
                dialog.busy('Checking the password...');
                try {
                    const bytes = await unlocker.unlock(password, {
                        onProgress: (fraction) => {
                            if (dialog.cancelled) throw new Core.CryptoError('cancelled', 'Cancelled.');
                            dialog.progress(t('Checking the password... {percent}%', { percent: Math.max(0, Math.min(100, Math.round(fraction * 100))) }));
                        },
                    });
                    return { status: 'unlocked', bytes };
                } catch (error) {
                    if (dialog.cancelled || (error instanceof Core.CryptoError && error.code === 'cancelled')) return { status: 'cancelled' };
                    if (error instanceof Core.CryptoError && error.code === 'wrong-password') {
                        message = 'The password is incorrect. Try again.';
                        continue;
                    }
                    console.warn('A password-protected file could not be opened:', error && error.message);
                    return failure(error);
                }
            }
        } finally {
            dialog.close();
        }
    }

    return { run, canUnlock };
});
