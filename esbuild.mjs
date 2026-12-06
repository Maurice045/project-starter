import * as esbuild from "esbuild";
import { cpSync, mkdirSync, watch } from "node:fs";
import path from "node:path";

const watchMode = process.argv.includes("--watch");
const testsOnly = process.argv.includes("--tests");
const root = process.cwd();

const extensionBuild = {
  entryPoints: ["src/extension.ts"],
  bundle: true,
  outfile: "dist/extension.js",
  external: ["vscode"],
  format: "cjs",
  platform: "node",
  target: "node18",
  sourcemap: true,
  logLevel: "info",
};

const webviewBuild = {
  entryPoints: ["src/webview/client/main.ts"],
  bundle: true,
  outfile: "dist/webview/main.js",
  format: "iife",
  platform: "browser",
  target: "es2022",
  logLevel: "info",
};

function copyWebviewAssets() {
  const destination = path.join(root, "dist", "webview");
  mkdirSync(destination, { recursive: true });
  cpSync(path.join(root, "src", "webview", "ui.html"), path.join(destination, "ui.html"));
  cpSync(path.join(root, "src", "webview", "styles.css"), path.join(destination, "styles.css"));
}

async function rebuildAll() {
  console.log("Build started");
  await Promise.all([esbuild.build(extensionBuild), esbuild.build(webviewBuild)]);
  copyWebviewAssets();
  console.log("Build finished");
}

function debounce(callback, waitMs) {
  let timer;
  return () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      callback().catch((error) => {
        console.error(error);
      });
    }, waitMs);
  };
}

if (testsOnly) {
  await esbuild.build({
    entryPoints: ["test/core.test.mts", "test/template.test.mts", "test/align.test.mts", "test/externalLinks.test.mts", "test/resourceDelete.test.mts", "test/fixes.test.mts", "test/folders.test.mts", "test/cliLogin.test.mts", "test/firstUser.test.mts", "test/projectScan.test.mts", "test/projectSource.test.mts", "test/envVars.test.mts", "test/changeCheck.test.mts", "test/dashboard.test.mts", "test/wizardSteps.test.mts", "test/instanceGroups.test.mts", "test/tools.test.mts", "test/schema.test.mts", "test/siteSeo.test.mts", "test/projectRemove.test.mts", "test/notifications.test.mts"],
    bundle: true,
    outdir: "dist/test",
    format: "cjs",
    platform: "node",
    target: "node18",
    outExtension: { ".js": ".cjs" },
  });
} else if (watchMode) {
  await rebuildAll();
  watch(path.join(root, "src"), { recursive: true }, debounce(rebuildAll, 80));
} else {
  await rebuildAll();
}
