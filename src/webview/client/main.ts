import type { HostToWebview, ProgressStepId, SavedConnection } from "../../protocol.js";
import { slugifyName } from "../../services/templateModel.js";
import { renderAccounts } from "./renderAccounts.js";
import { renderForm, selectedProject } from "./renderForm.js";
import { stepReason, wizardScreens } from "./wizardSteps.js";
import { renderProgress } from "./renderProgress.js";
import {
  applyPreset,
  applyResourceField,
  resourcePayload,
  syncResourceDefaults,
} from "./formLogic.js";
import {
  createSession,
  emptyForm,
  emptySteps,
  type FormState,
  type WizardSession,
} from "./session.js";

interface VsCodeApi {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

const vscode = acquireVsCodeApi();
const app = document.querySelector("#app");
if (!app) {
  throw new Error("Wizard root is missing.");
}

document.getElementById("back-dashboard")?.addEventListener("click", () => vscode.postMessage({ type: "backToDashboard" }));

const accountsMode = document.body.dataset.mode === "accounts";
const session = createSession(readSavedForm());
const root = app;

window.addEventListener("message", (event: MessageEvent<HostToWebview>) => {
  applyHostMessage(event.data);
  paint();
});

root.addEventListener("submit", (event) => {
  event.preventDefault();
});

root.addEventListener("click", (event) => {
  const action = event.target instanceof Element ? event.target.closest("[data-action]") : null;
  if (!(action instanceof HTMLElement)) {
    return;
  }
  handleAction(action.dataset.action ?? "", action.dataset.fix ?? "", action.dataset);
});

root.addEventListener("input", (event) => {
  updateFromControl(event.target);
  paint();
});

root.addEventListener("change", (event) => {
  updateFromControl(event.target);
  paint();
});

paint();
vscode.postMessage({ type: "ready" });

function paint(): void {
  if (accountsMode) {
    const focus = document.activeElement instanceof HTMLElement ? document.activeElement.id : "";
    root.replaceChildren(renderAccounts(session));
    restoreFocus(focus, document.activeElement instanceof HTMLInputElement ? document.activeElement.selectionStart : null);
    return;
  }
  const screens = wizardScreens(session);
  if (session.screenIndex >= screens.length) {
    session.screenIndex = Math.max(0, screens.length - 1);
  }
  session.blockReason = stepReason(session, screens[session.screenIndex] ?? "project");
  const active = document.activeElement;
  const focusId = active instanceof HTMLElement ? active.id : "";
  const selection = active instanceof HTMLInputElement ? active.selectionStart : null;
  root.replaceChildren(session.phase === "form" ? renderForm(session) : renderProgress(session));
  vscode.setState({ form: session.form });
  restoreFocus(focusId, selection);
}

function handleAction(action: string, fix = "", data: DOMStringMap = {}): void {
  if (action === "login" || action === "loginCancel" || action === "loginOpen") {
    const provider = fix === "github" ? "github" : "appwrite";
    vscode.postMessage({
      type: "login",
      provider,
      action: action === "login" ? "start" : action === "loginCancel" ? "cancel" : "open",
      ...(provider === "appwrite" && action === "login" ? { credentials: loginCredentials() } : {}),
    });
    return;
  }
  if (action === "switch") {
    vscode.postMessage({
      type: "login",
      provider: fix === "github" ? "github" : "appwrite",
      action: "switch",
      account: { login: data.login ?? "", endpoint: data.endpoint ?? "", email: data.email ?? "" },
    });
    return;
  }
  if (action === "logout") {
    vscode.postMessage({
      type: "login",
      provider: fix === "github" ? "github" : "appwrite",
      action: "logout",
      account: { login: data.login ?? "", endpoint: data.endpoint ?? "", email: data.email ?? "" },
    });
    return;
  }
  if (action === "deleteAccount") {
    vscode.postMessage({ type: "login", provider: "appwrite", action: "delete", account: { endpoint: data.endpoint ?? "", email: data.email ?? "" } });
    return;
  }
  if (action === "forgetConnection") {
    vscode.postMessage({ type: "login", provider: "appwrite", action: "forget", account: { endpoint: data.endpoint ?? "", email: data.email ?? "" } });
    return;
  }
  if (action === "loginShow" || action === "loginClose") {
    session.loginOpen.appwrite = action === "loginShow";
    session.login.appwrite = { status: "idle", code: "", url: "", message: "" };
    paint();
    return;
  }
  if (action === "startChoice") {
    chooseStart(data.value ?? "");
    return;
  }
  if (action === "openAccounts") {
    vscode.postMessage({ type: "openAccounts" });
    return;
  }
  if (action === "fixName") {
    assignText("projectName", slugifyName(session.form.projectName));
    paint();
    return;
  }
  if (action === "fix") {
    vscode.postMessage({
      type: "fix",
      fix,
      rootFolder: session.form.rootFolder.trim(),
      projectName: session.form.projectName.trim(),
    });
    return;
  }
  if (action === "pickFolder") {
    vscode.postMessage({ type: "pickFolder" });
    return;
  }
  if (action === "refreshAppwrite") {
    vscode.postMessage({ type: "refreshAppwrite" });
    return;
  }
  if (action === "refreshGithub") {
    vscode.postMessage({ type: "refreshGithub" });
    return;
  }
  if (action === "next") {
    moveStep(1);
    return;
  }
  if (action === "previous") {
    moveStep(-1);
    return;
  }
  if (action === "scanProjects") {
    if (!session.blockReason) {
      session.importMode = "scan";
      session.found = null;
      session.selected = [];
      session.importState = { status: "idle", message: "" };
      vscode.postMessage({ type: "scanFolders", path: session.form.rootFolder.trim() });
      session.screenIndex = Math.max(0, wizardScreens(session).indexOf("scan"));
      paint();
    }
    return;
  }
  if (action === "importProject") {
    if (!session.blockReason) {
      session.importState = { status: "busy", message: "" };
      const paths = session.importMode === "scan" ? session.selected : [session.form.rootFolder.trim()];
      vscode.postMessage({ type: "importProjects", paths });
      paint();
    }
    return;
  }
  if (action === "create") {
    startCreate();
    return;
  }
  if (action === "cancel") {
    vscode.postMessage({ type: "cancel" });
    return;
  }
  if (action === "back") {
    session.phase = "form";
    session.error = "";
    paint();
  }
}

function chooseStart(value: string): void {
  if (value !== "scratch" && value !== "appwrite" && value !== "git" && value !== "import") {
    return;
  }
  session.form.intent = value === "import" ? "import" : "create";
  if (value !== "import") {
    session.form.source = value;
  }
  if (value === "appwrite") {
    session.form.appwriteMode = "existing";
    session.form.gitMode = "new";
    session.form.useGit = false;
  }
  if (value === "git") {
    session.form.gitMode = "clone";
  }
  session.startChosen = true;
  session.importMode = "single";
  session.importState = { status: "idle", message: "" };
  session.screenIndex = Math.max(0, wizardScreens(session).indexOf("project"));
  scheduleValidation();
  scheduleRepoScan();
  paint();
}

function moveStep(direction: number): void {
  const screens = wizardScreens(session);
  const nextIndex = session.screenIndex + direction;
  if (direction > 0 && session.blockReason) {
    return;
  }
  if (direction > 0 && session.form.intent === "import" && wizardScreens(session)[session.screenIndex] === "project") {
    session.importMode = "single";
  }
  if (nextIndex < 0 || nextIndex >= screens.length) {
    return;
  }
  session.screenIndex = nextIndex;
  paint();
}

function startCreate(): void {
  if (session.blockReason) {
    return;
  }
  session.phase = "running";
  session.error = "";
  session.projectPath = "";
  session.steps = emptySteps();
  paint();
  vscode.postMessage({ type: "create", payload: createPayload(session) });
}

function updateFromControl(target: EventTarget | null): void {
  if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) {
    return;
  }
  if (target instanceof HTMLInputElement && target.dataset.field === "foundProject") {
    session.selected = target.checked
      ? [...session.selected.filter((item) => item !== target.value), target.value]
      : session.selected.filter((item) => item !== target.value);
    return;
  }
  if (target.dataset.action === "pickRepo" && target instanceof HTMLSelectElement) {
    session.form.remoteUrl = target.value;
    syncResourceDefaults(session);
    scheduleRepoScan();
    return;
  }
  const fieldName = target.dataset.field;
  if (!fieldName) {
    return;
  }
  if (fieldName.startsWith("login")) {
    assignLoginField(fieldName, target);
    return;
  }
  if (target instanceof HTMLInputElement && target.type === "checkbox" && (fieldName === "useAppwrite" || fieldName === "useGit")) {
    assignMode(fieldName, target.checked ? "yes" : "no");
    return;
  }
  if (target instanceof HTMLInputElement && target.type === "radio") {
    assignMode(fieldName, target.value);
    return;
  }
  assignText(fieldName, target.value);
}

