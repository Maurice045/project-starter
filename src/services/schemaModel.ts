import type { AlignDiff } from "./alignDiff.js";

type Rec = Record<string, unknown>;

export type SchemaState = "same" | "differs" | "only";

export interface SchemaRow {
  /** The difference this row stands for: pass it to `diffsForIds`. */
  id: string;
  label: string;
  hint: string;
  depth: number;
  state: SchemaState;
  checkable: boolean;
}

export interface OverviewRow {
  id: string;
  name: string;
  state: "same" | "differs" | "local-only" | "remote-only";
  differences: number;
  /** The difference of a database or bucket that exists on one side only. */
  diffId: string;
}

export interface DrillModel {
  left: SchemaRow[];
  right: SchemaRow[];
  note: string;
}

const rec = (value: unknown): value is Rec => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const list = (config: Rec, key: string): Rec[] => (Array.isArray(config[key]) ? (config[key] as unknown[]).filter(rec) : []);

/** The differences a row covers: the row's own and, for a changed resource, one per differing field. */
export function diffsForIds(diffs: readonly AlignDiff[], ids: readonly string[]): AlignDiff[] {
  return diffs.filter((diff) => ids.some((id) => diff.id === id || diff.id.startsWith(`${id}:`)));
}

function show(record: Rec | undefined, field: string): string {
  if (!record) {
    return "—";
  }
  const value = field === "permissions" ? (record.$permissions ?? record.permissions) : record[field];
  if (value === undefined || value === null || value === "") {
    return "—";
  }
  const out = typeof value === "string" ? value : JSON.stringify(value);
  return out.length > 80 ? `${out.slice(0, 77)}…` : out;
}

export function overviewRows(local: Rec, remote: Rec, diffs: readonly AlignDiff[], kind: "database" | "bucket"): OverviewRow[] {
  const key = kind === "database" ? "tablesDB" : "buckets";
  const names = new Map<string, string>();
  for (const item of [...list(local, key), ...list(remote, key)]) {
    const id = text(item.$id);
    if (id && !names.has(id)) {
      names.set(id, text(item.name) || id);
    }
  }
  return [...names].map(([id, name]) => {
    const own = diffs.find((diff) => diff.kind === kind && diff.resourceId === id && diff.presence !== "changed");
    const related = diffs.filter((diff) => (diff.kind === kind && diff.resourceId === id) || (kind === "database" && diff.kind !== "database" && diff.kind !== "bucket" && diff.databaseId === id && !isOtherKind(diff)));
    const differences = own ? 0 : related.length;
    return {
      id,
      name,
      state: own ? (own.presence === "local-only" ? "local-only" : "remote-only") : differences > 0 ? "differs" : "same",
      differences,
      diffId: own?.id ?? "",
    } satisfies OverviewRow;
  }).sort((left, right) => left.name.localeCompare(right.name, undefined, { sensitivity: "base" }));
}

function isOtherKind(diff: AlignDiff): boolean {
  return diff.kind === "site" || diff.kind === "function";
}

