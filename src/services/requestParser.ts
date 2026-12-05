import type { CreateProjectRequest, FirstUserSelection, ResourceSelection, ResourceSetup, ScaffoldSelection } from "../protocol.js";
import { firstUserProblem } from "./firstUser.js";
import { asRecord, readString } from "./jsonOutput.js";
import { normalizeDomain, resourceIdFromName } from "./templateModel.js";
import {
  assertEndpoint,
  assertGithubOwner,
  assertRepoName,
  assertSafeRemoteUrl,
  classifyProjectName,
} from "./validation.js";

export function parseCreateRequest(payload: unknown): CreateProjectRequest {
  const record = asRecord(payload);
  if (!record) {
    throw new Error("The request is invalid.");
  }
  const intent = readString(record, "intent") === "add" ? "add" : "create";
  const projectName = readString(record, "projectName");
  if (intent === "create" && classifyProjectName(projectName) !== "ok") {
    throw new Error("The project name is invalid.");
  }
  if (intent === "add" && projectName.length === 0) {
    throw new Error("The project name is missing.");
  }
  const rootFolder = readString(record, "rootFolder");
  if (!rootFolder) {
    throw new Error("Choose a parent folder.");
  }
  const source = intent === "add" ? "scratch" : parseSource(readString(record, "source"));
  if (source === "appwrite") {
    return parseAppwriteSource(record, intent, projectName, rootFolder);
  }
  if (source === "git") {
    return parseGitSource(record, intent, projectName, rootFolder);
  }
  const useAppwrite = intent === "add" || record.useAppwrite === true;
  const scaffold = useAppwrite ? parseScaffold(record.scaffold) : { site: emptyResource(), function: emptyResource() };
  if (intent === "add" && scaffold.site.setup === "skip" && scaffold.function.setup === "skip") {
    throw new Error("Choose a site or function to add.");
  }
  return {
    intent,
    source,
    rootFolder,
    projectName,
    scaffold,
    firstUser: intent === "create" && useAppwrite ? parseFirstUser(record.firstUser) : emptyFirstUser(),
    appwrite: useAppwrite ? parseAppwrite(record.appwrite) : { mode: "skip" },
    git: intent === "add" || record.useGit !== true ? { mode: "none" } : parseGit(record.git),
    push: record.push === true,
  };
}

function parseSource(value: string): "scratch" | "appwrite" | "git" {
  return value === "appwrite" || value === "git" ? value : "scratch";
}

function parseAppwriteSource(record: Record<string, unknown>, intent: "create" | "add", projectName: string, rootFolder: string): CreateProjectRequest {
  const appwrite = parseAppwrite(record.appwrite);
  if (appwrite.mode !== "existing") {
    throw new Error("Choose the Appwrite project to create the folder from.");
  }
  return {
    intent,
    source: "appwrite",
    rootFolder,
    projectName,
    scaffold: { site: emptyResource(), function: emptyResource() },
    firstUser: emptyFirstUser(),
    appwrite,
    git: record.useGit === true ? parseGit(record.git) : { mode: "none" },
    push: false,
  };
}

function parseGitSource(record: Record<string, unknown>, intent: "create" | "add", projectName: string, rootFolder: string): CreateProjectRequest {
  const git = parseGit(record.git);
  if (git.mode !== "clone") {
    throw new Error("Choose the Git repository to create the project from.");
  }
  return {
    intent,
    source: "git",
    rootFolder,
    projectName,
    scaffold: { site: emptyResource(), function: emptyResource() },
    firstUser: emptyFirstUser(),
    appwrite: { mode: "skip" },
    git,
    push: false,
  };
}

function emptyFirstUser(): FirstUserSelection {
  return { enabled: false, name: "", email: "", generatePassword: true, password: "" };
}

function parseFirstUser(value: unknown): FirstUserSelection {
  const record = asRecord(value);
  if (!record || record.enabled !== true) {
    return emptyFirstUser();
  }
  const user = {
    enabled: true,
    name: readString(record, "name").trim(),
    email: readString(record, "email").trim(),
    generatePassword: record.generatePassword !== false,
    password: typeof record.password === "string" ? record.password : "",
  };
  const problem = firstUserProblem(user);
  if (problem) {
    throw new Error(problem);
  }
  return user;
}