function loginCredentials() {
  const { target, endpoint, email, password, mfa, code, selfSigned, remember } = session.loginForm;
  return { target: target === "selfhosted" ? "selfhosted" as const : "cloud" as const, endpoint, email, password, mfa, code, selfSigned, remember };
}

function applyConnections(connections: SavedConnection[] | undefined): void {
  session.connections = connections ?? [];
  if (session.loginForm.savedId && !session.connections.some((item) => item.id === session.loginForm.savedId)) {
    session.loginForm.savedId = "";
  }
}

function assignLoginField(fieldName: string, target: HTMLInputElement | HTMLSelectElement): void {
  const form = session.loginForm;
  if (fieldName === "loginTarget") {
    form.target = target.value === "selfhosted" ? "selfhosted" : target.value === "cloud" ? "cloud" : "";
  } else if (fieldName === "loginSaved") {
    const saved = session.connections.find((item) => item.id === target.value);
    form.savedId = saved?.id ?? "";
    form.endpoint = saved?.endpoint ?? "";
    form.email = saved?.email ?? "";
    form.mfa = saved?.mfa ?? "";
    form.selfSigned = saved?.selfSigned === true;
    form.password = "";
    form.code = "";
  } else if (fieldName === "loginSelfSigned" && target instanceof HTMLInputElement) {
    form.selfSigned = target.checked;
  } else if (fieldName === "loginRemember" && target instanceof HTMLInputElement) {
    form.remember = target.checked;
  } else if (fieldName === "loginEndpoint") {
    form.endpoint = target.value.trim();
  } else if (fieldName === "loginEmail") {
    form.email = target.value;
  } else if (fieldName === "loginPassword") {
    form.password = target.value;
  } else if (fieldName === "loginMfa") {
    form.mfa = target.value;
  } else if (fieldName === "loginCode") {
    form.code = target.value.trim();
  }
}

