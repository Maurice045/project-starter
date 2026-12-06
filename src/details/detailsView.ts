import type * as vscode from "vscode";
import { loadAppwriteSnapshot } from "../services/appwriteService.js";
import { readProjectSettings, type ProjectSettings, type ResourceSummary } from "../sidebar/projectConfig.js";
import { readGitRemote } from "../sidebar/projectTree.js";
import path from "node:path";
import { ENV_FILES, readEnvFiles, type EnvFileInfo } from "../services/envVars.js";
import { appwriteConsoleUrl, githubWebUrl } from "./externalLinks.js";

type Mode = { kind: "project"; projectPath: string } | { kind: "resource"; projectPath: string; group: "sites" | "functions"; id: string };

const DETAILS_CSS = `
:root { color-scheme: light dark; }
* { box-sizing: border-box; }
body {
  margin: 0;
  padding: 32px 24px 56px;
  color: var(--vscode-foreground);
  background: var(--vscode-editor-background);
  font-family: var(--vscode-font-family);
  font-size: var(--vscode-font-size);
  line-height: 1.5;
}
main { max-width: 860px; margin: 0 auto; display: grid; gap: 16px; }
.page-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
.head-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
.eyebrow {
  margin: 0;
  color: var(--vscode-descriptionForeground);
  font-size: 0.72rem;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
h1 { margin: 4px 0 0; font-size: 1.7rem; font-weight: 650; letter-spacing: -0.02em; }
.lede { margin: 6px 0 0; color: var(--vscode-descriptionForeground); word-break: break-all; }
.card {
  padding: 16px 18px;
  border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border));
  border-radius: 12px;
  background: var(--vscode-editorWidget-background, transparent);
}
.card h2 { margin: 0 0 14px; font-size: 0.95rem; font-weight: 650; }
.card-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 14px; }
.card-head h2 { margin: 0; }
.badge {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--vscode-badge-background);
  color: var(--vscode-badge-foreground);
  font-size: 0.72rem;
  letter-spacing: 0.02em;
}
.field { display: flex; flex-direction: column; gap: 6px; margin: 0 0 12px; font-weight: 600; }
.field span { font-size: 0.85rem; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.grid .field { margin: 0; }
input, select {
  width: 100%;
  padding: 8px 10px;
  color: var(--vscode-input-foreground);
  background: var(--vscode-input-background);
  border: 1px solid var(--vscode-input-border, transparent);
  border-radius: 6px;
  font: inherit;
  font-weight: 400;
}
input:focus, select:focus, button:focus { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
.facts { display: grid; gap: 8px; margin: 0; }
.facts div { display: grid; grid-template-columns: 120px 1fr; gap: 12px; }
.facts dt { color: var(--vscode-descriptionForeground); }
.facts dd { margin: 0; word-break: break-all; }
.facts a { color: var(--vscode-textLink-foreground); }
.split { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
.resource-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.resource-list li {
  display: grid;
  gap: 2px;
  padding: 10px 12px;
  border: 1px solid var(--vscode-panel-border, transparent);
  border-radius: 8px;
}
.resource-list li:hover { background: var(--vscode-list-hoverBackground); }
.meta, .empty { margin: 0; color: var(--vscode-descriptionForeground); }
code {
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--vscode-textCodeBlock-background, transparent);
  font-family: var(--vscode-editor-font-family);
}
.actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 4px; }
button {
  padding: 7px 14px;
  color: var(--vscode-button-foreground);
  background: var(--vscode-button-background);
  border: 0;
  border-radius: 6px;
  font: inherit;
  cursor: pointer;
}
button:hover { background: var(--vscode-button-hoverBackground); }
button.secondary, button.link {
  color: var(--vscode-button-secondaryForeground);
  background: var(--vscode-button-secondaryBackground);
}
button.secondary:hover { background: var(--vscode-button-secondaryHoverBackground); }
button.link {
  padding: 0;
  background: transparent;
  color: var(--vscode-textLink-foreground);
  font-weight: 600;
  text-align: left;
}
button.link:hover { text-decoration: underline; }
.tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--vscode-panel-border, transparent); }
.tabs.sub { margin-bottom: 12px; }
.tab { padding: 8px 16px; color: var(--vscode-foreground); background: transparent; border: 0; border-bottom: 2px solid transparent; border-radius: 0; opacity: 0.75; }
.tab:hover { background: var(--vscode-list-hoverBackground); }
.tab[aria-selected="true"] { opacity: 1; font-weight: 600; border-bottom-color: var(--vscode-focusBorder); }
.tab-panel { display: grid; gap: 16px; }
[hidden] { display: none !important; }
.title-row { display: flex; align-items: center; gap: 6px; margin-top: 4px; min-width: 0; }
.title-row h1 { margin: 0; }
.title-edit { display: flex; gap: 6px; align-items: center; }
.title-edit input { font-size: 1.2rem; font-weight: 600; }
button.icon { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; padding: 0; flex: none; }
button.ghost { color: var(--vscode-foreground); background: transparent; }
button.ghost:hover { background: var(--vscode-toolbar-hoverBackground, var(--vscode-list-hoverBackground)); }
.card-tools { display: flex; gap: 6px; align-items: center; }
.notice { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; padding: 10px 14px; border: 1px solid var(--vscode-inputValidation-warningBorder, var(--vscode-panel-border)); border-radius: 8px; background: var(--vscode-inputValidation-warningBackground, transparent); }
.notice p { margin: 0; }
.env-bar { display: flex; gap: 12px; align-items: flex-end; }
.env-bar .field { flex: 1; margin: 0; }
.env-cols { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); gap: 12px; align-items: start; margin: 12px 0; }
.env-col h3 { margin: 0 0 8px; font-size: 0.85rem; }
.env-mid { display: grid; gap: 8px; align-self: center; }
.env-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; max-height: 320px; overflow: auto; }
.env-list li { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 4px 8px; border: 1px solid var(--vscode-panel-border, transparent); border-radius: 6px; }
.env-list li.empty { border: 0; color: var(--vscode-descriptionForeground); }
.env-list label { display: flex; gap: 8px; align-items: center; min-width: 0; }
.env-list input { width: auto; }
.env-list .state { color: var(--vscode-descriptionForeground); font-size: 0.75rem; white-space: nowrap; }
.divider { margin: 4px 0 14px; border: 0; border-top: 1px solid var(--vscode-panel-border, transparent); }
@media (max-width: 680px) {
  .page-head, .grid, .split, .facts div { display: grid; grid-template-columns: 1fr; }
  .head-actions { justify-content: flex-start; }
}
`;

