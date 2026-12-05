import { rm } from "node:fs/promises";
import path from "node:path";
import type { CreateProjectRequest, ProgressStepId, ProgressUpdate, ResourceSelection } from "../protocol.js";
import { createAppwriteProject, finalizeLocalAppwriteConfig, loadAppwriteSnapshot } from "./appwriteService.js";
import { writeEnvFiles } from "./envFiles.js";
import { formatCommandError, ProjectCreateError } from "./errors.js";
import { cloneRepository, configureGitRepository } from "./gitService.js";
import { runCommand } from "./cliEnv.js";
import { readFile } from "node:fs/promises";
import { applyProjectResources } from "./templatePull.js";
import { pathExists } from "./fsUtil.js";
import { createFirstUser } from "./firstUser.js";
import { detectRepositoryProject, pullExistingProject } from "./sourceFlows.js";
import { clearFolder, prepareEmptyFolder } from "./folders.js";
import { assertEndpoint, classifyProjectName, resolveProjectDirectory } from "./validation.js";

export type ProgressReporter = (update: ProgressUpdate) => void;

export interface CreateProjectOptions {
  request: CreateProjectRequest;
  signal: AbortSignal;
  onProgress: ProgressReporter;
}

export interface CreatedProjectResult {
  projectPath: string;
  projectId: string;
  endpoint: string;
  organizationId: string;
}

