import { mkdir, stat } from "node:fs/promises";
import path from "node:path";
import type { CreateProjectRequest, HostToWebview, ProgressStepId, WebviewToHost, WizardPreset } from "../protocol.js";
import { loadAppwriteSnapshot } from "../services/appwriteService.js";
import { formatCommandError, ProjectCreateError } from "../services/errors.js";
import { loadGithubSnapshot } from "../services/gitService.js";
import { createProject } from "../services/projectCreator.js";
import { parseCreateRequest } from "../services/requestParser.js";
import { loadTemplateCatalog } from "../services/templateCatalog.js";
import { firstFreeName, fixAction, isFixId } from "../services/fixes.js";
import { classifyProjectName, resolveProjectDirectory, validationResult } from "../services/validation.js";

const INCOMING_TYPES = new Set([
  "ready",
  "pickFolder",
  "validateName",
  "refreshAppwrite",
  "refreshGithub",
  "fix",
  "create",
  "cancel",
]);

export interface WizardHost {
  post(message: HostToWebview): void;
  output: { appendLine(value: string): void };
  getExtensionPath(): string;
  getLastRootFolder(): string;
  rememberRootFolder(rootFolder: string): Promise<void>;
  rememberCreatedProject(project: {
    name: string;
    path: string;
    projectId: string;
    endpoint: string;
    organizationId: string;
  }): Promise<void>;
  getPreset(): WizardPreset | undefined;
  isCreating(): boolean;
  beginCreate(): AbortSignal;
  finishCreate(): void;
  cancelCreate(): void;
  pickFolder(): Promise<string | undefined>;
  openProject(projectPath: string): Promise<void>;
  runInTerminal(title: string, command: string, onClosed: () => void): void;
  openExternal(url: string): void;
}

export async function handleWizardMessage(host: WizardHost, message: unknown): Promise<void> {
  if (!isIncoming(message)) {
    return;
  }
  switch (message.type) {
    case "ready":
      await sendInit(host);
      return;
    case "pickFolder":
      await pickFolder(host);
      return;
    case "validateName":
      await validateName(host, message.rootFolder, message.projectName, message.intent === "add" ? "add" : "create");
      return;
    case "refreshAppwrite":
      host.post({ type: "appwrite", payload: await loadAppwriteSnapshot() });
      host.post({ type: "catalog", payload: await loadTemplateCatalog() });
      return;
    case "refreshGithub":
      host.post({ type: "github", payload: await loadGithubSnapshot() });
      return;
    case "fix":
      await runFix(host, message);
      return;
    case "cancel":
      host.cancelCreate();
      return;
    case "create":
      await runCreate(host, message.payload);
      return;
    default:
      return;
  }
}

async function runFix(host: WizardHost, message: Extract<WebviewToHost, { type: "fix" }>): Promise<void> {
  if (message.fix === "createRoot") {
    const root = (message.rootFolder ?? "").trim();
    if (!root || !path.isAbsolute(root)) {
      host.post({ type: "validation", payload: { ...validationResult("root-missing"), message: "Enter an absolute path for the parent folder first." } });
      return;
    }
    try {
      await mkdir(root, { recursive: true });
      host.post({ type: "folderPicked", path: root });
    } catch (error) {
      const reason = error instanceof Error ? error.message : "unknown error";
      host.post({ type: "validation", payload: { ...validationResult("root-missing"), message: `The folder could not be created: ${reason}` } });
    }
    return;
  }
  if (message.fix === "freeName") {
    const root = (message.rootFolder ?? "").trim();
    const name = (message.projectName ?? "").trim();
    if (!root || classifyProjectName(name) !== "ok") {
      return;
    }
    const exists = async (candidate: string): Promise<boolean> => stat(path.join(root, candidate)).then(() => true, () => false);
    const candidate = await firstFreeName(name, exists);
    host.post({ type: "nameFixed", name: candidate });
    return;
  }
  if (!isFixId(message.fix)) {
    return;
  }
  const action = fixAction(message.fix, process.platform);
  if (action.kind === "url") {
    host.openExternal(action.url);
    return;
  }
  const refresh = async (): Promise<void> => {
    if (message.fix.startsWith("appwrite")) {
      host.post({ type: "appwrite", payload: await loadAppwriteSnapshot() });
      host.post({ type: "catalog", payload: await loadTemplateCatalog() });
    } else {
      host.post({ type: "github", payload: await loadGithubSnapshot() });
    }
  };
  host.runInTerminal(action.title, action.command, () => {
    void refresh();
  });
}

