import type { GithubAccount, GithubLogin, RepoScan, GithubRepository, GithubSnapshot, GitSelection } from "../protocol.js";
import { runCommand } from "./cliEnv.js";
import { CliNotFoundError, formatCommandError, isAuthFailure } from "./errors.js";
import { asRecord, extractJson, readString } from "./jsonOutput.js";
import { assertGithubOwner, assertRepoName, assertSafeRemoteUrl } from "./validation.js";

const REPO_LIST_LIMIT = 100;

export async function loadGithubSnapshot(signal?: AbortSignal, limit = REPO_LIST_LIMIT): Promise<GithubSnapshot> {
  const empty: GithubSnapshot = {
    installed: false,
    loggedIn: false,
    message: "",
    logins: [],
    accounts: [],
    repos: [],
  };
  try {
    await runCommand("gh", ["--version"], { signal });
  } catch (error) {
    return { ...empty, message: formatCommandError(error) };
  }
  try {
    const logins = await listLogins(signal);
    await runCommand("gh", ["auth", "status", "--active"], { signal }).catch(() => runCommand("gh", ["auth", "status"], { signal }));
    const accounts = await listAccounts(signal);
    const repos = await listRepositories(accounts.map((account) => account.login), signal, limit);
    return { installed: true, loggedIn: true, message: "", logins, accounts, repos };
  } catch (error) {
    if (error instanceof CliNotFoundError) {
      return { ...empty, message: error.message };
    }
    return {
      ...empty,
      installed: true,
      logins: await listLogins(signal),
      message: isAuthFailure(error) || /auth login|not logged/i.test(formatCommandError(error))
        ? "GitHub CLI is not signed in. Run `gh auth login`."
        : formatCommandError(error),
    };
  }
}

/** The accounts the GitHub CLI is signed in with on github.com. */
export async function listLogins(signal?: AbortSignal): Promise<GithubLogin[]> {
  try {
    const result = await runCommand("gh", ["auth", "status", "--hostname", "github.com", "--json", "hosts"], { signal });
    const hosts = asRecord(asRecord(extractJson(result.stdout))?.hosts);
    const entries = hosts && Array.isArray(hosts["github.com"]) ? hosts["github.com"] : [];
    return entries.flatMap((entry) => {
      const record = asRecord(entry);
      const login = record ? readString(record, "login") : "";
      return record && login && record.state === "success" ? [{ login, host: "github.com", active: record.active === true }] : [];
    });
  } catch {
    return [];
  }
}

/** "owner/name" of a GitHub clone URL, or "" for any other host. */
export function githubSlug(remoteUrl: string): string {
  return remoteUrl.trim().match(/^(?:git@github\.com:|ssh:\/\/git@github\.com\/|https:\/\/github\.com\/)([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+?)(?:\.git)?\/?$/)?.[1] ?? "";
}

/** Looks for an appwrite.config.json in a GitHub repository without cloning it. */
export async function scanRemoteRepository(remoteUrl: string, signal?: AbortSignal): Promise<RepoScan> {
  const slug = githubSlug(remoteUrl);
  const result: RepoScan = { repo: remoteUrl, status: "unknown", projectId: "", projectName: "", endpoint: "", sites: 0, functions: 0, message: "" };
  if (!slug) {
    return { ...result, message: "This repository is not on GitHub, so it is scanned after cloning." };
  }
  try {
    const response = await runCommand("gh", ["api", `repos/${slug}/contents/appwrite.config.json`, "--jq", ".content"], { signal });
    const text = Buffer.from(response.stdout.replace(/\s+/g, ""), "base64").toString("utf8");
    const parsed = asRecord(JSON.parse(text));
    if (!parsed) {
      return { ...result, status: "found", message: "appwrite.config.json does not contain an object." };
    }
    return {
      ...result,
      status: "found",
      projectId: readString(parsed, "projectId"),
      projectName: readString(parsed, "projectName"),
      endpoint: readString(parsed, "endpoint"),
      sites: Array.isArray(parsed.sites) ? parsed.sites.length : 0,
      functions: Array.isArray(parsed.functions) ? parsed.functions.length : 0,
    };
  } catch (error) {
    const text = formatCommandError(error);
    if (/404|Not Found/i.test(text)) {
      return { ...result, status: "none" };
    }
    return { ...result, message: `The repository could not be scanned: ${text}` };
  }
}

export async function switchGithubLogin(login: string, signal?: AbortSignal): Promise<void> {
  assertGithubOwner(login);
  await runCommand("gh", ["auth", "switch", "--hostname", "github.com", "--user", login], { signal });
}

/** Removes the stored GitHub CLI login of one account. */
export async function logoutGithubLogin(login: string, signal?: AbortSignal): Promise<void> {
  assertGithubOwner(login);
  await runCommand("gh", ["auth", "logout", "--hostname", "github.com", "--user", login], { signal });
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

/**
 * The repositories of the signed-in user and of every organization the user belongs to.
 * `gh repo list` without an owner only returns the user's own repositories.
 */
async function listRepositories(owners: string[], signal?: AbortSignal, limit = REPO_LIST_LIMIT): Promise<GithubRepository[]> {
  const lists = await Promise.all((owners.length > 0 ? owners : [""]).map(async (owner) => {
    try {
      const args = ["repo", "list", ...(owner ? [owner] : []), "--limit", String(limit), "--json", "nameWithOwner,sshUrl,url"];
      return parseRepositories((await runCommand("gh", args, { signal })).stdout);
    } catch {
      // An organization can refuse the token (for example without SAML single sign-on); the other owners still count.
      return [];
    }
  }));
  const seen = new Set<string>();
  return lists.flat().filter((repo) => !seen.has(repo.nameWithOwner) && seen.add(repo.nameWithOwner));
}

function parseRepositories(stdout: string): GithubRepository[] {
  const payload = extractJson(stdout);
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
