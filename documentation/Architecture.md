# Architecture

The Ultimate Document Viewer uses the VS Code Custom Editor API to provide a seamless viewing experience.

## Components

1. **Extension Host (\`src/extension.ts\`)**: Activates the extension and registers \`UltimateViewerProvider\`.
2. **Custom Editor Provider (\`src/viewerProvider.ts\`)**: Handles file resolution, reading, saving, and generating the HTML webview container. It loads libraries dynamically based on the file extension.
3. **Webview UI (\`src/webview/viewer.js\` & \`viewer.css\`)**: The frontend logic that renders the files using specific third-party libraries (PDF.js, ExcelJS, etc.). It communicates with the extension host to request saves or initialization.

## Security
A strict Content Security Policy (CSP) is implemented in the Webview HTML. Scripts and styles can only be loaded from the extension's local directory, preventing cross-site scripting (XSS) from malicious files.
