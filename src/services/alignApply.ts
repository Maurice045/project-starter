import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { serializeConfig } from "./appwriteConfig.js";
import { runCommand } from "./cliEnv.js";
import {
  applyConfigChoices,
  type AlignAction,
  type AlignDiff,
  type AlignKind,
} from "./alignDiff.js";

const SCHEMA: AlignKind[] = ["database", "table", "column", "index"];

export async function executeAlign(
  projectPath: string,
  local: Record<string, unknown>,
  remote: Record<string, unknown>,
  diffs: AlignDiff[],
  choices: Record<string, AlignAction>,
  /** Differences that were not chosen: they must not be pushed along when a table or bucket is pushed. */
  unchosen: readonly AlignDiff[] = [],
): Promise<void> {
  for (const diff of diffs) {
    const choice = choices[diff.id];
    if (choice !== "config" && choice !== "appwrite") {
      throw new Error(`Choose a correctie voor ${diff.title}.`);
    }
    if (choice === "appwrite" && diff.appwriteBlocked && diff.presence !== "changed") {
      throw new Error(`${diff.title} has a Git link and does not exist in Appwrite yet. Create it in Appwrite and connect the repository there.`);
    }
  }
  const desired = applyConfigChoices(local, remote, diffs, choices);
  await applyRemote(projectPath, pushView(desired, remote, unchosen), remote, diffs, choices);
  await writeFile(path.join(projectPath, "appwrite.config.json"), serializeConfig(desired), "utf8");
}

/** The config that is pushed: the desired one, with every unchosen difference kept at its Appwrite value. */
function pushView(desired: Record<string, unknown>, remote: Record<string, unknown>, unchosen: readonly AlignDiff[]): Record<string, unknown> {
  let view = desired;
  for (const diff of unchosen) {
    try {
      view = applyConfigChoices(view, remote, [diff], { [diff.id]: "config" });
    } catch {
      // A difference that cannot be applied on its own (for example a column of a removed table) is left out.
    }
  }
  return view;
}

async function applyRemote(
  projectPath: string,
  toPush: Record<string, unknown>,
  remote: Record<string, unknown>,
  diffs: AlignDiff[],
  choices: Record<string, AlignAction>,
): Promise<void> {
  const selected = (kind: AlignKind): AlignDiff[] => diffs.filter((diff) => diff.kind === kind && diff.presence === "remote-only" && choices[diff.id] === "appwrite");
  for (const diff of selected("index")) {
    await cli(["tablesdb", "delete-index", "--database-id", diff.databaseId, "--table-id", diff.tableId, "--key", diff.resourceId, "--force"], projectPath);
  }
  for (const diff of selected("column")) {
    await cli(["tablesdb", "delete-column", "--database-id", diff.databaseId, "--table-id", diff.tableId, "--key", diff.resourceId, "--force"], projectPath);
  }
  for (const diff of selected("table")) {
    if (databaseRemoved(diff, diffs, choices)) {
      continue;
    }
    await cli(["tablesdb", "delete-table", "--database-id", diff.databaseId, "--table-id", diff.resourceId, "--force"], projectPath);
  }
  for (const diff of selected("database")) {
    for (const table of records(remote, "tables").filter((item) => text(item.databaseId) === diff.resourceId)) {
      await cli(["tablesdb", "delete-table", "--database-id", diff.resourceId, "--table-id", text(table.$id), "--force"], projectPath);
    }
    await cli(["tablesdb", "delete", "--database-id", diff.resourceId, "--force"], projectPath);
  }
  for (const diff of selected("bucket")) {
    await cli(["storage", "delete-bucket", "--bucket-id", diff.resourceId, "--force"], projectPath);
  }
  for (const diff of selected("site")) {
    await cli(["sites", "delete", "--site-id", diff.resourceId, "--force"], projectPath);
  }
  for (const diff of selected("function")) {
    await cli(["functions", "delete", "--function-id", diff.resourceId, "--force"], projectPath);
  }
  if (needsPush(diffs, choices, SCHEMA)) {
    await pushConfig(projectPath, toPush, ["push", "table", "--all", "--force"]);
  }
  if (needsPush(diffs, choices, ["bucket"])) {
    await pushConfig(projectPath, toPush, ["push", "bucket", "--all", "--force"]);
  }
  const pushed = new Set<string>();
  for (const diff of diffs) {
    if (choices[diff.id] !== "appwrite" || diff.presence === "remote-only") {
      continue;
    }
    if (diff.appwriteBlocked) {
      // A resource that deploys through Git is never pushed: only its settings are updated in Appwrite.
      const key = `update:${diff.kind}:${diff.resourceId}`;
      if ((diff.kind === "site" || diff.kind === "function") && !pushed.has(key)) {
        pushed.add(key);
        const fields = diffs.filter((item) => item.kind === diff.kind && item.resourceId === diff.resourceId && choices[item.id] === "appwrite").map((item) => item.field ?? "");
        await updateSettings(projectPath, diff.kind, diff.resourceId, toPush, fields);
      }
      continue;
    }
    // A changed site or function is pushed once, even when several fields were chosen.
    const key = `${diff.kind}:${diff.resourceId}`;
    if (pushed.has(key)) {
      continue;
    }
    pushed.add(key);
    if (diff.kind === "site") {
      await cli(["push", "site", "--site-id", diff.resourceId, "--force", "--no-logs", "-A"], projectPath);
    }
    if (diff.kind === "function") {
      await cli(["push", "function", "--function-id", diff.resourceId, "--force", "--no-logs", "-A"], projectPath);
    }
  }
}

