export type AlignKind = "database" | "table" | "column" | "index" | "bucket" | "site" | "function";
export type AlignPresence = "remote-only" | "local-only" | "changed";
export type AlignAction = "config" | "appwrite";

export interface AlignDiff {
  id: string;
  kind: AlignKind;
  presence: AlignPresence;
  title: string;
  detail: string;
  databaseId: string;
  tableId: string;
  resourceId: string;
  /** Set when a changed resource is split up: this difference covers one field only. */
  field?: string;
  appwriteBlocked: boolean;
}

const VOLATILE = new Set([
  "deployment",
  "deploymentId",
  "deploymentCreatedAt",
  "deploymentUpdatedAt",
  "latestDeploymentId",
  "latestDeploymentStatus",
  "latestDeploymentCreatedAt",
  "vars",
  "status",
  "error",
]);

const KIND_ORDER: AlignKind[] = ["database", "table", "column", "index", "bucket", "site", "function"];

export function alignChoiceLabels(diff: AlignDiff): { config: string; appwrite: string } {
  if (diff.presence === "remote-only") {
    return { config: "Update config", appwrite: "Delete from Appwrite" };
  }
  if (diff.presence === "local-only") {
    return { config: "Update config", appwrite: "Add to Appwrite" };
  }
  return { config: "Update config", appwrite: diff.appwriteBlocked ? "Update settings in Appwrite" : "Update in Appwrite" };
}

export function alignPresenceText(presence: AlignPresence): string {
  if (presence === "remote-only") {
    return "Present in Appwrite and missing from appwrite.config.json.";
  }
  if (presence === "local-only") {
    return "Present in appwrite.config.json and missing from Appwrite.";
  }
  return "The values differ.";
}

export function compareConfigs(local: Record<string, unknown>, remote: Record<string, unknown>): AlignDiff[] {
  const diffs: AlignDiff[] = [];
  const localDatabases = ids(local, "tablesDB");
  const remoteDatabases = ids(remote, "tablesDB");
  pairResources(list(local, "tablesDB"), list(remote, "tablesDB"), "$id").forEach((pair) => {
    pushResource(diffs, "database", pair);
  });
  const localTables = list(local, "tables").filter((table) => !coveredByDatabase(table, localDatabases, remoteDatabases));
  const remoteTables = list(remote, "tables").filter((table) => !coveredByDatabase(table, localDatabases, remoteDatabases));
  pairResources(localTables, remoteTables, "$id", (table) => `${text(table.databaseId)}/${text(table.$id)}`).forEach((pair) => {
    pushResource(diffs, "table", pair, true);
    if (pair.local && pair.remote) {
      compareChildren(diffs, pair.local, pair.remote, "columns", "column", "key");
      compareChildren(diffs, pair.local, pair.remote, "indexes", "index", "key");
    }
  });
  pairResources(list(local, "buckets"), list(remote, "buckets"), "$id").forEach((pair) => pushResource(diffs, "bucket", pair));
  pairResources(list(local, "sites"), list(remote, "sites"), "$id").forEach((pair) => pushResource(diffs, "site", pair));
  pairResources(list(local, "functions"), list(remote, "functions"), "$id").forEach((pair) => pushResource(diffs, "function", pair));
  return diffs.sort((left, right) => KIND_ORDER.indexOf(left.kind) - KIND_ORDER.indexOf(right.kind) || left.title.localeCompare(right.title));
}

export function applyConfigChoices(
  local: Record<string, unknown>,
  remote: Record<string, unknown>,
  diffs: AlignDiff[],
  choices: Record<string, AlignAction>,
): Record<string, unknown> {
  const next = clone(local);
  for (const diff of diffs) {
    if (choices[diff.id] !== "config") {
      continue;
    }
    if (diff.field !== undefined) {
      applyField(next, remote, diff, diff.field);
    } else if (diff.kind === "database") {
      applyDatabase(next, remote, diff);
    } else if (diff.kind === "table") {
      applyWhole(next, remote, diff, "tables", true);
    } else if (diff.kind === "column" || diff.kind === "index") {
      applyChild(next, remote, diff);
    } else {
      applyWhole(next, remote, diff, collectionKey(diff.kind), false);
    }
  }
  return next;
}

