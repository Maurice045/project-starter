import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { runCommand } from "./cliEnv.js";
import { pathExists } from "./fsUtil.js";

const PULLS = [
  ["pull", "table", "--all", "--force"],
  ["pull", "bucket", "--all", "--force"],
  ["pull", "site", "--all", "--force", "--no-code"],
  ["pull", "function", "--all", "--force", "--no-code"],
] as const;

export async function readLocalConfig(projectPath: string): Promise<Record<string, unknown>> {
  const configPath = path.join(projectPath, "appwrite.config.json");
  if (!(await pathExists(configPath))) {
    throw new Error("appwrite.config.json is missing.");
  }
  const parsed = JSON.parse(await readFile(configPath, "utf8")) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("appwrite.config.json is invalid.");
  }
  const config = parsed as Record<string, unknown>;
  if (typeof config.projectId !== "string" || config.projectId.length === 0) {
    throw new Error("Link an Appwrite project first.");
  }
  return config;
}

export async function pullRemoteConfig(local: Record<string, unknown>): Promise<Record<string, unknown>> {
  const directory = await mkdtemp(path.join(tmpdir(), "appwrite-align-"));
  const configPath = path.join(directory, "appwrite.config.json");
  const seed = {
    ...local,
    tablesDB: [],
    tables: [],
    buckets: [],
    sites: [],
    functions: [],
  };
  try {
    await writeFile(configPath, `${JSON.stringify(seed, null, 4)}\n`, "utf8");
    for (const args of PULLS) {
      await runCommand("appwrite", [...args, "--config-file", configPath], { cwd: directory, timeoutMs: 180_000 });
    }
    const parsed = JSON.parse(await readFile(configPath, "utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("The fetched Appwrite config is invalid.");
    }
    return parsed as Record<string, unknown>;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
