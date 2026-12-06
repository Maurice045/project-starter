import assert from "node:assert/strict";
import { test } from "node:test";
import { compareConfigs } from "../src/services/alignDiff.ts";
import { bucketModel, databaseModel, diffsForIds, overviewRows } from "../src/services/schemaModel.ts";

const local = {
  tablesDB: [{ $id: "main", name: "Main" }, { $id: "old", name: "Old" }],
  tables: [
    { $id: "users", databaseId: "main", name: "Users", columns: [{ key: "email", type: "string" }, { key: "age", type: "integer" }], indexes: [] },
    { $id: "legacy", databaseId: "main", name: "Legacy", columns: [], indexes: [] },
  ],
  buckets: [{ $id: "files", name: "Files", maximumFileSize: 100 }],
};
const remote = {
  tablesDB: [{ $id: "main", name: "Main" }, { $id: "extra", name: "Extra" }],
  tables: [
    { $id: "users", databaseId: "main", name: "Users", columns: [{ key: "email", type: "string", size: 10 }, { key: "name", type: "string" }], indexes: [] },
    { $id: "posts", databaseId: "main", name: "Posts", columns: [], indexes: [] },
  ],
  buckets: [{ $id: "files", name: "Files", maximumFileSize: 200 }],
};
const diffs = compareConfigs(local, remote);

test("databases that exist on one side only offer a resolution", () => {
  const rows = overviewRows(local, remote, diffs, "database");
  assert.equal(rows.find((row) => row.id === "old")?.state, "local-only");
  assert.equal(rows.find((row) => row.id === "extra")?.state, "remote-only");
  assert.equal(rows.find((row) => row.id === "main")?.state, "differs");
  assert.ok(rows.find((row) => row.id === "old")?.diffId);
});

test("a database shows its tables and columns on both sides", () => {
  const model = databaseModel(local, remote, diffs, "main");
  const left = model.left.map((row) => `${row.depth}:${row.label}:${row.state}`);
  assert.ok(left.includes("0:Legacy:only"));
  assert.ok(left.includes("1:age:only"));
  assert.ok(left.includes("1:email:differs"));
  assert.ok(model.right.some((row) => row.label === "Posts" && row.state === "only"));
  assert.ok(model.right.some((row) => row.label === "name" && row.state === "only"));
});

test("a ticked column covers every differing field of it", () => {
  const picked = diffsForIds(diffs, ["column:main:users:email"]);
  assert.ok(picked.length > 0);
  assert.ok(picked.every((diff) => diff.kind === "column" && diff.resourceId === "email"));
});

test("a bucket shows the settings that differ", () => {
  const model = bucketModel(local, remote, diffs, "files");
  assert.deepEqual(model.left.map((row) => `${row.label}=${row.hint}`), ["maximumFileSize=100"]);
  assert.deepEqual(model.right.map((row) => `${row.label}=${row.hint}`), ["maximumFileSize=200"]);
});