const SCRIPT = `
const vscode = acquireVsCodeApi();
const saved = vscode.getState() || {};
const tabs = { tab: saved.tab || "appwrite", subtab: saved.subtab || "functions", rtab: saved.rtab || "build" };
function showTabs() {
  for (const key of Object.keys(tabs)) {
    const buttons = [...document.querySelectorAll("[data-" + key + "]")];
    if (buttons.length === 0) continue;
    if (!buttons.some((button) => button.dataset[key] === tabs[key])) tabs[key] = buttons[0].dataset[key];
    for (const button of buttons) button.setAttribute("aria-selected", String(button.dataset[key] === tabs[key]));
    for (const panel of document.querySelectorAll("[data-" + key + "-panel]")) panel.hidden = panel.dataset[key + "Panel"] !== tabs[key];
  }
  vscode.setState(tabs);
}
function editTitle(on) {
  const row = document.querySelector(".title-row");
  if (!row) return;
  row.querySelector("[data-title]").hidden = on;
  row.querySelector("[data-action=editTitle]").hidden = on;
  const form = row.querySelector(".title-edit");
  form.hidden = !on;
  if (on) { const input = form.querySelector("input"); input.focus(); input.select(); }
}
function showEnvFile() {
  const select = document.querySelector("[data-env-file]");
  if (!select) return;
  for (const list of document.querySelectorAll(".env-local")) list.hidden = list.dataset.file !== select.value;
}
function checkedKeys(selector) {
  return [...document.querySelectorAll(selector + " input:checked")].map((input) => input.value);
}
let envData = null;
function renderEnv() {
  const list = document.getElementById("env-remote");
  const select = document.querySelector("[data-env-file]");
  if (!list || !select || !envData) return;
  list.replaceChildren();
  const add = (text, className) => { const item = document.createElement("li"); item.className = className || ""; item.textContent = text; list.append(item); };
  if (envData.error) { add(envData.error, "empty"); return; }
  const remote = envData.remote[select.value] || [];
  if (remote.length === 0) add("No variables in Appwrite.", "empty");
  const labels = { new: "not local", differs: "differs", same: "in sync", secret: "secret" };
  const localLabels = { new: "not in Appwrite", differs: "differs", same: "in sync", secret: "secret in Appwrite" };
  for (const entry of remote) {
    const item = document.createElement("li");
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox"; box.value = entry.key; box.disabled = entry.state === "secret";
    const code = document.createElement("code"); code.textContent = entry.key;
    label.append(box, code);
    const state = document.createElement("span"); state.className = "state"; state.textContent = labels[entry.state] || "";
    item.append(label, state); list.append(item);
  }
  const states = envData.local[select.value] || {};
  for (const item of document.querySelectorAll(".env-local li[data-key]")) {
    const state = states[item.dataset.key];
    item.querySelector(".state").textContent = state ? localLabels[state] : "";
  }
}
window.addEventListener("message", (event) => {
  if (event.data && event.data.type === "envRemote") { envData = event.data; renderEnv(); }
});
const DIRECT = ["align", "back", "add", "open", "delete", "openWindow", "openConsole", "openRepo", "scanFolder"];
showTabs();
showEnvFile();
document.body.addEventListener("change", (event) => { if (event.target instanceof Element && event.target.matches("[data-env-file]")) { showEnvFile(); renderEnv(); } });
document.body.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target.closest("button") : null;
  if (!target) return;
  const data = target.dataset;
  if (data.tab || data.subtab || data.rtab) {
    for (const key of ["tab", "subtab", "rtab"]) if (data[key]) tabs[key] = data[key];
    showTabs();
    return;
  }
  if (data.action === "editTitle") { editTitle(true); return; }
  if (data.action === "cancelTitle") { editTitle(false); return; }
  if (data.action === "envRefresh") { vscode.postMessage({ type: "envRefresh" }); return; }
  if (data.action === "envPush" || data.action === "envPull") {
    const file = document.querySelector("[data-env-file]").value;
    const keys = data.action === "envPush" ? checkedKeys(".env-local:not([hidden])") : checkedKeys("#env-remote");
    vscode.postMessage({ type: data.action, file, keys });
    return;
  }
  if (DIRECT.includes(data.action)) {
    vscode.postMessage({ type: data.action === "open" ? "openResource" : data.action, group: data.group, id: data.id, kind: data.kind });
    return;
  }
  if (data.action !== "send") return;
  const form = target.closest("form");
  if (!(form instanceof HTMLFormElement)) return;
  const message = { type: data.type || form.dataset.type };
  for (const element of form.elements) {
    if (element instanceof HTMLInputElement || element instanceof HTMLSelectElement) message[element.name] = element.value;
  }
  vscode.postMessage(message);
});
document.body.addEventListener("keydown", (event) => {
  if (!(event.target instanceof HTMLInputElement) || !event.target.closest(".title-edit")) return;
  if (event.key === "Enter") { event.preventDefault(); event.target.closest("form").querySelector("[data-action=send]").click(); }
  if (event.key === "Escape") editTitle(false);
});
vscode.postMessage({ type: "envReady" });
`;

