import { rm } from "node:fs/promises";
import path from "node:path";
import { runCommand } from "./cliEnv.js";
import { pathExists } from "./fsUtil.js";
import { removeResourceFromConfig } from "../sidebar/projectConfig.js";

export type DeleteScope = "local" | "remote" | "both";
export type ResourceGroup = "sites" | "functions";

export interface DeleteResourceOptions {
  projectPath: string;
  group: ResourceGroup;
  id: string;
  scope: DeleteScope;
}

/** Deletes a site or function from Appwrite, from the project folder, or both. Remote goes first so a failure keeps the local copy. */
export async function deleteResource(options: DeleteResourceOptions): Promise<string> {
  const { projectPath, group, id, scope } = options;
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id)) {
    throw new Error(`'${id}' is not a valid ID.`);
  }
  const kind = group === "sites" ? "site" : "function";
  const done: string[] = [];
  if (scope === "remote" || scope === "both") {
    await runCommand("appwrite", [group, "delete", `--${kind}-id`, id, "--force"], { cwd: projectPath, timeoutMs: 180_000 });
    done.push("Appwrite");
  }
  if (scope === "local" || scope === "both") {
    const configuredPath = await removeResourceFromConfig(projectPath, group, id);
    const folder = resourceFolder(projectPath, configuredPath || `${group}/${id}`);
    if (folder && (await pathExists(folder))) {
      await rm(folder, { recursive: true, force: true });
    }
    done.push("the project");
  }
  return `Deleted ${kind} ${id} from ${done.join(" and ")}.`;
}

/** Resolves the resource folder, refusing anything outside the project or the project root itself. */
export function resourceFolder(projectPath: string, relative: string): string | undefined {
  const root = path.resolve(projectPath);
  const target = path.resolve(root, relative);
  return target.startsWith(root + path.sep) ? target : undefined;
}
