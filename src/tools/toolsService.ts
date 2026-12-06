import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ProjectScan } from "../protocol.js";
import { serializeConfig } from "../services/appwriteConfig.js";
import { createAppwriteProject, loadAppwriteSnapshot, type CreatedAppwriteProject } from "../services/appwriteService.js";
import { pullExistingProject, detectRepositoryProject } from "../services/sourceFlows.js";
import { cloneRepository, configureGitRepository, githubSlug, loadGithubSnapshot } from "../services/gitService.js";
import { formatCommandError } from "../services/errors.js";
import { pathExists } from "../services/fsUtil.js";
import { scanProjectFolder } from "../services/projectScan.js";
import type { CreatedProject } from "../sidebar/projectStore.js";

export type ToolId = "githubImport" | "appwriteImport" | "appwriteCreate" | "gitCreate";

export interface ToolItem {
  key: string;
  label: string;
  detail: string;
  group: string;
  data: Record<string, string>;
}

export interface ToolOption {
  name: string;
  label: string;
  value: string;
  choices: Array<{ value: string; label: string }>;
}

export interface ToolList {
  items: ToolItem[];
  options: ToolOption[];
  /** Shown above the list, for example why it is empty. */
  message: string;
}

export interface ToolResult {
  label: string;
  ok: boolean;
  message: string;
}

export interface ToolContext {
  projects: readonly CreatedProject[];
  root: string;
  add: (project: CreatedProject) => Promise<void>;
  signal?: AbortSignal;
}

export type ToolProgress = (done: number, total: number, label: string) => void;

/** A name that is safe as one folder name: no separators or reserved characters. */
export function folderName(value: string): string {
  const cleaned = value.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-").replace(/\s+/g, " ").trim().replace(/^\.+/, "").replace(/[. ]+$/, "");
  return cleaned || "project";
}

/** The folder for a project below the root, grouped in a folder per owner or organisation. */
export function groupedFolder(root: string, group: string, name: string): string {
  const target = path.resolve(root, folderName(group), folderName(name));
  const relative = path.relative(path.resolve(root), target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("The folder would be outside the project root folder.");
  }
  return target;
}

function normalizeEndpoint(endpoint: string): string {
  return endpoint.trim().replace(/\/+$/, "").toLowerCase();
}

async function scanAll(projects: readonly CreatedProject[]): Promise<Array<{ project: CreatedProject; scan: ProjectScan }>> {
  return Promise.all(projects.map(async (project) => ({ project, scan: await scanProjectFolder(project.path) })));
}

export async function listGithubImport(ctx: ToolContext): Promise<ToolList> {
  const snapshot = await loadGithubSnapshot(ctx.signal, 1000);
  if (!snapshot.installed || !snapshot.loggedIn) {
    return { items: [], options: [], message: snapshot.message || "Sign in to GitHub first (Accounts)." };
  }
  const local = await scanAll(ctx.projects);
  const slugs = new Set(local.map(({ scan }) => githubSlug(scan.git.remote).toLowerCase()).filter((slug) => slug));
  const items: ToolItem[] = [];
  for (const repo of snapshot.repos) {
    const [owner = "", name = ""] = repo.nameWithOwner.split("/");
    if (!owner || !name || slugs.has(repo.nameWithOwner.toLowerCase())) {
      continue;
    }
    const target = groupedFolder(ctx.root, owner, name);
    if (await pathExists(target)) {
      continue;
    }
    items.push({ key: repo.nameWithOwner, label: name, detail: target, group: owner, data: { url: repo.sshUrl, owner, name } });
  }
  return { items: sortItems(items), options: [], message: items.length === 0 ? "Every GitHub repository is already present locally." : "" };
}

export async function runGithubImport(ctx: ToolContext, items: readonly ToolItem[], progress: ToolProgress): Promise<ToolResult[]> {
  const results: ToolResult[] = [];
  for (const [index, item] of items.entries()) {
    progress(index, items.length, item.group + "/" + item.label);
    const target = groupedFolder(ctx.root, item.data.owner ?? "", item.data.name ?? "");
    let created = false;
    try {
      if ((await pathExists(target)) && (await readdir(target)).length > 0) {
        throw new Error("The folder already exists and is not empty.");
      }
      await mkdir(target, { recursive: true });
      created = true;
      await cloneRepository(target, item.data.url ?? "", ctx.signal);
      const linked = await detectRepositoryProject(target, item.data.name ?? "", () => undefined);
      await ctx.add({ name: item.data.name ?? item.label, path: target, createdAt: new Date().toISOString(), ...linked });
      results.push({ label: item.group + "/" + item.label, ok: true, message: linked.projectId ? `Cloned and linked to Appwrite project ${linked.projectId}.` : "Cloned." });
    } catch (error) {
      if (created) {
        await rm(target, { recursive: true, force: true }).catch(() => undefined);
      }
      results.push({ label: item.group + "/" + item.label, ok: false, message: formatCommandError(error) });
    }
  }
  return results;
}

