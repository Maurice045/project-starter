import assert from "node:assert/strict";
import { test } from "node:test";
import { appwriteConsoleUrl, githubWebUrl } from "../src/details/externalLinks.ts";

test("github remotes become repository pages", () => {
  assert.equal(githubWebUrl("https://github.com/acme/demo.git"), "https://github.com/acme/demo");
  assert.equal(githubWebUrl("git@github.com:acme/demo.git"), "https://github.com/acme/demo");
  assert.equal(githubWebUrl("ssh://git@github.com/acme/demo"), "https://github.com/acme/demo");
  assert.equal(githubWebUrl("https://gitlab.com/acme/demo.git"), "");
});

test("appwrite console links follow the endpoint host", () => {
  assert.equal(
    appwriteConsoleUrl("https://fra.cloud.appwrite.io/v1", "demo"),
    "https://cloud.appwrite.io/projects/project-demo",
  );
  assert.equal(
    appwriteConsoleUrl("https://appwrite.example.test/v1", "demo"),
    "https://appwrite.example.test/projects/project-demo",
  );
  assert.equal(appwriteConsoleUrl("", "demo"), "https://cloud.appwrite.io/projects/project-demo");
  assert.equal(appwriteConsoleUrl("https://cloud.appwrite.io/v1", "../demo"), "");
});
