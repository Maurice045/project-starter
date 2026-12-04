import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeProjectConfig, minimalAppwriteConfig } from "../src/services/appwriteConfig.ts";
import { quoteEnv, renderEnvFile } from "../src/services/envFiles.ts";
import { buildPath } from "../src/services/cliEnv.ts";
import { removeProject, upsertProject } from "../src/sidebar/projectStore.ts";
import { extractJson } from "../src/services/jsonOutput.ts";
import { parseCreateRequest } from "../src/services/requestParser.ts";
import { applyVariables } from "../src/services/templateVariables.ts";
import { normalizeDomain } from "../src/services/templateModel.ts";
import {
  assertSafeRemoteUrl,
  classifyProjectName,
  resolveProjectDirectory,
} from "../src/services/validation.ts";

test("project names stay in slug form", () => {
  assert.equal(classifyProjectName("demo-app"), "ok");
  assert.equal(classifyProjectName("Demo"), "format");
  assert.equal(classifyProjectName(""), "empty");
  assert.equal(classifyProjectName("a".repeat(37)), "length");
});

test("project directory cannot escape the root", () => {
  const target = resolveProjectDirectory("/tmp/projects", "demo-app");
  assert.equal(target, "/tmp/projects/demo-app");
  assert.throws(() => resolveProjectDirectory("/tmp/projects", "../demo"), /slug|invalid|hyphen/i);
});

test("remote urls reject shell metacharacters", () => {
  assert.equal(
    assertSafeRemoteUrl("git@github.com:acme/demo.git"),
    "git@github.com:acme/demo.git",
  );
  assert.throws(() => assertSafeRemoteUrl("https://github.com/acme/demo.git;rm"), /invalid characters/);
});

test("cli json ignores a leading version banner", () => {
  const parsed = extractJson('Appwrite CLI\n{"projects":[{"$id":"demo"}]} trailing');
  assert.deepEqual(parsed, { projects: [{ $id: "demo" }] });
});

test("template tokens are replaced and unknown tokens stay", () => {
  const output = applyVariables("{{PROJECT_NAME}} {{MISSING}}", { PROJECT_NAME: "demo" });
  assert.equal(output, "demo {{MISSING}}");
});

test("env files quote unsafe values", () => {
  assert.equal(quoteEnv("plain"), "plain");
  const rendered = renderEnvFile({
    projectName: "demo app",
    projectId: "demo",
    endpoint: "https://example.test/v1",
  });
  assert.match(rendered, /PROJECT_NAME="demo app"/);
  assert.match(rendered, /APPWRITE_PROJECT_ID=demo/);
  assert.match(rendered, /APPWRITE_ENDPOINT=https:\/\/example.test\/v1/);
  assert.match(rendered, /VITE_APPWRITE_PROJECT_ID=demo/);
});

test("appwrite config keeps template resources when init returns empty arrays", () => {
  const values = {
    projectId: "demo",
    projectName: "demo",
    endpoint: "https://example.test/v1",
    organizationId: "org",
  };
  const snapshot = minimalAppwriteConfig(values);
  snapshot.functions = [{ $id: "starter" }];
  const merged = mergeProjectConfig({ functions: [], tablesDB: [] }, snapshot, values);
  assert.deepEqual(merged.functions, [{ $id: "starter" }]);
  assert.deepEqual(merged.tablesDB, snapshot.tablesDB);
  assert.equal(merged.projectId, "demo");
});

test("create requests reject an incomplete git selection", () => {
  assert.throws(
    () => parseCreateRequest({
      rootFolder: "/tmp/projects",
      projectName: "demo",
      useGit: true,
      scaffold: {
        site: { setup: "skip", name: "", id: "", templateKey: "", platformKey: "", runtime: "", root: "", entrypoint: "" },
        function: { setup: "skip", name: "", id: "", templateKey: "", platformKey: "", runtime: "", root: "", entrypoint: "" },
      },
      appwrite: { mode: "new", organizationId: "code045" },
      git: { mode: "new", owner: "bad owner", repoName: "demo", visibility: "private" },
    }),
    /Invalid GitHub owner/,
  );
});

test("a site can be created by cloning a git url", () => {
  const request = parseCreateRequest({
    rootFolder: "/tmp/projects",
    projectName: "demo",
    useAppwrite: true,
    useGit: false,
    scaffold: {
      site: {
        setup: "git",
        name: "web",
        id: "web",
        templateKey: "",
        platformKey: "",
        runtime: "",
        repository: "https://github.com/acme/web.git",
      },
      function: { setup: "skip" },
    },
    appwrite: { mode: "skip" },
  });
  assert.equal(request.scaffold.site.setup, "git");
  assert.equal(request.scaffold.site.id, "web");
  assert.equal(request.scaffold.site.repository, "https://github.com/acme/web.git");
  assert.throws(
    () => parseCreateRequest({
      rootFolder: "/tmp/projects",
      projectName: "demo",
      useAppwrite: true,
      scaffold: {
        site: { setup: "git", name: "web", id: "web", repository: "https://github.com/acme/web.git;rm" },
        function: { setup: "skip" },
      },
      appwrite: { mode: "skip" },
    }),
    /invalid characters/,
  );
});

test("created projects stay unique by path and newest first", () => {
  const linked = { projectId: "", endpoint: "", organizationId: "" };
  const first = { name: "demo", path: "/tmp/demo", createdAt: "2026-01-01T00:00:00.000Z", ...linked };
  const again = { name: "demo-2", path: "/tmp/demo", createdAt: "2026-02-01T00:00:00.000Z", ...linked };
  const other = { name: "other", path: "/tmp/other", createdAt: "2026-01-02T00:00:00.000Z", ...linked };
  const stored = upsertProject(upsertProject([first], other), again);
  assert.deepEqual(stored.map((project) => project.name), ["demo-2", "other"]);
  assert.deepEqual(removeProject(stored, "/tmp/other"), [again]);
});

test("macos path entries are available without dropping the existing path", () => {
  const pathValue = buildPath("/usr/bin:/Users/demo/bin", "darwin");
  assert.match(pathValue, /\/opt\/homebrew\/bin/);
  assert.match(pathValue, /\/usr\/local\/bin/);
  assert.match(pathValue, /\/Users\/demo\/bin/);
  assert.equal(buildPath("C:\\Windows", "win32"), "C:\\Windows");
});

test("normalizeDomain accepts host names and rejects URLs", () => {
  assert.equal(normalizeDomain(""), "");
  assert.equal(normalizeDomain(" App.Example.com "), "app.example.com");
  assert.throws(() => normalizeDomain("https://app.example.com"));
  assert.throws(() => normalizeDomain("example.com/path"));
  assert.throws(() => normalizeDomain("localhost"));
});
