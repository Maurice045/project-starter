import assert from "node:assert/strict";
import { test } from "node:test";
import { firstFreeName, fixAction } from "../src/services/fixes.ts";
import { slugifyName } from "../src/services/templateModel.ts";

test("a name is turned into a valid slug", () => {
  assert.equal(slugifyName("My Cool App!"), "my-cool-app");
  assert.equal(slugifyName("  --a__b--  "), "a-b");
  assert.equal(slugifyName("x".repeat(50)).length, 36);
  assert.equal(slugifyName("a".repeat(35) + "-b"), "a".repeat(35));
});

test("the first free folder name skips taken ones and respects the length limit", async () => {
  const taken = new Set(["demo-2", "demo-3"]);
  assert.equal(await firstFreeName("demo", async (name) => taken.has(name)), "demo-4");
  const long = "a".repeat(36);
  const result = await firstFreeName(long, async () => false);
  assert.equal(result.length <= 36, true);
  assert.match(result, /-2$/);
});

test("CLI fixes pick a command per platform and fall back to a link", () => {
  assert.deepEqual(fixAction("githubInstall", "darwin"), { kind: "terminal", title: "Install GitHub CLI", command: "brew install gh" });
  assert.equal(fixAction("githubInstall", "linux").kind, "url");
  assert.equal(fixAction("appwriteLogin", "linux").kind, "terminal");
});
