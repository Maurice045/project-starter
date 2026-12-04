import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fillTemplateValue,
  frameworkForPlatform,
  gitTagFromRemoteOutput,
  resourceIdFromName,
  siteTemplatesForFramework,
  siteTemplatesForPlatform,
  sortTemplatesFirstStarter,
} from "../src/services/templateModel.ts";
import type { SiteTemplateOption } from "../src/protocol.ts";

const reactTemplate: SiteTemplateOption = {
  key: "starter-for-react",
  name: "React starter",
  tagline: "Starter",
  starter: true,
  frameworks: [{
    key: "react",
    name: "React",
    installCommand: "npm install",
    buildCommand: "npm run build",
    outputDirectory: "./dist",
    providerRootDirectory: "./react/starter",
    buildRuntime: "node-22",
    adapter: "static",
    fallbackFile: "index.html",
  }],
  providerOwner: "appwrite",
  providerRepositoryId: "templates-for-sites",
  providerVersion: "0.7.*",
  variables: [],
};

test("site templates are filtered by the selected platform", () => {
  const other: SiteTemplateOption = { ...reactTemplate, key: "next", frameworks: [{ ...reactTemplate.frameworks[0], key: "nextjs" }] };
  assert.deepEqual(siteTemplatesForPlatform([reactTemplate, other], "react").map((template) => template.key), ["starter-for-react"]);
  assert.equal(frameworkForPlatform(reactTemplate, "react")?.providerRootDirectory, "./react/starter");
});

test("starter templates stay first for the selected framework", () => {
  const playground: SiteTemplateOption = { ...reactTemplate, key: "playground-for-react", name: "React playground", starter: false };
  const dashboard: SiteTemplateOption = { ...reactTemplate, key: "dashboard", name: "Dashboard", starter: false };
  const sorted = sortTemplatesFirstStarter(siteTemplatesForFramework([dashboard, playground, reactTemplate], "react"));
  assert.equal(sorted[0]?.key, "starter-for-react");
});

test("template variables receive the Appwrite project values", () => {
  assert.equal(fillTemplateValue("{apiEndpoint}", {
    endpoint: "https://example.test/v1",
    projectId: "demo",
    projectName: "demo",
  }), "https://example.test/v1");
  assert.equal(fillTemplateValue("{projectId}", {
    endpoint: "https://example.test/v1",
    projectId: "demo",
    projectName: "Demo",
  }), "demo");
});

test("a resource id defaults to a slug of the name", () => {
  assert.equal(resourceIdFromName("Demo App", ""), "demo-app");
  assert.equal(resourceIdFromName("Demo App", "custom-id"), "custom-id");
  assert.throws(() => resourceIdFromName("!!!", ""), /not a valid ID/);
});

test("the newest matching git tag is selected for a template version range", () => {
  const output = [
    "def refs/tags/0.7.4",
    "abc refs/tags/0.7.1",
  ].join("\n");
  assert.equal(gitTagFromRemoteOutput("0.7.*", output), "0.7.4");
});
