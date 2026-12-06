import { copyFile, readFile, rename, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AppwriteOrganization, AppwriteProjectSummary, AppwriteSession, AppwriteSnapshot } from "../protocol.js";
import {
  mergeProjectConfig,
  minimalAppwriteConfig,
  serializeConfig,
  type AppwriteConfigValues,
} from "./appwriteConfig.js";
import { runCommand, type CommandRequest, type CommandResult } from "./cliEnv.js";
import { connectionId } from "./endpoint.js";
import { groupSessions, removeSessionsFromPrefs, userIdFromCookie } from "./instanceGroups.js";
import { CliNotFoundError, formatCommandError, isAuthFailure, isUnknownCommand } from "./errors.js";
import { pathExists } from "./fsUtil.js";
import { asRecord, extractJson, readString } from "./jsonOutput.js";
import { assertEndpoint } from "./validation.js";

const LIST_LIMIT = 100;
const MAX_PAGES = 20;

export interface CreatedAppwriteProject {
  projectId: string;
  projectName: string;
  endpoint: string;
  organizationId: string;
}

export async function loadAppwriteSnapshot(signal?: AbortSignal): Promise<AppwriteSnapshot> {
  const empty: AppwriteSnapshot = {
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
  try {
    await runCommand("appwrite", ["-v"], { signal });
  } catch (error) {
    return { ...empty, message: formatCommandError(error) };
  }
  try {
    const identity = await readIdentity(signal);
    const [organizations, projects, sessions] = await Promise.all([
      listOrganizations(signal),
      listProjects(signal),
      listSessions(signal),
    ]);
    return {
      installed: true,
      loggedIn: true,
      endpoint: identity.endpoint,
      accountName: identity.accountName,
      accountEmail: identity.accountEmail,
      message: "",
      organizations,
      projects,
      sessions,
    };
  } catch (error) {
    const endpoint = await readClientEndpoint(signal);
    return {
      ...empty,
      installed: true,
      endpoint,
      sessions: await listSessions(signal),
      message: isAuthFailure(error)
        ? "Appwrite CLI is not signed in. Run `appwrite login`."
        : formatCommandError(error),
    };
  }
}

/** The accounts the CLI has stored sessions for, one per endpoint and email. */
export async function listSessions(signal?: AbortSignal): Promise<AppwriteSession[]> {
  try {
    const result = await runCommand("appwrite", ["sessions", "--json"], { signal });
    const record = asRecord(extractJson(result.stdout));
    const rows = record && Array.isArray(record.sessions) ? record.sessions : [];
    const byAccount = new Map<string, AppwriteSession>();
    for (const row of rows) {
      const item = asRecord(row);
      const endpoint = item ? readString(item, "Endpoint", "endpoint") : "";
      const email = item ? readString(item, "Email", "email") : "";
      // API-key sessions have no account email and cannot be switched to by account.
      if (!item || !endpoint || !email) {
        continue;
      }
      const active = item.Active === true || item.active === true;
      const key = connectionId(endpoint, email);
      const known = byAccount.get(key);
      byAccount.set(key, { endpoint, email, active: active || known?.active === true });
    }
    return groupSessions([...byAccount.values()], await readSessionUserIds());
  } catch {
    return [];
  }
}

/** The user ID of every stored CLI session, by endpoint and email. Only the ID is read from the cookie. */
async function readSessionUserIds(): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  try {
    const prefs: unknown = JSON.parse(await readFile(path.join(os.homedir(), ".appwrite", "prefs.json"), "utf8"));
    for (const value of prefs && typeof prefs === "object" ? Object.values(prefs) : []) {
      const item = asRecord(value);
      const endpoint = item ? readString(item, "endpoint") : "";
      const email = item ? readString(item, "email") : "";
      const id = item ? userIdFromCookie(readString(item, "cookie")) : "";
      if (endpoint && email && id) {
        ids.set(connectionId(endpoint, email), id);
      }
    }
  } catch {
    // Without the file the sessions are simply not grouped.
  }
  return ids;
}

/** Removes every stored session of an account (on all its endpoints) from the CLI, without contacting the servers. */
export async function deleteSessions(endpoints: readonly string[], email: string): Promise<number> {
  const file = path.join(os.homedir(), ".appwrite", "prefs.json");
  const prefs: unknown = JSON.parse(await readFile(file, "utf8"));
  if (!prefs || typeof prefs !== "object" || Array.isArray(prefs)) {
    throw new Error("The Appwrite CLI preferences have an unexpected format.");
  }
  const result = removeSessionsFromPrefs(prefs as Record<string, unknown>, endpoints, email);
  if (result.removed > 0) {
    await copyFile(file, `${file}.bak`);
    const temporary = `${file}.tmp`;
    await writeFile(temporary, JSON.stringify(result.prefs, null, 4), { encoding: "utf8", mode: 0o600 });
    await rename(temporary, file);
  }
  return result.removed;
}

