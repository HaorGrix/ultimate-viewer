// Colour palettes of well known editor themes, expressed as the --vscode-* variables an editor injects.
// Values come from the published themes; "Pathological" is a deliberately unreadable theme to prove the guard.
const common = (o) => o;

export const THEMES = {
  'Dark+': { cls: 'vscode-dark', vars: common({
    'editor-background': '#1e1e1e', 'editor-foreground': '#d4d4d4', 'descriptionForeground': 'rgba(204,204,204,0.7)',
    'editorWidget-background': '#252526', 'editorGroupHeader-tabsBackground': '#252526', 'tab-activeForeground': '#ffffff',
    'statusBar-background': '#007acc', 'statusBar-foreground': '#ffffff', 'panel-border': 'rgba(128,128,128,0.35)',
    'button-background': '#0e639c', 'button-foreground': '#ffffff', 'textLink-foreground': '#3794ff', 'focusBorder': '#007fd4',
    'list-hoverBackground': '#2a2d2e', 'list-activeSelectionBackground': '#04395e', 'list-activeSelectionForeground': '#ffffff',
    'input-background': '#3c3c3c', 'input-foreground': '#cccccc', 'errorForeground': '#f48771',
    'editor-selectionBackground': '#264f78', 'textCodeBlock-background': 'rgba(10,10,10,0.4)' }) },
  'Light+': { cls: 'vscode-light', vars: {
    'editor-background': '#ffffff', 'editor-foreground': '#000000', 'descriptionForeground': '#717171',
    'editorWidget-background': '#f3f3f3', 'editorGroupHeader-tabsBackground': '#f3f3f3', 'tab-activeForeground': '#333333',
    'statusBar-background': '#007acc', 'statusBar-foreground': '#ffffff', 'panel-border': 'rgba(128,128,128,0.35)',
    'button-background': '#007acc', 'button-foreground': '#ffffff', 'textLink-foreground': '#006ab1', 'focusBorder': '#0090f1',
    'list-hoverBackground': '#e8e8e8', 'list-activeSelectionBackground': '#0060c0', 'list-activeSelectionForeground': '#ffffff',
    'input-background': '#ffffff', 'input-foreground': '#616161', 'errorForeground': '#a1260d',
    'editor-selectionBackground': '#add6ff', 'textCodeBlock-background': 'rgba(220,220,220,0.4)' } },
  'Monokai': { cls: 'vscode-dark', vars: {
    'editor-background': '#272822', 'editor-foreground': '#f8f8f2', 'descriptionForeground': '#a6a68a',
    'editorWidget-background': '#1e1f1c', 'editorGroupHeader-tabsBackground': '#1e1f1c', 'tab-activeForeground': '#ffffff',
    'statusBar-background': '#414339', 'statusBar-foreground': '#ffffff', 'panel-border': '#414339',
    'button-background': '#75715e', 'button-foreground': '#ffffff', 'textLink-foreground': '#f92672', 'focusBorder': '#99947c',
    'list-hoverBackground': '#3e3d32', 'list-activeSelectionBackground': '#75715e', 'list-activeSelectionForeground': '#ffffff',
    'input-background': '#414339', 'input-foreground': '#cfcfc2', 'errorForeground': '#f92672' } },
  'Solarized Light': { cls: 'vscode-light', vars: {
    'editor-background': '#fdf6e3', 'editor-foreground': '#657b83', 'descriptionForeground': '#93a1a1',
    'editorWidget-background': '#eee8d5', 'editorGroupHeader-tabsBackground': '#d3cbb7', 'tab-activeForeground': '#586e75',
    'statusBar-background': '#eee8d5', 'statusBar-foreground': '#586e75', 'panel-border': '#ddd6c1',
    'button-background': '#ac9d57', 'button-foreground': '#ffffff', 'textLink-foreground': '#268bd2', 'focusBorder': '#d3af86',
    'list-hoverBackground': '#dfd9c8', 'list-activeSelectionBackground': '#ac9d57', 'list-activeSelectionForeground': '#ffffff',
    'input-background': '#ddd6c1', 'input-foreground': '#586e75', 'errorForeground': '#dc322f' } },
  'Solarized Dark': { cls: 'vscode-dark', vars: {
    'editor-background': '#002b36', 'editor-foreground': '#839496', 'descriptionForeground': '#586e75',
    'editorWidget-background': '#00212b', 'editorGroupHeader-tabsBackground': '#003847', 'tab-activeForeground': '#d6dbdb',
    'statusBar-background': '#00212b', 'statusBar-foreground': '#93a1a1', 'panel-border': '#2b2b4a',
    'button-background': '#2aa19899', 'button-foreground': '#ffffff', 'textLink-foreground': '#268bd2', 'focusBorder': '#2aa19899',
    'list-hoverBackground': '#004052', 'list-activeSelectionBackground': '#005a6f', 'list-activeSelectionForeground': '#ffffff',
    'input-background': '#003847', 'input-foreground': '#93a1a1', 'errorForeground': '#dc322f' } },
  'Dracula': { cls: 'vscode-dark', vars: {
    'editor-background': '#282a36', 'editor-foreground': '#f8f8f2', 'descriptionForeground': '#a4a8c0',
    'editorWidget-background': '#21222c', 'editorGroupHeader-tabsBackground': '#191a21', 'tab-activeForeground': '#f8f8f2',
    'statusBar-background': '#191a21', 'statusBar-foreground': '#f8f8f2', 'panel-border': '#bd93f9',
    'button-background': '#44475a', 'button-foreground': '#f8f8f2', 'textLink-foreground': '#8be9fd', 'focusBorder': '#6272a4',
    'list-hoverBackground': '#44475a75', 'list-activeSelectionBackground': '#44475a', 'list-activeSelectionForeground': '#f8f8f2',
    'input-background': '#282a36', 'input-foreground': '#f8f8f2', 'errorForeground': '#ff5555' } },
  'Nord': { cls: 'vscode-dark', vars: {
    'editor-background': '#2e3440', 'editor-foreground': '#d8dee9', 'descriptionForeground': '#d8dee9e6',
    'editorWidget-background': '#2e3440', 'editorGroupHeader-tabsBackground': '#3b4252', 'tab-activeForeground': '#d8dee9',
    'statusBar-background': '#3b4252', 'statusBar-foreground': '#d8dee9', 'panel-border': '#3b4252',
    'button-background': '#5e81ac', 'button-foreground': '#eceff4', 'textLink-foreground': '#88c0d0', 'focusBorder': '#88c0d0',
    'list-hoverBackground': '#3b4252', 'list-activeSelectionBackground': '#88c0d0', 'list-activeSelectionForeground': '#2e3440',
    'input-background': '#3b4252', 'input-foreground': '#d8dee9', 'errorForeground': '#bf616a' } },
  'GitHub Light': { cls: 'vscode-light', vars: {
    'editor-background': '#ffffff', 'editor-foreground': '#1f2328', 'descriptionForeground': '#59636e',
    'editorWidget-background': '#f6f8fa', 'editorGroupHeader-tabsBackground': '#f6f8fa', 'tab-activeForeground': '#1f2328',
    'statusBar-background': '#ffffff', 'statusBar-foreground': '#59636e', 'panel-border': '#d1d9e0',
    'button-background': '#1f883d', 'button-foreground': '#ffffff', 'textLink-foreground': '#0969da', 'focusBorder': '#0969da',
    'list-hoverBackground': '#818b981a', 'list-activeSelectionBackground': '#818b9833', 'list-activeSelectionForeground': '#1f2328',
    'input-background': '#ffffff', 'input-foreground': '#1f2328', 'errorForeground': '#d1242f' } },
  'Tokyo Night': { cls: 'vscode-dark', vars: {
    'editor-background': '#1a1b26', 'editor-foreground': '#a9b1d6', 'descriptionForeground': '#787c99',
    'editorWidget-background': '#16161e', 'editorGroupHeader-tabsBackground': '#16161e', 'tab-activeForeground': '#a9b1d6',
    'statusBar-background': '#16161e', 'statusBar-foreground': '#787c99', 'panel-border': '#101014',
    'button-background': '#3d59a1', 'button-foreground': '#ffffff', 'textLink-foreground': '#7aa2f7', 'focusBorder': '#545c7e33',
    'list-hoverBackground': '#101014', 'list-activeSelectionBackground': '#202330', 'list-activeSelectionForeground': '#a9b1d6',
    'input-background': '#14141b', 'input-foreground': '#a9b1d6', 'errorForeground': '#db4b4b' } },
  'High Contrast': { cls: 'vscode-high-contrast', vars: {
    'editor-background': '#000000', 'editor-foreground': '#ffffff', 'descriptionForeground': '#ffffff',
    'editorWidget-background': '#0c141f', 'editorGroupHeader-tabsBackground': '#000000', 'tab-activeForeground': '#ffffff',
    'statusBar-background': '#000000', 'statusBar-foreground': '#ffffff', 'panel-border': '#6fc3df', 'contrastBorder': '#6fc3df',
    'contrastActiveBorder': '#f38518', 'button-background': '#0e639c', 'button-foreground': '#ffffff', 'textLink-foreground': '#21a6ff',
    'focusBorder': '#f38518', 'list-hoverBackground': '#000000', 'list-activeSelectionBackground': '#000000',
    'list-activeSelectionForeground': '#ffffff', 'input-background': '#000000', 'input-foreground': '#ffffff', 'errorForeground': '#f48771' } },
  'High Contrast Light': { cls: 'vscode-high-contrast-light', vars: {
    'editor-background': '#ffffff', 'editor-foreground': '#292929', 'descriptionForeground': '#292929',
    'editorWidget-background': '#ffffff', 'editorGroupHeader-tabsBackground': '#ffffff', 'tab-activeForeground': '#292929',
    'statusBar-background': '#ffffff', 'statusBar-foreground': '#292929', 'panel-border': '#0f4a85', 'contrastBorder': '#0f4a85',
    'contrastActiveBorder': '#0f4a85', 'button-background': '#0f4a85', 'button-foreground': '#ffffff', 'textLink-foreground': '#0f4a85',
    'focusBorder': '#006bb3', 'list-hoverBackground': '#ffffff', 'list-activeSelectionBackground': '#ffffff',
    'list-activeSelectionForeground': '#292929', 'input-background': '#ffffff', 'input-foreground': '#292929', 'errorForeground': '#b5200d' } },
  'Pathological (unreadable)': { cls: 'vscode-dark', vars: {
    'editor-background': '#777777', 'editor-foreground': '#808080', 'descriptionForeground': '#7a7a7a',
    'editorWidget-background': '#7c7c7c', 'editorGroupHeader-tabsBackground': '#767676', 'tab-activeForeground': '#848484',
    'statusBar-background': '#787878', 'statusBar-foreground': '#7d7d7d', 'panel-border': '#787878',
    'button-background': '#7b7b7b', 'button-foreground': '#7e7e7e', 'textLink-foreground': '#818181', 'focusBorder': '#797979',
    'list-hoverBackground': '#7a7a7a', 'list-activeSelectionBackground': '#7c7c7c', 'list-activeSelectionForeground': '#7f7f7f',
    'input-background': '#787878', 'input-foreground': '#7c7c7c', 'errorForeground': '#7b7b7b' } },
  'No theme (defaults)': { cls: '', vars: {} },
};
