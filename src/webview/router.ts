import { mkdir, stat } from "node:fs/promises";
import path from "node:path";
import type { CreateProjectRequest, HostToWebview, ProgressStepId, SavedLogin, WebviewToHost, WizardPreset } from "../protocol.js";
import { loadAppwriteSnapshot } from "../services/appwriteService.js";
import { formatCommandError, ProjectCreateError } from "../services/errors.js";
import { loadGithubSnapshot } from "../services/gitService.js";
import { createProject } from "../services/projectCreator.js";
import { parseCreateRequest } from "../services/requestParser.js";
import { loadTemplateCatalog } from "../services/templateCatalog.js";
import { runLogin, type AppwriteCredentials, type LoginProvider } from "../services/cliLogin.js";
import { isCloudEndpoint } from "../services/endpoint.js";
import { clearFolder, describeFolder, folderState } from "../services/folders.js";
import { firstFreeName, fixAction, isFixId } from "../services/fixes.js";
import { assertEndpoint, classifyProjectName, resolveProjectDirectory, validationResult } from "../services/validation.js";

const INCOMING_TYPES = new Set([
  "ready",
  "pickFolder",
  "validateName",
  "refreshAppwrite",
  "refreshGithub",
  "login",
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
  confirm(message: string, action: string): Promise<boolean>;
  getSavedLogin(): Promise<SavedLogin>;
  getSavedPassword(): Promise<string | undefined>;
  saveLogin(details: { endpoint: string; email: string; mfa: string; selfSigned: boolean }, password: string | undefined): Promise<void>;
  forgetLogin(): Promise<void>;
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
    case "login":
      await handleLogin(host, message.provider, message.action, message.credentials);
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

const logins = new Map<LoginProvider, { abort: AbortController; url: string }>();

async function handleLogin(
  host: WizardHost,
  provider: LoginProvider,
  action: "start" | "cancel" | "open" | "forget",
  raw?: { endpoint: string; email: string; password: string; mfa: string; code: string; selfSigned: boolean; remember: boolean },
): Promise<void> {
  const current = logins.get(provider);
  if (action === "open") {
    if (current?.url) {
      host.openExternal(current.url);
    }
    return;
  }
  if (action === "cancel") {
    current?.abort.abort();
    return;
  }
  if (action === "forget") {
    await host.forgetLogin();
    host.post({ type: "savedLogin", payload: await host.getSavedLogin() });
    return;
  }
  let credentials: AppwriteCredentials | undefined;
  if (provider === "appwrite" && raw) {
    try {
      const endpoint = raw.endpoint.trim() ? assertEndpoint(raw.endpoint) : "";
      const password = raw.password || (isCloudEndpoint(endpoint) ? "" : (await host.getSavedPassword()) ?? "");
      credentials = { ...raw, endpoint, email: raw.email.trim(), password };
      if (!isCloudEndpoint(endpoint) && (!credentials.email || !credentials.password)) {
        host.post({ type: "login", provider, status: "error", message: "Enter the email and password of your self-hosted Appwrite account." });
        return;
      }
    } catch (error) {
      host.post({ type: "login", provider, status: "error", message: error instanceof Error ? error.message : "The endpoint is invalid." });
      return;
    }
  }
  current?.abort.abort();
  const entry = { abort: new AbortController(), url: "" };
  logins.set(provider, entry);
  host.post({ type: "login", provider, status: "waiting" });
  try {
    await runLogin(provider, (device) => {
      entry.url = device.url;
      host.post({ type: "login", provider, status: "waiting", code: device.code, url: device.url });
      host.openExternal(device.url);
    }, entry.abort.signal, credentials);
    host.post({ type: "login", provider, status: "done" });
    if (provider === "appwrite" && raw) {
      if (raw.remember) {
        const typed = raw.password.length > 0 ? raw.password : undefined;
        await host.saveLogin({ endpoint: credentials?.endpoint ?? "", email: raw.email.trim(), mfa: raw.mfa, selfSigned: raw.selfSigned }, typed);
      } else {
        await host.forgetLogin();
      }
      host.post({ type: "savedLogin", payload: await host.getSavedLogin() });
    }
    if (provider === "appwrite") {
      host.post({ type: "appwrite", payload: await loadAppwriteSnapshot() });
      host.post({ type: "catalog", payload: await loadTemplateCatalog() });
    } else {
      host.post({ type: "github", payload: await loadGithubSnapshot() });
    }
  } catch (error) {
    host.post({
      type: "login",
      provider,
      status: entry.abort.signal.aborted ? "idle" : "error",
      message: error instanceof Error ? error.message : "Sign-in failed.",
    });
  } finally {
    if (logins.get(provider) === entry) {
      logins.delete(provider);
    }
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
      login: await host.getSavedLogin(),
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
  const state = await folderState(projectPath);
  const folderCode = state === "missing" ? "ok" : state === "empty" ? "exists-empty" : "exists";
  host.post({ type: "validation", payload: validationResult(folderCode, projectPath) });
}

/** Asks once before folders that are not empty are emptied for reuse. Returns false when the user declines. */
async function confirmAndEmptyFolders(host: WizardHost, request: CreateProjectRequest): Promise<boolean> {
  const candidates = request.intent === "create"
    ? [resolveProjectDirectory(request.rootFolder, request.projectName)]
    : [
      request.scaffold.site.setup !== "skip" ? path.join(request.rootFolder, "sites", request.scaffold.site.id) : "",
      request.scaffold.function.setup !== "skip" ? path.join(request.rootFolder, "functions", request.scaffold.function.id) : "",
    ].filter((directory) => directory.length > 0);
  const filled: Array<{ directory: string; count: number; sample: string[] }> = [];
  for (const directory of candidates) {
    if ((await folderState(directory)) === "filled") {
      filled.push({ directory, ...(await describeFolder(directory)) });
    }
  }
  if (filled.length === 0) {
    return true;
  }
  const lines = filled.map((item) => `${item.directory} (${item.count} items, for example ${item.sample.join(", ")})`);
  const confirmed = await host.confirm(
    `${filled.length === 1 ? "This folder is" : "These folders are"} not empty and will be emptied before it is reused. This cannot be undone.\n\n${lines.join("\n")}`,
    "Empty and continue",
  );
  if (!confirmed) {
    return false;
  }
  for (const item of filled) {
    await clearFolder(item.directory);
  }
  return true;
}

async function runCreate(host: WizardHost, payload: CreateProjectRequest): Promise<void> {
  if (host.isCreating()) {
    return;
  }
  const request = parseCreateRequest(payload);
  if (!(await confirmAndEmptyFolders(host, request))) {
    host.post({ type: "failed", message: "Creation cancelled: the existing folder was left as it is." });
    return;
  }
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
