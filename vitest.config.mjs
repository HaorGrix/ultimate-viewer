import { defineConfig } from 'vitest/config';

// Tests that start real processes (unzip, vsce, the brand scripts) take longer on the slower Windows and macOS runners.
export default defineConfig({ test: { include: ['test/**/*.test.{js,ts}'], setupFiles: ['test/setup/windowsPath.js'], testTimeout: 30000, hookTimeout: 30000 } });
