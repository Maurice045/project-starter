import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { checkGitBehind, diffSignature, intervalMs, pullFastForward } from "../src/services/changeCheck.ts";

const identity = ["-c", "user.name=T", "-c", "user.email=t@example.com"];
const run = (cwd: string, ...args: string[]): string => execFileSync("git", [...identity, ...args], { cwd, encoding: "utf8" }).trim();

test("an interval is at least five minutes and falls back when it is not a number", () => {
  assert.equal(intervalMs(60, 15), 3_600_000);
  assert.equal(intervalMs(1, 15), 300_000);
  assert.equal(intervalMs("x", 15), 900_000);
  assert.equal(intervalMs(undefined, 60), 3_600_000);
});

test("the same differences give the same signature in any order, and none give an empty one", () => {
  const first = { id: "a", presence: "changed" } as never;
  const second = { id: "b", presence: "local-only" } as never;
  assert.equal(diffSignature([first, second]), diffSignature([second, first]));
  assert.equal(diffSignature([]), "");
});

test("new commits on the remote are counted after a fetch, and a fast-forward pull catches up", async () => {
  const base = await mkdtemp(path.join(tmpdir(), "monitor-"));
  const remote = path.join(base, "remote.git");
  await mkdir(remote);
  run(remote, "init", "--bare", "-b", "main");
  const mine = path.join(base, "mine");
  const other = path.join(base, "other");
  run(base, "clone", remote, mine);
  await writeFile(path.join(mine, "a.txt"), "1");
  run(mine, "add", "-A");
  run(mine, "commit", "-m", "first");
  run(mine, "push", "-u", "origin", "main");
  run(base, "clone", remote, other);
  assert.equal((await checkGitBehind(mine))?.behind, 0);

  await writeFile(path.join(other, "b.txt"), "2");
  run(other, "add", "-A");
  run(other, "commit", "-m", "second change");
  run(other, "push");

  const behind = await checkGitBehind(path.join(mine));
  assert.equal(behind?.behind, 1);
  assert.deepEqual(behind?.subjects, ["second change"]);
  assert.equal(behind?.upstream, "origin/main");
  await pullFastForward(mine);
  assert.equal((await checkGitBehind(mine))?.behind, 0);
});

test("a folder without a repository or an upstream branch is skipped", async () => {
  const folder = await mkdtemp(path.join(tmpdir(), "monitor-none-"));
  assert.equal(await checkGitBehind(folder), undefined);
  run(folder, "init", "-b", "main");
  assert.equal(await checkGitBehind(folder), undefined);
});