async function sendInit(host: WizardHost): Promise<void> {
  const [catalog, appwrite, github] = await Promise.all([
    loadTemplateCatalog(),
    loadAppwriteSnapshot(),
    loadGithubSnapshot(),
  ]);
  host.post({
    type: "init",
    payload: {
      lastRootFolder: host.getLastRootFolder(),
      catalog,
      appwrite,
      github,
      preset: host.getPreset(),
    },
  });
}

async function pickFolder(host: WizardHost): Promise<void> {
  const folder = await host.pickFolder();
  if (folder) {
    host.post({ type: "folderPicked", path: folder });
  }
}

async function validateName(
  host: WizardHost,
  rootFolder: string,
  projectName: string,
  intent: "create" | "add",
): Promise<void> {
  if (intent === "add") {
    let exists = false;
    try {
      exists = (await stat(rootFolder)).isDirectory();
    } catch {
      exists = false;
    }
    host.post({
      type: "validation",
      payload: exists ? validationResult("ok", rootFolder) : validationResult("root-missing", rootFolder),
    });
    return;
  }
  const code = classifyProjectName(projectName);
  if (code !== "ok") {
    host.post({ type: "validation", payload: validationResult(code) });
    return;
  }
  let rootIsDirectory = false;
  try {
    rootIsDirectory = (await stat(rootFolder)).isDirectory();
  } catch {
    rootIsDirectory = false;
  }
  if (!rootIsDirectory) {
    host.post({ type: "validation", payload: validationResult("root-missing") });
    return;
  }
  const projectPath = resolveProjectDirectory(rootFolder, projectName);
  try {
    await stat(projectPath);
    host.post({ type: "validation", payload: validationResult("exists", projectPath) });
  } catch {
    host.post({ type: "validation", payload: validationResult("ok", projectPath) });
  }
}

async function runCreate(host: WizardHost, payload: CreateProjectRequest): Promise<void> {
  if (host.isCreating()) {
    return;
  }
  const request = parseCreateRequest(payload);
  const signal = host.beginCreate();
  try {
    const created = await createProject({
      request,
      signal,
      onProgress: (payload) => host.post({ type: "progress", payload }),
    });
    if (request.intent === "create") {
      await host.rememberRootFolder(request.rootFolder);
    }
    await host.rememberCreatedProject({
      name: request.projectName,
      path: created.projectPath,
      projectId: created.projectId,
      endpoint: created.endpoint,
      organizationId: created.organizationId,
    });
    host.post({ type: "progress", payload: { step: "open", status: "active", message: "Opening a new window…" } });
    await host.openProject(created.projectPath);
    host.post({ type: "progress", payload: { step: "open", status: "done", message: "Project geopend." } });
    host.post({ type: "completed", projectPath: created.projectPath });
  } catch (error) {
    const step: ProgressStepId = error instanceof ProjectCreateError ? error.step : "open";
    const message = formatCommandError(error);
    host.output.appendLine(message);
    host.post({ type: "progress", payload: { step, status: "error", message } });
    host.post({ type: "failed", message, step });
  } finally {
    host.finishCreate();
  }
}

function isIncoming(message: unknown): message is WebviewToHost {
  if (!message || typeof message !== "object") {
    return false;
  }
  const type = (message as { type?: unknown }).type;
  return typeof type === "string" && INCOMING_TYPES.has(type);
}
