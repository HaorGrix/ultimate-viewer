const esbuild = require("esbuild");

const pkg = require("./package.json");
const args = process.argv.slice(2);
const isWatch = args.includes("--watch");
const isMinify = args.includes("--minify");

const shared = {
  entryPoints: ["src/extension.ts"],
  bundle: true,
  format: "cjs",
  minify: isMinify,
  sourcemap: !isMinify,
  logLevel: "warning",
};

// One source, two builds: Node extension host (desktop) and web worker (vscode.dev, github.dev).
const targets = [
  { ...shared, outfile: "dist/extension.js", platform: "node", external: ["vscode"] },
  // Headless document extraction (Node only): the worker thread script and the module the developer CLI loads.
  { ...shared, entryPoints: ["src/extract/worker.ts"], outfile: "dist/extract/worker.js", platform: "node", external: [] },
  { ...shared, entryPoints: ["src/extract/index.ts"], outfile: "dist/extract/index.js", platform: "node", external: [] },
  // Agent tools (Node only): the language model tools and commands the host loads at run time, and the stdio MCP server.
  { ...shared, entryPoints: ["src/agent/vscode/entry.ts"], outfile: "dist/agent/register.js", platform: "node", external: ["vscode"] },
  // LaTeX build tools (Node only): runs the installed TeX engine; loaded at run time from src/latexLoader.ts.
  { ...shared, entryPoints: ["src/latex/vscode/entry.ts"], outfile: "dist/latex/register.js", platform: "node", external: ["vscode"] },
  { ...shared, entryPoints: ["src/mcp/main.ts"], outfile: "dist/mcp/server.js", platform: "node", external: [], define: { __UV_VERSION__: JSON.stringify(pkg.version) } },
  { ...shared, outfile: "dist/web/extension.js", platform: "browser", external: ["vscode", "crypto", "fs/promises", "os", "path"], target: "es2020" },
];

async function run() {
  const contexts = await Promise.all(targets.map((t) => esbuild.context(t)));
  if (isWatch) {
    await Promise.all(contexts.map((c) => c.watch()));
    console.log("Watching for changes...");
    return;
  }
  await Promise.all(contexts.map((c) => c.rebuild()));
  await Promise.all(contexts.map((c) => c.dispose()));
  console.log("Build completed successfully.");
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
