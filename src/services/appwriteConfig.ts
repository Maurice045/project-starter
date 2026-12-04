import { asRecord } from "./jsonOutput.js";

const RESOURCE_KEYS = ["tablesDB", "tables", "functions", "sites"] as const;

export interface AppwriteConfigValues {
  projectId: string;
  projectName: string;
  endpoint: string;
  organizationId: string;
}

export function minimalAppwriteConfig(values: AppwriteConfigValues): Record<string, unknown> {
  return {
    organizationId: values.organizationId,
    projectId: values.projectId,
    projectName: values.projectName,
    endpoint: values.endpoint,
    tablesDB: [
      {
        $id: "main",
        name: "Main",
        enabled: true,
      },
    ],
    tables: [],
    functions: [],
    sites: [],
  };
}

export function mergeProjectConfig(
  current: unknown,
  snapshot: unknown,
  values: AppwriteConfigValues,
): Record<string, unknown> {
  const base = asRecord(current) ?? {};
  const snap = asRecord(snapshot) ?? {};
  base.organizationId = values.organizationId;
  base.projectId = values.projectId;
  base.projectName = values.projectName;
  base.endpoint = values.endpoint;
  for (const key of RESOURCE_KEYS) {
    const existing = base[key];
    if (!Array.isArray(existing) || existing.length === 0) {
      const restored = snap[key];
      base[key] = Array.isArray(restored) ? restored : [];
    }
  }
  return base;
}

export function serializeConfig(config: Record<string, unknown>): string {
  return `${JSON.stringify(config, null, 4)}\n`;
}