/** Makes a stored CLI session the active one. Rejects when that session is no longer valid. */
export async function switchSession(endpoint: string, email: string, signal?: AbortSignal): Promise<void> {
  await runCommand("appwrite", ["login", "--switch", "--endpoint", endpoint, "--email", email], { signal });
}

/** Signs one account out of the CLI: it becomes the active session first, because `appwrite logout` removes the active one. */
export async function logoutSession(endpoint: string, email: string, signal?: AbortSignal): Promise<void> {
  const group = (await listSessions(signal)).find((item) => item.email === email && (item.endpoint === endpoint || item.aliases?.includes(endpoint)));
  // Every endpoint of the same instance holds its own session, so all of them are removed.
  const targets = [endpoint, ...(group ? [group.endpoint, ...(group.aliases ?? [])] : [])].filter((value, index, all) => all.indexOf(value) === index);
  let failure: unknown;
  let done = 0;
  for (const target of targets) {
    try {
      // Only log out after the switch worked: `appwrite logout` removes whichever session is active.
      await switchSession(target, email, signal);
    } catch (error) {
      failure = error;
      continue;
    }
    await runCommand("appwrite", ["logout", "--force"], { signal });
    done += 1;
  }
  if (done === 0 && failure) {
    throw failure;
  }
}

export async function createAppwriteProject(
  projectName: string,
  projectId: string,
  organizationId: string,
  signal?: AbortSignal,
): Promise<CreatedAppwriteProject> {
  const endpoint = assertEndpoint(await requireEndpoint(signal));
  const request: CommandRequest = {
    signal,
    env: { ...process.env, PROJECT_NAME: projectName },
  };
  const created = await createRemoteProject(projectName, projectId, organizationId, request);
  return {
    projectId: created.projectId || projectId,
    projectName: created.projectName || projectName,
    endpoint: created.endpoint || endpoint,
    organizationId: created.organizationId || organizationId,
  };
}

export async function finalizeLocalAppwriteConfig(
  projectPath: string,
  values: AppwriteConfigValues,
  signal?: AbortSignal,
): Promise<string> {
  const configPath = path.join(projectPath, "appwrite.config.json");
  if (!(await pathExists(configPath))) {
    await writeFile(configPath, serializeConfig(minimalAppwriteConfig(values)), "utf8");
  }
  const snapshotText = await readFile(configPath, "utf8");
  let initWarning = "";
  try {
    const args = [
      "init",
      "project",
      "--project-id",
      values.projectId,
      "--project-name",
      values.projectName,
      "-f",
    ];
    if (values.organizationId) {
      args.push("--organization-id", values.organizationId);
    }
    await runCommand("appwrite", args, {
      cwd: projectPath,
      signal,
      env: { ...process.env, PROJECT_NAME: values.projectName },
    });
  } catch (error) {
    if (error instanceof CliNotFoundError || isAuthFailure(error)) {
      throw error;
    }
    initWarning = formatCommandError(error);
  }
  const currentText = (await pathExists(configPath)) ? await readFile(configPath, "utf8") : snapshotText;
  const current = parseConfig(currentText) ?? parseConfig(snapshotText) ?? {};
  const snapshot = parseConfig(snapshotText) ?? {};
  await writeFile(configPath, serializeConfig(mergeProjectConfig(current, snapshot, values)), "utf8");
  return initWarning;
}

async function createRemoteProject(
  projectName: string,
  projectId: string,
  organizationId: string,
  request: CommandRequest,
): Promise<Partial<CreatedAppwriteProject>> {
  try {
    const legacy = await runCommand(
      "appwrite",
      ["projects", "create", "--project-id", projectId, "--name", projectName, "--team-id", organizationId, "--json"],
      request,
    );
    return mapCreatedProject(extractJson(legacy.stdout));
  } catch (error) {
    if (!isUnknownCommand(error)) {
      throw error;
    }
  }
  const modern = await runCommand(
    "appwrite",
    [
      "organization",
      "create-project",
      "--name",
      projectName,
      "--project-id",
      projectId,
      "--organization-id",
      organizationId,
      "-j",
      "-f",
    ],
    request,
  );
  return mapCreatedProject(extractJson(modern.stdout));
}

