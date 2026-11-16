// A stand-in for AI agent extensions, used only by the real-editor tests of Ask AI. It registers commands named like
// the ones the shipped registry targets and records exactly what each receives: the arguments, and for the commands
// that read the active text editor, the scheme of that document, its selected text and whether everything is selected.
const vscode = require('vscode');

const calls = [];

function editorState() {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return { editor: false };
  const document = editor.document;
  const selected = document.getText(editor.selection);
  return {
    editor: true,
    scheme: document.uri.scheme,
    selected,
    allSelected: selected === document.getText(),
    readOnly: document.uri.scheme !== 'file',
  };
}

function activate(context) {
  const record = (command, withEditor) => vscode.commands.registerCommand(command, (...args) => {
    calls.push({ command, args, ...(withEditor ? editorState() : {}) });
  });
  context.subscriptions.push(
    record('claude-vscode.focus', false),
    record('claude-vscode.primaryEditor.open', false),
    record('claude-vscode.insertAtMention', true),
    record('kilo-code.new.addToContext', true),
    record('kilo-code.new.explainCode', true),
    record('kilo-code.new.improveCode', true),
    record('uvtest.chat.open', false),
    record('uvtest.custom', false),
    vscode.commands.registerCommand('uvtest.throws', () => { throw new Error('boom'); })
  );
  return { calls, reset: () => { calls.length = 0; } };
}

module.exports = { activate };
