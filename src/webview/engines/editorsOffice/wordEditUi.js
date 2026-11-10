/* Word-family text editor panel: one row per block (type, text, move, delete, insert), Undo, Redo, Reset, and Save as a
 * new .docx after a confirmation. Needs UVWordEditCore, UVDocxWriteCore and UVOfficeShell. Opt-in through allowEditing.
 * Loaded as a classic script (window.UVWordEditUi). */
(function (root, factory) {
    root.UVWordEditUi = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const KINDS = [['para', 'Paragraph'], ['h1', 'Heading 1'], ['h2', 'Heading 2'], ['h3', 'Heading 3'], ['h4', 'Heading 4'], ['list', 'Bullet item'], ['ordered', 'Numbered item']];
    const UNDO_LIMIT = 50;

    /** Opens the editor over the viewer. `load()` returns a promise of the starting blocks. Returns a handle with close(). */
    function open(ctx, win, load) {
        const Core = win.UVWordEditCore;
        const Writer = win.UVDocxWriteCore;
        const t = (key, vars) => ctx.t(key, vars);
        const { fileData } = ctx;
        const ext = fileData.originalExt;
        const shell = win.UVOfficeShell.create(ctx, win, { title: t('Edit text as a new Word document'), label: t('Word text editor') });
        win.document.getElementById('app-container').append(shell.root);
        shell.note.textContent = t('Edits are saved as a new .docx. The original file is not changed. Only text is edited, not layout.');
        let original = [];
        let blocks = [];
        let past = [];
        let future = [];
        let busy = false;
        const refs = [];

        const undo = shell.button(t('Undo'), () => step(past, future));
        const redo = shell.button(t('Redo'), () => step(future, past));
        const reset = shell.button(t('Reset'), () => { commit(Core.clone(original)); shell.say(t('Back to the original text.')); });
        shell.button(t('Add paragraph at end'), () => change(blocks.length ? Core.insertAfter(blocks, blocks.length - 1) : [{ type: 'para', text: '' }], blocks.length));
        const save = shell.button(t('Save as new .docx'), () => void saveCopy(), true);

        function sync() {
            undo.disabled = past.length === 0;
            redo.disabled = future.length === 0;
            reset.disabled = JSON.stringify(blocks) === JSON.stringify(original);
        }

        function commit(next) {
            past.push(Core.clone(blocks));
            if (past.length > UNDO_LIMIT) past.shift();
            future = [];
            blocks = next;
            render();
        }

        function step(from, to) {
            if (from.length === 0) return;
            to.push(Core.clone(blocks));
            blocks = from.pop();
            render();
        }

        /** Applies a structural change and puts the focus on row `focusRow`. */
        function change(next, focusRow) {
            commit(next);
            const target = refs[Math.min(focusRow, refs.length - 1)];
            if (target) target.focus();
        }

        function iconButton(label, handler, disabled) {
            const button = win.document.createElement('button');
            button.type = 'button';
            button.className = 'tb-btn';
            button.textContent = label;
            button.disabled = disabled === true;
            button.addEventListener('click', handler);
            return button;
        }

        function rowShell(index, label) {
            const row = win.document.createElement('li');
            row.className = 'office-edit-row';
            row.setAttribute('aria-label', t('Block {n} of {total}', { n: index + 1, total: blocks.length }));
            const tools = win.document.createElement('div');
            tools.className = 'office-edit-row-tools';
            tools.append(
                iconButton(t('Up'), () => change(Core.move(blocks, index, -1), index - 1), index === 0),
                iconButton(t('Down'), () => change(Core.move(blocks, index, 1), index + 1), index === blocks.length - 1),
                iconButton(t('Insert below'), () => change(Core.insertAfter(blocks, index), index + 1)),
                iconButton(t('Delete'), () => change(Core.remove(blocks, index), index)),
            );
            tools.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-label', [t('Move block {n} up', { n: index + 1 }), t('Move block {n} down', { n: index + 1 }), t('Insert a paragraph below block {n}', { n: index + 1 }), t('Delete block {n}', { n: index + 1 })][i]));
            row.append(label, tools);
            return row;
        }

        function textRow(block, index) {
            const select = win.document.createElement('select');
            select.className = 'office-edit-kind';
            select.setAttribute('aria-label', t('Type of block {n}', { n: index + 1 }));
            KINDS.forEach(([value, name]) => {
                const option = win.document.createElement('option');
                option.value = value;
                option.textContent = t(name);
                select.append(option);
            });
            select.value = Core.kindOf(block);
            select.addEventListener('change', () => change(blocks.map((b, i) => (i === index ? Object.assign(Core.setKind(b, select.value), { bold: b.bold, italic: b.italic }) : b)), index));
            const area = win.document.createElement('textarea');
            area.className = 'office-edit-text';
            area.value = block.text;
            area.rows = Math.min(8, Math.max(1, Math.ceil(block.text.length / 70)));
            area.setAttribute('aria-label', t('Text of block {n}', { n: index + 1 }));
            area.addEventListener('change', () => commit(blocks.map((b, i) => (i === index ? Object.assign({}, b, { text: area.value }) : b))));
            refs.push(area);
            const style = win.document.createElement('span');
            style.className = 'office-edit-style';
            if (block.type === 'para') {
                ['bold', 'italic'].forEach((flag) => {
                    const label = win.document.createElement('label');
                    const box = win.document.createElement('input');
                    box.type = 'checkbox';
                    box.checked = block[flag] === true;
                    box.addEventListener('change', () => commit(blocks.map((b, i) => (i === index ? Object.assign({}, b, { [flag]: box.checked }) : b))));
                    label.append(box, win.document.createTextNode(' ' + t(flag === 'bold' ? 'Bold' : 'Italic')));
                    style.append(label);
                });
            }
            const wrap = win.document.createElement('div');
            wrap.className = 'office-edit-main';
            wrap.append(select, style, area);
            return rowShell(index, wrap);
        }

        function tableRow(block, index) {
            const grid = win.document.createElement('div');
            grid.className = 'office-edit-table';
            grid.setAttribute('role', 'group');
            grid.setAttribute('aria-label', t('Table in block {n}', { n: index + 1 }));
            block.rows.forEach((cells, r) => {
                const line = win.document.createElement('div');
                line.className = 'office-edit-table-row';
                cells.forEach((value, c) => {
                    const input = win.document.createElement('input');
                    input.type = 'text';
                    input.value = value;
                    input.setAttribute('aria-label', t('Table cell row {r} column {c}', { r: r + 1, c: c + 1 }));
                    input.addEventListener('change', () => commit(blocks.map((b, i) => (i === index ? Object.assign({}, b, { rows: b.rows.map((row, ri) => (ri === r ? row.map((cell, ci) => (ci === c ? input.value : cell)) : row)) }) : b))));
                    line.append(input);
                });
                grid.append(line);
            });
            refs.push(grid);
            grid.tabIndex = -1;
            return rowShell(index, grid);
        }

        function render() {
            refs.length = 0;
            shell.body.textContent = '';
            const list = win.document.createElement('ol');
            list.className = 'office-edit-list';
            if (blocks.length === 0) {
                const empty = win.document.createElement('p');
                empty.textContent = t('This document has no text. Use Add paragraph at end to start one.');
                shell.body.append(empty);
            }
            blocks.forEach((block, index) => list.append(block.type === 'table' ? tableRow(block, index) : textRow(block, index)));
            shell.body.append(list);
            sync();
        }

        async function saveCopy() {
            if (busy) return;
            busy = true;
            save.disabled = true;
            try {
                const bytes = await Writer.buildDocx(win.JSZip, blocks, { title: fileData.name.replace(/\.[^.]*$/, '') });
                const changes = Core.describeChanges(original, blocks).map((line) => t(line));
                const accepted = await shell.confirm(t('Save these changes as a new Word document?'), changes, Core.lossNotes(ext).map((line) => t(line)), t('Choose where to save'));
                if (accepted) shell.exportCopy(Core.copyName(fileData.name), 'docx', bytes);
            } catch (error) {
                shell.say(t('The copy could not be written: {reason}', { reason: error && error.message ? error.message : String(error) }));
            } finally {
                busy = false;
                save.disabled = false;
            }
        }

        const handle = {
            close() { shell.destroy(); },
            blocks: () => blocks.slice(),
        };
        shell.onClose(() => {
            if (JSON.stringify(blocks) !== JSON.stringify(original)) {
                void shell.confirm(t('Close without saving?'), [t('Your edits have not been saved.')], [], t('Close and discard')).then((ok) => { if (ok) handle.close(); });
            } else handle.close();
        });
        shell.show();
        shell.say(t('Reading the document...'));
        load().then((start) => {
            original = Core.clone(start);
            blocks = Core.clone(start);
            shell.say(t('{n} blocks. Edit the text, then Save as new .docx.', { n: blocks.length }));
            render();
        }).catch((error) => {
            shell.say(t('This document could not be opened for editing: {reason}', { reason: error && error.message ? error.message : String(error) }));
        });
        return handle;
    }

    return { open };
});
