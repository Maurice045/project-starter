import { rm } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { runCommand } from "./cliEnv.js";
import { formatCommandError, isUnknownCommand } from "./errors.js";
import { githubSlug } from "./gitService.js";

export interface RemoveParts {
  folder: boolean;
  appwrite: boolean;
  git: boolean;
}

export interface RemoveTarget {
  projectPath: string;
  projectId: string;
  gitRemote: string;
}

export interface RemoveOutcome {
  label: string;
  ok: boolean;
  message: string;
}

/** Throws when a folder is too important to delete as a project folder: a root, the home folder or a top-level folder. */
export function assertRemovableFolder(folder: string): string {
  const resolved = path.resolve(folder);
  const parts = resolved.split(path.sep).filter(Boolean);
  if (!path.isAbsolute(folder) || resolved === path.parse(resolved).root || resolved === path.resolve(homedir()) || parts.length < 3) {
    throw new Error(`${resolved} is not a folder that may be deleted as a project.`);
  }
  return resolved;
}

/**
 * Deletes the chosen parts of a project, in this order: the GitHub repository, the Appwrite project, the local folder.
 * A part that fails does not stop the next one; every result is reported.
 */
export async function removeParts(target: RemoveTarget, parts: RemoveParts, signal?: AbortSignal): Promise<RemoveOutcome[]> {
  const outcomes: RemoveOutcome[] = [];
  const attempt = async (label: string, action: () => Promise<string>): Promise<void> => {
    try {
      outcomes.push({ label, ok: true, message: await action() });
    } catch (error) {
      outcomes.push({ label, ok: false, message: formatCommandError(error) });
    }
  };
  if (parts.git) {
    await attempt("GitHub repository", async () => {
      const slug = githubSlug(target.gitRemote);
      if (!slug) {
        throw new Error("The remote is not a GitHub repository.");
      }
      try {
        await runCommand("gh", ["repo", "delete", slug, "--yes"], { cwd: target.projectPath, signal });
      } catch (error) {
        if (/delete_repo/i.test(formatCommandError(error))) {
          throw new Error(`${formatCommandError(error)}\nRun "gh auth refresh -h github.com -s delete_repo" once, then try again.`);
        }
        throw error;
      }
      return `Deleted ${slug}.`;
    });
  }
  if (parts.appwrite) {
    await attempt("Appwrite project", async () => {
      if (!target.projectId) {
        throw new Error("This project has no Appwrite project ID.");
      }
      try {
        await runCommand("appwrite", ["project", "delete", "--project-id", target.projectId, "--force"], { cwd: target.projectPath, signal });
      } catch (error) {
        if (!isUnknownCommand(error)) {
          throw error;
        }
        await runCommand("appwrite", ["projects", "delete", "--project-id", target.projectId, "--force"], { cwd: target.projectPath, signal });
      }
      return `Deleted ${target.projectId}.`;
    });
  }
  if (parts.folder) {
    await attempt("Local folder", async () => {
      const folder = assertRemovableFolder(target.projectPath);
      await rm(folder, { recursive: true, force: true });
      return `Deleted ${folder}.`;
    });
  }
  return outcomes;
}
