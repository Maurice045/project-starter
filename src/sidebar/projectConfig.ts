import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathExists } from "../services/fsUtil.js";

export interface ResourceSummary {
  id: string;
  name: string;
  path: string;
  outputDirectory: string;
  fallbackFile: string;
  installCommand: string;
  buildCommand: string;
  command: string;
  entrypoint: string;
  providerRepositoryId: string;
  providerOwner: string;
  providerBranch: string;
  providerRootDirectory: string;
  gitRemote: string;
  gitLinked: boolean;
}

export interface ProjectSettings {
  projectName: string;
  projectId: string;
  endpoint: string;
  organizationId: string;
  gitRemote: string;
  sites: ResourceSummary[];
  functions: ResourceSummary[];
}

export async function readProjectSettings(projectPath: string, gitRemote = ""): Promise<ProjectSettings> {
  const config = await readConfig(projectPath);
  return {
    projectName: text(config.projectName) || path.basename(projectPath),
    projectId: text(config.projectId),
    endpoint: text(config.endpoint),
    organizationId: text(config.organizationId),
    gitRemote,
    sites: await resources(projectPath, config.sites),
    functions: await resources(projectPath, config.functions),
  };
}

export async function updateProjectName(projectPath: string, projectName: string): Promise<void> {
  const config = await readConfig(projectPath);
  config.projectName = projectName;
  await writeConfig(projectPath, config);
}

export async function updateResourceSettings(
  projectPath: string,
  kind: "sites" | "functions",
  id: string,
  fields: { name: string; outputDirectory: string; fallbackFile: string; installCommand: string; buildCommand: string; command: string },
): Promise<void> {
  const config = await readConfig(projectPath);
  const list = Array.isArray(config[kind]) ? config[kind] as Array<Record<string, unknown>> : [];
  const resource = list.find((item) => item.$id === id);
  if (!resource) {
    throw new Error(`Resource ${id} was not found.`);
  }
  resource.name = fields.name;
  if (kind === "sites") {
    resource.outputDirectory = fields.outputDirectory;
    resource.fallbackFile = fields.fallbackFile;
    resource.installCommand = fields.installCommand;
    resource.buildCommand = fields.buildCommand;
  } else {
    resource.commands = fields.command;
  }
  config[kind] = list;
  await writeConfig(projectPath, config);
}

/** Removes a site or function from appwrite.config.json and returns its configured folder ("" when none). */
export async function removeResourceFromConfig(projectPath: string, kind: "sites" | "functions", id: string): Promise<string> {
  const config = await readConfig(projectPath);
  const list = Array.isArray(config[kind]) ? config[kind] as Array<Record<string, unknown>> : [];
  const resource = list.find((item) => item.$id === id);
  if (resource) {
    config[kind] = list.filter((item) => item !== resource);
    await writeConfig(projectPath, config);
  }
  return text(resource?.path);
}

/** Sets the root directory (and, for functions, the entrypoint) of a Git-linked site or function in appwrite.config.json. */
export async function updateGitSettings(
  projectPath: string,
  kind: "sites" | "functions",
  id: string,
  fields: { rootDirectory: string; entrypoint: string },
): Promise<void> {
  const rootDirectory = fields.rootDirectory.trim() || "./";
  if (rootDirectory.split(/[\\/]/).includes("..") || rootDirectory.startsWith("/")) {
    throw new Error("Use a root directory inside the repository, for example ./ or apps/web.");
  }
  const entrypoint = fields.entrypoint.trim();
  if (kind === "functions" && !entrypoint) {
    throw new Error("Enter an entrypoint, for example src/main.js.");
  }
  const config = await readConfig(projectPath);
  const list = Array.isArray(config[kind]) ? config[kind] as Array<Record<string, unknown>> : [];
  const resource = list.find((item) => item.$id === id);
  if (!resource) {
    throw new Error(`Resource ${id} was not found.`);
  }
  if (text(resource.providerRepositoryId).length === 0) {
    throw new Error("This resource is not linked to a Git repository.");
  }
  resource.providerRootDirectory = rootDirectory;
  if (kind === "functions") {
    resource.entrypoint = entrypoint;
  }
  config[kind] = list;
  await writeConfig(projectPath, config);
}

async function resources(projectPath: string, value: unknown): Promise<ResourceSummary[]> {
  if (!Array.isArray(value)) {
    return [];
  }
  const summaries: ResourceSummary[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const record = item as Record<string, unknown>;
    const id = text(record.$id);
    if (!id) {
      continue;
    }
    const providerRepositoryId = text(record.providerRepositoryId);
    const providerOwner = text(record.providerOwner);
    const providerBranch = text(record.providerBranch);
    const providerRootDirectory = text(record.providerRootDirectory);
    const resourcePath = text(record.path);
    const gitRemote = resourcePath ? await readOrigin(path.join(projectPath, resourcePath)) : "";
    summaries.push({
      id,
      name: text(record.name) || id,
      path: resourcePath,
      outputDirectory: text(record.outputDirectory),
      fallbackFile: text(record.fallbackFile),
      installCommand: text(record.installCommand),
      buildCommand: text(record.buildCommand),
      command: text(record.commands),
      entrypoint: text(record.entrypoint),
      providerRepositoryId,
      providerOwner,
      providerBranch,
      providerRootDirectory,
      gitRemote,
      gitLinked: Boolean(providerRepositoryId || providerOwner || providerBranch || providerRootDirectory || gitRemote),
    });
  }
  return summaries;
}

async function readOrigin(directory: string): Promise<string> {
  try {
    const config = await readFile(path.join(directory, ".git", "config"), "utf8");
    return config.match(/\[remote "origin"\][^\[]*url\s*=\s*(\S+)/)?.[1] ?? "";
  } catch {
    return "";
  }
}

async function readConfig(projectPath: string): Promise<Record<string, unknown>> {
  const configPath = path.join(projectPath, "appwrite.config.json");
  if (!(await pathExists(configPath))) {
    return {};
  }
  const parsed = JSON.parse(await readFile(configPath, "utf8")) as unknown;
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
}

async function writeConfig(projectPath: string, config: Record<string, unknown>): Promise<void> {
  await writeFile(path.join(projectPath, "appwrite.config.json"), `${JSON.stringify(config, null, 4)}\n`, "utf8");
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}