function parseScaffold(value: unknown): ScaffoldSelection {
  const record = asRecord(value);
  return {
    site: parseResource(record?.site, "site"),
    function: parseResource(record?.function, "function"),
  };
}

function parseResource(value: unknown, kind: "site" | "function"): ResourceSelection {
  const record = asRecord(value);
  const setup = parseSetup(record ? readString(record, "setup") : "");
  if (setup === "skip") {
    return emptyResource();
  }
  const name = readString(record ?? {}, "name");
  if (!name) {
    throw new Error(`Enter a name for the ${kind}.`);
  }
  const id = resourceIdFromName(name, readString(record ?? {}, "id"));
  const templateKey = readString(record ?? {}, "templateKey");
  const platformKey = readString(record ?? {}, "platformKey");
  const runtime = readString(record ?? {}, "runtime");
  const root = readString(record ?? {}, "root");
  const entrypoint = readString(record ?? {}, "entrypoint");
  if (setup === "template" && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(templateKey)) {
    throw new Error(`Choose a ${kind} template.`);
  }
  if (setup === "template" && kind === "function" && !runtime) {
    throw new Error("Choose a function runtime.");
  }
  const repository = readString(record ?? {}, "repository");
  const branch = readString(record ?? {}, "branch") || "main";
  const command = readString(record ?? {}, "command") || "npm install";
  if (setup === "git") {
    assertSafeRemoteUrl(repository);
  }
  const domain = normalizeDomain(readString(record ?? {}, "domain"));
  return { setup, name, id, templateKey, platformKey, runtime, repository, branch, root: root || ".", entrypoint, command, domain };
}

function parseSetup(value: string): ResourceSetup {
  if (value === "template" || value === "empty" || value === "git" || value === "skip") {
    return value;
  }
  return "skip";
}

function emptyResource(): ResourceSelection {
  return {
    setup: "skip",
    name: "",
    id: "",
    templateKey: "",
    platformKey: "",
    runtime: "",
    repository: "",
    branch: "",
    root: "",
    entrypoint: "",
    command: "",
    domain: "",
  };
}

function parseAppwrite(value: unknown): CreateProjectRequest["appwrite"] {
  const record = asRecord(value);
  const mode = record ? readString(record, "mode") : "";
  if (mode === "skip") {
    return { mode: "skip" };
  }
  if (mode === "new") {
    const organizationId = readString(record ?? {}, "organizationId");
    const name = readString(record ?? {}, "name");
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(organizationId)) {
      throw new Error("Choose an Appwrite organization.");
    }
    if (!name) {
      throw new Error("Enter a name for the Appwrite project.");
    }
    return { mode: "new", organizationId, name, id: resourceIdFromName(name, readString(record ?? {}, "id")) };
  }
  if (mode === "existing") {
    const projectId = readString(record ?? {}, "projectId");
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(projectId)) {
      throw new Error("Choose an existing Appwrite project.");
    }
    return {
      mode: "existing",
      projectId,
      endpoint: assertEndpoint(readString(record ?? {}, "endpoint")),
      organizationId: readString(record ?? {}, "organizationId"),
    };
  }
  throw new Error("Choose how Appwrite should be connected.");
}

function parseGit(value: unknown): CreateProjectRequest["git"] {
  const record = asRecord(value);
  const mode = record ? readString(record, "mode") : "";
  if (mode === "none") {
    return { mode: "none" };
  }
  if (mode === "clone") {
    return { mode: "clone", remoteUrl: assertSafeRemoteUrl(readString(record ?? {}, "remoteUrl")) };
  }
  if (mode === "new") {
    const owner = readString(record ?? {}, "owner");
    const repoName = readString(record ?? {}, "repoName");
    const visibility = readString(record ?? {}, "visibility");
    assertGithubOwner(owner);
    assertRepoName(repoName);
    if (visibility !== "public" && visibility !== "private") {
      throw new Error("Choose public or private.");
    }
    return { mode: "new", owner, repoName, visibility };
  }
  throw new Error("Choose a Git option.");
}
