import { mkdir, stat } from "node:fs/promises";
import path from "node:path";
import type { CreateProjectRequest, HostToWebview, ProgressStepId, SavedConnection, WebviewToHost, WizardPreset } from "../protocol.js";
import { deleteSessions, listSessions, loadAppwriteSnapshot, logoutSession, switchSession } from "../services/appwriteService.js";
import { formatCommandError, ProjectCreateError } from "../services/errors.js";
import { loadGithubSnapshot, logoutGithubLogin, scanRemoteRepository, switchGithubLogin } from "../services/gitService.js";
import { createProject } from "../services/projectCreator.js";
import { parseCreateRequest } from "../services/requestParser.js";
import { loadTemplateCatalog } from "../services/templateCatalog.js";
import { runLogin, type AppwriteCredentials, type LoginProvider } from "../services/cliLogin.js";
import { CLOUD_ENDPOINT, connectionId, isCloudEndpoint } from "../services/endpoint.js";
import { findProjects, scanProjectFolder } from "../services/projectScan.js";
import { clearFolder, describeFolder, folderState } from "../services/folders.js";
import { firstFreeName, fixAction, isFixId } from "../services/fixes.js";
import { assertEndpoint, classifyProjectName, resolveProjectDirectory, validationResult } from "../services/validation.js";

const INCOMING_TYPES = new Set([
  "ready",
  "pickFolder",
  "validateName",
  "scanFolder",
  "scanFolders",
  "scanRepository",
  "importProjects",
  "refreshAppwrite",
  "refreshGithub",
  "login",
  "openAccounts",
  "fix",
  "create",
  "cancel",
]);

/** What the sign-in and account switching need from their host: the wizard or the Accounts view. */
export interface AccountsHost {
  post(message: HostToWebview): void;
  output: { appendLine(value: string): void };
  openExternal(url: string): void;
  runInTerminal(title: string, command: string, onClosed: () => void): void;
  listConnections(): Promise<SavedConnection[]>;
  getSavedPassword(id: string): Promise<string | undefined>;
  saveLogin(details: { endpoint: string; email: string; mfa: string; selfSigned: boolean }, password: string | undefined): Promise<void>;
  forgetLogin(id: string): Promise<void>;
  confirm(message: string, action: string): Promise<boolean>;
}

