import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type {
  AppwritePlatform,
  FunctionRuntimeOption,
  FunctionTemplateOption,
  SiteTemplateFramework,
  SiteTemplateOption,
  TemplateCatalog,
  TemplateVariable,
} from "../protocol.js";
import { formatCommandError } from "./errors.js";
import { asRecord, readString } from "./jsonOutput.js";
import { assertEndpoint } from "./validation.js";

const LIST_LIMIT = "100";

export function emptyCatalog(message = ""): TemplateCatalog {
  return { frameworks: [], siteTemplates: [], functionTemplates: [], message };
}

export async function loadTemplateCatalog(signal?: AbortSignal): Promise<TemplateCatalog> {
  try {
    const session = await readCliSession();
    const [frameworks, siteTemplates, functionTemplates] = await Promise.all([
      listFrameworks(session, signal),
      listSiteTemplates(session, signal),
      listFunctionTemplates(session, signal),
    ]);
    return { frameworks, siteTemplates, functionTemplates, message: "" };
  } catch (error) {
    return emptyCatalog(formatCommandError(error));
  }
}

interface CliSession {
  endpoint: string;
  cookie: string;
  key: string;
}

async function readCliSession(): Promise<CliSession> {
  const prefsPath = path.join(homedir(), ".appwrite", "prefs.json");
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(prefsPath, "utf8")) as unknown;
  } catch {
    throw new Error("Appwrite CLI is not signed in. Run `appwrite login`.");
  }
  const prefs = asRecord(parsed);
  const currentId = prefs ? prefs.current : undefined;
  const current = typeof currentId === "string" ? asRecord(prefs?.[currentId]) : undefined;
  if (!current) {
    throw new Error("Appwrite CLI is not signed in. Run `appwrite login`.");
  }
  const endpoint = readString(current, "endpoint");
  if (!endpoint) {
    throw new Error("No Appwrite endpoint found. Sign in with `appwrite login`.");
  }
  return {
    endpoint: assertEndpoint(endpoint),
    cookie: readString(current, "cookie"),
    key: readString(current, "key"),
  };
}

async function listFrameworks(session: CliSession, signal?: AbortSignal): Promise<AppwritePlatform[]> {
  const payload = await getJson(session, `/sites/frameworks?limit=${LIST_LIMIT}`, signal);
  const rows = arrayField(payload, "frameworks");
  return rows.flatMap((row) => {
    const record = asRecord(row);
    if (!record) {
      return [];
    }
    const key = readString(record, "key");
    if (!key) {
      return [];
    }
    return [{ key, name: readString(record, "name") || key }];
  });
}

async function listSiteTemplates(session: CliSession, signal?: AbortSignal): Promise<SiteTemplateOption[]> {
  const payload = await getJson(session, `/sites/templates?limit=${LIST_LIMIT}`, signal);
  return arrayField(payload, "templates").flatMap(mapSiteTemplate);
}

async function listFunctionTemplates(session: CliSession, signal?: AbortSignal): Promise<FunctionTemplateOption[]> {
  const payload = await getJson(session, `/functions/templates?limit=${LIST_LIMIT}`, signal);
  return arrayField(payload, "templates").flatMap(mapFunctionTemplate);
}

function mapSiteTemplate(value: unknown): SiteTemplateOption[] {
  const record = asRecord(value);
  if (!record) {
    return [];
  }
  const key = readString(record, "key");
  const frameworks = arrayField(record, "frameworks").flatMap(mapSiteFramework);
  if (!key || frameworks.length === 0) {
    return [];
  }
  const name = readString(record, "name") || key;
  return [{
    key,
    name,
    tagline: readString(record, "tagline"),
    starter: isStarter(key, name, record.useCases),
    frameworks,
    providerOwner: readString(record, "providerOwner"),
    providerRepositoryId: readString(record, "providerRepositoryId"),
    providerVersion: readString(record, "providerVersion"),
    variables: mapVariables(record.variables),
  }];
}

function mapSiteFramework(value: unknown): SiteTemplateFramework[] {
  const record = asRecord(value);
  if (!record) {
    return [];
  }
  const key = readString(record, "key");
  if (!key) {
    return [];
  }
  return [{
    key,
    name: readString(record, "name") || key,
    installCommand: readString(record, "installCommand"),
    buildCommand: readString(record, "buildCommand"),
    outputDirectory: readString(record, "outputDirectory"),
    providerRootDirectory: readString(record, "providerRootDirectory"),
    buildRuntime: readString(record, "buildRuntime"),
    adapter: readString(record, "adapter"),
    fallbackFile: readString(record, "fallbackFile"),
  }];
}

function mapFunctionTemplate(value: unknown): FunctionTemplateOption[] {
  const record = asRecord(value);
  if (!record) {
    return [];
  }
  const id = readString(record, "id");
  const runtimes = arrayField(record, "runtimes").flatMap(mapFunctionRuntime);
  if (!id || runtimes.length === 0) {
    return [];
  }
  const timeout = record.timeout;
  const name = readString(record, "name") || id;
  return [{
    id,
    name,
    tagline: readString(record, "tagline"),
    starter: isStarter(id, name, record.useCases),
    timeout: typeof timeout === "number" && timeout > 0 ? timeout : 15,
    permissions: stringArray(record.permissions),
    providerOwner: readString(record, "providerOwner"),
    providerRepositoryId: readString(record, "providerRepositoryId"),
    providerVersion: readString(record, "providerVersion"),
    runtimes,
    variables: mapVariables(record.variables),
  }];
}

function mapFunctionRuntime(value: unknown): FunctionRuntimeOption[] {
  const record = asRecord(value);
  if (!record) {
    return [];
  }
  const name = readString(record, "name");
  const entrypoint = readString(record, "entrypoint");
  if (!name || !entrypoint) {
    return [];
  }
  return [{
    name,
    commands: readString(record, "commands"),
    entrypoint,
    providerRootDirectory: readString(record, "providerRootDirectory"),
  }];
}

function isStarter(key: string, name: string, useCases: unknown): boolean {
  if (/\bstarter\b/i.test(name) || /(?:^|-)starter(?:-|$)/i.test(key)) {
    return true;
  }
  return Array.isArray(useCases) && useCases.includes("starter") && !/playground|gallery/i.test(name);
}

function mapVariables(value: unknown): TemplateVariable[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap((item) => {
    const record = asRecord(item);
    if (!record) {
      return [];
    }
    const name = readString(record, "name");
    if (!name) {
      return [];
    }
    return [{ name, value: readString(record, "value"), required: record.required === true }];
  });
}

async function getJson(session: CliSession, resourcePath: string, signal?: AbortSignal): Promise<unknown> {
  const headers: Record<string, string> = { "X-Appwrite-Project": "console" };
  if (session.cookie) {
    headers.cookie = session.cookie;
  } else if (session.key) {
    headers["X-Appwrite-Key"] = session.key;
  } else {
    throw new Error("Appwrite CLI is not signed in. Run `appwrite login`.");
  }
  const request: RequestInit = { headers };
  if (signal) {
    request.signal = signal;
  }
  const response = await fetch(`${session.endpoint}${resourcePath}`, request);
  if (!response.ok) {
    throw new Error(`Fetching Appwrite templates failed (${response.status}).`);
  }
  return response.json() as Promise<unknown>;
}

function arrayField(value: unknown, key: string): unknown[] {
  const record = asRecord(value);
  const field = record?.[key];
  return Array.isArray(field) ? field : [];
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string" && item.length > 0);
}