export async function renderDetails(mode: Mode, nonce: string, webview: vscode.Webview): Promise<string> {
  const settings = await readProjectSettings(mode.projectPath, await readGitRemote(mode.projectPath));
  const resource = mode.kind === "resource"
    ? (mode.group === "sites" ? settings.sites : settings.functions).find((item) => item.id === mode.id)
    : undefined;
  const envDirectory = mode.kind === "project" ? mode.projectPath : resource?.path ? path.join(mode.projectPath, resource.path) : "";
  const envFiles = envDirectory ? await readEnvFiles(envDirectory) : [];
  const env = envCard(settings, mode.kind === "project" ? "project" : mode.group, envDirectory ? path.relative(mode.projectPath, envDirectory) || "." : "", envFiles);
  const body = mode.kind === "project"
    ? await projectPage(settings, mode.projectPath, env)
    : resourcePage(settings, mode.group, mode.id, env);
  const csp = `default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><style>${DETAILS_CSS}</style></head><body>${body}<script nonce="${nonce}">${SCRIPT}</script></body></html>`;
}

const ICONS = {
  window: `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M2 3h12v10H2V3Zm1.5 3v5.5h9V6h-9Z"/><path d="M9 1.5h5.5V7L12.7 5.2 9.8 8.1 8.4 6.7l2.9-2.9L9 1.5Z" transform="translate(0 .5) scale(.9)"/></svg>`,
  align: `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 2.5a5.5 5.5 0 0 1 4.6 2.5H11V6.5h4V2.5h-1.5v1.6A7 7 0 0 0 1.1 7.3l1.5.3A5.5 5.5 0 0 1 8 2.5Zm5.4 6.2A5.5 5.5 0 0 1 3.4 11H5V9.5H1v4h1.5v-1.6a7 7 0 0 0 12.4-3.2l-1.5-.3Z"/></svg>`,
  console: `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M6 2.5h7.5V10H12V5.1l-6.2 6.2-1.1-1.1L10.9 4H6V2.5ZM2 4.5h3V6H3.5v6.5H10V11h1.5v3H2V4.5Z"/></svg>`,
  trash: `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M6 1.5h4V3h4v1.5H2V3h4V1.5ZM3.5 5.5h9l-.7 8.5H4.2l-.7-8.5Z"/></svg>`,
  back: `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M10.5 2.5 11.6 3.6 7.2 8l4.4 4.4-1.1 1.1L5 8l5.5-5.5Z"/></svg>`,
  right: `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M2 7.2h8.2L7.4 4.4l1.1-1.1L13.2 8l-4.7 4.7-1.1-1.1 2.8-2.8H2V7.2Z"/></svg>`,
  left: `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M14 7.2H5.8l2.8-2.8-1.1-1.1L2.8 8l4.7 4.7 1.1-1.1-2.8-2.8H14V7.2Z"/></svg>`,
  pen: `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M11.2 1.8 14.2 4.8 5.5 13.5 2 14l.5-3.5 8.7-8.7Z"/></svg>`,
};

