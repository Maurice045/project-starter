import {
  PROGRESS_STEPS,
  type AppwriteSnapshot,
  type GithubSnapshot,
  type NameValidation,
  type ProjectScan,
  type RepoScan,
  type SavedConnection,
  type ProgressStatus,
  type ProgressStepId,
  type ResourceSetup,
  type TemplateCatalog,
  type WizardPreset,
} from "../../protocol.js";

export type AppwriteMode = "new" | "existing";
export type GitMode = "new" | "clone";
export type Visibility = "public" | "private";
export type WizardPhase = "loading" | "form" | "running" | "done" | "failed";

export interface FormState {
  rootFolder: string;
  projectName: string;
  intent: "create" | "add" | "import";
  /** Where a new project comes from. */
  source: "scratch" | "appwrite" | "git";
  addKind: "site" | "function";
  useAppwrite: boolean;
  appwriteProjectName: string;
  appwriteProjectId: string;
  appwriteNameTouched: boolean;
  appwriteIdTouched: boolean;
  useGit: boolean;
  pushResources: boolean;
  siteEnabled: boolean;
  siteMethod: "template" | "empty" | "git";
  functionEnabled: boolean;
  functionMethod: "template" | "empty" | "git";
  siteSetup: ResourceSetup;
  siteName: string;
  siteId: string;
  siteNameTouched: boolean;
  siteIdTouched: boolean;
  siteTemplateKey: string;
  sitePlatformKey: string;
  siteRoot: string;
  siteEntrypoint: string;
  siteRepository: string;
  siteRepositoryTouched: boolean;
  siteBranch: string;
  siteCommand: string;
  siteDomain: string;
  siteRootTouched: boolean;
  functionSetup: ResourceSetup;
  functionName: string;
  functionId: string;
  functionNameTouched: boolean;
  functionIdTouched: boolean;
  functionTemplateKey: string;
  functionFramework: string;
  functionRuntime: string;
  functionRoot: string;
  functionEntrypoint: string;
  functionRepository: string;
  functionRepositoryTouched: boolean;
  functionBranch: string;
  functionCommand: string;
  functionDomain: string;
  functionRootTouched: boolean;
  userEnabled: boolean;
  userName: string;
  userEmail: string;
  userNameTouched: boolean;
  userEmailTouched: boolean;
  userGeneratePassword: boolean;
  appwriteMode: AppwriteMode;
  organizationId: string;
  existingProjectId: string;
  gitMode: GitMode;
  gitOwner: string;
  repoName: string;
  repoNameTouched: boolean;
  visibility: Visibility;
  remoteUrl: string;
}

export interface StepState {
  status: ProgressStatus;
  message: string;
}

export interface LoginState {
  status: "idle" | "waiting" | "done" | "error";
  code: string;
  url: string;
  message: string;
}

export interface LoginForm {
  /** The first question of a sign-in: Appwrite Cloud or a self-hosted endpoint. Empty until answered. */
  target: "" | "cloud" | "selfhosted";
  endpoint: string;
  email: string;
  password: string;
  mfa: string;
  code: string;
  selfSigned: boolean;
  remember: boolean;
  /** The saved connection the fields were filled from; leaving the password empty then uses the saved one. */
  savedId: string;
}

export function emptyLoginForm(): LoginForm {
  return { target: "", endpoint: "", email: "", password: "", mfa: "", code: "", selfSigned: false, remember: true, savedId: "" };
}

export function idleLogin(): LoginState {
  return { status: "idle", code: "", url: "", message: "" };
}

export interface WizardSession {
  phase: WizardPhase;
  form: FormState;
  catalog: TemplateCatalog;
  appwrite: AppwriteSnapshot;
  github: GithubSnapshot;
  validation: NameValidation | null;
  steps: Record<ProgressStepId, StepState>;
  error: string;
  projectPath: string;
  blockReason: string;
  presetEndpoint: string;
  presetOrganizationId: string;
  screenIndex: number;
  login: Record<"appwrite" | "github", LoginState>;
  /** What the scan of the folder of an existing project found. */
  scan: ProjectScan | null;
  /** What a scan of the selected GitHub repository found. */
  repoScan: RepoScan | null;
  /** "scan" when a whole folder is searched for projects instead of one project folder being added. */
  importMode: "single" | "scan";
  found: { root: string; projects: ProjectScan[] } | null;
  /** Paths of the found projects that are ticked. */
  selected: string[];
  importState: { status: "idle" | "busy" | "done" | "error"; message: string };
  /** Whether the sign-in panel of an account is open. */
  loginOpen: Record<"appwrite" | "github", boolean>;
  /** Self-hosted Appwrite connections saved on the host. */
  connections: SavedConnection[];
  /** Sign-in fields. Kept out of the saved form state so the password is never stored. */
  loginForm: LoginForm;
  /** The password of the first user. Kept out of the saved form state. */
  userPassword: string;
}

