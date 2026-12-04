import assert from "node:assert/strict";
import { mkdtemp, mkdir, readdir, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { clearFolder, folderState, prepareEmptyFolder } from "../src/services/folders.ts";

async function temp(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "folders-"));
}

test("a folder is missing, empty, filled or a file", async () => {
  const root = await temp();
  assert.equal(await folderState(path.join(root, "nope")), "missing");
  assert.equal(await folderState(root), "empty");
  await writeFile(path.join(root, "a.txt"), "x");
  assert.equal(await folderState(root), "filled");
  assert.equal(await folderState(path.join(root, "a.txt")), "file");
});

test("an empty folder is reused and a missing one is created", async () => {
  const root = await temp();
  const empty = path.join(root, "empty");
  await mkdir(empty);
  assert.deepEqual(await prepareEmptyFolder(empty), { reused: true });
  assert.deepEqual(await prepareEmptyFolder(path.join(root, "new")), { reused: false });
  await stat(path.join(root, "new"));
});

test("a folder that is not empty is refused until it is cleared", async () => {
  const root = await temp();
  const target = path.join(root, "app");
  await mkdir(path.join(target, "src"), { recursive: true });
  await writeFile(path.join(target, "src", "index.ts"), "x");
  await writeFile(path.join(target, ".env"), "x");
  await assert.rejects(prepareEmptyFolder(target), /not empty/);
  await clearFolder(target);
  assert.deepEqual(await readdir(target), []);
  assert.deepEqual(await prepareEmptyFolder(target), { reused: true });
});
