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