export function emptySnapshotAppwrite(): AppwriteSnapshot {
  return {
    installed: false,
    loggedIn: false,
    endpoint: "",
    accountName: "",
    accountEmail: "",
    message: "",
    organizations: [],
    projects: [],
    sessions: [],
  };
}

export function emptySnapshotGithub(): GithubSnapshot {
  return {
    installed: false,
    loggedIn: false,
    message: "",
    logins: [],
    accounts: [],
    repos: [],
  };
}

export function emptyCatalog(): TemplateCatalog {
  return { frameworks: [], siteTemplates: [], functionTemplates: [], message: "" };
}

export function emptyForm(): FormState {
  return {
    rootFolder: "",
    projectName: "",
    intent: "create",
    source: "scratch",
    addKind: "site",
    useAppwrite: true,
    appwriteProjectName: "",
    appwriteProjectId: "",
    appwriteNameTouched: false,
    appwriteIdTouched: false,
    useGit: true,
    pushResources: false,
    siteEnabled: false,
    siteMethod: "template",
    functionEnabled: false,
    functionMethod: "template",
    siteSetup: "skip",
    siteName: "",
    siteId: "",
    siteNameTouched: false,
    siteIdTouched: false,
    siteTemplateKey: "",
    sitePlatformKey: "",
    siteRoot: ".",
    siteEntrypoint: "",
    siteRepository: "",
    siteRepositoryTouched: false,
    siteBranch: "main",
    siteCommand: "npm install",
    siteDomain: "",
    siteRootTouched: false,
    functionSetup: "skip",
    functionName: "",
    functionId: "",
    functionNameTouched: false,
    functionIdTouched: false,
    functionTemplateKey: "",
    functionFramework: "",
    functionRuntime: "",
    functionRoot: ".",
    functionEntrypoint: "",
    functionRepository: "",
    functionRepositoryTouched: false,
    functionBranch: "main",
    functionCommand: "npm install",
    functionDomain: "",
    functionRootTouched: false,
    userEnabled: false,
    userName: "",
    userEmail: "",
    userNameTouched: false,
    userEmailTouched: false,
    userGeneratePassword: true,
    appwriteMode: "new",
    organizationId: "",
    existingProjectId: "",
    gitMode: "new",
    gitOwner: "",
    repoName: "",
    repoNameTouched: false,
    visibility: "private",
    remoteUrl: "",
  };
}

export function emptySteps(): Record<ProgressStepId, StepState> {
  const steps = {} as Record<ProgressStepId, StepState>;
  for (const step of PROGRESS_STEPS) {
    steps[step.id] = { status: "pending", message: "" };
  }
  return steps;
}

export function createSession(form: FormState): WizardSession {
  return {
    phase: "loading",
    form,
    catalog: emptyCatalog(),
    appwrite: emptySnapshotAppwrite(),
    github: emptySnapshotGithub(),
    validation: null,
    steps: emptySteps(),
    error: "",
    projectPath: "",
    blockReason: "Loading wizard…",
    presetEndpoint: "",
    presetOrganizationId: "",
    screenIndex: 0,
    login: { appwrite: idleLogin(), github: idleLogin() },
    scan: null,
    repoScan: null,
    importMode: "single",
    found: null,
    selected: [],
    importState: { status: "idle", message: "" },
    loginOpen: { appwrite: false, github: false },
    connections: [],
    loginForm: emptyLoginForm(),
    userPassword: "",
  };
}

export function emptyPreset(): WizardPreset {
  return {
    intent: "create",
    addKind: "site",
    rootFolder: "",
    projectName: "",
    projectId: "",
    endpoint: "",
    organizationId: "",
  };
}