export interface WizardHost extends AccountsHost {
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
  openAccounts(): void;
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
      await validateName(host, message.rootFolder, message.projectName, message.intent === "add" || message.intent === "import" ? "add" : "create");
      return;
    case "scanFolder":
      host.post({ type: "scan", payload: await scanProjectFolder(message.path) });
      return;
    case "scanRepository":
      host.post({ type: "repoScan", payload: await scanRemoteRepository(String(message.remoteUrl ?? "")) });
      return;
    case "scanFolders":
      host.post({ type: "foundProjects", root: message.path, projects: await findProjects(message.path) });
      return;
    case "importProjects":
      await importProjects(host, Array.isArray(message.paths) ? message.paths.filter((item) => typeof item === "string") : []);
      return;
    case "refreshAppwrite":
      host.post({ type: "appwrite", payload: await loadAppwriteSnapshot() });
      host.post({ type: "catalog", payload: await loadTemplateCatalog() });
      return;
    case "refreshGithub":
      host.post({ type: "github", payload: await loadGithubSnapshot() });
      return;
    case "login":
      await handleLogin(host, message.provider, message.action, message.credentials, message.account);
      return;
    case "fix":
      await runFix(host, message);
      return;
    case "openAccounts":
      host.openAccounts();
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

type LoginCredentialsInput = Extract<WebviewToHost, { type: "login" }>["credentials"];
type LoginAccountInput = Extract<WebviewToHost, { type: "login" }>["account"];

async function refreshProvider(host: AccountsHost, provider: LoginProvider): Promise<void> {
  if (provider === "appwrite") {
    host.post({ type: "appwrite", payload: await loadAppwriteSnapshot() });
    host.post({ type: "catalog", payload: await loadTemplateCatalog() });
  } else {
    host.post({ type: "github", payload: await loadGithubSnapshot() });
  }
}

async function sendConnections(host: AccountsHost): Promise<void> {
  host.post({ type: "savedConnections", payload: await host.listConnections() });
}

async function handleLogin(
  host: AccountsHost,
  provider: LoginProvider,
  action: "start" | "cancel" | "open" | "forget" | "switch" | "logout" | "delete",
  raw?: LoginCredentialsInput,
  account?: LoginAccountInput,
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
    if (account?.endpoint) {
      await host.forgetLogin(connectionId(account.endpoint, account.email ?? ""));
    }
    await sendConnections(host);
    return;
  }
  if (action === "switch") {
    await switchAccount(host, provider, account);
    return;
  }
  if (action === "logout") {
    await logoutAccount(host, provider, account);
    return;
  }
  if (action === "delete" && provider === "appwrite") {
    await deleteAppwriteAccount(host, account);
    return;
  }
  let credentials: AppwriteCredentials | undefined;
  if (provider === "appwrite" && raw) {
    try {
      const target = raw.target === "selfhosted" ? "selfhosted" : "cloud";
      if (target === "cloud") {
        credentials = { ...raw, target, endpoint: CLOUD_ENDPOINT, email: "", password: "", mfa: "", code: "", selfSigned: false };
      } else {
        if (!raw.endpoint.trim()) {
          throw new Error("Enter the endpoint of your self-hosted Appwrite, for example https://appwrite.example.com/v1.");
        }
        const endpoint = assertEndpoint(raw.endpoint);
        if (isCloudEndpoint(endpoint)) {
          throw new Error("That is an Appwrite Cloud endpoint. Choose Appwrite Cloud to sign in through your browser.");
        }
        const email = raw.email.trim();
        const password = raw.password || (await host.getSavedPassword(connectionId(endpoint, email))) || "";
        if (!email || !password) {
          throw new Error("Enter the email and password of your self-hosted Appwrite account.");
        }
        credentials = { ...raw, target, endpoint, email, password };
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
    if (credentials?.target === "selfhosted") {
      if (raw?.remember) {
        await host.saveLogin(
          { endpoint: credentials.endpoint, email: credentials.email, mfa: credentials.mfa, selfSigned: credentials.selfSigned },
          raw?.password ? raw.password : undefined,
        );
      }
      await sendConnections(host);
    }
    await refreshProvider(host, provider);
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

/** Makes another signed-in account the active one. A dead Appwrite session is renewed with the saved password when there is one. */
/** Removes an Appwrite account from the CLI's stored sessions (all its endpoints) and forgets its saved connection. */
async function deleteAppwriteAccount(host: AccountsHost, account?: LoginAccountInput): Promise<void> {
  const endpoint = account?.endpoint ?? "";
  const email = account?.email ?? "";
  if (!endpoint || !email) {
    return;
  }
  const group = (await listSessions()).find((item) => item.email === email && (item.endpoint === endpoint || item.aliases?.includes(endpoint)));
  const endpoints = group ? [group.endpoint, ...(group.aliases ?? [])] : [endpoint];
  const message = `Delete ${email} (${endpoints.join(", ")}) from the Appwrite CLI? The stored sessions and the saved connection with its password are removed from this computer. The servers are not contacted, so the sessions stay valid there.`;
  if (!(await host.confirm(message, "Delete"))) {
    return;
  }
  try {
    await deleteSessions(endpoints, email);
    for (const item of endpoints) {
      await host.forgetLogin(connectionId(item, email));
    }
    host.post({ type: "login", provider: "appwrite", status: "idle" });
    await sendConnections(host);
    await refreshProvider(host, "appwrite");
  } catch (error) {
    host.post({ type: "login", provider: "appwrite", status: "error", message: error instanceof Error ? error.message : "Deleting failed." });
  }
}

async function logoutAccount(host: AccountsHost, provider: LoginProvider, account?: LoginAccountInput): Promise<void> {
  const name = provider === "github" ? account?.login ?? "" : account?.email || account?.endpoint || "";
  if (!name) {
    return;
  }
  const label = provider === "github" ? "GitHub" : "Appwrite";
  if (!(await host.confirm(`Sign ${name} out of the ${label} CLI?`, "Sign out"))) {
    return;
  }
  try {
    if (provider === "github") {
      await logoutGithubLogin(account?.login ?? "");
    } else {
      await logoutSession(account?.endpoint ?? "", account?.email ?? "");
    }
    host.post({ type: "login", provider, status: "idle" });
    await refreshProvider(host, provider);
  } catch (error) {
    host.post({ type: "login", provider, status: "error", message: error instanceof Error ? error.message : "Signing out failed." });
  }
}

async function switchAccount(host: AccountsHost, provider: LoginProvider, account?: LoginAccountInput): Promise<void> {
  try {
    if (provider === "github") {
      if (!account?.login) {
        return;
      }
      await switchGithubLogin(account.login);
    } else {
      const endpoint = account?.endpoint ?? "";
      const email = account?.email ?? "";
      if (!endpoint) {
        return;
      }
      try {
        await switchSession(endpoint, email);
        const snapshot = await loadAppwriteSnapshot();
        if (!snapshot.loggedIn) {
          throw new Error("The stored session is no longer valid.");
        }
      } catch (error) {
        const password = await host.getSavedPassword(connectionId(endpoint, email));
        if (!password || isCloudEndpoint(endpoint)) {
          throw new Error(`${error instanceof Error ? error.message : "Switching failed."} Sign in to ${email || endpoint} again.`);
        }
        const saved = (await host.listConnections()).find((item) => item.id === connectionId(endpoint, email));
        await handleLogin(host, "appwrite", "start", { target: "selfhosted", endpoint, email, password: "", mfa: "", code: "", selfSigned: saved?.selfSigned === true, remember: true });
        return;
      }
    }
    host.post({ type: "login", provider, status: "idle" });
    await refreshProvider(host, provider);
  } catch (error) {
    host.post({ type: "login", provider, status: "error", message: error instanceof Error ? error.message : "Switching failed." });
  }
}

async function runFix(host: AccountsHost, message: Extract<WebviewToHost, { type: "fix" }>): Promise<void> {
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

/** Messages of the Accounts view, which has no wizard around it. */
export async function handleAccountsMessage(host: AccountsHost, message: unknown): Promise<void> {
  if (!message || typeof message !== "object") {
    return;
  }
  const incoming = message as WebviewToHost;
  switch (incoming.type) {
    case "ready":
      host.post({ type: "savedConnections", payload: await host.listConnections() });
      host.post({ type: "github", payload: await loadGithubSnapshot() });
      host.post({ type: "appwrite", payload: await loadAppwriteSnapshot() });
      return;
    case "refreshAppwrite":
      host.post({ type: "appwrite", payload: await loadAppwriteSnapshot() });
      return;
    case "refreshGithub":
      host.post({ type: "github", payload: await loadGithubSnapshot() });
      return;
    case "login":
      await handleLogin(host, incoming.provider, incoming.action, incoming.credentials, incoming.account);
      return;
    case "fix":
      await runFix(host, incoming);
      return;
    default:
      return;
  }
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
      connections: await host.listConnections(),
      preset: host.getPreset(),
    },
  });
}

/** Adds folders that already hold a project to the list of projects, after checking each once more. */
async function importProjects(host: WizardHost, folders: string[]): Promise<void> {
  let count = 0;
  let last = "";
  for (const folder of folders) {
    const scan = await scanProjectFolder(folder);
    if (!scan.exists) {
      host.post({ type: "failed", message: `The folder ${folder} does not exist.` });
      return;
    }
    if (scan.appwrite.error) {
      host.post({ type: "failed", message: `${folder}: ${scan.appwrite.error}` });
      return;
    }
    await host.rememberCreatedProject({
      name: scan.name,
      path: scan.path,
      projectId: scan.appwrite.projectId,
      endpoint: scan.appwrite.endpoint,
      organizationId: scan.appwrite.organizationId,
    });
    count += 1;
    last = scan.path;
  }
  host.post({ type: "imported", projectPath: last, count });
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