function assignMode(fieldName: string, value: string): void {
  if (fieldName === "intent" && (value === "create" || value === "import")) {
    session.form.intent = value;
    session.screenIndex = 0;
    session.importState = { status: "idle", message: "" };
    scheduleValidation();
  }
  if (fieldName === "useAppwrite") {
    session.form.useAppwrite = value === "yes";
  }
  if (fieldName === "useGit") {
    session.form.useGit = value === "yes";
  }
  if (fieldName === "pushResources") {
    session.form.pushResources = value === "yes";
  }
  if (fieldName === "userEnabled") {
    session.form.userEnabled = value === "yes";
  }
  if (fieldName === "userPasswordMode") {
    session.form.userGeneratePassword = value === "generate";
  }
  if (fieldName === "siteEnabled") {
    session.form.siteEnabled = value === "yes";
  }
  if (fieldName === "functionEnabled") {
    session.form.functionEnabled = value === "yes";
  }
  if (fieldName === "siteMethod" && (value === "template" || value === "empty" || value === "git")) {
    session.form.siteMethod = value;
  }
  if (fieldName === "functionMethod" && (value === "template" || value === "empty" || value === "git")) {
    session.form.functionMethod = value;
  }
  if (fieldName === "appwriteMode" && (value === "new" || value === "existing")) {
    session.form.appwriteMode = value;
  }
  if (fieldName === "gitMode" && (value === "new" || value === "clone")) {
    session.form.gitMode = value;
    syncResourceDefaults(session);
  }
}

function assignText(fieldName: string, value: string): void {
  if (fieldName === "rootFolder") {
    session.form.rootFolder = value;
    scheduleValidation();
    return;
  }
  if (fieldName === "projectName") {
    session.form.projectName = value.trim();
    if (!session.form.repoNameTouched) {
      session.form.repoName = session.form.projectName;
    }
    syncResourceDefaults(session);
    scheduleValidation();
    return;
  }
  if (applyResourceField(session, fieldName, value)) {
    return;
  }
  if (fieldName === "organizationId") {
    session.form.organizationId = value;
    return;
  }
  if (fieldName === "existingProjectId") {
    session.form.existingProjectId = value;
    return;
  }
  if (fieldName === "gitOwner") {
    session.form.gitOwner = value;
    syncResourceDefaults(session);
    return;
  }
  if (fieldName === "repoName") {
    session.form.repoName = value.trim();
    session.form.repoNameTouched = true;
    syncResourceDefaults(session);
    return;
  }
  if (fieldName === "visibility" && (value === "public" || value === "private")) {
    session.form.visibility = value;
    return;
  }
  if (fieldName === "remoteUrl") {
    session.form.remoteUrl = value.trim();
    syncResourceDefaults(session);
    scheduleRepoScan();
  }
}

