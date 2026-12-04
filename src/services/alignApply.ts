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
): Promise<void> {
  for (const diff of diffs) {
    const choice = choices[diff.id];
    if (choice !== "config" && choice !== "appwrite") {
      throw new Error(`Choose a correctie voor ${diff.title}.`);
    }
    if (choice === "appwrite" && diff.appwriteBlocked) {
      throw new Error(`${diff.title} has a Git link. Deploy goes through Git, not a CLI push.`);
    }
  }
  const desired = applyConfigChoices(local, remote, diffs, choices);
  await applyRemote(projectPath, desired, remote, diffs, choices);
  await writeFile(path.join(projectPath, "appwrite.config.json"), serializeConfig(desired), "utf8");
}

async function applyRemote(
  projectPath: string,
  desired: Record<string, unknown>,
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
    await pushConfig(projectPath, desired, ["push", "table", "--force"]);
  }
  if (needsPush(diffs, choices, ["bucket"])) {
    await pushConfig(projectPath, desired, ["push", "bucket", "--force"]);
  }
  const pushed = new Set<string>();
  for (const diff of diffs) {
    if (choices[diff.id] !== "appwrite" || diff.presence === "remote-only" || diff.appwriteBlocked) {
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
