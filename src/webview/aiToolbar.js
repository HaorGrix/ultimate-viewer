/* Ask AI toolbar: a small floating bar next to the selection with Explain, Improve, Summarize, Translate, Ask and a
 * target menu. It never takes focus from the document on its own (mouse presses on it keep the selection), is
 * reachable from the keyboard with the "Ask AI About Selection" command (Alt+Shift+A), closes on Escape or when the
 * selection is cleared, follows the selection when the page scrolls and always stays on screen.
 *
 * Nothing is sent without a click. By default the first send of a session shows the exact prompt and the target
 * first (setting ultimateViewer.ai.confirmBeforeSend). The host does the delivery (src/ai); this file only builds the
 * prompt with UVAiContext, which the host uses too, and posts { type: 'askAi' }.
 *
 * Classic script (window.UVAiToolbar). Colours come only from the --uv-* tokens (aiToolbar.css).
 */
(function (root) {
    'use strict';

    const ACTIONS = [
        { id: 'explain', label: 'Explain' },
        { id: 'improve', label: 'Improve' },
        { id: 'summarize', label: 'Summarize' },
        { id: 'translate', label: 'Translate' },
        { id: 'ask', label: 'Ask' },
    ];
    const SELECTION_DELAY_MS = 150;
    const REFRESH_AFTER_MS = 5000;
    const RESULT_TIMEOUT_MS = 30000;
    const NOTICE_MS = 4000;
    const MARGIN = 8;
    const GAP = 8;

    /**
     * @param {object} options
     *   win, doc       the window and document
     *   t(key, vars)   translation
     *   getEntry()     the viewer entry on screen (registry entry), or null
     *   getContext()   the shared viewer ctx (for ctx.settings.language and ctx.kind)
     *   getFileName()  the file name, used when the host has not sent a relative path
     *   isSensitive()  true when the host judged the file to hold secrets (optional)
     *   post(message)  sends a message to the host
     */
    function create(options) {
        const { win, doc, t, getEntry, getContext, getFileName, isSensitive, post } = options;
        const Ai = win.UVAiContext;
        const Viewers = win.UVAiViewers;

        const cfg = { loaded: false, enabled: true, confirm: true, maxChars: Ai.DEFAULT_MAX_CHARS, targets: [], defaultId: 'copy', lastAction: '', relativePath: '', fetchedAt: 0 };
        const state = { targetId: null, current: null, dismissed: '', confirmed: false, warnedFor: null, pending: false, askOpen: false, menuOpen: false, returnFocus: null, anchorRect: null };
        let timer = 0;
        let frame = 0;
        let pendingTimer = 0;
        let noticeTimer = 0;
        let dialog = null;

        // ---- elements ---------------------------------------------------------------------

        const make = (tag, className, attrs) => {
            const node = doc.createElement(tag);
            if (className) node.className = className;
            Object.keys(attrs || {}).forEach((key) => {
                if (key === 'text') node.textContent = attrs[key]; else node.setAttribute(key, attrs[key]);
            });
            return node;
        };

        // The wrapper is a landmark (complementary) so the floating content belongs to a region; the bar inside is the toolbar.
        const rootEl = make('aside', 'uv-ai hidden', { 'aria-label': t('Ask AI') });
        const bar = make('div', 'uv-ai-bar', { role: 'toolbar', 'aria-label': t('Ask AI'), 'aria-orientation': 'horizontal' });
        const buttons = new Map();
        ACTIONS.forEach((action) => {
            const button = make('button', 'uv-ai-btn', { type: 'button', 'data-action': action.id, text: t(action.label) });
            button.addEventListener('click', () => onAction(action.id));
            buttons.set(action.id, button);
            bar.appendChild(button);
        });
        const targetButton = make('button', 'uv-ai-btn uv-ai-target', { type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false' });
        targetButton.addEventListener('click', () => (state.menuOpen ? closeMenu(true) : openMenu()));
        bar.appendChild(targetButton);
        const askForm = make('form', 'uv-ai-ask hidden');
        const askInput = make('input', 'uv-ai-input', { type: 'text', maxlength: String(Ai.MAX_CUSTOM_PROMPT), 'aria-label': t('Your question about the selected text'), placeholder: t('Ask about the selection') });
        const askSend = make('button', 'uv-ai-btn uv-ai-primary', { type: 'submit', text: t('Send') });
        askForm.append(askInput, askSend);
        const menu = make('ul', 'uv-ai-menu hidden', { role: 'menu', 'aria-label': t('Send to') });
        const status = make('p', 'uv-ai-status hidden', { role: 'status', 'aria-live': 'polite' });
        rootEl.append(bar, askForm, menu, status);
        const notice = make('p', 'uv-ai-notice hidden', { role: 'status', 'aria-live': 'polite' });
        doc.body.append(rootEl, notice);

        // Mouse presses on the bar must not move focus or clear the selection. The text field is the exception.
        rootEl.addEventListener('mousedown', (event) => {
            if (!(event.target instanceof win.HTMLElement) || event.target.closest('input')) return;
            event.preventDefault();
        });

        // ---- targets ----------------------------------------------------------------------

        const available = () => cfg.targets.filter((x) => x.available);
        const chosen = () => available().find((x) => x.id === state.targetId) || available().find((x) => x.id === cfg.defaultId) || available()[0] || null;

        function targetNote(target) {
            if (target.id === 'copy') return '';
            return target.transport === 'clipboard' ? t('copies to the clipboard') : '';
        }

        function paintTarget() {
            const target = chosen();
            const label = target ? target.label : t('Copy as prompt');
            targetButton.textContent = '';
            targetButton.append(make('span', 'uv-ai-target-label', { text: label }), make('span', 'uv-ai-caret', { 'aria-hidden': 'true', text: ' ▾' }));
            targetButton.setAttribute('aria-label', t('Send to: {target}. Choose another target.', { target: label }));
            targetButton.title = t('Choose where to send the prompt');
        }

        function paintLast() {
            buttons.forEach((button, id) => {
                const last = id === cfg.lastAction;
                button.classList.toggle('uv-ai-last', last);
                if (last) button.setAttribute('aria-description', t('Last used')); else button.removeAttribute('aria-description');
            });
        }

        function openMenu() {
            menu.textContent = '';
            const current = chosen();
            available().forEach((target) => {
                const item = make('li', 'uv-ai-item', { role: 'menuitemradio', tabindex: '-1', 'aria-checked': String(Boolean(current && current.id === target.id)), 'data-target': target.id });
                const note = targetNote(target);
                item.append(make('span', 'uv-ai-item-label', { text: target.label }));
                if (note) item.append(make('span', 'uv-ai-item-note', { text: note }));
                item.addEventListener('click', () => { state.targetId = target.id; paintTarget(); closeMenu(true); reposition(); });
                menu.appendChild(item);
            });
            state.menuOpen = true;
            menu.classList.remove('hidden');
            targetButton.setAttribute('aria-expanded', 'true');
            const selected = menu.querySelector('[aria-checked="true"]') || menu.firstElementChild;
            if (selected) selected.focus({ preventScroll: true });
            reposition();
        }

        function closeMenu(refocus) {
            if (!state.menuOpen) return;
            state.menuOpen = false;
            menu.classList.add('hidden');
            targetButton.setAttribute('aria-expanded', 'false');
            if (refocus) targetButton.focus({ preventScroll: true });
            reposition();
        }

        menu.addEventListener('keydown', (event) => {
            const items = Array.from(menu.querySelectorAll('[role="menuitemradio"]'));
            const index = items.indexOf(doc.activeElement);
            const move = (to) => { event.preventDefault(); items[(to + items.length) % items.length].focus({ preventScroll: true }); };
            if (event.key === 'ArrowDown') move(index + 1);
            else if (event.key === 'ArrowUp') move(index - 1);
            else if (event.key === 'Home') move(0);
            else if (event.key === 'End') move(items.length - 1);
            else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (items[index]) items[index].click(); }
            else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeMenu(true); }
        });

        // ---- reading the selection --------------------------------------------------------

        const paneVisible = (id) => { const pane = doc.getElementById(id); return Boolean(pane) && !pane.classList.contains('hidden'); };

        /** What the viewer on screen has selected now, or null. `explicit` is true for a request made with the shortcut. */
        function readSelection(explicit) {
            const entry = getEntry();
            let picked = null;
            try {
                if (entry && typeof entry.getAiSelection === 'function') picked = entry.getAiSelection(getContext(), { explicit });
                else if (paneVisible('fallback-viewer')) picked = Viewers.fallbackSelection(win);
            } catch (error) {
                console.warn('[UltimateViewer] Ask AI could not read the selection:', error);
                return null;
            }
            if (!picked || typeof picked.text !== 'string') return null;
            if (picked.text.length === 0 && picked.kind !== 'image') return null;
            return picked;
        }

        const signature = (picked) => picked.kind + '|' + JSON.stringify(picked.location) + '|' + picked.text.length + '|' + picked.text.slice(0, 40);

        function anchorRect(picked) {
            if (picked.anchorEl && picked.anchorEl.getBoundingClientRect) return picked.anchorEl.getBoundingClientRect();
            const selection = win.getSelection && win.getSelection();
            if (selection && selection.rangeCount > 0 && !selection.isCollapsed) {
                const rects = selection.getRangeAt(0).getClientRects();
                if (rects.length) return rects[rects.length - 1];
                return selection.getRangeAt(0).getBoundingClientRect();
            }
            const active = doc.activeElement;
            if (active && active !== doc.body && active.getBoundingClientRect) return active.getBoundingClientRect();
            return null;
        }

        // ---- showing and placing ----------------------------------------------------------

        function reposition() {
            frame = 0;
            if (rootEl.classList.contains('hidden')) return;
            const rect = state.anchorRect && state.current ? (anchorRect(state.current) || state.anchorRect) : state.anchorRect;
            state.anchorRect = rect;
            const vw = doc.documentElement.clientWidth || win.innerWidth;
            const vh = doc.documentElement.clientHeight || win.innerHeight;
            if (rect && (rect.bottom < 0 || rect.top > vh)) { rootEl.style.visibility = 'hidden'; return; }
            rootEl.style.visibility = 'visible';
            const width = rootEl.offsetWidth;
            const height = rootEl.offsetHeight;
            let top;
            let left;
            if (rect) {
                top = rect.bottom + GAP;
                if (top + height > vh - MARGIN) top = rect.top - height - GAP;
                left = rect.left;
            } else {
                top = MARGIN;
                left = MARGIN;
            }
            left = Math.max(MARGIN, Math.min(left, vw - width - MARGIN));
            top = Math.max(MARGIN, Math.min(top, vh - height - MARGIN));
            rootEl.style.left = Math.round(left) + 'px';
            rootEl.style.top = Math.round(top) + 'px';
        }

        const scheduleReposition = () => { if (!frame) frame = win.requestAnimationFrame(reposition); };

        function show(picked) {
            state.current = picked;
            state.anchorRect = anchorRect(picked);
            rootEl.classList.remove('hidden');
            paintTarget();
            paintLast();
            reposition();
        }

        function hide(refocus) {
            closeMenu(false);
            hideAsk();
            clearStatus();
            rootEl.classList.add('hidden');
            state.current = null;
            state.anchorRect = null;
            if (refocus && state.returnFocus && state.returnFocus.focus) state.returnFocus.focus({ preventScroll: true });
            state.returnFocus = null;
        }

        const focusInside = () => rootEl.contains(doc.activeElement) || Boolean(dialog);

        /** Looks at the selection and shows, moves or hides the bar. Skipped while the person is working in the bar. */
        function evaluate(explicit) {
            timer = 0;
            if (focusInside() && !explicit) return;
            if (!cfg.loaded || !cfg.enabled) { if (!rootEl.classList.contains('hidden')) hide(false); return; }
            const picked = readSelection(explicit);
            if (!picked) {
                state.dismissed = '';
                if (!rootEl.classList.contains('hidden') && !state.pending) hide(false);
                return;
            }
            if (!explicit && signature(picked) === state.dismissed) return;
            if (!state.current || signature(picked) !== signature(state.current)) clearStatus();
            show(picked);
            refreshTargets();
        }

        function schedule() {
            if (timer) win.clearTimeout(timer);
            timer = win.setTimeout(() => evaluate(false), SELECTION_DELAY_MS);
        }

        // ---- ask form ---------------------------------------------------------------------

        function showAsk() {
            state.askOpen = true;
            askForm.classList.remove('hidden');
            buttons.get('ask').setAttribute('aria-expanded', 'true');
            askInput.focus({ preventScroll: true });
            reposition();
        }

        function hideAsk() {
            state.askOpen = false;
            askForm.classList.add('hidden');
            askInput.value = '';
            const ask = buttons.get('ask');
            if (ask) ask.removeAttribute('aria-expanded');
        }

        askForm.addEventListener('submit', (event) => {
            event.preventDefault();
            const question = askInput.value.trim();
            if (!question) { setStatus(t('Type a question first.'), 'error'); askInput.focus({ preventScroll: true }); return; }
            send('ask', question);
        });
        askInput.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); hideAsk(); buttons.get('ask').focus({ preventScroll: true }); reposition(); }
        });

        // ---- status and notice ------------------------------------------------------------

        function setStatus(text, kind) {
            status.textContent = text;
            status.classList.remove('hidden', 'uv-ai-ok', 'uv-ai-error');
            if (kind) status.classList.add('uv-ai-' + kind);
            reposition();
        }

        function clearStatus() {
            status.textContent = '';
            status.classList.add('hidden');
        }

        function say(text) {
            notice.textContent = text;
            notice.classList.remove('hidden');
            win.clearTimeout(noticeTimer);
            noticeTimer = win.setTimeout(() => notice.classList.add('hidden'), NOTICE_MS);
        }

        function setBusy(on) {
            state.pending = on;
            rootEl.setAttribute('aria-busy', String(on));
            [...buttons.values(), targetButton, askSend].forEach((b) => { b.disabled = on; });
        }

        // ---- sending ----------------------------------------------------------------------

        function onAction(action) {
            if (state.pending) return;
            closeMenu(false);
            if (action === 'ask') { if (state.askOpen) { hideAsk(); reposition(); } else showAsk(); return; }
            hideAsk();
            send(action, null);
        }

        const translateLanguage = () => (win.UVI18n && win.UVI18n.pick(getContext().settings.language) === 'bn' ? 'Bengali' : 'English');

        function send(action, question) {
            const target = chosen();
            if (!target) { setStatus(t('No target is available.'), 'error'); return; }
            const fresh = focusInside() ? state.current : (readSelection(false) || state.current);
            if (!fresh) { say(t('Select some text first.')); return; }
            // A file that looks like it holds secrets: the first send for this file only shows a warning, the next one proceeds.
            if (isSensitive && isSensitive() && state.warnedFor !== getFileName()) {
                state.warnedFor = getFileName();
                setStatus(t('This file looks like it holds secrets. What you select will be sent to the AI target. Press the button again to send.'), 'error');
                return;
            }
            const context = Ai.buildContext(fresh, cfg.maxChars);
            const detail = action === 'ask' ? question : action === 'translate' ? translateLanguage() : null;
            const prompt = Ai.buildPrompt(context, Ai.taskFor(action, detail), cfg.relativePath || getFileName());
            const message = { type: 'askAi', action, targetId: target.id, context: { text: context.text, kind: context.kind, location: context.location } };
            if (context.originalChars !== undefined) message.context.originalChars = context.originalChars;
            if (detail) message.prompt = detail;
            if (cfg.confirm && !state.confirmed) {
                openPreview(target, prompt, () => { state.confirmed = true; transmit(message, action); });
                return;
            }
            transmit(message, action);
        }

        function transmit(message, action) {
            setBusy(true);
            cfg.lastAction = action;
            paintLast();
            setStatus(t('Sending...'));
            win.clearTimeout(pendingTimer);
            pendingTimer = win.setTimeout(() => { if (state.pending) { setBusy(false); setStatus(t('The extension did not answer. Try again.'), 'error'); } }, RESULT_TIMEOUT_MS);
            post(message);
        }

        // ---- preview dialog ---------------------------------------------------------------

        function openPreview(target, prompt, onSend) {
            const opener = doc.activeElement;
            const backdrop = make('div', 'uv-ai-backdrop');
            const box = make('div', 'uv-ai-dialog', { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'uv-ai-dialog-title', 'aria-describedby': 'uv-ai-dialog-note' });
            const title = make('h2', 'uv-ai-dialog-title', { id: 'uv-ai-dialog-title', text: t('Send to {target}?', { target: target.label }) });
            const note = make('p', 'uv-ai-dialog-note', { id: 'uv-ai-dialog-note', text: target.transport === 'clipboard' && target.id !== 'copy' ? t('This exact text will be copied to the clipboard. Nothing is sent over the network by FileGrix.') : t('This exact text will be handed to the target. FileGrix makes no network call; the target does the sending.') });
            const pre = make('pre', 'uv-ai-dialog-text', { tabindex: '0', 'aria-label': t('Text that will be sent') });
            pre.textContent = prompt;
            const actions = make('div', 'uv-ai-dialog-actions');
            const cancel = make('button', 'uv-ai-btn', { type: 'button', text: t('Cancel') });
            const confirm = make('button', 'uv-ai-btn uv-ai-primary', { type: 'button', text: t('Send') });
            actions.append(cancel, confirm);
            box.append(title, note, pre, actions);
            backdrop.appendChild(box);
            doc.body.appendChild(backdrop);
            dialog = backdrop;
            const close = (restore) => {
                backdrop.remove();
                dialog = null;
                if (restore && opener && opener.focus && doc.contains(opener)) opener.focus({ preventScroll: true });
            };
            cancel.addEventListener('click', () => close(true));
            confirm.addEventListener('click', () => { close(true); onSend(); });
            backdrop.addEventListener('mousedown', (event) => { if (event.target === backdrop) { event.preventDefault(); close(true); } });
            box.addEventListener('keydown', (event) => {
                if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); return; }
                if (event.key !== 'Tab') return;
                const focusable = [pre, cancel, confirm];
                const index = focusable.indexOf(doc.activeElement);
                const next = event.shiftKey ? (index <= 0 ? focusable.length - 1 : index - 1) : (index >= focusable.length - 1 ? 0 : index + 1);
                event.preventDefault();
                focusable[next].focus();
            });
            confirm.focus();
        }

        // ---- messages from the host -------------------------------------------------------

        function refreshTargets(force) {
            const now = Date.now();
            if (!force && now - cfg.fetchedAt < REFRESH_AFTER_MS) return;
            cfg.fetchedAt = now;
            post({ type: 'aiTargets' });
        }

        function onTargets(message) {
            cfg.loaded = true;
            cfg.enabled = message.enabled !== false;
            cfg.confirm = message.confirmBeforeSend !== false;
            cfg.maxChars = Ai.clampMaxChars(message.maxChars);
            cfg.targets = Array.isArray(message.targets) ? message.targets : [];
            cfg.defaultId = typeof message.defaultId === 'string' ? message.defaultId : 'copy';
            cfg.lastAction = typeof message.lastAction === 'string' && message.lastAction ? message.lastAction : cfg.lastAction;
            cfg.relativePath = typeof message.relativePath === 'string' ? message.relativePath : '';
            if (state.targetId && !available().some((x) => x.id === state.targetId)) state.targetId = null;
            if (!cfg.enabled) { hide(false); return; }
            paintTarget();
            paintLast();
        }

        function onResult(message) {
            win.clearTimeout(pendingTimer);
            setBusy(false);
            setStatus(String(message.message || ''), message.ok ? 'ok' : 'error');
            if (message.ok) { hideAsk(); }
            reposition();
        }

        function onOpenRequest() {
            if (!cfg.loaded) { refreshTargets(true); say(t('Ask AI is still loading. Try again in a moment.')); return; }
            if (!cfg.enabled) { say(t('Ask AI is turned off in the settings.')); return; }
            const picked = readSelection(true);
            if (!picked) { say(t('Select some text first, then run Ask AI About Selection.')); return; }
            state.returnFocus = doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null;
            state.dismissed = '';
            show(picked);
            refreshTargets(true);
            const last = buttons.get(cfg.lastAction) || buttons.get('explain');
            last.focus({ preventScroll: true });
        }

        function onMessage(event) {
            const message = event.data;
            if (!message || typeof message.type !== 'string') return;
            if (message.type === 'aiTargets') onTargets(message);
            else if (message.type === 'askAiResult') onResult(message);
            else if (message.type === 'askAiOpen') onOpenRequest();
        }

        // ---- keyboard inside the bar ------------------------------------------------------

        rootEl.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') return;
            if (event.target === askInput) return;
            if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
            const items = [...buttons.values(), targetButton].filter((b) => !b.disabled);
            const index = items.indexOf(doc.activeElement);
            if (index < 0) return;
            event.preventDefault();
            items[(index + (event.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length].focus({ preventScroll: true });
        });

        function onDocKeyDown(event) {
            if (event.key !== 'Escape' || dialog || rootEl.classList.contains('hidden')) return;
            // The menu and the question field close themselves first; a second Escape closes the bar.
            if ((state.menuOpen && menu.contains(doc.activeElement)) || (state.askOpen && doc.activeElement === askInput)) return;
            if (state.current) state.dismissed = signature(state.current);
            const wasInside = focusInside();
            hide(wasInside);
        }

        // ---- wiring -----------------------------------------------------------------------

        doc.addEventListener('selectionchange', schedule);
        doc.addEventListener('mouseup', schedule, true);
        doc.addEventListener('keyup', (event) => { if (event.key !== 'Escape') schedule(); }, true);
        doc.addEventListener('keydown', onDocKeyDown, true);
        doc.addEventListener('scroll', scheduleReposition, true);
        win.addEventListener('resize', scheduleReposition);
        win.addEventListener('message', onMessage);
        paintTarget();
        paintLast();
        refreshTargets(true);

        return {
            /** Shows the bar for the current selection, as the keyboard command does. */
            open: onOpenRequest,
            hide: () => hide(false),
            isVisible: () => !rootEl.classList.contains('hidden'),
            element: rootEl,
            destroy() {
                win.clearTimeout(timer);
                win.clearTimeout(pendingTimer);
                win.clearTimeout(noticeTimer);
                doc.removeEventListener('selectionchange', schedule);
                doc.removeEventListener('mouseup', schedule, true);
                doc.removeEventListener('scroll', scheduleReposition, true);
                doc.removeEventListener('keydown', onDocKeyDown, true);
                win.removeEventListener('resize', scheduleReposition);
                win.removeEventListener('message', onMessage);
                rootEl.remove();
                notice.remove();
                if (dialog) dialog.remove();
            },
        };
    }

    root.UVAiToolbar = { create, ACTIONS };
})(typeof self !== 'undefined' ? self : this);
