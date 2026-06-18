# Setup & Development Guide

## Prerequisites
- Node.js 18.x or higher
- VS Code 1.75.0 or higher

## Installation
1. Clone the repository.
2. Run \`npm install\` to install dependencies.
3. Open the folder in VS Code.

## Running Locally
1. Press \`F5\` to launch a new Extension Development Host instance of VS Code.
2. In the new window, open any supported file (e.g., \`test.xlsx\`) to trigger the extension.

## Scripts
- \`npm run compile\` - Bundles the extension using esbuild.
- \`npm run watch\` - Watches for changes and rebuilds.
- \`npm run lint\` - Runs ESLint.

## Code Quality
We use Prettier and ESLint. Make sure your editor is configured to format on save, or run the lint command manually.
