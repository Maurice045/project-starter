const APPWRITE_CLOUD_CONSOLE = "https://cloud.appwrite.io";
const APPWRITE_PROJECT_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/;

export function githubWebUrl(remote: string): string {
  const trimmed = remote.trim();
  const patterns = [
    /^https?:\/\/github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?\/?$/i,
    /^ssh:\/\/git@github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?\/?$/i,
    /^git@github\.com:([^/\s]+)\/([^/\s#?]+?)(?:\.git)?$/i,
  ];
  for (const pattern of patterns) {
    const match = trimmed.match(pattern);
    const owner = match?.[1];
    const repo = match?.[2];
    if (owner && repo) {
      return `https://github.com/${owner}/${repo}`;
    }
  }
  return "";
}

export function appwriteConsoleUrl(endpoint: string, projectId: string): string {
  const id = projectId.trim();
  if (!APPWRITE_PROJECT_ID.test(id)) {
    return "";
  }
  return `${consoleOrigin(endpoint)}/projects/${id}`;
}

/** The page of one site or function in the Appwrite console. */
export function appwriteResourceUrl(endpoint: string, projectId: string, group: "sites" | "functions", id: string): string {
  const base = appwriteConsoleUrl(endpoint, projectId);
  if (!base || !APPWRITE_PROJECT_ID.test(id.trim())) {
    return "";
  }
  return `${base}/${group}/${group === "sites" ? "site" : "function"}-${id.trim()}`;
}

function consoleOrigin(endpoint: string): string {
  const trimmed = endpoint.trim();
  if (!trimmed) {
    return APPWRITE_CLOUD_CONSOLE;
  }
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return APPWRITE_CLOUD_CONSOLE;
    }
    const host = url.hostname.toLowerCase();
    if (host === "cloud.appwrite.io" || host.endsWith(".cloud.appwrite.io")) {
      return APPWRITE_CLOUD_CONSOLE;
    }
    return url.origin;
  } catch {
    return APPWRITE_CLOUD_CONSOLE;
  }
}