export async function listAppwriteImport(ctx: ToolContext): Promise<ToolList> {
  const snapshot = await loadAppwriteSnapshot(ctx.signal);
  if (!snapshot.installed || !snapshot.loggedIn) {
    return { items: [], options: [], message: snapshot.message || "Sign in to Appwrite first (Accounts)." };
  }
  const local = await scanAll(ctx.projects);
  const ids = new Set(local.flatMap(({ project, scan }) => [project.projectId, scan.appwrite.projectId]).filter((id) => id));
  const items: ToolItem[] = [];
  for (const project of snapshot.projects) {
    if (ids.has(project.id)) {
      continue;
    }
    const group = project.organizationName || project.organizationId || "Appwrite";
    const target = groupedFolder(ctx.root, group, project.name || project.id);
    if (await pathExists(target)) {
      continue;
    }
    items.push({
      key: project.id,
      label: project.name || project.id,
      detail: target,
      group,
      data: { id: project.id, name: project.name || project.id, endpoint: project.endpoint || snapshot.endpoint, organizationId: project.organizationId, organization: group },
    });
  }
  return { items: sortItems(items), options: [], message: items.length === 0 ? "Every Appwrite project is already present locally." : "" };
}

export async function runAppwriteImport(ctx: ToolContext, items: readonly ToolItem[], progress: ToolProgress): Promise<ToolResult[]> {
  const results: ToolResult[] = [];
  for (const [index, item] of items.entries()) {
    const label = item.group + "/" + item.label;
    progress(index, items.length, label);
    const target = groupedFolder(ctx.root, item.data.organization ?? "", item.data.name ?? "");
    let created = false;
    try {
      if ((await pathExists(target)) && (await readdir(target)).length > 0) {
        throw new Error("The folder already exists and is not empty.");
      }
      await mkdir(target, { recursive: true });
      created = true;
      const linked = { projectId: item.data.id ?? "", endpoint: item.data.endpoint ?? "", organizationId: item.data.organizationId ?? "" };
      await pullExistingProject({
        projectPath: target,
        projectName: item.data.name ?? item.label,
        linked,
        signal: ctx.signal ?? new AbortController().signal,
        report: () => undefined,
        setStep: () => undefined,
      });
      await ctx.add({ name: item.data.name ?? item.label, path: target, createdAt: new Date().toISOString(), ...linked });
      results.push({ label, ok: true, message: "Initialised with its sites and functions." });
    } catch (error) {
      if (created) {
        await rm(target, { recursive: true, force: true }).catch(() => undefined);
      }
      results.push({ label, ok: false, message: formatCommandError(error) });
    }
  }
  return results;
}

export async function listAppwriteCreate(ctx: ToolContext): Promise<ToolList> {
  const snapshot = await loadAppwriteSnapshot(ctx.signal);
  if (!snapshot.installed || !snapshot.loggedIn) {
    return { items: [], options: [], message: snapshot.message || "Sign in to Appwrite first (Accounts)." };
  }
  const remote = new Set(snapshot.projects.map((project) => project.id));
  const current = normalizeEndpoint(snapshot.endpoint);
  const items: ToolItem[] = [];
  for (const { project, scan } of await scanAll(ctx.projects)) {
    const id = scan.appwrite.projectId;
    if (!scan.exists || !scan.appwrite.found || scan.appwrite.error || !id || remote.has(id)) {
      continue;
    }
    const endpoint = normalizeEndpoint(scan.appwrite.endpoint);
    if (endpoint && current && endpoint !== current) {
      continue;
    }
    items.push({
      key: project.path,
      label: scan.appwrite.projectName || project.name,
      detail: `${id} · ${project.path}`,
      group: "Missing in Appwrite",
      data: { id, name: scan.appwrite.projectName || project.name, organizationId: scan.appwrite.organizationId },
    });
  }
  const orgs = snapshot.organizations.map((org) => ({ value: org.id, label: org.name || org.id }));
  return {
    items: sortItems(items),
    options: orgs.length > 0 ? [{ name: "organizationId", label: "Organization when the original is not available", value: orgs[0]?.value ?? "", choices: orgs }] : [],
    message: items.length === 0 ? `Every local Appwrite project exists on ${snapshot.endpoint || "the signed-in endpoint"}.` : `Signed in on ${snapshot.endpoint}. These local projects do not exist there (anymore).`,
  };
}

