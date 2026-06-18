const esbuild = require("esbuild");
const path = require("path");
const fs = require("fs");

const args = process.argv.slice(2);
const isWatch = args.includes("--watch");
const isMinify = args.includes("--minify");

async function run() {
  const ctx = await esbuild.context({
    entryPoints: ["src/extension.ts"],
    bundle: true,
    outfile: "dist/extension.js",
    external: ["vscode"],
    format: "cjs",
    platform: "node",
    minify: isMinify,
    sourcemap: !isMinify,
  });

  if (isWatch) {
    await ctx.watch();
    console.log("Watching for changes...");
  } else {
    await ctx.rebuild();
    await ctx.dispose();
    console.log("Build completed successfully.");
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
