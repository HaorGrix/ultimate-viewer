/* Slide text editor panel: slides in order with the text of each shape, move up and down, delete, Undo, Redo, Reset and
 * Save as a new .pptx after a confirmation. Needs UVPptxEditCore and UVOfficeShell. Opt-in through allowEditing.
 * Loaded as a classic script (window.UVPptxEditUi). */
(function (root, factory) {
    root.UVPptxEditUi = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const UNDO_LIMIT = 50;

    /**
     * Opens the editor over the viewer. State is { order: slide paths kept, texts: { path: { shapeIndex: string[] } } }.
     * Returns a handle with close().
     */
    function open(ctx, win, load) {
        const Core = win.UVPptxEditCore;
        const t = (key, vars) => ctx.t(key, vars);
        const { fileData } = ctx;
        const shell = win.UVOfficeShell.create(ctx, win, { title: t('Edit slide text as a new presentation'), label: t('Slide text editor') });
        win.document.getElementById('app-container').append(shell.root);
        shell.note.textContent = t('Edits are saved as a new .pptx. The original file is not changed. Pictures, layouts and themes are kept as they are.');
        let deck = null;
        let initial = null;
        let state = null;
        let past = [];
        let future = [];
        let busy = false;

        const copy = (value) => JSON.parse(JSON.stringify(value));
        const undo = shell.button(t('Undo'), () => step(past, future));
        const redo = shell.button(t('Redo'), () => step(future, past));
        const reset = shell.button(t('Reset'), () => { commit(copy(initial)); shell.say(t('Back to the original slides.')); });
        const save = shell.button(t('Save as new .pptx'), () => void saveCopy(), true);

        const slideOf = (path) => deck.slides.find((s) => s.path === path);
        const textOf = (path, shape) => {
            const edited = state.texts[path] && state.texts[path][shape.index];
            return edited || shape.paragraphs;
        };

        function sync() {
            undo.disabled = past.length === 0;
            redo.disabled = future.length === 0;
            reset.disabled = JSON.stringify(state) === JSON.stringify(initial);
        }

        function commit(next) {
            past.push(copy(state));
            if (past.length > UNDO_LIMIT) past.shift();
            future = [];
            state = next;
            render();
        }

        function step(from, to) {
            if (from.length === 0) return;
            to.push(copy(state));
            state = from.pop();
            render();
        }

        function button(label, name, handler, disabled) {
            const node = win.document.createElement('button');
            node.type = 'button';
            node.className = 'tb-btn';
            node.textContent = label;
            node.setAttribute('aria-label', name);
            node.disabled = disabled === true;
            node.addEventListener('click', handler);
            return node;
        }

        function moveSlide(position, delta) {
            const order = state.order.slice();
            const [item] = order.splice(position, 1);
            order.splice(position + delta, 0, item);
            commit(Object.assign(copy(state), { order }));
        }

        function removeSlide(position) {
            if (state.order.length <= 1) { shell.say(t('A presentation needs at least one slide.')); return; }
            commit(Object.assign(copy(state), { order: state.order.filter((_, i) => i !== position) }));
        }

        function setParagraph(path, shape, paragraph, value) {
            const next = copy(state);
            next.texts[path] = next.texts[path] || {};
            next.texts[path][shape.index] = (next.texts[path][shape.index] || shape.paragraphs.slice()).map((p, i) => (i === paragraph ? value : p));
            commit(next);
        }

        function slideCard(path, position) {
            const slide = slideOf(path);
            const card = win.document.createElement('li');
            card.className = 'office-edit-slide';
            card.setAttribute('role', 'group');
            card.setAttribute('aria-label', t('Slide {n} of {total}', { n: position + 1, total: state.order.length }));
            const heading = win.document.createElement('h3');
            heading.textContent = t('Slide {n}', { n: position + 1 }) + (position + 1 === slide.number ? '' : ' ' + t('(was slide {old})', { old: slide.number }));
            const tools = win.document.createElement('div');
            tools.className = 'office-edit-row-tools';
            tools.append(
                button(t('Up'), t('Move slide {n} up', { n: position + 1 }), () => moveSlide(position, -1), position === 0),
                button(t('Down'), t('Move slide {n} down', { n: position + 1 }), () => moveSlide(position, 1), position === state.order.length - 1),
                button(t('Delete'), t('Delete slide {n}', { n: position + 1 }), () => removeSlide(position)),
            );
            card.append(heading, tools);
            const shapes = slide.shapes.filter((s) => s.paragraphs.length > 0);
            if (shapes.length === 0) {
                const none = win.document.createElement('p');
                none.className = 'office-edit-note';
                none.textContent = t('This slide has no text shapes.');
                card.append(none);
            }
            shapes.forEach((shape) => {
                const group = win.document.createElement('div');
                group.className = 'office-edit-shape';
                const label = win.document.createElement('p');
                label.className = 'office-edit-shape-name';
                label.textContent = shape.name || t('Shape {n}', { n: shape.index + 1 });
                group.append(label);
                textOf(path, shape).forEach((value, p) => {
                    const area = win.document.createElement('textarea');
                    area.className = 'office-edit-text';
                    area.value = value;
                    area.rows = Math.min(6, Math.max(1, Math.ceil(value.length / 70)));
                    area.setAttribute('aria-label', t('Slide {n}, {shape}, paragraph {p}', { n: position + 1, shape: label.textContent, p: p + 1 }));
                    area.addEventListener('change', () => setParagraph(path, shape, p, Core.cleanText(area.value)));
                    group.append(area);
                });
                card.append(group);
            });
            return card;
        }

        function render() {
            shell.body.textContent = '';
            const list = win.document.createElement('ol');
            list.className = 'office-edit-list';
            state.order.forEach((path, position) => list.append(slideCard(path, position)));
            shell.body.append(list);
            sync();
        }

        async function saveCopy() {
            if (busy) return;
            busy = true;
            save.disabled = true;
            try {
                const plan = { order: state.order, texts: state.texts };
                const result = await Core.buildDeck(win.JSZip, deck, plan);
                const accepted = await shell.confirm(t('Save these changes as a new presentation?'), result.changes.map((line) => t(line)), result.notes.map((line) => t(line)), t('Choose where to save'));
                if (accepted) shell.exportCopy(Core.copyName(fileData.name), 'pptx', result.bytes);
            } catch (error) {
                shell.say(t('The copy could not be written: {reason}', { reason: error && error.message ? error.message : String(error) }));
            } finally {
                busy = false;
                save.disabled = false;
            }
        }

        const handle = { close() { shell.destroy(); }, state: () => copy(state) };
        shell.onClose(() => {
            if (state && JSON.stringify(state) !== JSON.stringify(initial)) {
                void shell.confirm(t('Close without saving?'), [t('Your edits have not been saved.')], [], t('Close and discard')).then((ok) => { if (ok) handle.close(); });
            } else handle.close();
        });
        shell.show();
        shell.say(t('Reading the presentation...'));
        load().then((loaded) => {
            deck = loaded;
            initial = { order: deck.slides.map((s) => s.path), texts: {} };
            state = copy(initial);
            shell.say(t('{n} slides. Edit the text, reorder or delete slides, then Save as new .pptx.', { n: deck.slides.length }));
            render();
        }).catch((error) => {
            shell.say(t('This presentation could not be opened for editing: {reason}', { reason: error && error.message ? error.message : String(error) }));
        });
        return handle;
    }

    return { open };
});