function applyHostMessage(message: HostToWebview | undefined): void {
  if (!message || typeof message !== "object") {
    return;
  }
  if (message.type === "init") {
    session.catalog = message.payload.catalog;
    session.appwrite = message.payload.appwrite;
    session.github = message.payload.github;
    applyPreset(session, message.payload.preset);
    applyConnections(message.payload.connections);
    if (!session.form.rootFolder) {
      session.form.rootFolder = message.payload.lastRootFolder;
    }
    ensureDefaults();
    session.phase = "form";
    scheduleValidation();
    return;
  }
  if (message.type === "login") {
    session.login[message.provider] = {
      status: message.status,
      code: message.code ?? session.login[message.provider].code,
      url: message.url ?? session.login[message.provider].url,
      message: message.message ?? "",
    };
    if (message.status === "done" && message.provider === "appwrite") {
      session.loginOpen.appwrite = false;
      session.loginForm.password = "";
      session.loginForm.code = "";
    }
    return;
  }
  if (message.type === "savedConnections") {
    applyConnections(message.payload);
    return;
  }
  if (message.type === "nameFixed") {
    assignText("projectName", message.name);
    return;
  }
  if (message.type === "folderPicked") {
    session.form.rootFolder = message.path;
    scheduleValidation();
    return;
  }
  if (message.type === "scan") {
    session.scan = message.payload;
    if (session.importState.status !== "busy") {
      session.importState = { status: "idle", message: "" };
    }
    return;
  }
  if (message.type === "repoScan") {
    session.repoScan = message.payload;
    return;
  }
  if (message.type === "foundProjects") {
    session.found = { root: message.root, projects: message.projects };
    session.selected = message.projects.filter((project) => !project.appwrite.error).map((project) => project.path);
    return;
  }
  if (message.type === "imported") {
    session.importState = { status: "done", message: "" };
    return;
  }
  if (message.type === "validation") {
    session.validation = message.payload;
    return;
  }
  if (message.type === "appwrite") {
    session.appwrite = message.payload;
    ensureDefaults();
    return;
  }
  if (message.type === "catalog") {
    session.catalog = message.payload;
    ensureDefaults();
    return;
  }
  if (message.type === "preset") {
    applyPreset(session, message.preset);
    ensureDefaults();
    scheduleValidation();
    return;
  }
  if (message.type === "github") {
    session.github = message.payload;
    ensureDefaults();
    return;
  }
  if (message.type === "progress") {
    const step: ProgressStepId = message.payload.step;
    session.steps[step] = { status: message.payload.status, message: message.payload.message };
    session.phase = "running";
    return;
  }
  if (message.type === "completed") {
    session.phase = "done";
    session.projectPath = message.projectPath;
    session.error = "";
    return;
  }
  if (message.type === "failed" && session.importState.status === "busy") {
    session.importState = { status: "error", message: message.message };
    return;
  }
  if (message.type === "failed") {
    session.phase = "failed";
    session.error = message.message;
    if (message.step) {
      session.steps[message.step] = { status: "error", message: message.message };
    }
  }
}

function ensureDefaults(): void {
  syncResourceDefaults(session);
  if (!session.form.organizationId && session.appwrite.organizations[0]) {
    session.form.organizationId = session.appwrite.organizations[0].id;
  }
  if (!session.form.gitOwner) {
    const user = session.github.accounts.find((account) => account.kind === "user");
    session.form.gitOwner = user?.login ?? session.github.accounts[0]?.login ?? "";
  }
  if (!session.form.repoName) {
    session.form.repoName = session.form.projectName;
  }
}

let repoScanTimer = 0;
function scheduleRepoScan(): void {
  window.clearTimeout(repoScanTimer);
  if (session.form.intent !== "create" || session.form.source !== "git" || !session.form.remoteUrl.trim()) {
    return;
  }
  repoScanTimer = window.setTimeout(() => {
    vscode.postMessage({ type: "scanRepository", remoteUrl: session.form.remoteUrl.trim() });
  }, 400);
}