function locate(config: Record<string, unknown>, diff: AlignDiff): Record<string, unknown> | undefined {
  const sameTable = (item: Record<string, unknown>): boolean => text(item.$id) === diff.tableId && text(item.databaseId) === diff.databaseId;
  if (diff.kind === "database") {
    return findById(list(config, "tablesDB"), diff.resourceId);
  }
  if (diff.kind === "table") {
    return list(config, "tables").find((item) => text(item.$id) === diff.resourceId && text(item.databaseId) === diff.databaseId);
  }
  if (diff.kind === "column" || diff.kind === "index") {
    const key = diff.kind === "column" ? "columns" : "indexes";
    const children = list(config, "tables").find(sameTable)?.[key];
    return Array.isArray(children) ? children.filter(isRecord).find((item) => text(item.key) === diff.resourceId) : undefined;
  }
  return findById(list(config, collectionKey(diff.kind)), diff.resourceId);
}

function applyField(config: Record<string, unknown>, remote: Record<string, unknown>, diff: AlignDiff, field: string): void {
  const target = locate(config, diff);
  const source = locate(remote, diff);
  if (!target || !source) {
    return;
  }
  if (field === "permissions") {
    const permissions = readPermissions(source);
    if (permissions.length > 0) {
      target.$permissions = permissions;
    } else {
      delete target.$permissions;
    }
    delete target.permissions;
    return;
  }
  if (canonical(source[field]) === undefined) {
    delete target[field];
  } else {
    target[field] = source[field];
  }
}

function applyDatabase(config: Record<string, unknown>, remote: Record<string, unknown>, diff: AlignDiff): void {
  const databases = ensureList(config, "tablesDB");
  const tables = ensureList(config, "tables");
  if (diff.presence === "local-only") {
    removeWhere(databases, (item) => text(item.$id) === diff.resourceId);
    removeWhere(tables, (item) => text(item.databaseId) === diff.resourceId);
    return;
  }
  const remoteDatabase = findById(list(remote, "tablesDB"), diff.resourceId);
  if (!remoteDatabase) {
    return;
  }
  if (diff.presence === "remote-only") {
    databases.push(stripped(remoteDatabase));
    for (const table of list(remote, "tables").filter((item) => text(item.databaseId) === diff.resourceId)) {
      if (!tables.some((item) => text(item.$id) === text(table.$id) && text(item.databaseId) === diff.resourceId)) {
        tables.push(stripped(table));
      }
    }
    return;
  }
  const localDatabase = findById(databases, diff.resourceId);
  if (localDatabase) {
    copyComparable(localDatabase, remoteDatabase, true);
  }
}

function applyWhole(
  config: Record<string, unknown>,
  remote: Record<string, unknown>,
  diff: AlignDiff,
  key: string,
  nested: boolean,
): void {
  const target = ensureList(config, key);
  const identity = (item: Record<string, unknown>): boolean => diff.kind === "table"
    ? text(item.$id) === diff.resourceId && text(item.databaseId) === diff.databaseId
    : text(item.$id) === diff.resourceId;
  if (diff.presence === "local-only") {
    removeWhere(target, identity);
    return;
  }
  const source = list(remote, key).find(identity);
  if (!source) {
    return;
  }
  if (diff.presence === "remote-only") {
    target.push(stripped(source));
    return;
  }
  const current = target.find(identity);
  if (current) {
    copyComparable(current, source, nested);
  }
}

function applyChild(config: Record<string, unknown>, remote: Record<string, unknown>, diff: AlignDiff): void {
  const key = diff.kind === "column" ? "columns" : "indexes";
  const table = ensureList(config, "tables").find((item) => text(item.$id) === diff.tableId && text(item.databaseId) === diff.databaseId);
  const remoteTable = list(remote, "tables").find((item) => text(item.$id) === diff.tableId && text(item.databaseId) === diff.databaseId);
  if (!table) {
    throw new Error(`Table ${diff.tableId} was not found in appwrite.config.json.`);
  }
  const children = Array.isArray(table[key]) ? table[key] as Record<string, unknown>[] : [];
  table[key] = children;
  if (diff.presence === "local-only") {
    removeWhere(children, (item) => text(item.key) === diff.resourceId);
    return;
  }
  const source = (Array.isArray(remoteTable?.[key]) ? remoteTable[key] as Record<string, unknown>[] : []).find((item) => text(item.key) === diff.resourceId);
  if (!source) {
    return;
  }
  const clean = stripped(source);
  const index = children.findIndex((item) => text(item.key) === diff.resourceId);
  if (index >= 0) {
    children[index] = clean;
  } else {
    children.push(clean);
  }
}

