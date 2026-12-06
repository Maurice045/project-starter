export const LAST_ROOT_STATE_KEY = "cursorProjectCreator.lastRootFolder";

export const PROGRESS_STEPS = [
  { id: "prepare", label: "Prepare the project folder" },
  { id: "appwrite", label: "Configure the Appwrite project" },
  { id: "template", label: "Configure the site and function" },
  { id: "env", label: "Write environment variables" },
  { id: "user", label: "Add the first user" },
  { id: "git", label: "Create the Git repository" },
  { id: "push", label: "Push resources" },
  { id: "open", label: "Open the project" },
] as const;

export type ProgressStepId = (typeof PROGRESS_STEPS)[number]["id"];

export type ProgressStatus = "pending" | "active" | "done" | "error";

export interface ProgressUpdate {
  step: ProgressStepId;
  status: Exclude<ProgressStatus, "pending">;
  message: string;
}

export interface TemplateVariable {
  name: string;
  value: string;
  required: boolean;
}

export interface AppwritePlatform {
  key: string;
  name: string;
}

export interface SiteTemplateFramework {
  key: string;
  name: string;
  installCommand: string;
  buildCommand: string;
  outputDirectory: string;
  providerRootDirectory: string;
  buildRuntime: string;
  adapter: string;
  fallbackFile: string;
}

export interface SiteTemplateOption {
  key: string;
  name: string;
  tagline: string;
  starter: boolean;
  frameworks: SiteTemplateFramework[];
  providerOwner: string;
  providerRepositoryId: string;
  providerVersion: string;
  variables: TemplateVariable[];
}

export interface FunctionRuntimeOption {
  name: string;
  commands: string;
  entrypoint: string;
  providerRootDirectory: string;
}

export interface FunctionTemplateOption {
  id: string;
  name: string;
  tagline: string;
  starter: boolean;
  timeout: number;
  permissions: string[];
  providerOwner: string;
  providerRepositoryId: string;
  providerVersion: string;
  runtimes: FunctionRuntimeOption[];
  variables: TemplateVariable[];
}

export interface TemplateCatalog {
  frameworks: AppwritePlatform[];
  siteTemplates: SiteTemplateOption[];
  functionTemplates: FunctionTemplateOption[];
  message: string;
}

export type ResourceSetup = "skip" | "template" | "empty" | "git";

export interface ResourceSelection {
  setup: ResourceSetup;
  name: string;
  id: string;
  templateKey: string;
  platformKey: string;
  runtime: string;
  repository: string;
  branch: string;
  root: string;
  entrypoint: string;
  command: string;
  domain: string;
}

export interface ScaffoldSelection {
  site: ResourceSelection;
  function: ResourceSelection;
}

export interface WizardPreset {
  intent: "create" | "add";
  addKind: "site" | "function";
  rootFolder: string;
  projectName: string;
  projectId: string;
  endpoint: string;
  organizationId: string;
}

export interface AppwriteProjectSummary {
  id: string;
  name: string;
  organizationId: string;
  organizationName: string;
  endpoint: string;
  region: string;
}

export interface AppwriteOrganization {
  id: string;
  name: string;
}

/** A account the Appwrite CLI has a stored session for. */
export interface AppwriteSession {
  email: string;
  endpoint: string;
  active: boolean;
  /** Other endpoints with a session for the same account on the same Appwrite instance. */
  aliases?: string[];
}

export interface AppwriteSnapshot {
  installed: boolean;
  loggedIn: boolean;
  endpoint: string;
  accountName: string;
  accountEmail: string;
  message: string;
  organizations: AppwriteOrganization[];
  projects: AppwriteProjectSummary[];
  sessions: AppwriteSession[];
}

export interface GithubAccount {
  login: string;
  kind: "user" | "org";
}

export interface GithubRepository {
  nameWithOwner: string;
  sshUrl: string;
  url: string;
}

/** An account the GitHub CLI is signed in with. */
export interface GithubLogin {
  login: string;
  host: string;
  active: boolean;
}

export interface GithubSnapshot {
  installed: boolean;
  loggedIn: boolean;
  message: string;
  logins: GithubLogin[];
  accounts: GithubAccount[];
  repos: GithubRepository[];
}

/** A self-hosted Appwrite sign-in remembered between sessions. The password itself stays on the host. */
export interface SavedConnection {
  id: string;
  endpoint: string;
  email: string;
  mfa: string;
  selfSigned: boolean;
  passwordSaved: boolean;
}

/** What was found in a folder that is added as an existing project. */
export interface ProjectScan {
  path: string;
  exists: boolean;
  name: string;
  git: { found: boolean; root: string; remote: string; branch: string };
  appwrite: {
    found: boolean;
    error: string;
    projectId: string;
    projectName: string;
    endpoint: string;
    organizationId: string;
    sites: number;
    functions: number;
  };
}

