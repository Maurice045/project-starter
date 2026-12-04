import type { ResourceSelection, ResourceSetup, WizardPreset } from "../../protocol.js";
import {
  functionFrameworks,
  functionTemplatesForFramework,
  normalizeDomain,
  preferredRuntime,
  siteTemplatesForFramework,
} from "../../services/templateModel.js";
import type { WizardSession } from "./session.js";

export function applyResourceField(session: WizardSession, fieldName: string, value: string): boolean {
  const trimmed = value.trim();
  switch (fieldName) {
    case "appwriteProjectName":
      session.form.appwriteProjectName = value;
      session.form.appwriteNameTouched = true;
      return true;
    case "appwriteProjectId":
      session.form.appwriteProjectId = trimmed;
      session.form.appwriteIdTouched = true;
      return true;
    case "siteName":
      session.form.siteName = value;
      session.form.siteNameTouched = true;
      return true;
    case "siteId":
      session.form.siteId = trimmed;
      session.form.siteIdTouched = true;
      syncResourceDefaults(session);
      return true;
    case "siteTemplateKey":
      session.form.siteTemplateKey = value;
      return true;
    case "sitePlatformKey":
      session.form.sitePlatformKey = value;
      syncResourceDefaults(session);
      return true;
    case "functionFramework":
      session.form.functionFramework = value;
      syncResourceDefaults(session);
      return true;
    case "siteRoot":
      session.form.siteRoot = trimmed;
      session.form.siteRootTouched = true;
      return true;
    case "siteEntrypoint":
      session.form.siteEntrypoint = trimmed;
      return true;
    case "siteRepository":
      session.form.siteRepository = value;
      session.form.siteRepositoryTouched = true;
      return true;
    case "siteBranch":
      session.form.siteBranch = trimmed;
      return true;
    case "siteCommand":
      session.form.siteCommand = trimmed;
      return true;
    case "siteDomain":
      session.form.siteDomain = trimmed;
      return true;
    case "functionDomain":
      session.form.functionDomain = trimmed;
      return true;
    case "userName":
      session.form.userName = value;
      session.form.userNameTouched = true;
      return true;
    case "userEmail":
      session.form.userEmail = trimmed;
      session.form.userEmailTouched = true;
      return true;
    case "userPassword":
      session.userPassword = value;
      return true;
    case "functionName":
      session.form.functionName = value;
      session.form.functionNameTouched = true;
      return true;
    case "functionId":
      session.form.functionId = trimmed;
      session.form.functionIdTouched = true;
      syncResourceDefaults(session);
      return true;
    case "functionTemplateKey":
      session.form.functionTemplateKey = value;
      alignFunctionRuntime(session);
      return true;
    case "functionRuntime":
      session.form.functionRuntime = value;
      return true;
    case "functionRoot":
      session.form.functionRoot = trimmed;
      session.form.functionRootTouched = true;
      return true;
    case "functionEntrypoint":
      session.form.functionEntrypoint = trimmed;
      return true;
    case "functionRepository":
      session.form.functionRepository = value;
      session.form.functionRepositoryTouched = true;
      return true;
    case "functionBranch":
      session.form.functionBranch = trimmed;
      return true;
    case "functionCommand":
      session.form.functionCommand = trimmed;
      return true;
    default:
      return false;
  }
}

export function applyPreset(session: WizardSession, preset: WizardPreset | undefined): void {
  if (!preset || preset.intent !== "add") {
    return;
  }
  session.form.intent = "add";
  session.form.addKind = preset.addKind;
  session.form.useAppwrite = true;
  session.form.useGit = false;
  session.form.siteEnabled = preset.addKind === "site";
  session.form.functionEnabled = preset.addKind === "function";
  session.screenIndex = 0;
  session.form.rootFolder = preset.rootFolder;
  session.form.projectName = preset.projectName;
  session.presetEndpoint = preset.endpoint;
  session.presetOrganizationId = preset.organizationId;
  if (preset.projectId) {
    session.form.appwriteMode = "existing";
    session.form.existingProjectId = preset.projectId;
    session.form.organizationId = preset.organizationId;
  }
  syncResourceDefaults(session);
}

