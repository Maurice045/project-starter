import assert from "node:assert/strict";
import { test } from "node:test";
import { connectionId } from "../src/services/endpoint.ts";
import { groupSessions, removeSessionsFromPrefs, userIdFromCookie } from "../src/services/instanceGroups.ts";

const cookie = (id: string): string => `a_session_console=${Buffer.from(JSON.stringify({ id, secret: "s3cret" })).toString("base64")}; Path=/`;

test("the user ID is read from a session cookie without exposing the secret", () => {
  assert.equal(userIdFromCookie(cookie("user1")), "user1");
  assert.equal(userIdFromCookie("not a cookie"), "");
});

test("endpoints of one instance become one account with aliases", () => {
  const sessions = [
    { endpoint: "https://appwrite.nl/v1", email: "me@x.nl", active: false },
    { endpoint: "https://aw.appking.nl/v1", email: "me@x.nl", active: false },
    { endpoint: "https://other.example/v1", email: "me@x.nl", active: false },
    { endpoint: "https://console.appwrite.nl/v1", email: "me@x.nl", active: true },
  ];
  const ids = new Map([
    [connectionId(sessions[0]?.endpoint ?? "", "me@x.nl"), "A"],
    [connectionId(sessions[1]?.endpoint ?? "", "me@x.nl"), "A"],
    [connectionId(sessions[2]?.endpoint ?? "", "me@x.nl"), "B"],
    [connectionId(sessions[3]?.endpoint ?? "", "me@x.nl"), "A"],
  ]);
  const grouped = groupSessions(sessions, ids);
  assert.equal(grouped.length, 2);
  const main = grouped.find((item) => item.active);
  assert.equal(main?.endpoint, "https://console.appwrite.nl/v1");
  assert.deepEqual(main?.aliases, ["https://appwrite.nl/v1", "https://aw.appking.nl/v1"]);
  assert.equal(grouped.find((item) => item.endpoint === "https://other.example/v1")?.aliases, undefined);
});

test("sessions without a known user ID are not merged", () => {
  const grouped = groupSessions(
    [
      { endpoint: "https://a.example/v1", email: "me@x.nl", active: false },
      { endpoint: "https://b.example/v1", email: "me@x.nl", active: false },
    ],
    new Map(),
  );
  assert.equal(grouped.length, 2);
});

test("deleting an account removes its sessions on every endpoint and keeps the others", () => {
  const prefs = {
    current: "1",
    "1": { endpoint: "https://appwrite.nl/v1", email: "me@x.nl", cookie: "c1" },
    "2": { endpoint: "https://appwrite.nl/v1/", email: "ME@x.nl", cookie: "c2" },
    "3": { endpoint: "https://aw.appking.nl/v1", email: "me@x.nl", cookie: "c3" },
    "4": { endpoint: "https://other.example/v1", email: "me@x.nl", cookie: "c4" },
    "5": { endpoint: "https://appwrite.nl/v1", email: "someone@else.nl", cookie: "c5" },
  };
  const { prefs: left, removed } = removeSessionsFromPrefs(prefs, ["https://appwrite.nl/v1", "https://aw.appking.nl/v1"], "me@x.nl");
  assert.equal(removed, 3);
  assert.deepEqual(Object.keys(left).sort(), ["4", "5", "current"]);
  assert.equal(left.current, "");
});
