import { readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { runCommand } from "./cliEnv.js";
import { quoteEnv } from "./envFiles.js";
import { asRecord, extractJson, readString } from "./jsonOutput.js";

export const ENV_FILES = [".env", ".env.local"] as const;
export type EnvFileName = (typeof ENV_FILES)[number];

const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MAX_VALUE_LENGTH = 8192;
const PAGE_SIZE = 100;

/** Where a set of variables lives in Appwrite: the project (global), a site or a function. */
export type EnvScope =
  | { kind: "project" }
  | { kind: "sites" | "functions"; id: string };

export interface RemoteVariable {
  id: string;
  key: string;
  value: string;
  secret: boolean;
}

export interface EnvFileInfo {
  name: EnvFileName;
  keys: number;
  /** The variable names in the file, in file order. Values are never returned. */
  names: string[];
}

export function isEnvFileName(value: unknown): value is EnvFileName {
  return value === ".env" || value === ".env.local";
}

/** Reads KEY=value lines: comments, `export`, and single or double quotes are understood. Later lines win. */
export function parseEnv(text: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const match = line.replace(/^export\s+/, "").match(/^([^=\s]+)\s*=\s*(.*)$/);
    if (!match) {
      continue;
    }
    values.set(match[1] ?? "", parseValue(match[2] ?? ""));
  }
  return values;
}