function iconButton(action: string, label: string, icon: string, attrs = "", secondary = true): string {
  return `<button class="icon ${secondary ? "secondary" : "ghost"}" type="button" data-action="${action}"${attrs} title="${label}" aria-label="${label}">${icon}</button>`;
}

function tabList(key: "tab" | "subtab" | "rtab", tabs: Array<[string, string]>, sub = false): string {
  return `<div class="tabs${sub ? " sub" : ""}" role="tablist">${tabs.map(([value, label]) => `<button type="button" class="tab" role="tab" data-${key}="${value}" aria-selected="false">${label}</button>`).join("")}</div>`;
}

function notLinked(what: string): string {
  return `<div class="notice" role="status"><p>No ${what} is linked to this project folder.</p><button type="button" class="secondary" data-action="scanFolder">Scan project folder</button></div>`;
}

/** The title with a pen icon: clicking it turns the title into an input. */
function editableTitle(name: string, leading = ""): string {
  return `<div class="title-row">${leading}<h1 data-title>${escapeText(name)}</h1>${iconButton("editTitle", "Rename", ICONS.pen, "", false)}<form class="title-edit" data-type="rename" hidden><input name="name" value="${escapeAttr(name)}" aria-label="Name"><button type="button" data-action="send">Save</button><button type="button" class="secondary" data-action="cancelTitle">Cancel</button></form></div>`;
}

