import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { serializeConfig } from "./appwriteConfig.js";
import { loadAppwriteSnapshot } from "./appwriteService.js";
import { runCommand } from "./cliEnv.js";
import { formatCommandError } from "./errors.js";
import { githubSlug } from "./gitService.js";

export interface RecheckResult {
  /** The values that were missing and are known now. */
  filled: string[];
  /** What was set back to empty because it no longer exists: "Appwrite project" or "Git repository". */
  cleared: string[];
  endpoint: string;
  organizationId: string;
  projectName: string;
  projectId: string;
  message: string;
}

function sameEndpoint(left: string, right: string): boolean {
  const clean = (value: string): string => value.trim().replace(/\/+$/, "").toLowerCase();
  return clean(left) === clean(right);
}

/**
 * Looks up the Appwrite project and the GitHub repository of a folder.
 * What the local appwrite.config.json lacks (endpoint, organization, project name) is filled in; values that are set are kept.
 * A linked Appwrite project or GitHub repository that no longer exists is set back to empty, so a new one can be linked or created.
 */
export async function recheckProject(projectPath: string, signal?: AbortSignal): Promise<RecheckResult> {
  const configPath = path.join(projectPath, "appwrite.config.json");
  const config = JSON.parse(await readFile(configPath, "utf8").catch(() => "{}")) as Record<string, unknown>;
  const read = (key: string): string => (typeof config[key] === "string" ? (config[key] as string) : "");
  const result: RecheckResult = { filled: [], cleared: [], endpoint: read("endpoint"), organizationId: read("organizationId"), projectName: read("projectName"), projectId: read("projectId"), message: "" };
  const notes: string[] = [];

  if (await clearMissingRepository(projectPath, signal)) {
    result.cleared.push("Git repository");
  }

  if (!result.projectId) {
    notes.push("There is no Appwrite project ID in appwrite.config.json yet. Link a project first.");
  } else {
    const snapshot = await loadAppwriteSnapshot(signal);
    if (!snapshot.installed || !snapshot.loggedIn) {
      notes.push(snapshot.message || "Sign in to Appwrite first (Accounts), then check again.");
    } else {
      const remote = snapshot.projects.find((project) => project.id === result.projectId);
      if (!remote) {
        if (!result.endpoint || !snapshot.endpoint || sameEndpoint(result.endpoint, snapshot.endpoint)) {
          // The project is gone from the endpoint it lived on: the link is set back to empty.
          for (const key of ["projectId", "endpoint", "organizationId"]) {
            delete config[key];
          }
          await writeFile(configPath, serializeConfig(config), "utf8");
          result.cleared.push("Appwrite project");
          Object.assign(result, { projectId: "", endpoint: "", organizationId: "" });
        } else {
          notes.push(`Project ${result.projectId} lives on ${result.endpoint}, but you are signed in on ${snapshot.endpoint}. Nothing was changed.`);
        }
      } else {
        const known = { endpoint: remote.endpoint || snapshot.endpoint, organizationId: remote.organizationId, projectName: remote.name };
        for (const [key, value] of Object.entries(known) as Array<[keyof typeof known, string]>) {
          if (value && !read(key)) {
            config[key] = value;
            result[key] = value;
            result.filled.push(key);
          }
        }
        if (result.filled.length > 0) {
          await writeFile(configPath, serializeConfig(config), "utf8");
        }
      }
    }
  }

  const parts = [
    result.cleared.length > 0 ? `${result.cleared.join(" and ")} no longer exist${result.cleared.length === 1 ? "s" : ""} and ${result.cleared.length === 1 ? "was" : "were"} set back to empty: you can link or create a new one.` : "",
    result.filled.length > 0 ? `Found ${result.filled.join(", ")}.` : "",
    ...notes,
  ].filter(Boolean);
  return { ...result, message: parts.join(" ") || "Nothing new: everything that can be known is already filled in." };
}

/** Removes the origin remote when its GitHub repository was deleted. Returns whether it did. Other failures (offline, not signed in) change nothing. */
async function clearMissingRepository(projectPath: string, signal?: AbortSignal): Promise<boolean> {
  let remote = "";
  try {
    remote = (await runCommand("git", ["remote", "get-url", "origin"], { cwd: projectPath, signal })).stdout.trim();
  } catch {
    return false;
  }
  const slug = githubSlug(remote);
  if (!slug) {
    return false;
  }
  try {
    await runCommand("gh", ["api", `repos/${slug}`, "--jq", ".full_name"], { cwd: projectPath, signal });
    return false;
  } catch (error) {
    if (!/HTTP 404|Not Found/i.test(formatCommandError(error))) {
      return false;
    }
  }
  await runCommand("git", ["remote", "remove", "origin"], { cwd: projectPath, signal });
  return true;
}
