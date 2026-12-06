import assert from "node:assert/strict";
import test from "node:test";
import { projectIntervalMs } from "../src/services/changeCheck.js";
import { hasActiveAlert, minutes, parseAlertPrefs } from "../src/services/projectFlags.js";
import { renderNotifications } from "../src/monitor/notificationsView.js";

test("parseAlertPrefs treats unknown values as off", () => {
  assert.deepEqual(parseAlertPrefs(undefined), { config: "off", git: false, configMinutes: 0, gitMinutes: 0 });
  assert.deepEqual(parseAlertPrefs({ config: "pull", git: true, configMinutes: "20", gitMinutes: 2 }), { config: "pull", git: true, configMinutes: 20, gitMinutes: 5 });
  assert.equal(parseAlertPrefs({ config: "bogus" }).config, "off");
});

test("minutes: empty or invalid means the default, small values are raised to 5", () => {
  assert.equal(minutes(""), 0);
  assert.equal(minutes("abc"), 0);
  assert.equal(minutes(-3), 0);
  assert.equal(minutes(1), 5);
  assert.equal(minutes("45"), 45);
});

test("a project interval overrules the setting", () => {
  assert.equal(projectIntervalMs(10, 60, 60), 10 * 60_000);
  assert.equal(projectIntervalMs(0, 30, 60), 30 * 60_000);
  assert.equal(projectIntervalMs(0, undefined, 15), 15 * 60_000);
});

test("hasActiveAlert", () => {
  assert.equal(hasActiveAlert(parseAlertPrefs({})), false);
  assert.equal(hasActiveAlert(parseAlertPrefs({ git: true })), true);
  assert.equal(hasActiveAlert({ ...parseAlertPrefs({}), configMinutes: 10 }), false);
});

test("the overview lists active notifications and escapes names", () => {
  const html = renderNotifications([{ name: "A<b>", path: "/w/a", rows: [{ kind: "git", label: "Git", minutes: 15, own: false }] }], "n", "csp");
  assert.match(html, /A&lt;b&gt;/);
  assert.match(html, /every 15 min \(default\)/);
  assert.match(html, /data-action="off" data-kind="git"/);
  assert.match(renderNotifications([], "n", "csp"), /No notifications are switched on/);
});
