import assert from "node:assert/strict";
import { test } from "node:test";
import { alignChoiceLabels, applyConfigChoices, compareConfigs } from "../src/services/alignDiff.ts";

const database = { $id: "main", name: "Main", enabled: true };

test("a remote-only column can be added to the config", () => {
  const local = {
    tablesDB: [database],
    tables: [{ $id: "posts", databaseId: "main", name: "Posts", columns: [{ key: "title", type: "varchar", size: 255 }] }],
  };
  const remote = {
    tablesDB: [database],
    tables: [{
      $id: "posts",
      databaseId: "main",
      name: "Posts",
      columns: [
        { key: "title", type: "varchar", size: 255 },
        { key: "body", type: "text" },
      ],
    }],
  };
  const diffs = compareConfigs(local, remote);
  assert.deepEqual(diffs.map((diff) => [diff.kind, diff.presence, diff.resourceId]), [["column", "remote-only", "body"]]);
  const updated = applyConfigChoices(local, remote, diffs, { [diffs[0].id]: "config" });
  const columns = (updated.tables as Array<{ columns: unknown[] }>)[0].columns;
  assert.equal(columns.length, 2);
  assert.equal((local.tables[0].columns).length, 1);
});

test("a local-only bucket is removed from the config when the config should match Appwrite", () => {
  const local = { buckets: [{ $id: "avatars", name: "Avatars" }] };
  const remote = { buckets: [] };
  const diffs = compareConfigs(local, remote);
  assert.equal(diffs[0]?.presence, "local-only");
  assert.equal(alignChoiceLabels(diffs[0]).appwrite, "Add to Appwrite");
  const updated = applyConfigChoices(local, remote, diffs, { [diffs[0].id]: "config" });
  assert.deepEqual(updated.buckets, []);
});

test("a changed column keeps the local type when Appwrite should be updated", () => {
  const local = {
    tablesDB: [database],
    tables: [{ $id: "posts", databaseId: "main", name: "Posts", columns: [{ key: "title", type: "varchar", size: 128 }] }],
  };
  const remote = {
    tablesDB: [database],
    tables: [{ $id: "posts", databaseId: "main", name: "Posts", columns: [{ key: "title", type: "varchar", size: 255 }] }],
  };
  const diffs = compareConfigs(local, remote);
  assert.equal(diffs[0]?.presence, "changed");
  assert.match(diffs[0]?.detail ?? "", /size/);
  const updated = applyConfigChoices(local, remote, diffs, { [diffs[0].id]: "appwrite" });
  assert.equal((updated.tables as Array<{ columns: Array<{ size: number }> }>)[0].columns[0].size, 128);
});

test("a remote-only table stays one difference and includes its columns when added to the config", () => {
  const local = { tablesDB: [database], tables: [] };
  const remote = {
    tablesDB: [database],
    tables: [{ $id: "posts", databaseId: "main", name: "Posts", columns: [{ key: "title", type: "varchar" }] }],
  };
  const diffs = compareConfigs(local, remote);
  assert.deepEqual(diffs.map((diff) => diff.kind), ["table"]);
  const updated = applyConfigChoices(local, remote, diffs, { [diffs[0].id]: "config" });
  assert.equal((updated.tables as unknown[]).length, 1);
});

test("updating a table name in the config keeps its columns", () => {
  const local = {
    tablesDB: [database],
    tables: [{ $id: "posts", databaseId: "main", name: "Local", columns: [{ key: "title", type: "varchar" }] }],
  };
  const remote = {
    tablesDB: [database],
    tables: [{ $id: "posts", databaseId: "main", name: "Remote", columns: [{ key: "title", type: "varchar" }] }],
  };
  const diffs = compareConfigs(local, remote);
  const updated = applyConfigChoices(local, remote, diffs, { [diffs[0].id]: "config" });
  const table = (updated.tables as Array<{ name: string; columns: unknown[] }>)[0];
  assert.equal(table.name, "Remote");
  assert.equal(table.columns.length, 1);
});

test("a remote-only database copies its tables into the config", () => {
  const local = { tablesDB: [], tables: [] };
  const remote = {
    tablesDB: [database],
    tables: [{ $id: "posts", databaseId: "main", name: "Posts", columns: [] }],
  };
  const diffs = compareConfigs(local, remote);
  assert.deepEqual(diffs.map((diff) => diff.kind), ["database"]);
  const updated = applyConfigChoices(local, remote, diffs, { [diffs[0].id]: "config" });
  assert.equal((updated.tables as unknown[]).length, 1);
});

test("a git-linked function cannot be pushed from the align action", () => {
  const local = { functions: [{ $id: "api", name: "API", providerRepositoryId: "repo", entrypoint: "main.ts" }] };
  const remote = { functions: [{ $id: "api", name: "API", providerRepositoryId: "repo", entrypoint: "src/main.ts" }] };
  const diffs = compareConfigs(local, remote);
  assert.equal(diffs[0]?.appwriteBlocked, true);
  assert.equal(diffs[0]?.presence, "changed");
});

test("each changed field of a site is its own difference with its own choice", () => {
  const local = { sites: [{ $id: "web", name: "Web", buildCommand: "npm run build", outputDirectory: "./dist" }] };
  const remote = { sites: [{ $id: "web", name: "Web", buildCommand: "npm run build:prod", outputDirectory: "./out" }] };
  const diffs = compareConfigs(local, remote);
  assert.deepEqual(diffs.map((diff) => diff.field), ["buildCommand", "outputDirectory"]);
  const updated = applyConfigChoices(local, remote, diffs, {
    [diffs[0].id]: "config",
    [diffs[1].id]: "appwrite",
  });
  const site = (updated.sites as Array<Record<string, unknown>>)[0];
  assert.equal(site.buildCommand, "npm run build:prod");
  assert.equal(site.outputDirectory, "./dist");
});

test("a field missing in Appwrite is removed from the config when the config should match", () => {
  const local = { functions: [{ $id: "api", name: "API", timeout: 30 }] };
  const remote = { functions: [{ $id: "api", name: "API" }] };
  const diffs = compareConfigs(local, remote);
  assert.equal(diffs.length, 1);
  const updated = applyConfigChoices(local, remote, diffs, { [diffs[0].id]: "config" });
  assert.equal("timeout" in (updated.functions as Array<Record<string, unknown>>)[0], false);
});

test("a Git-linked site is updated with its settings only", async () => {
  const { updateArguments } = await import("../src/services/alignApply.ts");
  const args = updateArguments("site", { name: "Web", framework: "other", providerRepositoryId: "123", providerBranch: "main", enabled: true, timeout: 30 }, []);
  assert.deepEqual(args, ["--name", "Web", "--framework", "other", "--timeout", "30", "--enabled=true", "--provider-repository-id", "123", "--provider-branch", "main"]);
  assert.ok(!args.includes("push"));
  assert.deepEqual(updateArguments("function", { name: "Api", runtime: "node-22" }, ["providerRepositoryId"]), ["--name", "Api", "--runtime", "node-22", "--provider-repository-id", ""]);
});
