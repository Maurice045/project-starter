import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { deleteResource, resourceFolder } from "../src/services/resourceDelete.ts";

test("resource folders outside the project are refused", () => {
  assert.equal(resourceFolder("/p", "sites/web"), path.join("/p", "sites", "web"));
  assert.equal(resourceFolder("/p", "."), undefined);
  assert.equal(resourceFolder("/p", "../other"), undefined);
});

test("deleting locally removes the config entry and the folder but keeps the others", async () => {
  const project = await mkdtemp(path.join(tmpdir(), "delete-resource-"));
  await mkdir(path.join(project, "sites", "web"), { recursive: true });
  await mkdir(path.join(project, "sites", "blog"), { recursive: true });
  await writeFile(path.join(project, "sites", "web", "index.html"), "x");
  await writeFile(path.join(project, "appwrite.config.json"), JSON.stringify({
    sites: [{ $id: "web", path: "sites/web" }, { $id: "blog", path: "sites/blog" }],
  }));
  const message = await deleteResource({ projectPath: project, group: "sites", id: "web", scope: "local" });
  assert.match(message, /from the project/);
  const config = JSON.parse(await readFile(path.join(project, "appwrite.config.json"), "utf8")) as { sites: Array<{ $id: string }> };
  assert.deepEqual(config.sites.map((site) => site.$id), ["blog"]);
  await assert.rejects(stat(path.join(project, "sites", "web")));
  await stat(path.join(project, "sites", "blog"));
});

test("an invalid id is rejected before anything is touched", async () => {
  await assert.rejects(deleteResource({ projectPath: "/p", group: "sites", id: "../x", scope: "local" }));
});

test("git deploy settings are saved only for git-linked resources", async () => {
  const { updateGitSettings } = await import("../src/sidebar/projectConfig.ts");
  const project = await mkdtemp(path.join(tmpdir(), "git-settings-"));
  await writeFile(path.join(project, "appwrite.config.json"), JSON.stringify({
    functions: [{ $id: "api", providerRepositoryId: "repo", entrypoint: "main.js", providerRootDirectory: "./" }],
    sites: [{ $id: "web" }],
  }));
  await updateGitSettings(project, "functions", "api", { rootDirectory: "apps/api", entrypoint: "src/main.ts" });
  const config = JSON.parse(await readFile(path.join(project, "appwrite.config.json"), "utf8")) as { functions: Array<Record<string, unknown>> };
  assert.equal(config.functions[0].providerRootDirectory, "apps/api");
  assert.equal(config.functions[0].entrypoint, "src/main.ts");
  await assert.rejects(updateGitSettings(project, "functions", "api", { rootDirectory: "../x", entrypoint: "a" }), /inside the repository/);
  await assert.rejects(updateGitSettings(project, "functions", "api", { rootDirectory: "./", entrypoint: "" }), /entrypoint/);
  await assert.rejects(updateGitSettings(project, "sites", "web", { rootDirectory: "./", entrypoint: "" }), /not linked/);
});
