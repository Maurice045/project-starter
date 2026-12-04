import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { CliNotFoundError, CommandFailedError, redactSecrets } from "./errors.js";

const execFileAsync = promisify(execFile);

const UNIX_PATH_ENTRIES = [
  "/opt/homebrew/bin",
  "/usr/local/bin",
  "/usr/bin",
  "/bin",
  "/opt/homebrew/sbin",
  "/usr/local/sbin",
];

const DEFAULT_TIMEOUT_MS = 120_000;
const MAX_BUFFER_BYTES = 10 * 1024 * 1024;

export interface CommandRequest {
  cwd?: string | undefined;
  env?: NodeJS.ProcessEnv | undefined;
  timeoutMs?: number | undefined;
  signal?: AbortSignal | undefined;
}

export interface CommandResult {
  stdout: string;
  stderr: string;
}

export function buildPath(existingPath: string | undefined, platform = process.platform): string {
  if (platform === "win32") {
    return existingPath ?? "";
  }
  const parts = (existingPath ?? "").split(path.delimiter).filter((entry) => entry.length > 0);
  const merged = [...parts];
  for (const entry of [...UNIX_PATH_ENTRIES].reverse()) {
    if (!merged.includes(entry)) {
      merged.unshift(entry);
    }
  }
  return merged.join(path.delimiter);
}

export function buildEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return {
    ...base,
    PATH: buildPath(base.PATH),
  };
}

export async function runCommand(
  command: string,
  args: readonly string[],
  request: CommandRequest = {},
): Promise<CommandResult> {
  try {
    const { stdout, stderr } = await execFileAsync(command, [...args], {
      cwd: request.cwd,
      env: buildEnv(request.env ?? process.env),
      timeout: request.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      maxBuffer: MAX_BUFFER_BYTES,
      windowsHide: true,
      signal: request.signal,
    });
    return { stdout: stdout.toString(), stderr: stderr.toString() };
  } catch (error) {
    throw normalizeCommandError(command, error);
  }
}

function normalizeCommandError(command: string, error: unknown): Error {
  const failed = error as NodeJS.ErrnoException & {
    stdout?: string | Buffer;
    stderr?: string | Buffer;
    code?: number | string;
    killed?: boolean;
  };
  if (failed.name === "AbortError") {
    const aborted = new Error("Creation cancelled.");
    aborted.name = "AbortError";
    return aborted;
  }
  if (failed.code === "ENOENT") {
    return new CliNotFoundError(command);
  }
  const stderr = bufferText(failed.stderr);
  const stdout = bufferText(failed.stdout);
  const detail = redactSecrets(stderr.trim() || stdout.trim() || failed.message || "Command failed.");
  const exitCode = typeof failed.code === "number" ? failed.code : 1;
  return new CommandFailedError(command, detail, exitCode);
}

function bufferText(value: string | Buffer | undefined): string {
  if (value === undefined) {
    return "";
  }
  return value.toString();
}