export async function runAppwriteCreate(ctx: ToolContext, items: readonly ToolItem[], options: Record<string, string>, knownOrganizations: ReadonlySet<string>, progress: ToolProgress): Promise<ToolResult[]> {
  const results: ToolResult[] = [];
  for (const [index, item] of items.entries()) {
    progress(index, items.length, item.label);
    const original = item.data.organizationId ?? "";
    const organizationId = original && knownOrganizations.has(original) ? original : options.organizationId ?? "";
    try {
      if (!organizationId) {
        throw new Error("No organization to create the project in.");
      }
      const created = await createAppwriteProject(item.data.name ?? item.label, item.data.id ?? "", organizationId, ctx.signal);
      // The local config and the list must point at the endpoint the project now lives on.
      await linkLocalProject(ctx, item.key, created);
      results.push({ label: item.label, ok: true, message: `Created ${created.projectId} in organization ${created.organizationId || organizationId} on ${created.endpoint}.` });
    } catch (error) {
      results.push({ label: item.label, ok: false, message: formatCommandError(error) });
    }
  }
  return results;
}

export async function listGitCreate(ctx: ToolContext): Promise<ToolList> {
  const snapshot = await loadGithubSnapshot(ctx.signal, 1);
  if (!snapshot.installed || !snapshot.loggedIn) {
    return { items: [], options: [], message: snapshot.message || "Sign in to GitHub first (Accounts)." };
  }
  const items: ToolItem[] = [];
  for (const { project, scan } of await scanAll(ctx.projects)) {
    if (!scan.exists || scan.git.found) {
      continue;
    }
    items.push({ key: project.path, label: project.name, detail: project.path, group: "Without a Git repository", data: { path: project.path, repo: folderName(path.basename(project.path)) } });
  }
  const owners = snapshot.accounts.map((account) => ({ value: account.login, label: account.kind === "org" ? `${account.login} (organization)` : account.login }));
  return {
    items: sortItems(items),
    options: [
      { name: "owner", label: "Owner", value: owners[0]?.value ?? "", choices: owners },
      { name: "visibility", label: "Visibility", value: "private", choices: [{ value: "private", label: "Private" }, { value: "public", label: "Public" }] },
    ],
    message: items.length === 0 ? "Every listed project already has a Git repository." : "Each repository is named after its folder. The files are committed and pushed to main; a .gitignore (with .env) is added when there is none.",
  };
}

export async function runGitCreate(ctx: ToolContext, items: readonly ToolItem[], options: Record<string, string>, progress: ToolProgress): Promise<ToolResult[]> {
  const results: ToolResult[] = [];
  for (const [index, item] of items.entries()) {
    progress(index, items.length, item.label);
    try {
      const projectPath = item.data.path ?? "";
      const ignore = path.join(projectPath, ".gitignore");
      if (!(await pathExists(ignore))) {
        await writeFile(ignore, "node_modules/\ndist/\n.env\n.env.*\n.DS_Store\n", "utf8");
      }
      const message = await configureGitRepository(projectPath, item.label, {
        mode: "new",
        owner: options.owner ?? "",
        repoName: item.data.repo ?? item.label,
        visibility: options.visibility === "public" ? "public" : "private",
      }, ctx.signal);
      results.push({ label: item.label, ok: true, message });
    } catch (error) {
      results.push({ label: item.label, ok: false, message: formatCommandError(error) });
    }
  }
  return results;
}

async function linkLocalProject(ctx: ToolContext, projectPath: string, created: CreatedAppwriteProject): Promise<void> {
  const configPath = path.join(projectPath, "appwrite.config.json");
  const config = JSON.parse(await readFile(configPath, "utf8")) as Record<string, unknown>;
  config.endpoint = created.endpoint;
  if (created.organizationId) {
    config.organizationId = created.organizationId;
  }
  await writeFile(configPath, serializeConfig(config), "utf8");
  const known = ctx.projects.find((project) => project.path === projectPath);
  if (known) {
    await ctx.add({ ...known, projectId: created.projectId, endpoint: created.endpoint, organizationId: created.organizationId || known.organizationId });
  }
}

function sortItems(items: ToolItem[]): ToolItem[] {
  return items.sort((left, right) => left.group.localeCompare(right.group, undefined, { sensitivity: "base" }) || left.label.localeCompare(right.label, undefined, { sensitivity: "base" }));
}
