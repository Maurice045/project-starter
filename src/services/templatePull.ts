import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { ResourceSelection, ScaffoldSelection, SiteTemplateOption } from "../protocol.js";
import { serializeConfig } from "./appwriteConfig.js";
import { runCommand } from "./cliEnv.js";
import { quoteEnv } from "./envFiles.js";
import { folderState } from "./folders.js";
import { pathExists } from "./fsUtil.js";
import { loadTemplateCatalog } from "./templateCatalog.js";
import { asRecord } from "./jsonOutput.js";
import { fillTemplateValue, frameworkForPlatform, gitTagFromRemoteOutput } from "./templateModel.js";
import { assertSafeRemoteUrl } from "./validation.js";

export async function applyProjectResources(options: {
  projectPath: string;
  projectName: string;
  projectId: string;
  endpoint: string;
  organizationId: string;
  selection: ScaffoldSelection;
  signal: AbortSignal;
}): Promise<string> {
  const catalog = options.selection.site.setup === "template" || options.selection.function.setup === "template"
    ? await loadTemplateCatalog(options.signal)
    : undefined;
  if (catalog?.message) {
    throw new Error(catalog.message);
  }
  const config = await readProjectConfig(options.projectPath);
  const createdDirectories: string[] = [];
  let site: Record<string, unknown> | undefined;
  let fn: Record<string, unknown> | undefined;
  try {
    site = await materializeResource({
      kind: "site",
      selection: options.selection.site,
      projectPath: options.projectPath,
      context: options,
      catalog,
      signal: options.signal,
      existingIds: resourceIds(config, "sites"),
    });
    if (options.selection.site.setup !== "skip") {
      createdDirectories.push(resourceDirectory(options.projectPath, "site", options.selection.site));
    }
    fn = await materializeResource({
      kind: "function",
      selection: options.selection.function,
      projectPath: options.projectPath,
      context: options,
      catalog,
      signal: options.signal,
      existingIds: resourceIds(config, "functions"),
    });
  } catch (error) {
    await Promise.all(createdDirectories.map((directory) => rm(directory, { recursive: true, force: true })));
    throw error;
  }
  if (site) {
    appendResource(config, "sites", site);
  }
  if (fn) {
    appendResource(config, "functions", fn);
  }
  config.organizationId = options.organizationId;
  config.projectId = options.projectId;
  config.projectName = options.projectName;
  config.endpoint = options.endpoint;
  if (!Array.isArray(config.tablesDB)) {
    config.tablesDB = [];
  }
  if (!Array.isArray(config.tables)) {
    config.tables = [];
  }
  await writeFile(path.join(options.projectPath, "appwrite.config.json"), serializeConfig(config), "utf8");
  await ensureGitignore(options.projectPath);
  const created = [site?.name, fn?.name].filter((name): name is string => typeof name === "string");
  return created.length > 0 ? created.join(" and ") : "Only the Appwrite project.";
}

