import assert from "node:assert/strict";
import { test } from "node:test";
import { appwriteConsoleUrl, appwriteResourceUrl, githubWebUrl } from "../src/details/externalLinks.ts";

test("github remotes become repository pages", () => {
  assert.equal(githubWebUrl("https://github.com/acme/demo.git"), "https://github.com/acme/demo");
  assert.equal(githubWebUrl("git@github.com:acme/demo.git"), "https://github.com/acme/demo");
  assert.equal(githubWebUrl("ssh://git@github.com/acme/demo"), "https://github.com/acme/demo");
  assert.equal(githubWebUrl("https://gitlab.com/acme/demo.git"), "");
});

test("appwrite console links follow the endpoint host", () => {
  assert.equal(
    appwriteConsoleUrl("https://fra.cloud.appwrite.io/v1", "demo"),
    "https://cloud.appwrite.io/projects/demo",
  );
  assert.equal(
    appwriteConsoleUrl("https://appwrite.example.test/v1", "demo"),
    "https://appwrite.example.test/projects/demo",
  );
  assert.equal(appwriteConsoleUrl("", "demo"), "https://cloud.appwrite.io/projects/demo");
  assert.equal(appwriteConsoleUrl("https://cloud.appwrite.io/v1", "../demo"), "");
});

test("site and function links use the plain id", () => {
  assert.equal(appwriteResourceUrl("https://appwrite.nl/v1", "proj", "sites", "web"), "https://appwrite.nl/projects/proj/sites/web");
  assert.equal(appwriteResourceUrl("https://appwrite.nl/v1", "proj", "functions", "api"), "https://appwrite.nl/projects/proj/functions/api");
});
