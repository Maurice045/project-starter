import type { AlignDiff } from "./alignDiff.js";
import { runCommand } from "./cliEnv.js";

export const MIN_INTERVAL_MINUTES = 5;

/** A usable check interval in milliseconds: a number of minutes, never less than the minimum. */
export function intervalMs(minutes: unknown, fallbackMinutes: number): number {
  const value = typeof minutes === "number" && Number.isFinite(minutes) ? minutes : fallbackMinutes;
  return Math.max(MIN_INTERVAL_MINUTES, Math.round(value)) * 60_000;
}

/** The interval of one project: its own when set, else the one of the extension settings. */
export function projectIntervalMs(ownMinutes: number, settingMinutes: unknown, fallbackMinutes: number): number {
  return intervalMs(ownMinutes > 0 ? ownMinutes : settingMinutes, fallbackMinutes);
}

/** Identifies a set of differences, so the same set is announced only once. Empty when there are none. */
export function diffSignature(diffs: readonly AlignDiff[]): string {
  return diffs.map((diff) => `${diff.id}:${diff.presence}`).sort().join("|");
}

export interface GitBehind {
  /** The repository the project belongs to, so projects that share one are checked once. */
  root: string;
  upstream: string;
  behind: number;
  /** Local commits the upstream branch does not have yet. */
  ahead: number;
  /** The commit the upstream branch is at; changes when new commits arrive. */
  upstreamCommit: string;
  subjects: string[];
}

async function git(cwd: string, args: string[], signal?: AbortSignal, timeoutMs = 30_000): Promise<string> {
  const result = await runCommand("git", args, {
    cwd,
    signal,
    timeoutMs,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  return result.stdout.trim();
}

/**
 * Fetches the remote of the repository around a folder and counts the commits on the upstream branch
 * that the current branch does not have yet. Returns undefined when there is no repository, no upstream
 * branch, or the fetch fails (for example offline).
 */
export async function checkGitBehind(folder: string, signal?: AbortSignal): Promise<GitBehind | undefined> {
  try {
    const root = await git(folder, ["rev-parse", "--show-toplevel"], signal);
    const upstream = await git(root, ["rev-parse", "--abbrev-ref", "@{u}"], signal);
    await git(root, ["fetch", "--quiet"], signal, 90_000);
    const behind = Number.parseInt(await git(root, ["rev-list", "--count", "HEAD..@{u}"], signal), 10);
    const ahead = Number.parseInt(await git(root, ["rev-list", "--count", "@{u}..HEAD"], signal), 10);
    const upstreamCommit = await git(root, ["rev-parse", "@{u}"], signal);
    const log = behind > 0 ? await git(root, ["log", "--format=%s", "-n", "3", "HEAD..@{u}"], signal) : "";
    return { root, upstream, behind: Number.isFinite(behind) ? behind : 0, ahead: Number.isFinite(ahead) ? ahead : 0, upstreamCommit, subjects: log.split("\n").filter((line) => line.length > 0) };
  } catch {
    return undefined;
  }
}

export async function pullFastForward(root: string, signal?: AbortSignal): Promise<void> {
  await git(root, ["pull", "--ff-only"], signal, 120_000);
}