async function projectPage(settings: Awaited<ReturnType<typeof readProjectSettings>>, projectPath: string, env: string): Promise<string> {
  const snapshot = await loadAppwriteSnapshot().catch(() => undefined);
  const projects = (snapshot?.projects ?? []).map((project) => `<option value="${escapeAttr(project.id)}">${escapeText(project.name)}</option>`).join("");
  const orgs = (snapshot?.organizations ?? []).map((org) => `<option value="${escapeAttr(org.id)}">${escapeText(org.name)}</option>`).join("");
  const github = githubWebUrl(settings.gitRemote);
  const git = settings.gitRemote
    ? `<section class="card"><div class="card-head"><h2>Git</h2><div class="card-tools">${github ? iconButton("openRepo", "Open the repository on GitHub", ICONS.console) : ""}</div></div><dl class="facts"><div><dt>Remote</dt><dd><code>${escapeText(settings.gitRemote)}</code></dd></div></dl></section>`
    : `${notLinked("Git repository")}<form class="card" data-type="linkGit"><div class="card-head"><h2>Link a Git repository</h2></div>${field("Action", `<select name="mode"><option value="new">Create</option><option value="clone">Clone</option></select>`)}${grid(field("Owner", input("owner", "")), field("Repository", input("repoName", "")))}${field("Visibility", `<select name="visibility"><option value="private">Private</option><option value="public">Public</option></select>`)}${field("Clone URL", input("remoteUrl", "", "https://github.com/owner/repo.git"))}<div class="actions"><button type="button" data-action="send">Link</button></div></form>`;
  const consoleUrl = appwriteConsoleUrl(settings.endpoint, settings.projectId);
  const appwrite = settings.projectId
    ? `<section class="card"><div class="card-head"><h2>Appwrite project</h2><div class="card-tools">${iconButton("align", "Align Appwrite config", ICONS.align)}${consoleUrl ? iconButton("openConsole", "Open the project in the Appwrite console", ICONS.console, ' data-kind="project"') : ""}</div></div><dl class="facts"><div><dt>Project</dt><dd><code>${escapeText(settings.projectId)}</code></dd></div><div><dt>Endpoint</dt><dd><code>${escapeText(settings.endpoint) || "—"}</code></dd></div><div><dt>Organization</dt><dd><code>${escapeText(settings.organizationId) || "—"}</code></dd></div></dl></section>`
    : `${notLinked("Appwrite project")}<form class="card" data-type="linkAppwrite"><div class="card-head"><h2>Link an Appwrite project</h2></div>${field("Action", `<select name="mode"><option value="existing">Choose existing</option><option value="new">Create new</option></select>`)}${field("Existing project", `<select name="projectId"><option value="">Choose</option>${projects}</select>`)}<hr class="divider">${grid(field("Organization", `<select name="organizationId"><option value="">Choose</option>${orgs}</select>`), field("Name", input("name", settings.projectName)))}${field("ID", input("id", settings.projectName))}<div class="actions"><button type="button" data-action="send">Link</button></div></form>`;
  const subtabs = tabList("subtab", [["functions", "Functions"], ["sites", "Sites"], ["env", "Environment variables"]], true);
  return `<main><header class="page-head"><div><p class="eyebrow">Project</p>${editableTitle(settings.projectName)}<p class="lede">${escapeText(projectPath)}</p></div><div class="head-actions">${iconButton("openWindow", "Open in new window", ICONS.window)}</div></header>${tabList("tab", [["appwrite", "Appwrite"], ["github", "GitHub"]])}<div class="tab-panel" role="tabpanel" data-tab-panel="appwrite">${appwrite}${subtabs}<div role="tabpanel" data-subtab-panel="functions">${resourceColumn("Functions", "function", settings.functions)}</div><div role="tabpanel" data-subtab-panel="sites">${resourceColumn("Sites", "site", settings.sites)}</div><div role="tabpanel" data-subtab-panel="env">${env}</div></div><div class="tab-panel" role="tabpanel" data-tab-panel="github">${git}</div></main>`;
}

function resourcePage(settings: ProjectSettings, group: "sites" | "functions", id: string, env: string): string {
  const resources = group === "sites" ? settings.sites : settings.functions;
  const resource = resources.find((item) => item.id === id);
  if (!resource) {
    return `<main><p class="empty">Resource not found.</p></main>`;
  }
  const kind = group === "sites" ? "Site" : "Function";
  const consoleUrl = appwriteConsoleUrl(settings.endpoint, settings.projectId);
  const fields = group === "sites"
    ? `${field("Output directory", input("outputDirectory", resource.outputDirectory))}${field("Fallback file", input("fallbackFile", resource.fallbackFile))}${grid(field("Install command", input("installCommand", resource.installCommand)), field("Build command", input("buildCommand", resource.buildCommand)))}`
    : field("Command", input("command", resource.command));
  const gitFields = resource.providerRepositoryId
    ? `<hr class="divider"><h2>Git</h2>${field("Root directory", input("rootDirectory", resource.providerRootDirectory, "./"))}${group === "functions" ? field("Entrypoint", input("entrypoint", resource.entrypoint, "src/main.js")) : ""}${gitFacts(resource)}<p class="hint">This resource deploys through Git, so Git changes take effect with the next Git deployment.</p>`
    : "";
  const header = `<header class="page-head"><div><p class="eyebrow">${kind}</p>${editableTitle(resource.name, iconButton("back", "Back", ICONS.back, "", false))}<p class="lede"><code>${escapeText(resource.id)}</code></p></div><div class="head-actions">${iconButton("openWindow", "Open in new window", ICONS.window)}${consoleUrl ? iconButton("openConsole", "Open in the Appwrite console", ICONS.console, ` data-group="${group}" data-id="${escapeAttr(resource.id)}"`) : ""}${iconButton("delete", "Delete…", ICONS.trash, ` data-group="${group}" data-id="${escapeAttr(resource.id)}"`)}</div></header>`;
  const build = `<form class="card" data-type="saveResource"><h2>Build settings</h2>${fields}${gitFields}<div class="actions"><button type="button" data-action="send">Save</button></div></form>`;
  return `<main>${header}${tabList("rtab", [["build", "Build settings"], ["env", "Environment variables"]])}<div role="tabpanel" data-rtab-panel="build">${build}</div><div role="tabpanel" data-rtab-panel="env">${env}</div></main>`;
}