async function listProjects(signal?: AbortSignal): Promise<AppwriteProjectSummary[]> {
  try {
    const legacy = await runCommand("appwrite", ["projects", "list", "--json"], { signal });
    return mapProjects(extractJson(legacy.stdout));
  } catch (error) {
    if (!isUnknownCommand(error)) {
      throw error;
    }
  }
  const projects: AppwriteProjectSummary[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const offset = page * LIST_LIMIT;
    const result = await runCommand(
      "appwrite",
      ["list-projects", "-j", "--limit", String(LIST_LIMIT), "--offset", String(offset)],
      { signal },
    );
    const batch = mapProjects(extractJson(result.stdout));
    projects.push(...batch);
    if (batch.length < LIST_LIMIT) {
      break;
    }
  }
  projects.sort((left, right) => left.name.localeCompare(right.name));
  return projects;
}

async function listOrganizations(signal?: AbortSignal): Promise<AppwriteOrganization[]> {
  let result: CommandResult;
  try {
    result = await runCommand("appwrite", ["list-organizations", "-j", "--limit", "100"], { signal });
  } catch (error) {
    if (isUnknownCommand(error)) {
      return [];
    }
    throw error;
  }
  const parsed = asRecord(extractJson(result.stdout));
  const rows = parsed && Array.isArray(parsed.organizations) ? parsed.organizations : [];
  const organizations = rows.flatMap((row) => {
    const record = asRecord(row);
    if (!record) {
      return [];
    }
    const id = readString(record, "$id", "id");
    const name = readString(record, "name") || id;
    return id ? [{ id, name }] : [];
  });
  organizations.sort((left, right) => left.name.localeCompare(right.name));
  return organizations;
}

async function readIdentity(signal?: AbortSignal): Promise<{ accountName: string; accountEmail: string; endpoint: string }> {
  const result = await runCommand("appwrite", ["whoami", "-j"], { signal });
  const record = asRecord(extractJson(result.stdout));
  if (!record) {
    throw new Error("Appwrite whoami did not return an account.");
  }
  const endpoint = readString(record, "Endpoint", "endpoint") || (await readClientEndpoint(signal));
  return {
    accountName: readString(record, "Name", "name", "email", "Email"),
    accountEmail: readString(record, "Email", "email"),
    endpoint: endpoint ? assertEndpoint(endpoint) : "",
  };
}

async function readClientEndpoint(signal?: AbortSignal): Promise<string> {
  try {
    const result = await runCommand("appwrite", ["client", "--debug", "-j"], { signal });
    const record = asRecord(extractJson(result.stdout));
    const endpoint = record ? readString(record, "endpoint", "Endpoint") : "";
    return endpoint ? assertEndpoint(endpoint) : "";
  } catch {
    return "";
  }
}

async function requireEndpoint(signal?: AbortSignal): Promise<string> {
  const identity = await readIdentity(signal);
  if (!identity.endpoint) {
    throw new Error("No Appwrite endpoint found. Sign in with `appwrite login`.");
  }
  return identity.endpoint;
}

function mapProjects(payload: unknown): AppwriteProjectSummary[] {
  const record = asRecord(payload);
  const rows = Array.isArray(payload)
    ? payload
    : record && Array.isArray(record.projects)
      ? record.projects
      : [];
  return rows.flatMap((row) => {
    const item = asRecord(row);
    if (!item) {
      return [];
    }
    const id = readString(item, "$id", "id", "$projectId");
    if (!id) {
      return [];
    }
    return [{
      id,
      name: readString(item, "name") || id,
      organizationId: readString(item, "organizationId", "teamId"),
      organizationName: readString(item, "organization", "teamName"),
      endpoint: readString(item, "endpoint"),
      region: readString(item, "region"),
    }];
  });
}

function mapCreatedProject(payload: unknown): Partial<CreatedAppwriteProject> {
  const record = asRecord(payload) ?? {};
  const nested = asRecord(record.project) ?? record;
  return {
    projectId: readString(nested, "$id", "id", "projectId"),
    projectName: readString(nested, "name", "projectName"),
    endpoint: readString(nested, "endpoint"),
    organizationId: readString(nested, "organizationId", "teamId"),
  };
}

function parseConfig(text: string): Record<string, unknown> | undefined {
  try {
    return asRecord(JSON.parse(text) as unknown);
  } catch {
    return undefined;
  }
}
