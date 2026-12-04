export type CliFailureCode = "not-installed" | "not-authenticated" | "cancelled" | "failed";

export class CliNotFoundError extends Error {
  readonly code = "not-installed" as const;

  constructor(readonly command: string) {
    super(notInstalledMessage(command));
    this.name = "CliNotFoundError";
  }
}

export class CommandFailedError extends Error {
  readonly code = "failed" as const;

  constructor(
    readonly command: string,
    message: string,
    readonly exitCode: number,
  ) {
    super(message);
    this.name = "CommandFailedError";
  }
}

export class ProjectCreateError extends Error {
  constructor(
    message: string,
    readonly step: "prepare" | "template" | "appwrite" | "env" | "user" | "git" | "push" | "open",
    readonly rolledBack: boolean,
  ) {
    super(message);
    this.name = "ProjectCreateError";
  }
}

export function notInstalledMessage(command: string): string {
  if (command === "gh") {
    return "GitHub CLI (gh) is not installed or not on PATH. Install it from https://cli.github.com and then run `gh auth login`.";
  }
  if (command === "appwrite") {
    return "Appwrite CLI is not installed or not on PATH. Install it with `brew install appwrite` or `npm install -g appwrite-cli`, then run `appwrite login`.";
  }
  if (command === "git") {
    return "Git is not installed or not on PATH.";
  }
  return `${command} is not installed or not on PATH.`;
}

export function formatCommandError(error: unknown): string {
  if (error instanceof CliNotFoundError || error instanceof CommandFailedError || error instanceof ProjectCreateError) {
    return error.message;
  }
  if (error instanceof Error && error.name === "AbortError") {
    return "Creation cancelled.";
  }
  if (error instanceof Error) {
    return error.message.slice(0, 2000);
  }
  return "Unknown error.";
}

export function redactSecrets(text: string): string {
  return text
    .replace(/(key|token|secret|password|authorization)(["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, "$1$2[redacted]")
    .slice(0, 2000);
}

export function isUnknownCommand(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /unknown command/i.test(message);
}

export function isAuthFailure(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /not logged|unauthorized|unauthenticated|auth login|401|please login|please log in/i.test(message);
}