async function pullRepository(options: {
  owner: string;
  repository: string;
  version: string;
  rootDirectory: string;
  destination: string;
  signal: AbortSignal;
}): Promise<void> {
  assertRepositoryName(options.owner);
  assertRepositoryName(options.repository);
  const root = options.rootDirectory.replace(/^\.\//, "").replace(/^\/+|\/+$/g, "");
  if (root.includes("..")) {
    throw new Error("The template path is invalid.");
  }
  const staging = await mkdtemp(path.join(tmpdir(), "appwrite-template-"));
  try {
    const remote = `https://github.com/${options.owner}/${options.repository}`;
    const tag = await resolveTag(staging, remote, options.version, options.signal);
    const cloneArgs = ["clone", "--single-branch", "--depth", "1"];
    if (tag) {
      cloneArgs.push("--branch", tag);
    }
    if (root) {
      cloneArgs.push("--sparse");
    }
    cloneArgs.push(remote, ".");
    await runCommand("git", cloneArgs, { cwd: staging, signal: options.signal });
    if (root) {
      await runCommand("git", ["sparse-checkout", "add", root], { cwd: staging, signal: options.signal });
    }
    await rm(path.join(staging, ".git"), { recursive: true, force: true });
    await mkdir(path.dirname(options.destination), { recursive: true });
    await cp(root ? path.join(staging, root) : staging, options.destination, { recursive: true });
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

async function resolveTag(directory: string, remote: string, version: string, signal: AbortSignal): Promise<string> {
  if (!version || !/[*?\[]/.test(version)) {
    return version;
  }
  const result = await runCommand("git", [
    "ls-remote",
    "--refs",
    "--tags",
    "--sort=-version:refname",
    remote,
    version,
  ], { cwd: directory, signal });
  return gitTagFromRemoteOutput(version, result.stdout);
}

async function writeTemplateEnvironment(
  directory: string,
  variables: SiteTemplateOption["variables"],
  options: { endpoint: string; projectId: string; projectName: string },
): Promise<void> {
  if (variables.length === 0 || await pathExists(path.join(directory, ".env"))) {
    return;
  }
  const lines = variables.map((variable) => {
    const value = fillTemplateValue(variable.value, options);
    return `${variable.name}=${quoteEnv(value)}`;
  });
  await writeFile(path.join(directory, ".env"), `${lines.join("\n")}\n`, "utf8");
}

async function materializeResource(options: {
  kind: "site" | "function";
  selection: ResourceSelection;
  projectPath: string;
  context: { endpoint: string; projectId: string; projectName: string };
  catalog: Awaited<ReturnType<typeof loadTemplateCatalog>> | undefined;
  signal: AbortSignal;
  existingIds: Set<string>;
}): Promise<Record<string, unknown> | undefined> {
  if (options.selection.setup === "skip") {
    return undefined;
  }
  if (options.existingIds.has(options.selection.id)) {
    throw new Error(`ID '${options.selection.id}' already exists in appwrite.config.json.`);
  }
  const destination = resourceDirectory(options.projectPath, options.kind, options.selection);
  const destinationState = await folderState(destination);
  if (destinationState !== "missing" && destinationState !== "empty") {
    throw new Error(`The folder ${path.relative(options.projectPath, destination)} already exists and is not empty.`);
  }
  if (options.selection.setup === "template") {
    await pullTemplateResource(options.kind, options.selection, destination, options.catalog, options.context, options.signal);
  } else if (options.selection.setup === "git") {
    await cloneResourceRepository(options.selection, destination, options.signal);
  } else {
    await mkdir(destination, { recursive: true });
  }
  return options.kind === "site"
    ? siteConfig(options.selection, options.catalog)
    : functionConfig(options.selection, options.catalog);
}

async function pullTemplateResource(
  kind: "site" | "function",
  selection: ResourceSelection,
  destination: string,
  catalog: Awaited<ReturnType<typeof loadTemplateCatalog>> | undefined,
  context: { endpoint: string; projectId: string; projectName: string },
  signal: AbortSignal,
): Promise<void> {
  if (!catalog) {
    throw new Error("The template catalog is not loaded.");
  }
  if (kind === "site") {
    const template = catalog.siteTemplates.find((item) => item.key === selection.templateKey);
    const framework = template
      ? frameworkForPlatform(template, selection.platformKey) ?? template.frameworks[0]
      : undefined;
    if (!template || !framework) {
      throw new Error("The selected site template is not available.");
    }
    await pullRepository({
      owner: template.providerOwner,
      repository: template.providerRepositoryId,
      version: template.providerVersion,
      rootDirectory: framework.providerRootDirectory,
      destination,
      signal,
    });
    await writeTemplateEnvironment(destination, template.variables, context);
    return;
  }
  const template = catalog.functionTemplates.find((item) => item.id === selection.templateKey);
  const runtime = template?.runtimes.find((item) => item.name === selection.runtime) ?? template?.runtimes[0];
  if (!template || !runtime) {
    throw new Error("The selected function template is not available.");
  }
  await pullRepository({
    owner: template.providerOwner,
    repository: template.providerRepositoryId,
    version: template.providerVersion,
    rootDirectory: runtime.providerRootDirectory,
    destination,
    signal,
  });
  await writeTemplateEnvironment(destination, template.variables, context);
}

function siteConfig(
  selection: ResourceSelection,
  catalog: Awaited<ReturnType<typeof loadTemplateCatalog>> | undefined,
): Record<string, unknown> {
  const template = catalog?.siteTemplates.find((item) => item.key === selection.templateKey);
  const framework = template
    ? frameworkForPlatform(template, selection.platformKey) ?? template.frameworks[0]
    : undefined;
  const relativePath = `sites/${selection.id}`;
  if (selection.setup === "template" && framework) {
    return {
      $id: selection.id,
      name: selection.name,
      framework: framework.key,
      adapter: framework.adapter,
      buildRuntime: framework.buildRuntime,
      installCommand: framework.installCommand,
      buildCommand: framework.buildCommand,
      outputDirectory: framework.outputDirectory,
      fallbackFile: framework.fallbackFile,
      timeout: 30,
      logging: true,
      path: relativePath,
    };
  }
  return {
    $id: selection.id,
    name: selection.name,
    framework: "other",
    adapter: "static",
    installCommand: "npm install",
    buildCommand: "",
    outputDirectory: ".",
    fallbackFile: "",
    timeout: 30,
    logging: true,
    path: relativePath,
  };
}

function functionConfig(
  selection: ResourceSelection,
  catalog: Awaited<ReturnType<typeof loadTemplateCatalog>> | undefined,
): Record<string, unknown> {
  const template = catalog?.functionTemplates.find((item) => item.id === selection.templateKey);
  const runtime = template?.runtimes.find((item) => item.name === selection.runtime) ?? template?.runtimes[0];
  const relativePath = `functions/${selection.id}`;
  if (selection.setup === "template" && template && runtime) {
    return {
      $id: selection.id,
      name: selection.name,
      runtime: runtime.name,
      entrypoint: runtime.entrypoint,
      commands: runtime.commands || "npm install",
      path: relativePath,
      timeout: template.timeout,
      execute: template.permissions.length > 0 ? template.permissions : ["any"],
      enabled: true,
      logging: true,
      events: [],
      schedule: "",
    };
  }
  return {
    $id: selection.id,
    name: selection.name,
    runtime: "node-22",
    entrypoint: "main.ts",
    commands: "npm install",
    path: relativePath,
    timeout: 15,
    execute: ["any"],
    enabled: true,
    logging: true,
    events: [],
    schedule: "",
  };
}

async function cloneResourceRepository(
  selection: ResourceSelection,
  destination: string,
  signal: AbortSignal,
): Promise<void> {
  const remoteUrl = assertSafeRemoteUrl(selection.repository);
  await mkdir(path.dirname(destination), { recursive: true });
  try {
    await runCommand("git", ["clone", remoteUrl, destination], { signal });
  } catch (error) {
    await rm(destination, { recursive: true, force: true });
    throw error;
  }
}

function resourceDirectory(projectPath: string, kind: "site" | "function", selection: ResourceSelection): string {
  const relativePath = `${kind === "site" ? "sites" : "functions"}/${selection.id}`;
  const target = path.resolve(projectPath, relativePath);
  const relative = path.relative(projectPath, target);
  if (relative.startsWith("..") || path.isAbsolute(relative) || relative.length === 0) {
    throw new Error("The root is outside the project.");
  }
  return target;
}

async function readProjectConfig(projectPath: string): Promise<Record<string, unknown>> {
  const configPath = path.join(projectPath, "appwrite.config.json");
  if (!(await pathExists(configPath))) {
    return { sites: [], functions: [], tablesDB: [], tables: [] };
  }
  const parsed = JSON.parse(await readFile(configPath, "utf8")) as unknown;
  return asRecord(parsed) ?? { sites: [], functions: [], tablesDB: [], tables: [] };
}

function resourceIds(config: Record<string, unknown>, key: "sites" | "functions"): Set<string> {
  const rows = Array.isArray(config[key]) ? config[key] : [];
  return new Set(rows.flatMap((row) => {
    const record = asRecord(row);
    const id = record && typeof record.$id === "string" ? record.$id : "";
    return id ? [id] : [];
  }));
}

function appendResource(config: Record<string, unknown>, key: "sites" | "functions", entry: Record<string, unknown>): void {
  const rows = Array.isArray(config[key]) ? config[key] : [];
  config[key] = [...rows, entry];
}

async function ensureGitignore(projectPath: string): Promise<void> {
  const gitignorePath = path.join(projectPath, ".gitignore");
  if (!(await pathExists(gitignorePath))) {
    await writeFile(gitignorePath, "node_modules/\ndist/\n.env\n.DS_Store\n", "utf8");
  }
}

function assertRepositoryName(value: string): void {
  if (!/^[A-Za-z0-9._-]+$/.test(value)) {
    throw new Error("The template repository is invalid.");
  }
}
