import path from "node:path";
import { NAME_MESSAGES, type NameValidation, type NameValidationCode } from "../protocol.js";

export const MAX_PROJECT_NAME_LENGTH = 36;
const PROJECT_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const GITHUB_OWNER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const REPO_NAME_PATTERN = /^[A-Za-z0-9._-]+$/;
const UNSAFE_REMOTE_PATTERN = /[\s"'\\;|&$<>`]/;

export function classifyProjectName(projectName: string): Exclude<NameValidationCode, "exists" | "exists-empty" | "root-missing"> {
  const trimmed = projectName.trim();
  if (trimmed.length === 0) {
    return "empty";
  }
  if (trimmed.length > MAX_PROJECT_NAME_LENGTH) {
    return "length";
  }
  if (!PROJECT_NAME_PATTERN.test(trimmed)) {
    return "format";
  }
  return "ok";
}

export function validationResult(code: NameValidationCode, projectPath = ""): NameValidation {
  return {
    code,
    message: NAME_MESSAGES[code],
    projectPath,
  };
}

export function resolveProjectDirectory(rootFolder: string, projectName: string): string {
  const nameCode = classifyProjectName(projectName);
  if (nameCode !== "ok") {
    throw new Error(NAME_MESSAGES[nameCode]);
  }
  const root = path.resolve(rootFolder);
  const target = path.resolve(root, projectName.trim());
  const relative = path.relative(root, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("The project path escapes the chosen folder.");
  }
  return target;
}

export function assertGithubOwner(owner: string): void {
  if (!GITHUB_OWNER_PATTERN.test(owner)) {
    throw new Error("Invalid GitHub owner.");
  }
}

export function assertRepoName(repoName: string): void {
  if (!REPO_NAME_PATTERN.test(repoName) || repoName.length > 100) {
    throw new Error("Invalid repository name.");
  }
}

export function assertSafeRemoteUrl(remoteUrl: string): string {
  const trimmed = remoteUrl.trim();
  if (trimmed.length === 0 || trimmed.length > 300) {
    throw new Error("Enter a remote URL.");
  }
  if (UNSAFE_REMOTE_PATTERN.test(trimmed)) {
    throw new Error("The remote URL contains invalid characters.");
  }
  const https = /^https:\/\/[^\s]+$/;
  const ssh = /^ssh:\/\/[^\s]+$/;
  const scp = /^git@[A-Za-z0-9.-]+:[A-Za-z0-9._/-]+$/;
  if (!https.test(trimmed) && !ssh.test(trimmed) && !scp.test(trimmed)) {
    throw new Error("Use an https://, ssh://, or git@ remote URL.");
  }
  return trimmed;
}

export function assertEndpoint(endpoint: string): string {
  let parsed: URL;
  try {
    parsed = new URL(endpoint);
  } catch {
    throw new Error("The Appwrite endpoint is invalid.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("The Appwrite endpoint must be http or https.");
  }
  return parsed.toString().replace(/\/$/, "");
}