/** What was found in a GitHub repository without cloning it. */
export interface RepoScan {
  repo: string;
  status: "found" | "none" | "unknown";
  projectId: string;
  projectName: string;
  endpoint: string;
  sites: number;
  functions: number;
  message: string;
}

export interface InitPayload {
  connections: SavedConnection[];
  lastRootFolder: string;
  catalog: TemplateCatalog;
  appwrite: AppwriteSnapshot;
  github: GithubSnapshot;
  preset?: WizardPreset | undefined;
}

export type NameValidationCode =
  | "ok"
  | "empty"
  | "format"
  | "length"
  | "exists"
  | "exists-empty"
  | "root-missing";

export interface NameValidation {
  code: NameValidationCode;
  message: string;
  projectPath: string;
}

export type AppwriteSelection =
  | { mode: "skip" }
  | { mode: "new"; organizationId: string; name: string; id: string }
  | {
      mode: "existing";
      projectId: string;
      endpoint: string;
      organizationId: string;
    };

export type GitSelection =
  | { mode: "new"; owner: string; repoName: string; visibility: "public" | "private" }
  | { mode: "clone"; remoteUrl: string }
  | { mode: "none" };

export interface FirstUserSelection {
  enabled: boolean;
  name: string;
  email: string;
  generatePassword: boolean;
  password: string;
}

export type ProjectSource = "scratch" | "appwrite" | "git";

export interface CreateProjectRequest {
  intent: "create" | "add";
  /** Where a new project comes from: nothing, an existing Appwrite project, or a Git repository. */
  source: ProjectSource;
  rootFolder: string;
  projectName: string;
  scaffold: ScaffoldSelection;
  firstUser: FirstUserSelection;
  appwrite: AppwriteSelection;
  git: GitSelection;
  push: boolean;
}

export type HostToWebview =
  | { type: "init"; payload: InitPayload }
  | { type: "folderPicked"; path: string }
  | { type: "nameFixed"; name: string }
  | { type: "savedConnections"; payload: SavedConnection[] }
  | { type: "login"; provider: "appwrite" | "github"; status: "waiting" | "done" | "error" | "idle"; code?: string; url?: string; message?: string }
  | { type: "validation"; payload: NameValidation }
  | { type: "scan"; payload: ProjectScan }
  | { type: "repoScan"; payload: RepoScan }
  | { type: "foundProjects"; root: string; projects: ProjectScan[] }
  | { type: "imported"; projectPath: string; count: number }
  | { type: "appwrite"; payload: AppwriteSnapshot }
  | { type: "catalog"; payload: TemplateCatalog }
  | { type: "preset"; preset: WizardPreset }
  | { type: "github"; payload: GithubSnapshot }
  | { type: "progress"; payload: ProgressUpdate }
  | { type: "completed"; projectPath: string }
  | { type: "failed"; message: string; step?: ProgressStepId };

export type WebviewToHost =
  | { type: "ready" }
  | { type: "pickFolder" }
  | { type: "validateName"; rootFolder: string; projectName: string; intent: "create" | "add" | "import" }
  | { type: "scanFolder"; path: string }
  | { type: "scanFolders"; path: string }
  | { type: "scanRepository"; remoteUrl: string }
  | { type: "importProjects"; paths: string[] }
  | { type: "refreshAppwrite" }
  | { type: "refreshGithub" }
  | {
    type: "login";
    provider: "appwrite" | "github";
    action: "start" | "cancel" | "open" | "forget" | "switch" | "logout" | "delete";
    credentials?: { target: "cloud" | "selfhosted"; endpoint: string; email: string; password: string; mfa: string; code: string; selfSigned: boolean; remember: boolean };
    /** The account to switch to (`switch`), sign out (`logout`) or delete (`delete`), or the saved connection to remove (`forget`, by endpoint and email). */
    account?: { login?: string; endpoint?: string; email?: string };
  }
  | { type: "fix"; fix: "appwriteInstall" | "appwriteLogin" | "githubInstall" | "githubLogin" | "createRoot" | "freeName"; rootFolder?: string; projectName?: string }
  | { type: "create"; payload: CreateProjectRequest }
  | { type: "openAccounts" }
  | { type: "cancel" };

export const NAME_MESSAGES: Record<NameValidationCode, string> = {
  ok: "The target folder is available.",
  empty: "Enter a project name.",
  format: "Use a slug: lowercase letters, numbers, and hyphens.",
  length: "Use at most 36 characters.",
  exists: "The target folder already exists and is not empty. You will be asked to confirm before it is emptied.",
  "exists-empty": "The target folder exists and is empty. It will be reused.",
  "root-missing": "The parent folder does not exist.",
};