let validationTimer = 0;
function scheduleValidation(): void {
  window.clearTimeout(validationTimer);
  validationTimer = window.setTimeout(() => {
    vscode.postMessage({
      type: "validateName",
      rootFolder: session.form.rootFolder,
      projectName: session.form.projectName,
      intent: session.form.intent,
    });
    if (session.form.intent === "import" && session.importMode === "scan" && wizardScreens(session)[session.screenIndex] === "scan" && session.form.rootFolder.trim()) {
      vscode.postMessage({ type: "scanFolders", path: session.form.rootFolder.trim() });
    } else if (session.form.intent === "import" && session.form.rootFolder.trim()) {
      vscode.postMessage({ type: "scanFolder", path: session.form.rootFolder.trim() });
    }
  }, 200);
}

function createPayload(state: WizardSession) {
  const project = selectedProject(state);
  const source = state.form.intent === "create" ? state.form.source : "scratch";
  const useAppwrite = state.form.intent === "add" || source === "appwrite" || (source === "scratch" && state.form.useAppwrite);
  return {
    intent: state.form.intent,
    source,
    useAppwrite,
    useGit: state.form.intent === "create" && (source === "git" || state.form.useGit),
    rootFolder: state.form.rootFolder.trim(),
    projectName: state.form.projectName.trim(),
    scaffold: {
      site: resourcePayload(state, "site"),
      function: resourcePayload(state, "function"),
    },
    firstUser: {
      enabled: useAppwrite && state.form.intent === "create" && state.form.userEnabled,
      name: state.form.userName.trim(),
      email: state.form.userEmail.trim(),
      generatePassword: state.form.userGeneratePassword,
      password: state.userPassword,
    },
    appwrite: !useAppwrite
      ? { mode: "skip" as const }
      : state.form.appwriteMode === "new"
        ? {
            mode: "new" as const,
            organizationId: state.form.organizationId,
            name: state.form.appwriteProjectName.trim(),
            id: state.form.appwriteProjectId.trim(),
          }
        : {
            mode: "existing" as const,
            projectId: state.form.existingProjectId,
            endpoint: projectEndpoint(state),
            organizationId: project?.organizationId || state.presetOrganizationId,
          },
    push: state.form.pushResources,
    git: state.form.intent !== "create" || !(source === "git" || state.form.useGit)
      ? { mode: "none" as const }
      : (source === "git" || (source === "scratch" && state.form.gitMode === "clone"))
        ? { mode: "clone" as const, remoteUrl: state.form.remoteUrl.trim() }
        : {
            mode: "new" as const,
            owner: state.form.gitOwner,
            repoName: state.form.repoName,
            visibility: state.form.visibility,
          },
  };
}

function projectEndpoint(state: WizardSession): string {
  return selectedProject(state)?.endpoint || state.presetEndpoint || state.appwrite.endpoint;
}

function readSavedForm(): FormState {
  const base = emptyForm();
  const saved = vscode.getState();
  if (!saved || typeof saved !== "object" || !("form" in saved)) {
    return base;
  }
  const form = (saved as { form?: Partial<FormState> }).form;
  if (!form) {
    return base;
  }
  return {
    ...base,
    ...form,
    intent: form.intent === "add" ? "add" : form.intent === "import" ? "import" : "create",
    addKind: form.addKind === "function" ? "function" : "site",
    useAppwrite: form.useAppwrite !== false,
    useGit: form.useGit !== false,
    source: form.source === "appwrite" || form.source === "git" ? form.source : "scratch",
    pushResources: form.pushResources === true,
    siteEnabled: form.siteEnabled === true,
    functionEnabled: form.functionEnabled === true,
    userEnabled: form.userEnabled === true,
    userGeneratePassword: form.userGeneratePassword !== false,
    siteMethod: form.siteMethod === "empty" || form.siteMethod === "git" ? form.siteMethod : "template",
    functionMethod: form.functionMethod === "empty" || form.functionMethod === "git" ? form.functionMethod : "template",
    appwriteMode: form.appwriteMode === "existing" ? "existing" : "new",
    gitMode: form.gitMode === "clone" ? "clone" : "new",
    visibility: form.visibility === "public" ? "public" : "private",
  };
}

function restoreFocus(focusId: string, selection: number | null): void {
  if (!focusId) {
    return;
  }
  const next = document.getElementById(focusId);
  if (next instanceof HTMLElement) {
    next.focus();
  }
  if (next instanceof HTMLInputElement && selection !== null) {
    next.setSelectionRange(selection, selection);
  }
}
