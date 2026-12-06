import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ProgressUpdate } from "../protocol.js";
import { finalizeLocalAppwriteConfig } from "./appwriteService.js";
import { runCommand } from "./cliEnv.js";
import { writeEnvFiles } from "./envFiles.js";
import { formatCommandError, isAuthFailure } from "./errors.js";
import { pathExists } from "./fsUtil.js";
import { scanProjectFolder } from "./projectScan.js";

export interface Linked {
  projectId: string;
  endpoint: string;
  organizationId: string;
}

type Report = (update: ProgressUpdate) => void;

/** After a repository was cloned: links the project when it carries an appwrite.config.json. */
export async function detectRepositoryProject(projectPath: string, projectName: string, report: Report): Promise<Linked> {
  report({ step: "appwrite", status: "active", message: "Looking for an Appwrite project in the repository…" });
  const { appwrite } = await scanProjectFolder(projectPath);
  const usable = appwrite.found && !appwrite.error && appwrite.projectId.length > 0 && appwrite.endpoint.length > 0;
  if (!usable) {
    const reason = appwrite.error || (appwrite.found ? "appwrite.config.json has no project id or endpoint." : "No appwrite.config.json in the repository.");
    report({ step: "appwrite", status: "done", message: `${reason} Added as a plain Git project.` });
    report({ step: "template", status: "done", message: "No site or function." });
    report({ step: "env", status: "done", message: "No Appwrite environment written." });
    report({ step: "user", status: "done", message: "No Appwrite project, so no user." });
    return { projectId: "", endpoint: "", organizationId: "" };
  }
  report({ step: "appwrite", status: "done", message: `Linked to Appwrite project ${appwrite.projectName || appwrite.projectId} (${appwrite.projectId}).` });
  report({ step: "template", status: "done", message: `${appwrite.sites} site(s) and ${appwrite.functions} function(s) come from the repository.` });
  report({ step: "env", status: "active", message: "Writing .env…" });
  if (!(await pathExists(path.join(projectPath, ".env")))) {
    await writeEnvFiles(projectPath, { projectName: appwrite.projectName || projectName, projectId: appwrite.projectId, endpoint: appwrite.endpoint });
  }
  report({ step: "env", status: "done", message: "Wrote PROJECT_NAME, APPWRITE_PROJECT_ID, and APPWRITE_ENDPOINT." });
  report({ step: "user", status: "done", message: "No user added." });
  return { projectId: appwrite.projectId, endpoint: appwrite.endpoint, organizationId: appwrite.organizationId };
}

/** Initialises the folder for an existing Appwrite project and pulls all of its sites and functions. */
export async function pullExistingProject(options: {
  projectPath: string;
  projectName: string;
  linked: Linked;
  signal: AbortSignal;
  report: Report;
  setStep: (step: ProgressUpdate["step"]) => void;
}): Promise<void> {
  const { projectPath, projectName, linked, signal, report, setStep } = options;
  setStep("appwrite");
  report({ step: "appwrite", status: "active", message: "Initialising the local project…" });
  const warning = await finalizeLocalAppwriteConfig(projectPath, {
    projectId: linked.projectId,
    projectName,
    endpoint: linked.endpoint,
    organizationId: linked.organizationId,
  }, signal);
  report({ step: "appwrite", status: "done", message: warning ? `${linked.projectId} (the CLI reported a notice)` : linked.projectId });

  setStep("template");
  report({ step: "template", status: "active", message: "Pulling all sites and functions…" });
  const notes: string[] = [];
  for (const kind of ["site", "function"] as const) {
    try {
      await runCommand("appwrite", ["pull", kind, "--all", "-f"], { cwd: projectPath, signal });
    } catch (error) {
      if (isAuthFailure(error)) {
        throw error;
      }
      notes.push(`${kind}s: ${formatCommandError(error)}`);
    }
  }
  const counts = await countResources(projectPath);
  report({
    step: "template",
    status: "done",
    message: `Pulled ${counts.sites} site(s) and ${counts.functions} function(s).${notes.length > 0 ? ` ${notes.join(" ")}` : ""}`,
  });

  setStep("env");
  report({ step: "env", status: "active", message: "Writing .env…" });
  await writeEnvFiles(projectPath, { projectName, projectId: linked.projectId, endpoint: linked.endpoint });
  report({ step: "env", status: "done", message: "Wrote PROJECT_NAME, APPWRITE_PROJECT_ID, and APPWRITE_ENDPOINT." });
  report({ step: "user", status: "done", message: "No user added." });
}

async function countResources(projectPath: string): Promise<{ sites: number; functions: number }> {
  try {
    const parsed = JSON.parse(await readFile(path.join(projectPath, "appwrite.config.json"), "utf8")) as { sites?: unknown[]; functions?: unknown[] };
    return { sites: Array.isArray(parsed.sites) ? parsed.sites.length : 0, functions: Array.isArray(parsed.functions) ? parsed.functions.length : 0 };
  } catch {
    return { sites: 0, functions: 0 };
  }
}
