import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { detectKinds, findProjects, scanProjectFolder } from "../src/services/projectScan.ts";

async function temp(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "scan-"));
}

test("a folder with a repository and an Appwrite config is described", async () => {
  const folder = await temp();
  await mkdir(path.join(folder, ".git"));
  await writeFile(path.join(folder, ".git", "config"), '[core]\n\tbare = false\n[remote "origin"]\n\turl = git@github.com:me/app.git\n');
  await writeFile(path.join(folder, ".git", "HEAD"), "ref: refs/heads/main\n");
  await writeFile(path.join(folder, "appwrite.config.json"), JSON.stringify({ projectId: "p1", projectName: "App", endpoint: "https://x.test/v1", sites: [{}], functions: [{}, {}] }));
  const scan = await scanProjectFolder(folder);
  assert.equal(scan.exists, true);
  assert.deepEqual(scan.git, { found: true, root: folder, remote: "git@github.com:me/app.git", branch: "main" });
  assert.equal(scan.appwrite.projectId, "p1");
  assert.equal(scan.appwrite.sites, 1);
  assert.equal(scan.appwrite.functions, 2);
  assert.equal(scan.name, "App");
});

test("a repository above the folder counts, and missing pieces are reported", async () => {
  const root = await temp();
  await mkdir(path.join(root, ".git"));
  const inner = path.join(root, "packages", "web");
  await mkdir(inner, { recursive: true });
  const scan = await scanProjectFolder(inner);
  assert.equal(scan.git.found, true);
  assert.equal(scan.git.root, root);
  assert.equal(scan.appwrite.found, false);
  assert.equal(scan.name, "web");
});

test("an unreadable config and a missing folder are reported", async () => {
  const folder = await temp();
  await writeFile(path.join(folder, "appwrite.config.json"), "{ nope");
  assert.match((await scanProjectFolder(folder)).appwrite.error, /not valid JSON/);
  assert.equal((await scanProjectFolder(path.join(folder, "missing"))).exists, false);
});

test("every folder below a root that holds a repository or an Appwrite config is found", async () => {
  const root = await temp();
  await mkdir(path.join(root, "a", ".git"), { recursive: true });
  await mkdir(path.join(root, "group", "b"), { recursive: true });
  await writeFile(path.join(root, "group", "b", "appwrite.config.json"), "{}");
  await mkdir(path.join(root, "plain", "empty"), { recursive: true });
  await mkdir(path.join(root, "node_modules", "dep", ".git"), { recursive: true });
  await mkdir(path.join(root, "a", "nested", ".git"), { recursive: true });
  const found = await findProjects(root);
  assert.deepEqual(found.map((item) => path.relative(root, item.path)), ["a", path.join("group", "b")]);
  assert.deepEqual(await detectKinds(path.join(root, "group", "b")), { git: false, appwrite: true });
});
