import type { AppwriteSession } from "../protocol.js";
import { connectionId } from "./endpoint.js";

/** The user ID inside a stored session cookie, or "" when the cookie has another format. The secret is never returned. */
export function userIdFromCookie(cookie: string): string {
  const value = cookie.match(/a_session_[^=]*=([^;]+)/)?.[1] ?? cookie;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, "base64").toString("utf8"));
    const id = parsed && typeof parsed === "object" ? (parsed as { id?: unknown }).id : undefined;
    return typeof id === "string" ? id : "";
  } catch {
    return "";
  }
}

/**
 * Several endpoints can lead to the same Appwrite instance (for example extra domains). The same account on the same
 * instance has the same user ID, so sessions with that ID are one account: the active one (or the first) is kept and
 * the other endpoints are listed as aliases. Sessions without a known user ID stay as they are.
 */
export function groupSessions(sessions: readonly AppwriteSession[], userIds: ReadonlyMap<string, string>): AppwriteSession[] {
  const groups = new Map<string, AppwriteSession[]>();
  for (const session of sessions) {
    const id = userIds.get(connectionId(session.endpoint, session.email));
    const key = id ? `${session.email.toLowerCase()}|${id}` : `${connectionId(session.endpoint, session.email)}`;
    groups.set(key, [...(groups.get(key) ?? []), session]);
  }
  return [...groups.values()].map((members) => {
    const main = members.find((member) => member.active) ?? members[0];
    if (!main) {
      throw new Error("Empty session group.");
    }
    const aliases = members.filter((member) => member !== main).map((member) => member.endpoint);
    return { ...main, active: members.some((member) => member.active), ...(aliases.length > 0 ? { aliases } : {}) };
  });
}

const normalise = (endpoint: string): string => endpoint.trim().replace(/\/+$/, "").toLowerCase();

/**
 * The CLI preferences without the sessions of one account on the given endpoints. When the active session is among
 * the removed ones the CLI is left without an active session, like after its own last logout.
 */
export function removeSessionsFromPrefs(prefs: Record<string, unknown>, endpoints: readonly string[], email: string): { prefs: Record<string, unknown>; removed: number } {
  const wanted = new Set(endpoints.map(normalise));
  const result: Record<string, unknown> = {};
  const removedKeys = new Set<string>();
  for (const [key, value] of Object.entries(prefs)) {
    const item = value && typeof value === "object" ? (value as { endpoint?: unknown; email?: unknown }) : undefined;
    const match = item && typeof item.endpoint === "string" && typeof item.email === "string"
      && wanted.has(normalise(item.endpoint)) && item.email.toLowerCase() === email.toLowerCase();
    if (match) {
      removedKeys.add(key);
    } else {
      result[key] = value;
    }
  }
  if (typeof result.current === "string" && removedKeys.has(result.current)) {
    result.current = "";
  }
  return { prefs: result, removed: removedKeys.size };
}