async function pushConfig(projectPath: string, desired: Record<string, unknown>, args: string[]): Promise<void> {
  const directory = await mkdtemp(path.join(tmpdir(), "appwrite-align-push-"));
  const configPath = path.join(directory, "appwrite.config.json");
  try {
    await writeFile(configPath, serializeConfig(desired), "utf8");
    await cli([...args, "--config-file", configPath], projectPath);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function needsPush(diffs: AlignDiff[], choices: Record<string, AlignAction>, kinds: AlignKind[]): boolean {
  return diffs.some((diff) => choices[diff.id] === "appwrite" && diff.presence !== "remote-only" && !diff.appwriteBlocked && kinds.includes(diff.kind));
}

function databaseRemoved(diff: AlignDiff, diffs: AlignDiff[], choices: Record<string, AlignAction>): boolean {
  return diffs.some((item) => item.kind === "database" && item.presence === "remote-only" && choices[item.id] === "appwrite" && item.resourceId === diff.databaseId);
}

async function cli(args: string[], cwd: string): Promise<void> {
  await runCommand("appwrite", args, { cwd, timeoutMs: 180_000 });
}

function records(config: Record<string, unknown>, key: string): Record<string, unknown>[] {
  const value = config[key];
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item));
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

type FlagKind = "string" | "int" | "bool" | "list";

/** The config keys of a site or function and the CLI flags that update them. */
const UPDATE_FLAGS: Record<"site" | "function", Record<string, [string, FlagKind]>> = {
  site: {
    name: ["--name", "string"],
    framework: ["--framework", "string"],
    adapter: ["--adapter", "string"],
    buildRuntime: ["--build-runtime", "string"],
    installCommand: ["--install-command", "string"],
    buildCommand: ["--build-command", "string"],
    outputDirectory: ["--output-directory", "string"],
    fallbackFile: ["--fallback-file", "string"],
    startCommand: ["--start-command", "string"],
    buildSpecification: ["--build-specification", "string"],
    runtimeSpecification: ["--runtime-specification", "string"],
    timeout: ["--timeout", "int"],
    enabled: ["--enabled", "bool"],
    logging: ["--logging", "bool"],
    providerRepositoryId: ["--provider-repository-id", "string"],
    providerBranch: ["--provider-branch", "string"],
    providerRootDirectory: ["--provider-root-directory", "string"],
    providerSilentMode: ["--provider-silent-mode", "bool"],
    installationId: ["--installation-id", "string"],
  },
  function: {
    name: ["--name", "string"],
    runtime: ["--runtime", "string"],
    entrypoint: ["--entrypoint", "string"],
    commands: ["--commands", "string"],
    schedule: ["--schedule", "string"],
    buildSpecification: ["--build-specification", "string"],
    runtimeSpecification: ["--runtime-specification", "string"],
    timeout: ["--timeout", "int"],
    enabled: ["--enabled", "bool"],
    logging: ["--logging", "bool"],
    execute: ["--execute", "list"],
    events: ["--events", "list"],
    scopes: ["--scopes", "list"],
    providerRepositoryId: ["--provider-repository-id", "string"],
    providerBranch: ["--provider-branch", "string"],
    providerRootDirectory: ["--provider-root-directory", "string"],
    providerSilentMode: ["--provider-silent-mode", "bool"],
    installationId: ["--installation-id", "string"],
  },
};

/** The `update` arguments that make a site or function in Appwrite match its entry in the config. Exported for tests. */
export function updateArguments(kind: "site" | "function", record: Record<string, unknown>, clear: readonly string[]): string[] {
  const args: string[] = [];
  for (const [key, [flag, type]] of Object.entries(UPDATE_FLAGS[kind])) {
    const value = record[key];
    if (type === "bool") {
      if (typeof value === "boolean") {
        args.push(`${flag}=${value}`);
      }
    } else if (type === "int") {
      if (typeof value === "number") {
        args.push(flag, String(value));
      }
    } else if (type === "list") {
      for (const item of Array.isArray(value) ? value : []) {
        if (typeof item === "string") {
          args.push(flag, item);
        }
      }
    } else if (typeof value === "string" && value !== "") {
      args.push(flag, value);
    } else if (clear.includes(key)) {
      // A value that was removed from the config is emptied in Appwrite too.
      args.push(flag, "");
    }
  }
  return args;
}

async function updateSettings(projectPath: string, kind: AlignKind, id: string, config: Record<string, unknown>, fields: readonly string[]): Promise<void> {
  if (kind !== "site" && kind !== "function") {
    return;
  }
  const record = records(config, kind === "site" ? "sites" : "functions").find((item) => text(item.$id) === id);
  if (!record) {
    throw new Error(`${id} was not found in appwrite.config.json.`);
  }
  await cli([kind === "site" ? "sites" : "functions", "update", kind === "site" ? "--site-id" : "--function-id", id, ...updateArguments(kind, record, fields), "--force"], projectPath);
}