function parseValue(raw: string): string {
  const quote = raw[0];
  if (quote === '"' || quote === "'") {
    const end = findClosingQuote(raw, quote);
    if (end > 0) {
      const inner = raw.slice(1, end);
      return quote === '"' ? inner.replace(/\\(["\\n])/g, (_all, char: string) => (char === "n" ? "\n" : char)) : inner;
    }
  }
  return raw.replace(/\s+#.*$/, "").trim();
}

function findClosingQuote(raw: string, quote: string): number {
  for (let index = 1; index < raw.length; index += 1) {
    if (raw[index] === "\\" && quote === '"') {
      index += 1;
    } else if (raw[index] === quote) {
      return index;
    }
  }
  return -1;
}

/** Returns the file text with the given values set: existing lines are changed in place, new keys are appended. */
export function mergeEnvText(existing: string, values: Map<string, string>): string {
  const pending = new Map(values);
  const lines = existing.length > 0 ? existing.replace(/\n$/, "").split(/\r?\n/) : [];
  const merged = lines.map((line) => {
    const key = line.trim().replace(/^export\s+/, "").match(/^([^=\s#]+)\s*=/)?.[1];
    if (key && pending.has(key)) {
      const value = pending.get(key) ?? "";
      pending.delete(key);
      return `${key}=${quoteEnv(value)}`;
    }
    return line;
  });
  for (const [key, value] of pending) {
    merged.push(`${key}=${quoteEnv(value)}`);
  }
  return `${merged.join("\n")}\n`;
}

export interface PushPlan {
  create: Array<{ key: string; value: string }>;
  update: Array<{ id: string; key: string; value: string }>;
  unchanged: number;
  skipped: string[];
}

export function planPush(local: Map<string, string>, remote: RemoteVariable[]): PushPlan {
  const plan: PushPlan = { create: [], update: [], unchanged: 0, skipped: [] };
  const byKey = new Map(remote.map((item) => [item.key, item]));
  for (const [key, value] of local) {
    if (!KEY_PATTERN.test(key) || key.length > 255) {
      plan.skipped.push(`${key} (not a valid variable name)`);
    } else if (value.length > MAX_VALUE_LENGTH) {
      plan.skipped.push(`${key} (value longer than ${MAX_VALUE_LENGTH} characters)`);
    } else if (value.length === 0) {
      plan.skipped.push(`${key} (empty value)`);
    } else {
      const known = byKey.get(key);
      if (!known) {
        plan.create.push({ key, value });
      } else if (known.secret || known.value !== value) {
        // A secret's value cannot be read back, so it is always written again.
        plan.update.push({ id: known.id, key, value });
      } else {
        plan.unchanged += 1;
      }
    }
  }
  return plan;
}

export interface PullPlan {
  values: Map<string, string>;
  added: string[];
  changed: string[];
  skippedSecret: string[];
}

export function planPull(remote: RemoteVariable[], local: Map<string, string>): PullPlan {
  const plan: PullPlan = { values: new Map(), added: [], changed: [], skippedSecret: [] };
  for (const item of remote) {
    if (item.secret) {
      plan.skippedSecret.push(item.key);
    } else if (!local.has(item.key)) {
      plan.values.set(item.key, item.value);
      plan.added.push(item.key);
    } else if (local.get(item.key) !== item.value) {
      plan.values.set(item.key, item.value);
      plan.changed.push(item.key);
    }
  }
  return plan;
}

/** The env files present in a folder, with how many variables each holds. Values are never returned. */
export async function readEnvFiles(directory: string): Promise<EnvFileInfo[]> {
  const found: EnvFileInfo[] = [];
  for (const name of ENV_FILES) {
    const file = path.join(directory, name);
    if (await stat(file).then((info) => info.isFile(), () => false)) {
      const text = await readFile(file, "utf8").catch(() => "");
      const names = [...parseEnv(text).keys()];
      found.push({ name, keys: names.length, names });
    }
  }
  return found;
}

export type EnvState = "new" | "differs" | "same" | "secret";

/**
 * How each local key relates to Appwrite and the other way round, for the two columns.
 * Local: "new" is only local. Remote: "new" is only in Appwrite. A secret cannot be compared, so it is its own state.
 */
export function compareEnv(local: Map<string, string>, remote: RemoteVariable[]): { local: Record<string, EnvState>; remote: Array<{ key: string; state: EnvState }> } {
  const byKey = new Map(remote.map((item) => [item.key, item]));
  const localStates: Record<string, EnvState> = {};
  for (const [key, value] of local) {
    const known = byKey.get(key);
    localStates[key] = !known ? "new" : known.secret ? "secret" : known.value === value ? "same" : "differs";
  }
  return {
    local: localStates,
    remote: remote.map((item) => ({
      key: item.key,
      state: !local.has(item.key) ? (item.secret ? "secret" : "new") : item.secret ? "secret" : local.get(item.key) === item.value ? "same" : "differs",
    })),
  };
}

function scopeArgs(scope: EnvScope): { base: string[]; idFlag: string[] } {
  if (scope.kind === "project") {
    return { base: ["project"], idFlag: [] };
  }
  return scope.kind === "sites"
    ? { base: ["sites"], idFlag: ["--site-id", scope.id] }
    : { base: ["functions"], idFlag: ["--function-id", scope.id] };
}

export async function listRemoteVariables(scope: EnvScope, projectPath: string, signal?: AbortSignal): Promise<RemoteVariable[]> {
  const { base, idFlag } = scopeArgs(scope);
  const variables: RemoteVariable[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const result = await runCommand("appwrite", [...base, "list-variables", ...idFlag, "--limit", String(PAGE_SIZE), "--offset", String(offset), "--json"], { cwd: projectPath, signal });
    const record = asRecord(extractJson(result.stdout));
    const rows = record && Array.isArray(record.variables) ? record.variables : [];
    for (const row of rows) {
      const item = asRecord(row);
      const key = item ? readString(item, "key", "Key") : "";
      if (item && key) {
        variables.push({
          id: readString(item, "$id", "id", "ID"),
          key,
          value: readString(item, "value", "Value"),
          secret: item.secret === true || item.Secret === true,
        });
      }
    }
    if (rows.length < PAGE_SIZE) {
      return variables;
    }
  }
}

export async function applyPush(scope: EnvScope, projectPath: string, plan: PushPlan, signal?: AbortSignal): Promise<void> {
  const { base, idFlag } = scopeArgs(scope);
  for (const item of plan.create) {
    await runCommand("appwrite", [...base, "create-variable", ...idFlag, `--key=${item.key}`, `--value=${item.value}`], { cwd: projectPath, signal });
  }
  for (const item of plan.update) {
    await runCommand("appwrite", [...base, "update-variable", ...idFlag, `--variable-id=${item.id}`, `--key=${item.key}`, `--value=${item.value}`], { cwd: projectPath, signal });
  }
}

export async function writePull(file: string, plan: PullPlan): Promise<void> {
  const existing = await readFile(file, "utf8").catch(() => "");
  await writeFile(file, mergeEnvText(existing, plan.values), "utf8");
}