/** Tables with their columns and indexes of one database, as a local and a remote column. */
export function databaseModel(local: Rec, remote: Rec, diffs: readonly AlignDiff[], databaseId: string): DrillModel {
  const left: SchemaRow[] = [];
  const right: SchemaRow[] = [];
  const localDatabase = list(local, "tablesDB").find((item) => text(item.$id) === databaseId);
  const remoteDatabase = list(remote, "tablesDB").find((item) => text(item.$id) === databaseId);
  for (const diff of diffs.filter((item) => item.kind === "database" && item.resourceId === databaseId && item.presence === "changed" && item.field)) {
    const field = diff.field ?? "";
    left.push({ id: diff.id, label: field, hint: show(localDatabase, field), depth: 0, state: "differs", checkable: true });
    right.push({ id: diff.id, label: field, hint: show(remoteDatabase, field), depth: 0, state: "differs", checkable: true });
  }
  const tablesOf = (config: Rec): Rec[] => list(config, "tables").filter((table) => text(table.databaseId) === databaseId);
  const localTables = tablesOf(local);
  const remoteTables = tablesOf(remote);
  const ids = [...new Set([...localTables, ...remoteTables].map((table) => text(table.$id)).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  for (const tableId of ids) {
    const localTable = localTables.find((table) => text(table.$id) === tableId);
    const remoteTable = remoteTables.find((table) => text(table.$id) === tableId);
    const base = `table:${databaseId}:${tableId}:${tableId}`;
    const both = Boolean(localTable && remoteTable);
    const changed = both && diffs.some((diff) => diff.id.startsWith(`${base}:`));
    const state: SchemaState = !both ? "only" : changed ? "differs" : "same";
    const name = text((localTable ?? remoteTable)?.name) || tableId;
    const row = (side: Rec | undefined, target: SchemaRow[]): void => {
      if (!side) {
        return;
      }
      target.push({ id: base, label: name, hint: `table${changed ? ` · ${changedFields(diffs, base)}` : ""}`, depth: 0, state, checkable: state !== "same" });
      for (const [kind, key] of [["column", "columns"], ["index", "indexes"]] as const) {
        const own = Array.isArray(side[key]) ? (side[key] as unknown[]).filter(rec) : [];
        const other = both ? (Array.isArray((side === localTable ? remoteTable : localTable)?.[key]) ? ((side === localTable ? remoteTable : localTable)?.[key] as unknown[]).filter(rec) : []) : [];
        for (const child of own.sort((a, b) => text(a.key).localeCompare(text(b.key)))) {
          const childKey = text(child.key);
          const childBase = `${kind}:${databaseId}:${tableId}:${childKey}`;
          const childState: SchemaState = !both ? "only" : !other.some((item) => text(item.key) === childKey) ? "only" : diffs.some((diff) => diff.id.startsWith(`${childBase}:`)) ? "differs" : "same";
          target.push({
            id: childBase,
            label: childKey,
            hint: `${kind}${text(child.type) ? ` · ${text(child.type)}` : ""}${childState === "differs" ? ` · ${changedFields(diffs, childBase)}` : ""}`,
            depth: 1,
            state: childState,
            checkable: both && childState !== "same",
          });
        }
      }
    };
    row(localTable, left);
    row(remoteTable, right);
  }
  return { left, right, note: left.length + right.length === 0 ? "This database has no tables." : "" };
}

function changedFields(diffs: readonly AlignDiff[], base: string): string {
  return diffs.filter((diff) => diff.id.startsWith(`${base}:`)).map((diff) => diff.field ?? "").filter(Boolean).join(", ");
}

/** The settings of one bucket that differ, as a local and a remote column. */
export function bucketModel(local: Rec, remote: Rec, diffs: readonly AlignDiff[], bucketId: string): DrillModel {
  const localBucket = list(local, "buckets").find((item) => text(item.$id) === bucketId);
  const remoteBucket = list(remote, "buckets").find((item) => text(item.$id) === bucketId);
  if (!localBucket || !remoteBucket) {
    return { left: [], right: [], note: localBucket ? "This bucket exists only in appwrite.config.json." : "This bucket exists only in Appwrite." };
  }
  const left: SchemaRow[] = [];
  const right: SchemaRow[] = [];
  for (const diff of diffs.filter((item) => item.kind === "bucket" && item.resourceId === bucketId && item.presence === "changed" && item.field)) {
    const field = diff.field ?? "";
    left.push({ id: diff.id, label: field, hint: show(localBucket, field), depth: 0, state: "differs", checkable: true });
    right.push({ id: diff.id, label: field, hint: show(remoteBucket, field), depth: 0, state: "differs", checkable: true });
  }
  return { left, right, note: left.length === 0 ? "The settings of this bucket match." : "" };
}
