export type FixId = "appwriteInstall" | "appwriteLogin" | "githubInstall" | "githubLogin";

export type FixAction = { kind: "terminal"; title: string; command: string } | { kind: "url"; url: string };

/** What the wizard runs for a one-click fix of a missing or signed-out CLI. */
export function fixAction(fix: FixId, platform: string): FixAction {
  switch (fix) {
    case "appwriteInstall":
      return { kind: "terminal", title: "Install Appwrite CLI", command: "npm install -g appwrite-cli" };
    case "appwriteLogin":
      return { kind: "terminal", title: "Appwrite login", command: "appwrite login" };
    case "githubLogin":
      return { kind: "terminal", title: "GitHub login", command: "gh auth login" };
    case "githubInstall":
      if (platform === "darwin") {
        return { kind: "terminal", title: "Install GitHub CLI", command: "brew install gh" };
      }
      if (platform === "win32") {
        return { kind: "terminal", title: "Install GitHub CLI", command: "winget install --id GitHub.cli" };
      }
      return { kind: "url", url: "https://github.com/cli/cli#installation" };
  }
}

export function isFixId(value: unknown): value is FixId {
  return value === "appwriteInstall" || value === "appwriteLogin" || value === "githubInstall" || value === "githubLogin";
}

/** A free folder name next to the taken one: name-2, name-3, … within the length limit. */
export async function firstFreeName(
  name: string,
  exists: (candidate: string) => Promise<boolean>,
  maxLength = 36,
): Promise<string> {
  for (let counter = 2; counter < 1000; counter += 1) {
    const suffix = `-${counter}`;
    const candidate = `${name.slice(0, maxLength - suffix.length).replace(/-+$/, "")}${suffix}`;
    if (!(await exists(candidate))) {
      return candidate;
    }
  }
  throw new Error("No free project name was found.");
}
