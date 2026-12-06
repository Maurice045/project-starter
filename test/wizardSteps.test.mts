import assert from "node:assert/strict";
import { test } from "node:test";
import { createSession, emptyForm } from "../src/webview/client/session.ts";
import { stepReason, wizardScreens } from "../src/webview/client/wizardSteps.ts";

function session(patch: Partial<ReturnType<typeof emptyForm>> = {}) {
  const result = createSession({ ...emptyForm(), ...patch });
  result.phase = "form";
  return result;
}

test("every way to start begins with the start screen, which needs a choice", () => {
  const fresh = session();
  assert.equal(wizardScreens(fresh)[0], "start");
  assert.match(stepReason(fresh, "start"), /Choose how/);
  fresh.startChosen = true;
  assert.equal(stepReason(fresh, "start"), "");
});

test("the screens follow the chosen way to start", () => {
  assert.deepEqual(wizardScreens(session({ source: "git" })), ["start", "project", "git"]);
  assert.deepEqual(wizardScreens(session({ source: "appwrite", useGit: false })), ["start", "project", "appwrite", "git"]);
  assert.deepEqual(wizardScreens(session({ intent: "import" })), ["start", "project", "scan"]);
  assert.deepEqual(wizardScreens(session({ intent: "add", addKind: "site" })), ["site"]);
});

test("from scratch, the toggles decide which steps follow, Appwrite first and GitHub last", () => {
  assert.deepEqual(
    wizardScreens(session({ useAppwrite: true, useGit: true, siteEnabled: true })),
    ["start", "project", "appwrite", "site", "function", "user", "push", "git"],
  );
  assert.deepEqual(wizardScreens(session({ useAppwrite: true, useGit: false })), ["start", "project", "appwrite", "site", "function", "user"]);
  assert.deepEqual(wizardScreens(session({ useAppwrite: false, useGit: true })), ["start", "project", "git"]);
  assert.deepEqual(wizardScreens(session({ useAppwrite: false, useGit: false })), ["start", "project"]);
});

test("answering no to Appwrite or GitHub needs no account", () => {
  const none = session({ useAppwrite: false, useGit: false });
  assert.equal(stepReason(none, "appwrite"), "");
  assert.equal(stepReason(none, "git"), "");
});

test("a step that needs an account explains where to sign in", () => {
  const needsGit = session({ source: "git" });
  assert.match(stepReason(needsGit, "git"), /Accounts view/);
});
