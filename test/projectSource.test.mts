import assert from "node:assert/strict";
import { test } from "node:test";
import { githubSlug } from "../src/services/gitService.ts";
import { parseCreateRequest } from "../src/services/requestParser.ts";

const base = { intent: "create", rootFolder: "/tmp/work", projectName: "my-app" };

test("a project from an Appwrite project needs an existing project and pulls instead of scaffolding", () => {
  const request = parseCreateRequest({
    ...base,
    source: "appwrite",
    useAppwrite: true,
    appwrite: { mode: "existing", projectId: "abc123", endpoint: "https://cloud.appwrite.io/v1", organizationId: "o1" },
    useGit: true,
    git: { mode: "new", owner: "me", repoName: "my-app", visibility: "private" },
    scaffold: { site: { setup: "template", name: "x", templateKey: "t" }, function: { setup: "skip" } },
  });
  assert.equal(request.source, "appwrite");
  assert.equal(request.appwrite.mode, "existing");
  assert.equal(request.scaffold.site.setup, "skip");
  assert.equal(request.git.mode, "new");
  assert.throws(() => parseCreateRequest({ ...base, source: "appwrite", appwrite: { mode: "new", organizationId: "o1", name: "n" } }), /Choose the Appwrite project/);
});

test("the Appwrite source asks no Git question unless it is wanted", () => {
  const request = parseCreateRequest({
    ...base,
    source: "appwrite",
    appwrite: { mode: "existing", projectId: "abc123", endpoint: "https://cloud.appwrite.io/v1", organizationId: "" },
    useGit: false,
  });
  assert.deepEqual(request.git, { mode: "none" });
});

test("a project from a Git repository clones it and leaves Appwrite to the scan", () => {
  const request = parseCreateRequest({ ...base, source: "git", git: { mode: "clone", remoteUrl: "git@github.com:me/app.git" } });
  assert.equal(request.source, "git");
  assert.equal(request.git.mode, "clone");
  assert.equal(request.appwrite.mode, "skip");
  assert.throws(() => parseCreateRequest({ ...base, source: "git", git: { mode: "none" } }), /Choose the Git repository/);
});

test("a request without a source is a project from scratch", () => {
  assert.equal(parseCreateRequest({ ...base, useAppwrite: false, useGit: false }).source, "scratch");
});

test("the owner and name are read from GitHub clone URLs only", () => {
  assert.equal(githubSlug("git@github.com:me/app.git"), "me/app");
  assert.equal(githubSlug("https://github.com/me/app"), "me/app");
  assert.equal(githubSlug("https://github.com/me/app.git/"), "me/app");
  assert.equal(githubSlug("https://gitlab.com/me/app.git"), "");
});
