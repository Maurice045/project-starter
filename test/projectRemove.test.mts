import assert from "node:assert/strict";
import { homedir } from "node:os";
import { test } from "node:test";
import { assertRemovableFolder } from "../src/services/projectRemove.ts";

test("roots, the home folder and top-level folders are never deleted as a project", () => {
  assert.throws(() => assertRemovableFolder("/"));
  assert.throws(() => assertRemovableFolder(homedir()));
  assert.throws(() => assertRemovableFolder("/Users"));
  assert.throws(() => assertRemovableFolder("relative/folder"));
});

test("an ordinary project folder may be deleted", () => {
  assert.equal(assertRemovableFolder("/Users/someone/Code/project"), "/Users/someone/Code/project");
});
