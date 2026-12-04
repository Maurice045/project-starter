import assert from "node:assert/strict";
import { test } from "node:test";
import { firstUserProblem, generatePassword, isEmail } from "../src/services/firstUser.ts";
import { parseCreateRequest } from "../src/services/requestParser.ts";

const base = {
  intent: "create",
  useAppwrite: true,
  useGit: false,
  rootFolder: "/tmp",
  projectName: "demo",
  appwrite: { mode: "existing", projectId: "demo", endpoint: "https://cloud.appwrite.io/v1", organizationId: "o" },
  scaffold: {},
};

test("emails are checked loosely but must have a host", () => {
  assert.equal(isEmail("me@example.com"), true);
  assert.equal(isEmail("me@example"), false);
  assert.equal(isEmail("me example.com"), false);
});

test("a first user needs a name, an email and a password of 8 characters when it is not generated", () => {
  assert.equal(firstUserProblem({ name: "", email: "a@b.co", generatePassword: true, password: "" }), "Enter a name for the user.");
  assert.match(firstUserProblem({ name: "A", email: "nope", generatePassword: true, password: "" }), /email/);
  assert.match(firstUserProblem({ name: "A", email: "a@b.co", generatePassword: false, password: "short" }), /at least 8/);
  assert.equal(firstUserProblem({ name: "A", email: "a@b.co", generatePassword: true, password: "" }), "");
});

test("a generated password is long enough and different each time", () => {
  const first = generatePassword();
  assert.equal(first.length >= 8, true);
  assert.notEqual(first, generatePassword());
});

test("the request keeps the first user only when it is enabled and valid", () => {
  const off = parseCreateRequest({ ...base, firstUser: { enabled: false } });
  assert.equal(off.firstUser.enabled, false);
  const on = parseCreateRequest({ ...base, firstUser: { enabled: true, name: " Ada ", email: "ada@example.com", generatePassword: true } });
  assert.deepEqual(on.firstUser, { enabled: true, name: "Ada", email: "ada@example.com", generatePassword: true, password: "" });
  assert.throws(() => parseCreateRequest({ ...base, firstUser: { enabled: true, name: "Ada", email: "bad", generatePassword: true } }), /email/);
  const added = parseCreateRequest({ ...base, intent: "add", scaffold: { site: { setup: "empty", name: "web" } }, firstUser: { enabled: true, name: "Ada", email: "ada@example.com" } });
  assert.equal(added.firstUser.enabled, false);
});
