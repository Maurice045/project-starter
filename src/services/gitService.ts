import type { GithubAccount, GithubRepository, GithubSnapshot, GitSelection } from "../protocol.js";
import { runCommand } from "./cliEnv.js";
import { CliNotFoundError, formatCommandError, isAuthFailure } from "./errors.js";
import { asRecord, extractJson, readString } from "./jsonOutput.js";
import { assertGithubOwner, assertRepoName, assertSafeRemoteUrl } from "./validation.js";

const REPO_LIST_LIMIT = 100;

export async function loadGithubSnapshot(signal?: AbortSignal): Promise<GithubSnapshot> {
  const empty: GithubSnapshot = {
    installed: false,
    loggedIn: false,
    message: "",
    accounts: [],
    repos: [],
  };
  try {
    await runCommand("gh", ["--version"], { signal });
  } catch (error) {
    return { ...empty, message: formatCommandError(error) };
  }
  try {
    await runCommand("gh", ["auth", "status"], { signal });
    const [accounts, repos] = await Promise.all([listAccounts(signal), listRepositories(signal)]);
    return { installed: true, loggedIn: true, message: "", accounts, repos };
  } catch (error) {
    if (error instanceof CliNotFoundError) {
      return { ...empty, message: error.message };
    }
    return {
      ...empty,
      installed: true,
      message: isAuthFailure(error) || /auth login|not logged/i.test(formatCommandError(error))
        ? "GitHub CLI is not signed in. Run `gh auth login`."
        : formatCommandError(error),
    };
  }
}

export async function cloneRepository(projectPath: string, remoteUrl: string, signal?: AbortSignal): Promise<string> {
  const safeUrl = assertSafeRemoteUrl(remoteUrl);
  await runCommand("git", ["clone", safeUrl, "."], { cwd: projectPath, signal });
  return `Cloned repository from ${safeUrl}.`;
}

export async function configureGitRepository(
  projectPath: string,
  projectName: string,
  selection: GitSelection,
  signal?: AbortSignal,
): Promise<string> {
  if (selection.mode !== "new") {
    return "Git skipped.";
  }
  await runCommand("git", ["init", "-b", "main"], { cwd: projectPath, signal });
  assertGithubOwner(selection.owner);
  assertRepoName(selection.repoName);
  await ensureGitIdentity(projectPath, signal);
  await runCommand("git", ["add", "-A"], { cwd: projectPath, signal });
  await runCommand("git", ["commit", "-m", "Initial commit"], { cwd: projectPath, signal });
  const visibilityFlag = selection.visibility === "public" ? "--public" : "--private";
  await runCommand(
    "gh",
    [
      "repo",
      "create",
      `${selection.owner}/${selection.repoName}`,
      visibilityFlag,
      "--source=.",
      "--remote=origin",
      "--description",
      `Project ${projectName}`,
    ],
    { cwd: projectPath, signal },
  );
  await runCommand("git", ["push", "-u", "origin", "main"], { cwd: projectPath, signal });
  return `Created repository ${selection.owner}/${selection.repoName} and pushed origin/main.`;
}

async function listAccounts(signal?: AbortSignal): Promise<GithubAccount[]> {
  const userResult = await runCommand("gh", ["api", "user"], { signal });
  const user = asRecord(extractJson(userResult.stdout));
  const login = user ? readString(user, "login") : "";
  const accounts: GithubAccount[] = login ? [{ login, kind: "user" }] : [];
  const orgsResult = await runCommand("gh", ["api", "user/orgs"], { signal });
  const orgs = extractJson(orgsResult.stdout);
  if (Array.isArray(orgs)) {
    for (const org of orgs) {
      const record = asRecord(org);
      const orgLogin = record ? readString(record, "login") : "";
      if (orgLogin) {
        accounts.push({ login: orgLogin, kind: "org" });
      }
    }
  }
  return accounts;
}

async function listRepositories(signal?: AbortSignal): Promise<GithubRepository[]> {
  const result = await runCommand(
    "gh",
    ["repo", "list", "--limit", String(REPO_LIST_LIMIT), "--json", "nameWithOwner,sshUrl,url"],
    { signal },
  );
  const payload = extractJson(result.stdout);
  if (!Array.isArray(payload)) {
    return [];
  }
  return payload.flatMap((item) => {
    const record = asRecord(item);
    if (!record) {
      return [];
    }
    const nameWithOwner = readString(record, "nameWithOwner");
    const sshUrl = readString(record, "sshUrl");
    if (!nameWithOwner || !sshUrl) {
      return [];
    }
    return [{ nameWithOwner, sshUrl, url: readString(record, "url") }];
  });
}

async function ensureGitIdentity(projectPath: string, signal?: AbortSignal): Promise<void> {
  const name = await readGitConfig(projectPath, "user.name", signal);
  const email = await readGitConfig(projectPath, "user.email", signal);
  if (!name || !email) {
    throw new Error("Git is missing user.name or user.email. Set them in your Git config before the first commit.");
  }
}

async function readGitConfig(projectPath: string, key: string, signal?: AbortSignal): Promise<string> {
  try {
    const result = await runCommand("git", ["config", "--get", key], { cwd: projectPath, signal });
    return result.stdout.trim();
  } catch {
    return "";
  }
}