function compareChildren(
  diffs: AlignDiff[],
  localTable: Record<string, unknown>,
  remoteTable: Record<string, unknown>,
  key: "columns" | "indexes",
  kind: "column" | "index",
  idKey: "key",
): void {
  const localChildren = Array.isArray(localTable[key]) ? localTable[key] as Record<string, unknown>[] : [];
  const remoteChildren = Array.isArray(remoteTable[key]) ? remoteTable[key] as Record<string, unknown>[] : [];
  pairResources(localChildren, remoteChildren, idKey).forEach((pair) => {
    pushResource(diffs, kind, {
      ...pair,
      databaseId: text(localTable.databaseId),
      tableId: text(localTable.$id),
    });
  });
}

interface ResourcePair {
  local?: Record<string, unknown>;
  remote?: Record<string, unknown>;
  databaseId?: string;
  tableId?: string;
}

function pushResource(diffs: AlignDiff[], kind: AlignKind, pair: ResourcePair, nested = false): void {
  const local = pair.local;
  const remote = pair.remote;
  const resourceId = text(local?.$id ?? local?.key ?? remote?.$id ?? remote?.key);
  if (!resourceId) {
    return;
  }
  const databaseId = pair.databaseId ?? text(local?.databaseId ?? remote?.databaseId);
  const tableId = pair.tableId ?? (kind === "table" ? resourceId : "");
  const presence: AlignPresence = local && remote ? "changed" : local ? "local-only" : "remote-only";
  const localSnap = local ? snapshot(local, nested) : {};
  const remoteSnap = remote ? snapshot(remote, nested) : {};
  if (presence === "changed" && stable(localSnap) === stable(remoteSnap)) {
    return;
  }
  const name = text(local?.name ?? remote?.name) || resourceId;
  const scope = [databaseId, kind === "column" || kind === "index" ? tableId : ""].filter(Boolean).join("/");
  const gitLinked = text(local?.providerRepositoryId).length > 0 || text(remote?.providerRepositoryId).length > 0;
  const base = {
    kind,
    presence,
    title: scope ? `${scope}/${name}` : name,
    databaseId,
    tableId: kind === "table" ? resourceId : tableId,
    resourceId,
    appwriteBlocked: gitLinked && presence !== "remote-only",
  };
  const id = `${kind}:${databaseId}:${tableId}:${resourceId}`;
  if (presence !== "changed") {
    diffs.push({ ...base, id, detail: alignPresenceText(presence) });
    return;
  }
  for (const field of differingKeys(localSnap, remoteSnap)) {
    diffs.push({ ...base, id: `${id}:${field}`, field, detail: describe(localSnap, remoteSnap, field) });
  }
}

function pairResources(
  localItems: Record<string, unknown>[],
  remoteItems: Record<string, unknown>[],
  idKey: "$id" | "key",
  identity: (item: Record<string, unknown>) => string = (item) => text(item[idKey]),
): ResourcePair[] {
  const remoteById = new Map(remoteItems.map((item) => [identity(item), item]));
  const seen = new Set<string>();
  const pairs: ResourcePair[] = [];
  for (const local of localItems) {
    const id = identity(local);
    if (!id) {
      continue;
    }
    seen.add(id);
    const remote = remoteById.get(id);
    pairs.push(remote ? { local, remote } : { local });
  }
  for (const remote of remoteItems) {
    const id = identity(remote);
    if (id && !seen.has(id)) {
      pairs.push({ remote });
    }
  }
  return pairs;
}