function gitFacts(resource: ResourceSummary): string {
  const rows = [
    ["Repository", resource.providerRepositoryId],
    ["Owner", resource.providerOwner],
    ["Branch", resource.providerBranch],
    ["Remote", resource.gitRemote],
  ].filter((entry) => entry[1]);
  return rows.length === 0 ? "" : `<dl class="facts">${rows.map(([label, value]) => `<div><dt>${label}</dt><dd><code>${escapeText(value ?? "")}</code></dd></div>`).join("")}</dl>`;
}

function envCard(settings: ProjectSettings, scope: "project" | "sites" | "functions", folder: string, files: EnvFileInfo[]): string {
  const target = scope === "project" ? "global variables of the Appwrite project" : scope === "sites" ? "variables of this site" : "variables of this function";
  const head = `<div class="card-head"><h2>Environment variables</h2><span class="badge">${files.length > 0 ? files.map((file) => file.name).join(" + ") : "No .env file"}</span></div>`;
  if (!folder) {
    return `<section class="card">${head}<p class="empty">This resource has no folder in appwrite.config.json, so there are no env files to show.</p></section>`;
  }
  const initial = files[0]?.name ?? ".env";
  const options = ENV_FILES.map((name) => `<option value="${name}"${name === initial ? " selected" : ""}>${name}</option>`).join("");
  const localList = (name: string): string => {
    const names = files.find((file) => file.name === name)?.names ?? [];
    const items = names.length > 0
      ? names.map((key) => `<li data-key="${escapeAttr(key)}"><label><input type="checkbox" value="${escapeAttr(key)}"><code>${escapeText(key)}</code></label><span class="state"></span></li>`).join("")
      : `<li class="empty">No ${name} file or no variables in it.</li>`;
    return `<ul class="env-list env-local" data-file="${name}">${items}</ul>`;
  };
  const locals = ENV_FILES.map(localList).join("");
  if (!settings.projectId) {
    return `<section class="card">${head}<p class="meta">Folder: <code>${escapeText(folder)}</code></p>${field("File", `<select data-env-file>${options}</select>`)}${locals}<p class="hint">Link an Appwrite project to push or pull variables.</p></section>`;
  }
  return `<section class="card" data-env>${head}<p class="meta">Folder: <code>${escapeText(folder)}</code></p><div class="env-bar">${field("File", `<select data-env-file>${options}</select>`)}<button type="button" class="secondary" data-action="envRefresh">Refresh</button></div><div class="env-cols"><div class="env-col"><h3>Local</h3>${locals}</div><div class="env-mid">${iconButton("envPush", "Push the selected local keys to Appwrite", ICONS.right)}${iconButton("envPull", "Pull the selected Appwrite keys into the local file", ICONS.left)}</div><div class="env-col"><h3>Appwrite</h3><ul class="env-list" id="env-remote"><li class="empty">Loading from Appwrite…</li></ul></div></div><p class="hint">Tick keys and use the arrows. Push creates new and changes existing ${target}. Pull writes the ticked keys into the chosen file; other lines in it are kept. Secret variables cannot be read back, so they cannot be pulled.</p></section>`;
}

function resourceColumn(title: string, kind: "site" | "function", resources: ResourceSummary[]): string {
  const items = resources.length === 0
    ? `<p class="empty">None</p>`
    : `<ul class="resource-list">${resources.map((resource) => `<li><button class="link" type="button" data-action="open" data-group="${kind === "site" ? "sites" : "functions"}" data-id="${escapeAttr(resource.id)}">${escapeText(resource.name)}</button><span class="meta"><code>${escapeText(resource.id)}</code></span></li>`).join("")}</ul>`;
  return `<section class="card"><div class="card-head"><h2>${title}</h2><button class="secondary" type="button" data-action="add" data-kind="${kind}">Add</button></div>${items}</section>`;
}

function field(label: string, control: string): string {
  return `<label class="field"><span>${label}</span>${control}</label>`;
}

function grid(left: string, right: string): string {
  return `<div class="grid">${left}${right}</div>`;
}

function input(name: string, value: string, placeholder = ""): string {
  const hint = placeholder ? ` placeholder="${escapeAttr(placeholder)}"` : "";
  return `<input name="${escapeAttr(name)}" value="${escapeAttr(value)}"${hint}>`;
}

function escapeText(value: string): string {
  return value.replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char] ?? char);
}

function escapeAttr(value: string): string {
  return escapeText(value).replace(/"/g, "&quot;");
}