export async function createProject(options: CreateProjectOptions): Promise<CreatedProjectResult> {
  const { request, signal, onProgress } = options;
  const projectPath = request.intent === "add"
    ? request.rootFolder
    : resolveProjectDirectory(request.rootFolder, request.projectName);
  let directoryCreated = false;
  let directoryReused = false;
  let appwriteCreated = false;
  let failedStep: ProgressStepId = "prepare";

  try {
    failedStep = "prepare";
    throwIfAborted(signal);
    onProgress({ step: "prepare", status: "active", message: "Checking the target folder…" });
    if (request.intent === "add") {
      if (!(await pathExists(projectPath))) {
        throw new Error("The existing project was not found.");
      }
    } else {
      const prepared = await prepareEmptyFolder(projectPath);
      directoryCreated = !prepared.reused;
      directoryReused = prepared.reused;
    }
    onProgress({ step: "prepare", status: "done", message: projectPath });

    let repositoryCloned = false;
    if (request.intent === "create" && request.git.mode === "clone") {
      failedStep = "git";
      throwIfAborted(signal);
      onProgress({ step: "git", status: "active", message: "Cloning the Git repository…" });
      const cloneMessage = await cloneRepository(projectPath, request.git.remoteUrl, signal);
      repositoryCloned = true;
      onProgress({ step: "git", status: "done", message: cloneMessage });
    }

    failedStep = "appwrite";
    throwIfAborted(signal);
    let linked = { projectId: "", endpoint: "", organizationId: "" };
    if (request.source === "git") {
      linked = await detectRepositoryProject(projectPath, request.projectName, onProgress);
    } else if (request.source === "appwrite") {
      linked = await linkAppwriteProject(request, signal, () => {
        appwriteCreated = true;
      });
      await pullExistingProject({
        projectPath,
        projectName: request.projectName,
        linked,
        signal,
        report: onProgress,
        setStep: (step) => {
          failedStep = step;
        },
      });
    } else if (request.appwrite.mode !== "skip") {
      linked = await linkAppwriteProject(request, signal, () => {
        appwriteCreated = true;
      });
    }
    if (request.source === "scratch" && request.appwrite.mode === "skip") {
      onProgress({ step: "appwrite", status: "done", message: "No Appwrite project." });
      onProgress({ step: "template", status: "done", message: "No site or function." });
      onProgress({ step: "env", status: "done", message: "No Appwrite environment written." });
      onProgress({ step: "user", status: "done", message: "No Appwrite project, so no user." });
    } else if (request.source === "scratch") {
      onProgress({ step: "appwrite", status: "active", message: "Configuring the Appwrite project…" });
      onProgress({ step: "appwrite", status: "done", message: linked.projectId });

    failedStep = "template";
    throwIfAborted(signal);
    onProgress({ step: "template", status: "active", message: "Pulling the site and function templates…" });
    const pulled = await applyProjectResources({
      projectPath,
      projectName: request.projectName,
      projectId: linked.projectId,
      endpoint: linked.endpoint,
      organizationId: linked.organizationId,
      selection: request.scaffold,
      signal,
    });
    onProgress({ step: "template", status: "done", message: pulled });

    failedStep = "env";
    throwIfAborted(signal);
    onProgress({ step: "env", status: "active", message: "Writing .env and appwrite.config.json…" });
    const envPath = path.join(projectPath, ".env");
    if (request.intent === "create" || !(await pathExists(envPath))) {
      await writeEnvFiles(projectPath, {
        projectName: request.projectName,
        projectId: linked.projectId,
        endpoint: linked.endpoint,
      });
    }
    const initWarning = request.intent === "add"
      ? ""
      : await finalizeLocalAppwriteConfig(projectPath, {
        projectId: linked.projectId,
        projectName: request.projectName,
        endpoint: linked.endpoint,
        organizationId: linked.organizationId,
      }, signal);
    onProgress({
      step: "env",
      status: "done",
      message: initWarning
        ? "Environment files written. CLI init reported a notice; the local config was updated."
        : "Wrote PROJECT_NAME, APPWRITE_PROJECT_ID, and APPWRITE_ENDPOINT.",
    });

    failedStep = "user";
    throwIfAborted(signal);
    if (request.firstUser.enabled) {
      onProgress({ step: "user", status: "active", message: "Adding the first user…" });
      onProgress({ step: "user", status: "done", message: await createFirstUser(projectPath, request.firstUser, signal) });
    } else {
      onProgress({ step: "user", status: "done", message: "No user added." });
    }
    }

    failedStep = "git";
    throwIfAborted(signal);
    if (repositoryCloned || request.git.mode === "none" || request.intent === "add") {
      if (!repositoryCloned) {
        onProgress({ step: "git", status: "done", message: "No Git repository." });
      }
    } else {
      onProgress({ step: "git", status: "active", message: "Creating the Git repository…" });
      const gitMessage = await configureGitRepository(projectPath, request.projectName, request.git, signal);
      onProgress({ step: "git", status: "done", message: gitMessage });
    }

    failedStep = "push";
    throwIfAborted(signal);
    if (request.push) {
      onProgress({ step: "push", status: "active", message: "Pushing sites and functions…" });
      const pushed = await pushCreatedResources(projectPath, request, signal);
      const domains = await attachCustomDomains(projectPath, request, pushed, signal);
      onProgress({ step: "push", status: "done", message: `Push started. Resources linked through providerRepositoryId were skipped.${domains}` });
    } else {
      onProgress({ step: "push", status: "done", message: "Not pushed." });
    }
    return {
      projectPath,
      projectId: linked.projectId,
      endpoint: linked.endpoint,
      organizationId: linked.organizationId,
    };
  } catch (error) {
    onProgress({
      step: failedStep,
      status: "error",
      message: formatCommandError(error),
    });
    let rolledBack = false;
    if (directoryCreated || directoryReused) {
      try {
        if (directoryCreated) {
          await rm(projectPath, { recursive: true, force: true });
        } else {
          await clearFolder(projectPath);
        }
        rolledBack = true;
      } catch {
        rolledBack = false;
      }
    }
    const hint = [
      formatCommandError(error),
      rolledBack ? "The local folder was removed." : "",
      appwriteCreated
        ? "The Appwrite project still exists. Choose it as an existing project on the next attempt, or use another project name."
        : "",
      failedStep === "git" && request.git.mode === "new"
        ? "If the GitHub repository was already created, delete it manually or choose another repository name."
        : "",
    ].filter((part) => part.length > 0).join(" ");
    throw new ProjectCreateError(hint, failedStep, rolledBack);
  }
}

