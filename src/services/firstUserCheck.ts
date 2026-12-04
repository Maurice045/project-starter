// Pure checks shared by the wizard UI and the host; no Node imports so the webview bundle can use it.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MIN_PASSWORD_LENGTH = 8;

export function isEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim()) && value.trim().length <= 320;
}

/** Why a first-user selection cannot be used, or an empty string when it is fine. */
export function firstUserProblem(user: { name: string; email: string; generatePassword: boolean; password: string }): string {
  if (!user.name.trim()) {
    return "Enter a name for the user.";
  }
  if (user.name.trim().length > 128) {
    return "Use at most 128 characters for the name.";
  }
  if (!isEmail(user.email)) {
    return "Enter a valid email address.";
  }
  if (!user.generatePassword && user.password.length < MIN_PASSWORD_LENGTH) {
    return `Use a password of at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  return "";
}
