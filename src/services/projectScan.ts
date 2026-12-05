import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import type { ProjectScan } from "../protocol.js";

const MAX_PARENT_LEVELS = 8;
const MAX_SCAN_DEPTH = 3;
const MAX_FOUND = 200;
const SKIPPED_FOLDERS = new Set(["node_modules", "dist", "build", "out", "vendor", "target", "__pycache__"]);

/** Whether a folder itself holds a Git repository and/or an appwrite.config.json. */
export async function detectKinds(folder: string): Promise<{ git: boolean; appwrite: boolean }> {
  const [git, appwrite] = await Promise.all([
    stat(path.join(folder, ".git")).then(() => true, () => false),
    stat(path.join(folder, "appwrite.config.json")).then((info) => info.isFile(), () => false),
  ]);
  return { git, appwrite };
}

/**
 * Finds every folder below `root` (and `root` itself) that is a project: it holds a Git repository
 * or an appwrite.config.json. A folder that is a project is not searched further.
 */
export async function findProjects(root: string): Promise<ProjectScan[]> {
  const found: string[] = [];
  const visit = async (folder: string, depth: number): Promise<void> => {
    if (found.length >= MAX_FOUND) {
      return;
    }
    const kinds = await detectKinds(folder);
    if (kinds.git || kinds.appwrite) {
      found.push(folder);
      return;
    }
    if (depth >= MAX_SCAN_DEPTH) {
      return;
    }
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      if (entry.isDirectory() && !entry.name.startsWith(".") && !SKIPPED_FOLDERS.has(entry.name)) {
        await visit(path.join(folder, entry.name), depth + 1);
      }
    }
  };
  if (!path.isAbsolute(root) || !(await isDirectory(root))) {
    return [];
  }
  await visit(root, 0);
  return Promise.all(found.map((folder) => scanProjectFolder(folder)));
}

/** Looks in a folder for a Git repository and an appwrite.config.json, without changing anything. */
export async function scanProjectFolder(folder: string): Promise<ProjectScan> {
  const empty: ProjectScan = {
    path: folder,
    exists: false,
    name: path.basename(folder),
    git: { found: false, root: "", remote: "", branch: "" },
    appwrite: { found: false, error: "", projectId: "", projectName: "", endpoint: "", organizationId: "", sites: 0, functions: 0 },
  };
  if (!path.isAbsolute(folder) || !(await isDirectory(folder))) {
    return empty;
  }
  const [git, appwrite] = await Promise.all([scanGit(folder), scanAppwrite(folder)]);
  return { path: folder, exists: true, name: appwrite.projectName || empty.name, git, appwrite };
}

async function scanGit(folder: string): Promise<ProjectScan["git"]> {
  let directory = folder;
  for (let level = 0; level <= MAX_PARENT_LEVELS; level += 1) {
    const marker = path.join(directory, ".git");
    const info = await stat(marker).catch(() => undefined);
    if (info?.isDirectory()) {
      return {
        found: true,
        root: directory,
        remote: await readRemote(marker),
        branch: await readBranch(marker),
      };
    }
    if (info?.isFile()) {
      // A worktree or submodule: the repository itself lives elsewhere.
      return { found: true, root: directory, remote: "", branch: "" };
    }
    const parent = path.dirname(directory);
    if (parent === directory) {
      break;
    }
    directory = parent;
  }
  return { found: false, root: "", remote: "", branch: "" };
}

async function readRemote(gitDirectory: string): Promise<string> {
  try {
    const config = await readFile(path.join(gitDirectory, "config"), "utf8");
    return config.match(/\[remote "origin"\][^[]*?url\s*=\s*(\S+)/)?.[1] ?? "";
  } catch {
    return "";
  }
}

async function readBranch(gitDirectory: string): Promise<string> {
  try {
    const head = await readFile(path.join(gitDirectory, "HEAD"), "utf8");
    return head.match(/^ref:\s*refs\/heads\/(\S+)/)?.[1] ?? "";
  } catch {
    return "";
  }
}

async function scanAppwrite(folder: string): Promise<ProjectScan["appwrite"]> {
  const result: ProjectScan["appwrite"] = { found: false, error: "", projectId: "", projectName: "", endpoint: "", organizationId: "", sites: 0, functions: 0 };
  let text: string;
  try {
    text = await readFile(path.join(folder, "appwrite.config.json"), "utf8");
  } catch {
    return result;
  }
  result.found = true;
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ...result, error: "appwrite.config.json does not contain an object." };
    }
    const read = (key: string): string => (typeof parsed[key] === "string" ? parsed[key] : "");
    return {
      ...result,
      projectId: read("projectId"),
      projectName: read("projectName"),
      endpoint: read("endpoint"),
      organizationId: read("organizationId"),
      sites: Array.isArray(parsed.sites) ? parsed.sites.length : 0,
      functions: Array.isArray(parsed.functions) ? parsed.functions.length : 0,
    };
  } catch {
    return { ...result, error: "appwrite.config.json is not valid JSON." };
  }
}

async function isDirectory(target: string): Promise<boolean> {
  return stat(target).then((info) => info.isDirectory(), () => false);
}