function copyComparable(target: Record<string, unknown>, source: Record<string, unknown>, nested: boolean): void {
  const before = snapshot(target, nested);
  const after = snapshot(source, nested);
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (key === "permissions") {
      const permissions = readPermissions(source);
      if (permissions.length > 0) {
        target.$permissions = permissions;
      } else {
        delete target.$permissions;
      }
      delete target.permissions;
      continue;
    }
    if (after[key] === undefined) {
      delete target[key];
    } else {
      target[key] = source[key];
    }
  }
}

function snapshot(record: Record<string, unknown>, nested: boolean): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (key.startsWith("$") || key === "permissions" || VOLATILE.has(key)) {
      continue;
    }
    if (nested && (key === "columns" || key === "indexes")) {
      continue;
    }
    const cleaned = canonical(value);
    if (cleaned !== undefined) {
      result[key] = cleaned;
    }
  }
  const permissions = readPermissions(record);
  if (permissions.length > 0) {
    result.permissions = permissions;
  }
  return result;
}

function stripped(record: Record<string, unknown>): Record<string, unknown> {
  const copy: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if ((key.startsWith("$") && key !== "$id" && key !== "$permissions") || VOLATILE.has(key) || key === "permissions") {
      continue;
    }
    copy[key] = value;
  }
  const permissions = readPermissions(record);
  if (permissions.length > 0) {
    copy.$permissions = permissions;
  }
  return copy;
}

function differingKeys(local: Record<string, unknown>, remote: Record<string, unknown>): string[] {
  return [...new Set([...Object.keys(local), ...Object.keys(remote)])]
    .sort()
    .filter((key) => stable(local[key]) !== stable(remote[key]));
}

function describe(local: Record<string, unknown>, remote: Record<string, unknown>, only?: string): string {
  return differingKeys(local, remote)
    .filter((key) => only === undefined || key === only)
    .map((key) => `${key}: config ${JSON.stringify(local[key] ?? null)} / Appwrite ${JSON.stringify(remote[key] ?? null)}`)
    .join("\n");
}

function coveredByDatabase(table: Record<string, unknown>, localDatabases: Set<string>, remoteDatabases: Set<string>): boolean {
  const databaseId = text(table.databaseId);
  if (!databaseId) {
    return false;
  }
  return localDatabases.has(databaseId) !== remoteDatabases.has(databaseId);
}

function collectionKey(kind: AlignKind): string {
  if (kind === "bucket") return "buckets";
  if (kind === "site") return "sites";
  if (kind === "function") return "functions";
  if (kind === "database") return "tablesDB";
  return "tables";
}

function ids(config: Record<string, unknown>, key: string): Set<string> {
  return new Set(list(config, key).map((item) => text(item.$id)).filter(Boolean));
}

function list(config: Record<string, unknown>, key: string): Record<string, unknown>[] {
  const value = config[key];
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function ensureList(config: Record<string, unknown>, key: string): Record<string, unknown>[] {
  if (!Array.isArray(config[key])) {
    config[key] = [];
  }
  return config[key] as Record<string, unknown>[];
}

function findById(items: Record<string, unknown>[], id: string): Record<string, unknown> | undefined {
  return items.find((item) => text(item.$id) === id);
}

function removeWhere(items: Record<string, unknown>[], predicate: (item: Record<string, unknown>) => boolean): void {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item && predicate(item)) {
      items.splice(index, 1);
    }
  }
}

function readPermissions(record: Record<string, unknown>): string[] {
  const value = record.$permissions ?? record.permissions;
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").sort() : [];
}

function canonical(value: unknown): unknown {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }
  if (Array.isArray(value)) {
    const items = value.map((item) => canonical(item)).filter((item) => item !== undefined);
    return items.length > 0 ? items : undefined;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value)
      .map(([key, item]) => [key, canonical(item)] as const)
      .filter((entry) => entry[1] !== undefined)
      .sort(([left], [right]) => left.localeCompare(right));
    return entries.length > 0 ? Object.fromEntries(entries) : undefined;
  }
  return value;
}

function stable(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sortKeys(item));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)).map(([key, item]) => [key, sortKeys(item)]));
  }
  return value;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}
