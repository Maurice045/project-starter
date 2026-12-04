import { firstUserProblem } from "../../services/firstUserCheck.js";
import { resourceBlockReason } from "./formLogic.js";
import type { WizardSession } from "./session.js";

export type WizardScreen = "project" | "appwrite" | "site" | "function" | "user" | "git" | "push";

const TITLES: Record<WizardScreen, string> = {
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
    return session.form.siteEnabled || session.form.functionEnabled ? [screen, "push"] : [screen];
  }
  const screens: WizardScreen[] = ["project"];
  if (session.form.useGit) {
    screens.push("git");
  }
  if (session.form.useAppwrite) {
    screens.push("appwrite", "site", "function", "user");
  }
  if (session.form.useAppwrite && (session.form.siteEnabled || session.form.functionEnabled)) {
    screens.push("push");
  }
  return screens;
}

export function wizardTitle(screen: WizardScreen): string {
  return TITLES[screen];
}

export function stepReason(session: WizardSession, screen: WizardScreen): string {
  if (session.phase === "loading") {
    return "Loading wizard…";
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
  if (screen === "appwrite") {
    if (!session.form.useAppwrite) {
      return "";
    }
    if (!session.appwrite.installed || !session.appwrite.loggedIn) {
      return session.appwrite.message || "Appwrite CLI is not available.";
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
  if (!session.form.useGit) {
    return "";
  }
  if (!session.github.installed || !session.github.loggedIn) {
    return session.github.message || "GitHub CLI is not available.";
  }
  if (session.form.gitMode === "clone" && !session.form.remoteUrl.trim()) {
    return "Enter a clone URL.";
  }
  if (session.form.gitMode !== "clone" && (!session.form.gitOwner || !session.form.repoName)) {
    return "Enter an owner and a repository name.";
  }
  return "";
}

function projectEndpoint(session: WizardSession): string {
  const project = session.appwrite.projects.find((item) => item.id === session.form.existingProjectId);
  return project?.endpoint || session.presetEndpoint || session.appwrite.endpoint;
}
