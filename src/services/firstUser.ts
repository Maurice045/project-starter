import { randomBytes } from "node:crypto";
import type { FirstUserSelection } from "../protocol.js";
import { runCommand } from "./cliEnv.js";
import { formatCommandError } from "./errors.js";

export { firstUserProblem, isEmail, MIN_PASSWORD_LENGTH } from "./firstUserCheck.js";

export function generatePassword(): string {
  return randomBytes(16).toString("base64url");
}

/**
 * Adds the first Auth user to the Appwrite project the folder is linked to. This never fails the project:
 * the message says what happened so the user can add the user in the console instead.
 */
export async function createFirstUser(projectPath: string, user: FirstUserSelection, signal: AbortSignal): Promise<string> {
  const password = user.generatePassword ? generatePassword() : user.password;
  try {
    await runCommand("appwrite", [
      "users", "create",
      "--user-id", "unique()",
      "--email", user.email.trim(),
      "--name", user.name.trim(),
      "--password", password,
    ], { cwd: projectPath, signal, timeoutMs: 60_000 });
  } catch (error) {
    if (signal.aborted) {
      throw error;
    }
    return `The user ${user.email.trim()} could not be added: ${formatCommandError(error).split(password).join("***")} Add it in the Appwrite console under Auth.`;
  }
  return user.generatePassword
    ? `Added ${user.name.trim()} <${user.email.trim()}>. Generated password: ${password} (copy it now and change it after the first sign-in).`
    : `Added ${user.name.trim()} <${user.email.trim()}>.`;
}
