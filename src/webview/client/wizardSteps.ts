import { firstUserProblem } from "../../services/firstUserCheck.js";
import { resourceBlockReason } from "./formLogic.js";
import type { WizardSession } from "./session.js";

export type WizardScreen = "accounts" | "scan" | "project" | "appwrite" | "site" | "function" | "user" | "git" | "push";

const TITLES: Record<WizardScreen, string> = {
  accounts: "Accounts",
  scan: "Scan",
  project: "Project",
  appwrite: "Appwrite-project",
  site: "Site",
  function: "Function",
  user: "Auth-user",
  git: "Git-repository",
  push: "Push",
};

export function wizardScreens(session: WizardSession): WizardScreen[] {
  if (session.form.intent === "add") {
    const screen = session.form.addKind === "function" ? "function" : "site";
    return session.form.siteEnabled || session.form.functionEnabled ? ["accounts", screen, "push"] : ["accounts", screen];
  }
  if (session.form.intent === "import") {
    return ["project", "scan"];
  }
  const screens: WizardScreen[] = ["project"];
  if (usesGit(session) || usesAppwrite(session)) {
    screens.push("accounts");
  }
  if (session.form.source === "appwrite") {
    screens.push("appwrite");
    if (usesGit(session)) {
      screens.push("git");
    }
    return screens;
  }
  if (usesGit(session)) {
    screens.push("git");
  }
  if (session.form.source === "git") {
    return screens;
  }
  if (session.form.useAppwrite) {
    screens.push("appwrite", "site", "function", "user");
  }
  if (session.form.useAppwrite && (session.form.siteEnabled || session.form.functionEnabled)) {
    screens.push("push");
  }
  return screens;
}

/** Whether the project being set up uses the GitHub account. */
export function usesGit(session: WizardSession): boolean {
  if (session.form.intent !== "create") {
    return false;
  }
  return session.form.source === "git" || session.form.useGit;
}

/** Whether the project being set up uses the Appwrite account. */
export function usesAppwrite(session: WizardSession): boolean {
  if (session.form.intent === "add") {
    return true;
  }
  if (session.form.intent !== "create") {
    return false;
  }
  return session.form.source === "appwrite" || (session.form.source === "scratch" && session.form.useAppwrite);
}

export function wizardTitle(screen: WizardScreen): string {
  return TITLES[screen];
}

export function stepReason(session: WizardSession, screen: WizardScreen): string {
  if (session.phase === "loading") {
    return "Loading wizard…";
  }
  if (screen === "project" && session.form.intent === "import") {
    if (!session.form.rootFolder.trim()) {
      return "Choose the folder of the existing project.";
    }
    return session.validation?.code === "ok" ? "" : session.validation?.message || "Checking the folder…";
  }
  if (screen === "scan" && session.importMode === "scan") {
    const found = session.found;
    if (!found || found.root !== session.form.rootFolder.trim()) {
      return "Scanning the folder…";
    }
    if (session.importState.status === "busy") {
      return "Adding the projects…";
    }
    return session.selected.length === 0 ? (found.projects.length === 0 ? "No projects were found in this folder." : "Tick at least one project.") : "";
  }
  if (screen === "scan") {
    const scan = session.scan;
    if (!scan || scan.path !== session.form.rootFolder.trim()) {
      return "Scanning the folder…";
    }
    if (!scan.exists) {
      return "The folder does not exist.";
    }
    if (scan.appwrite.error) {
      return scan.appwrite.error;
    }
    return session.importState.status === "busy" ? "Adding the project…" : "";
  }
  if (screen === "project") {
    if (!session.form.rootFolder.trim()) {
      return "Choose a parent folder.";
    }
    if (!session.validation || !["ok", "exists-empty", "exists"].includes(session.validation.code)) {
      return session.validation?.message || "Check the project name.";
    }
    return "";
  }
  if (screen === "accounts") {
    return accountsReason(session);
  }
  if (screen === "appwrite") {
    if (!usesAppwrite(session)) {
      return "";
    }
    if (!appwriteReady(session)) {
      return "Sign in to Appwrite on the Accounts step first.";
    }
    if (session.form.appwriteMode === "new" && !session.form.organizationId) {
      return "Choose an Appwrite organization.";
    }
    if (session.form.appwriteMode === "new" && !session.form.appwriteProjectName.trim()) {
      return "Enter a name for the Appwrite project.";
    }
    if (session.form.appwriteMode === "existing" && (!session.form.existingProjectId || !projectEndpoint(session))) {
      return "Choose an existing Appwrite project.";
    }
    return "";
  }
  if (screen === "site" || screen === "function") {
    const reason = resourceBlockReason(session, screen);
    if (reason) {
      return reason;
    }
    if (session.form.intent === "add") {
      const enabled = screen === "site" ? session.form.siteEnabled : session.form.functionEnabled;
      if (!enabled) {
        return screen === "site" ? "Choose yes to add a site." : "Choose yes to add a function.";
      }
    }
    return "";
  }
  if (screen === "user") {
    return session.form.userEnabled ? firstUserProblem({
      name: session.form.userName,
      email: session.form.userEmail,
      generatePassword: session.form.userGeneratePassword,
      password: session.userPassword,
    }) : "";
  }
  if (screen === "push") {
    return "";
  }
  if (!usesGit(session)) {
    return "";
  }
  if (!githubReady(session)) {
    return "Sign in to GitHub on the Accounts step first.";
  }
  if (session.form.gitMode === "clone" && !session.form.remoteUrl.trim()) {
    return "Enter a clone URL.";
  }
  if (session.form.gitMode !== "clone" && (!session.form.gitOwner || !session.form.repoName)) {
    return "Enter an owner and a repository name.";
  }
  return "";
}

export function appwriteReady(session: WizardSession): boolean {
  return session.appwrite.installed && session.appwrite.loggedIn;
}

export function githubReady(session: WizardSession): boolean {
  return session.github.installed && session.github.loggedIn;
}

function accountsReason(session: WizardSession): string {
  if (session.login.appwrite.status === "waiting" || session.login.github.status === "waiting") {
    return "Finish the sign-in in your browser first.";
  }
  if (usesAppwrite(session) && !appwriteReady(session)) {
    return "Sign in to Appwrite to continue.";
  }
  if (usesGit(session) && !githubReady(session)) {
    return "Sign in to GitHub to continue.";
  }
  return "";
}

function projectEndpoint(session: WizardSession): string {
  const project = session.appwrite.projects.find((item) => item.id === session.form.existingProjectId);
  return project?.endpoint || session.presetEndpoint || session.appwrite.endpoint;
}
