import assert from "node:assert/strict";
import { test } from "node:test";
import { compareEnv, mergeEnvText, parseEnv, planPull, planPush } from "../src/services/envVars.ts";

test("env files are read with comments, export and quotes", () => {
  const values = parseEnv('# note\nA=1\nexport B="two words"\nC=\'x # y\'\nD=plain # comment\nE="line\\nbreak"\nbroken\n');
  assert.deepEqual([...values], [["A", "1"], ["B", "two words"], ["C", "x # y"], ["D", "plain"], ["E", "line\nbreak"]]);
});

test("a push creates new keys, changes different ones and leaves equal ones", () => {
  const plan = planPush(
    new Map([["NEW", "1"], ["SAME", "a"], ["DIFF", "b"], ["1BAD", "x"], ["EMPTY", ""], ["SECRET", "s"]]),
    [
      { id: "v1", key: "SAME", value: "a", secret: false },
      { id: "v2", key: "DIFF", value: "old", secret: false },
      { id: "v3", key: "SECRET", value: "", secret: true },
    ],
  );
  assert.deepEqual(plan.create, [{ key: "NEW", value: "1" }]);
  assert.deepEqual(plan.update.map((item) => item.id), ["v2", "v3"]);
  assert.equal(plan.unchanged, 1);
  assert.equal(plan.skipped.length, 2);
});

test("a pull adds and changes keys, and skips secrets that cannot be read", () => {
  const plan = planPull(
    [
      { id: "1", key: "A", value: "remote", secret: false },
      { id: "2", key: "B", value: "same", secret: false },
      { id: "3", key: "C", value: "new", secret: false },
      { id: "4", key: "S", value: "", secret: true },
    ],
    new Map([["A", "local"], ["B", "same"]]),
  );
  assert.deepEqual(plan.added, ["C"]);
  assert.deepEqual(plan.changed, ["A"]);
  assert.deepEqual(plan.skippedSecret, ["S"]);
});

test("merging keeps comments and other keys, changes in place and appends new keys", () => {
  const merged = mergeEnvText("# keep\nA=old\nKEEP=1\n", new Map([["A", "new value"], ["B", "2"]]));
  assert.equal(merged, '# keep\nA="new value"\nKEEP=1\nB=2\n');
  assert.equal(mergeEnvText("", new Map([["X", "1"]])), "X=1\n");
});

test("the two columns know which keys exist on one side, differ or match", () => {
  const states = compareEnv(
    new Map([["ONLY_LOCAL", "1"], ["SAME", "a"], ["DIFF", "b"], ["SEC", "s"]]),
    [
      { id: "1", key: "SAME", value: "a", secret: false },
      { id: "2", key: "DIFF", value: "x", secret: false },
      { id: "3", key: "SEC", value: "", secret: true },
      { id: "4", key: "ONLY_REMOTE", value: "r", secret: false },
      { id: "5", key: "ONLY_REMOTE_SECRET", value: "", secret: true },
    ],
  );
  assert.deepEqual(states.local, { ONLY_LOCAL: "new", SAME: "same", DIFF: "differs", SEC: "secret" });
  assert.deepEqual(states.remote.map((item) => item.state), ["same", "differs", "secret", "new", "secret"]);
});
