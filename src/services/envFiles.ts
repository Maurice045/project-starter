import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

export interface EnvValues {
  projectName: string;
  projectId: string;
  endpoint: string;
}

export function renderEnvFile(values: EnvValues): string {
  return [
    `PROJECT_NAME=${quoteEnv(values.projectName)}`,
    `APPWRITE_PROJECT_ID=${quoteEnv(values.projectId)}`,
    `APPWRITE_ENDPOINT=${quoteEnv(values.endpoint)}`,
    `VITE_APPWRITE_ENDPOINT=${quoteEnv(values.endpoint)}`,
    `VITE_APPWRITE_PROJECT_ID=${quoteEnv(values.projectId)}`,
    "",
  ].join("\n");
}

export function quoteEnv(value: string): string {
  if (/[^A-Za-z0-9_./:@+-]/.test(value)) {
    return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  }
  return value;
}

export async function writeEnvFiles(projectPath: string, values: EnvValues): Promise<void> {
  const contents = renderEnvFile(values);
  await mkdir(projectPath, { recursive: true });
  await Promise.all([
    writeFile(path.join(projectPath, ".env"), contents, "utf8"),
    writeFile(path.join(projectPath, ".env.example"), contents, "utf8"),
  ]);
}