export function syncResourceDefaults(session: WizardSession): void {
  const projectName = session.form.projectName;
  if (!session.form.appwriteNameTouched) {
    session.form.appwriteProjectName = projectName;
  }
  if (!session.form.appwriteIdTouched) {
    session.form.appwriteProjectId = projectName;
  }
  if (!session.form.userNameTouched) {
    session.form.userName = session.appwrite.accountName;
  }
  if (!session.form.userEmailTouched) {
    session.form.userEmail = session.appwrite.accountEmail;
  }
  if (!session.form.siteNameTouched) {
    session.form.siteName = projectName;
  }
  if (!session.form.siteIdTouched) {
    session.form.siteId = projectName;
  }
  if (!session.form.functionNameTouched) {
    session.form.functionName = projectName;
  }
  if (!session.form.functionIdTouched) {
    session.form.functionId = projectName;
  }
  if (!session.form.siteRootTouched && !session.form.siteRoot) {
    session.form.siteRoot = ".";
  }
  if (!session.form.functionRootTouched && !session.form.functionRoot) {
    session.form.functionRoot = ".";
  }
  if (!session.catalog.frameworks.some((framework) => framework.key === session.form.sitePlatformKey)) {
    session.form.sitePlatformKey = session.catalog.frameworks.find((framework) => framework.key === "react")?.key
      ?? session.catalog.frameworks[0]?.key
      ?? "";
  }
  const siteTemplates = siteTemplatesForFramework(session.catalog.siteTemplates, session.form.sitePlatformKey);
  if (!siteTemplates.some((template) => template.key === session.form.siteTemplateKey)) {
    session.form.siteTemplateKey = siteTemplates[0]?.key ?? "";
  }
  const frameworks = functionFrameworks(session.catalog.functionTemplates);
  if (!frameworks.some((framework) => framework.key === session.form.functionFramework)) {
    session.form.functionFramework = frameworks.find((framework) => framework.key === "node")?.key ?? frameworks[0]?.key ?? "";
  }
  const functionTemplates = functionTemplatesForFramework(session.catalog.functionTemplates, session.form.functionFramework);
  if (!functionTemplates.some((template) => template.id === session.form.functionTemplateKey)) {
    session.form.functionTemplateKey = functionTemplates[0]?.id ?? "";
  }
  alignFunctionRuntime(session);
}

export function alignFunctionRuntime(session: WizardSession): void {
  const template = session.catalog.functionTemplates.find((item) => item.id === session.form.functionTemplateKey);
  const names = (template?.runtimes ?? []).map((runtime) => runtime.name);
  const preferred = preferredRuntime(names, session.form.functionFramework);
  if (!names.includes(session.form.functionRuntime) || runtimeLanguageMismatch(session.form.functionRuntime, session.form.functionFramework)) {
    session.form.functionRuntime = preferred;
  }
}

function runtimeLanguageMismatch(runtime: string, frameworkKey: string): boolean {
  return runtime.length > 0 && frameworkKey.length > 0 && !runtime.startsWith(`${frameworkKey}-`) && runtime !== frameworkKey;
}

export function resourcePayload(state: WizardSession, kind: "site" | "function"): ResourceSelection {
  const site = kind === "site";
  const enabled = site ? state.form.siteEnabled && state.form.useAppwrite : state.form.functionEnabled && state.form.useAppwrite;
  const method = site ? state.form.siteMethod : state.form.functionMethod;
  return {
    setup: enabled && (method === "empty" || method === "git") ? method : enabled ? "template" : "skip",
    name: site ? state.form.siteName : state.form.functionName,
    id: site ? state.form.siteId : state.form.functionId,
    templateKey: site ? state.form.siteTemplateKey : state.form.functionTemplateKey,
    platformKey: state.form.sitePlatformKey,
    runtime: state.form.functionRuntime,
    repository: site ? state.form.siteRepository : state.form.functionRepository,
    branch: site ? state.form.siteBranch : state.form.functionBranch,
    root: site ? state.form.siteRoot : state.form.functionRoot,
    entrypoint: site ? state.form.siteEntrypoint : state.form.functionEntrypoint,
    command: site ? state.form.siteCommand : state.form.functionCommand,
    domain: site ? state.form.siteDomain : state.form.functionDomain,
  };
}

export function resourceBlockReason(state: WizardSession, kind: "site" | "function"): string {
  const selection = resourcePayload(state, kind);
  if (selection.setup === "skip") {
    return "";
  }
  if (!selection.name.trim()) {
    return `Enter a name for the ${kind}.`;
  }
  if (selection.setup === "template") {
    if (state.catalog.message) {
      return state.catalog.message;
    }
    if (!selection.templateKey) {
      return `Choose a ${kind} template.`;
    }
    if (kind === "function" && !selection.runtime) {
      return "Choose a function runtime.";
    }
  }
  try {
    normalizeDomain(selection.domain);
  } catch (error) {
    return error instanceof Error ? error.message : "Enter a valid domain.";
  }
  if (selection.setup === "git" && !selection.repository.trim()) {
    return `Enter a Git URL for the ${kind}.`;
  }
  return "";
}

export function isResourceSetup(value: string | undefined): value is ResourceSetup {
  return value === "skip" || value === "template" || value === "empty" || value === "git";
}