async function pushCreatedResources(
  projectPath: string,
  request: CreateProjectRequest,
  signal: AbortSignal,
): Promise<{ site: boolean; function: boolean }> {
  const pushed = { site: false, function: false };
  const configPath = path.join(projectPath, "appwrite.config.json");
  const parsed = JSON.parse(await readFile(configPath, "utf8")) as { sites?: Array<Record<string, unknown>>; functions?: Array<Record<string, unknown>> };
  if (request.scaffold.site.setup !== "skip" && !hasProviderRepository(parsed.sites, request.scaffold.site.id)) {
    await runCommand("appwrite", ["push", "site", "--site-id", request.scaffold.site.id, "--force", "--no-logs", "-A"], {
      cwd: projectPath,
      signal,
    });
    pushed.site = true;
  }
  if (request.scaffold.function.setup !== "skip" && !hasProviderRepository(parsed.functions, request.scaffold.function.id)) {
    await runCommand("appwrite", ["push", "function", "--function-id", request.scaffold.function.id, "--force", "--no-logs", "-A"], {
      cwd: projectPath,
      signal,
    });
    pushed.function = true;
  }
  return pushed;
}

async function attachCustomDomains(
  projectPath: string,
  request: CreateProjectRequest,
  pushed: { site: boolean; function: boolean },
  signal: AbortSignal,
): Promise<string> {
  const notes: string[] = [];
  const targets: Array<{ kind: "site" | "function"; resource: ResourceSelection }> = [
    { kind: "site", resource: request.scaffold.site },
    { kind: "function", resource: request.scaffold.function },
  ];
  for (const { kind, resource } of targets) {
    if (resource.setup === "skip" || !resource.domain) {
      continue;
    }
    if (!pushed[kind]) {
      notes.push(`${resource.domain} was not attached because the ${kind} was not pushed from here.`);
      continue;
    }
    try {
      await runCommand("appwrite", ["proxy", `create-${kind}-rule`, "--domain", resource.domain, `--${kind}-id`, resource.id, "--force"], {
        cwd: projectPath,
        signal,
      });
      notes.push(`${resource.domain} attached to the ${kind}.`);
    } catch (error) {
      notes.push(`${resource.domain} could not be attached to the ${kind}: ${formatCommandError(error)}`);
    }
  }
  return notes.length > 0 ? ` ${notes.join(" ")}` : "";
}

function hasProviderRepository(resources: Array<Record<string, unknown>> | undefined, id: string): boolean {
  const resource = resources?.find((item) => item.$id === id);
  return typeof resource?.providerRepositoryId === "string" && resource.providerRepositoryId.length > 0;
}

async function linkAppwriteProject(
  request: CreateProjectRequest,
  signal: AbortSignal,
  onRemoteCreated: () => void,
): Promise<{ projectId: string; endpoint: string; organizationId: string }> {
  if (request.intent === "create" && classifyProjectName(request.projectName) !== "ok") {
    throw new Error("The project name is invalid.");
  }
  if (request.appwrite.mode === "existing") {
    return {
      projectId: request.appwrite.projectId,
      endpoint: assertEndpoint(request.appwrite.endpoint),
      organizationId: request.appwrite.organizationId,
    };
  }
  if (request.appwrite.mode !== "new") {
    throw new Error("Choose how Appwrite should be connected.");
  }
  if (!request.appwrite.organizationId) {
    throw new Error("Choose an Appwrite organization.");
  }
  const snapshot = await loadAppwriteSnapshot(signal);
  if (!snapshot.installed) {
    throw new Error(snapshot.message || "Appwrite CLI is not available.");
  }
  if (!snapshot.loggedIn) {
    throw new Error(snapshot.message || "Appwrite CLI is not signed in.");
  }
  const created = await createAppwriteProject(
    request.appwrite.name,
    request.appwrite.id,
    request.appwrite.organizationId,
    signal,
  );
  onRemoteCreated();
  return {
    projectId: created.projectId,
    endpoint: assertEndpoint(created.endpoint || snapshot.endpoint),
    organizationId: created.organizationId || request.appwrite.organizationId,
  };
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    const aborted = new Error("Creation cancelled.");
    aborted.name = "AbortError";
    throw aborted;
  }
}
