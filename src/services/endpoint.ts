export const CLOUD_ENDPOINT = "https://cloud.appwrite.io/v1";
const CLOUD_HOST = "cloud.appwrite.io";

/** True for an empty endpoint and for Appwrite Cloud, which sign in through the browser. */
export function isCloudEndpoint(endpoint: string): boolean {
  const trimmed = endpoint.trim();
  if (!trimmed) {
    return true;
  }
  try {
    const host = new URL(trimmed).hostname.toLowerCase();
    return host === CLOUD_HOST || host.endsWith(`.${CLOUD_HOST}`);
  } catch {
    return false;
  }
}

/** Stable key for an account on an endpoint, used to match saved connections and CLI sessions. */
export function connectionId(endpoint: string, email: string): string {
  return `${endpoint.trim().replace(/\/+$/, "").toLowerCase()}|${email.trim().toLowerCase()}`;
}
