import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { serializeConfig } from "./appwriteConfig.js";
import { readLocalConfig } from "./alignRemote.js";
import { runCommand } from "./cliEnv.js";
import { asRecord, extractJson, readString } from "./jsonOutput.js";

type Group = "sites" | "functions";
type Rec = Record<string, unknown>;

const list = (config: Rec, key: string): Rec[] => (Array.isArray(config[key]) ? (config[key] as unknown[]).filter((item): item is Rec => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : []);
const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** Pushes the local settings and code of one site or function to Appwrite and starts a deployment. */
export async function pushResource(projectPath: string, group: Group, id: string, signal?: AbortSignal): Promise<void> {
  const kind = group === "sites" ? "site" : "function";
  await runCommand("appwrite", ["push", kind, `--${kind}-id`, id, "--force", "--no-logs", "-A"], { cwd: projectPath, timeoutMs: 600_000, signal });
}

/**
 * Pulls one site or function from Appwrite into the project: its settings go into appwrite.config.json and
 * its latest code into its folder (not for a resource that deploys through Git: only its settings are taken over). The CLI can only pull all of a kind, so that happens in a temporary
 * folder and only the chosen resource is copied over; files that only exist locally are kept.
 */
export async function pullResource(projectPath: string, group: Group, id: string, options: { code: boolean } = { code: true }, signal?: AbortSignal): Promise<void> {
  const kind = group === "sites" ? "site" : "function";
  const local = await readLocalConfig(projectPath);
  const own = list(local, group).find((item) => text(item.$id) === id);
  if (own && !text(own.path)) {
    throw new Error(`${id} has no folder in appwrite.config.json.`);
  }
  const directory = await mkdtemp(path.join(tmpdir(), "appwrite-pull-"));
  try {
    const configPath = path.join(directory, "appwrite.config.json");
    await writeFile(configPath, serializeConfig({ ...local, sites: [], functions: [] }), "utf8");
    await runCommand("appwrite", ["pull", kind, "--all", "--force", ...(options.code ? [] : ["--no-code"]), "--config-file", configPath], { cwd: directory, timeoutMs: 600_000, signal });
    const pulled = JSON.parse(await readFile(configPath, "utf8")) as Rec;
    const remote = list(pulled, group).find((item) => text(item.$id) === id);
    if (!remote) {
      throw new Error(`${id} was not found in Appwrite.`);
    }
    const source = path.resolve(directory, text(remote.path));
    const target = path.resolve(projectPath, text(own?.path) || text(remote.path));
    if (path.relative(projectPath, target).startsWith("..") || path.relative(directory, source).startsWith("..")) {
      throw new Error("The folder is outside the project.");
    }
    if (options.code) {
      await cp(source, target, { recursive: true, force: true }).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") {
          throw error;
        }
      });
    }
    if (own) {
      for (const [key, value] of Object.entries(remote)) {
        if (key !== "path") {
          own[key] = value;
        }
      }
    } else {
      // Not in the project yet: it is added to the config with the folder the CLI chose.
      local[group] = [...list(local, group), remote];
    }
    await writeFile(path.join(projectPath, "appwrite.config.json"), serializeConfig(local), "utf8");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** The sites or functions that exist in Appwrite, as id and name. */
export async function listRemoteResources(projectPath: string, group: Group, signal?: AbortSignal): Promise<Array<{ id: string; name: string }>> {
  const result = await runCommand("appwrite", [group, "list", "--limit", "100", "--json"], { cwd: projectPath, signal });
  const parsed = extractJson(result.stdout);
  const payload = asRecord(parsed);
  const items = Array.isArray(parsed) ? parsed : Array.isArray(payload?.[group]) ? payload[group] as unknown[] : [];
  return items.flatMap((item) => {
    const record = asRecord(item);
    const id = record ? readString(record, "$id") : "";
    return record && id ? [{ id, name: readString(record, "name") || id }] : [];
  });
}
