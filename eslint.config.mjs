import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**', 'src/webview/libs/**', '*.vsix'] },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/webview/**/*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: {
        window: 'readonly', document: 'readonly', self: 'readonly', console: 'readonly',
        module: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly', atob: 'readonly', btoa: 'readonly',
        TextEncoder: 'readonly', TextDecoder: 'readonly', Blob: 'readonly', URL: 'readonly',
        DOMParser: 'readonly', XMLSerializer: 'readonly', FileReader: 'readonly', Image: 'readonly',
        requestAnimationFrame: 'readonly', getComputedStyle: 'readonly', navigator: 'readonly',
        acquireVsCodeApi: 'readonly', marked: 'readonly', DOMPurify: 'readonly', UVMarkdown: 'readonly',
        fetch: 'readonly', IntersectionObserver: 'readonly', MutationObserver: 'readonly', Option: 'readonly', UVI18n: "readonly", UVTheme: "readonly", UVImage: "readonly", UVFormats: "readonly", UVProtection: "readonly", UVMarkdownToc: "readonly", hljs: "readonly", katex: "readonly", mermaid: "readonly", UVDocs: "readonly", UVFallback: "readonly", UVPptx: "readonly", UVA11y: "readonly", UVPdf: "readonly", UVRegistry: "readonly", UVSession: "readonly", UVPrintUi: "readonly", UVSkew: "readonly", UVContentFont: "readonly", UVEditorName: "readonly", UVPrintProviders: "readonly", UVPasswordFlow: "readonly", UVAiContext: "readonly", UVAiViewers: "readonly", UVAiToolbar: "readonly", UVLocation: "readonly", UVNavigation: "readonly", UVMdLocate: "readonly", UVDiagramFile: "readonly", UVHidden: "readonly", UVHiddenCore: "readonly", UVHiddenModel: "readonly", UVHiddenReport: "readonly", UVHiddenUi: "readonly", UVReviewCore: "readonly", UVReviewView: "readonly", UVConvert: "readonly", UVConvertUi: "readonly", UVConvertMedia: "readonly",
        fetch: 'readonly', IntersectionObserver: 'readonly', MutationObserver: 'readonly', Option: 'readonly', UVI18n: "readonly", UVTheme: "readonly", UVImage: "readonly", UVFormats: "readonly", UVProtection: "readonly", UVMarkdownToc: "readonly", hljs: "readonly", katex: "readonly", mermaid: "readonly", UVDocs: "readonly", UVFallback: "readonly", UVPptx: "readonly", UVA11y: "readonly", UVPdf: "readonly", UVRegistry: "readonly", UVSession: "readonly", UVPrintUi: "readonly", UVSkew: "readonly", UVContentFont: "readonly", UVEditorName: "readonly", UVPrintProviders: "readonly", UVPasswordFlow: "readonly", UVAiContext: "readonly", UVAiViewers: "readonly", UVAiToolbar: "readonly", UVLocation: "readonly", UVNavigation: "readonly", UVMdLocate: "readonly", UVDiagramFile: "readonly", UVHidden: "readonly", UVHiddenCore: "readonly", UVHiddenModel: "readonly", UVHiddenReport: "readonly", UVHiddenUi: "readonly", UVReviewCore: "readonly", UVReviewView: "readonly", UVConvert: "readonly", UVConvertUi: "readonly", UVConvertExtras: "readonly",
        pdfjsLib: 'readonly', ExcelJS: 'readonly', XLSX: 'readonly', docx: 'readonly', JSZip: 'readonly',
        html2pdf: 'readonly', require: 'readonly', UVMarkdownRich: 'readonly', UVMdExportUi: 'readonly', UVMarkdownToc: 'readonly', katex: 'readonly', hljs: 'readonly', mermaid: 'readonly', Node: 'readonly', Event: 'readonly',
        MouseEvent: 'readonly', alert: 'readonly', confirm: 'readonly', prompt: 'readonly',
        requestIdleCallback: 'readonly', Uint8Array: 'readonly', DecompressionStream: 'readonly', UVFormats: 'readonly', HTMLElement: 'readonly',
      },
    },
    rules: { 'no-unused-vars': 'warn', 'no-empty': 'warn', 'no-prototype-builtins': 'warn' },
  },
  { files: ['scripts/**', 'esbuild.js', 'test/**'], languageOptions: { globals: { setImmediate: 'readonly', clearImmediate: 'readonly', atob: 'readonly', performance: 'readonly', window: 'readonly', UVTheme: 'readonly', URL: 'readonly', URLSearchParams: 'readonly', document: 'readonly', getComputedStyle: 'readonly', Buffer: 'readonly', TextEncoder: 'readonly', TextDecoder: 'readonly', setTimeout: 'readonly', process: 'readonly', console: 'readonly', require: 'readonly', module: 'readonly', __dirname: 'readonly' } } },
  {
    files: ['src/webview/sqlite*.js'],
    languageOptions: { globals: { Worker: 'readonly', setInterval: 'readonly', clearInterval: 'readonly', clearTimeout: 'readonly', UVSqliteCore: 'readonly', UVSqliteGrid: 'readonly', BigInt: 'readonly', Promise: 'readonly' } },
  },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-require-imports': 'off',
    },
  }
);
