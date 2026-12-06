import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { folderName, groupedFolder } from "../src/tools/toolsService.ts";

test("folder names lose separators and reserved characters", () => {
  assert.equal(folderName("My/Org: name?"), "My-Org- name-");
  assert.equal(folderName("..hidden."), "hidden");
  assert.equal(folderName("   "), "project");
});

test("a project folder is grouped per owner below the root and cannot escape it", () => {
  const root = path.resolve("/tmp/projects");
  assert.equal(groupedFolder(root, "acme", "site"), path.join(root, "acme", "site"));
  assert.equal(groupedFolder(root, "..", "x"), path.join(root, "project", "x"));
});
