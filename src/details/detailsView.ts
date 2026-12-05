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
.divider { margin: 4px 0 14px; border: 0; border-top: 1px solid var(--vscode-panel-border, transparent); }
@media (max-width: 680px) {
  .page-head, .grid, .split, .facts div { display: grid; grid-template-columns: 1fr; }
  .head-actions { justify-content: flex-start; }
}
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
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><style>${DETAILS_CSS}</style></head><body>${body}<script nonce="${nonce}">const vscode=acquireVsCodeApi();document.body.addEventListener("click",(event)=>{const target=event.target;if(!(target instanceof HTMLElement))return;const action=target.dataset.action;if(action==="align"||action==="back"||action==="add"||action==="open"||action==="delete"||action==="openWindow"){vscode.postMessage({type:action==="open"?"openResource":action,group:target.dataset.group,id:target.dataset.id,kind:target.dataset.kind});return;}if(action!=="send")return;const form=target.closest("form");if(!(form instanceof HTMLFormElement))return;const data={type:target.dataset.type||form.dataset.type};for(const element of form.elements){if(element instanceof HTMLInputElement||element instanceof HTMLSelectElement){data[element.name]=element.value}}vscode.postMessage(data);});</script></body></html>`;
}

async function projectPage(settings: Awaited<ReturnType<typeof readProjectSettings>>, projectPath: string, env: string): Promise<string> {
  const snapshot = await loadAppwriteSnapshot().catch(() => undefined);
  const projects = (snapshot?.projects ?? []).map((project) => `<option value="${escapeAttr(project.id)}">${escapeText(project.name)}</option>`).join("");
  const orgs = (snapshot?.organizations ?? []).map((org) => `<option value="${escapeAttr(org.id)}">${escapeText(org.name)}</option>`).join("");
  const git = settings.gitRemote
    ? `<section class="card"><div class="card-head"><h2>Git</h2><span class="badge">Linked</span></div><dl class="facts"><div><dt>Remote</dt><dd><code>${escapeText(settings.gitRemote)}</code></dd></div></dl></section>`
    : `<form class="card" data-type="linkGit"><div class="card-head"><h2>Link a Git repository</h2></div>${field("Action", `<select name="mode"><option value="new">Create</option><option value="clone">Clone</option></select>`)}${grid(field("Owner", input("owner", "")), field("Repository", input("repoName", "")))}${field("Visibility", `<select name="visibility"><option value="private">Private</option><option value="public">Public</option></select>`)}${field("Clone URL", input("remoteUrl", "", "https://github.com/owner/repo.git"))}<div class="actions"><button type="button" data-action="send">Link</button></div></form>`;
  const appwrite = settings.projectId
    ? `<section class="card"><div class="card-head"><h2>Appwrite</h2><span class="badge">Linked</span></div><dl class="facts"><div><dt>Project</dt><dd><code>${escapeText(settings.projectId)}</code></dd></div><div><dt>Endpoint</dt><dd><code>${escapeText(settings.endpoint) || "—"}</code></dd></div><div><dt>Organization</dt><dd><code>${escapeText(settings.organizationId) || "—"}</code></dd></div></dl></section>`
    : `<form class="card" data-type="linkAppwrite"><div class="card-head"><h2>Link an Appwrite project</h2></div>${field("Action", `<select name="mode"><option value="existing">Choose existing</option><option value="new">Create new</option></select>`)}${field("Existing project", `<select name="projectId"><option value="">Choose</option>${projects}</select>`)}<hr class="divider">${grid(field("Organization", `<select name="organizationId"><option value="">Choose</option>${orgs}</select>`), field("Name", input("name", settings.projectName)))}${field("ID", input("id", settings.projectName))}<div class="actions"><button type="button" data-action="send">Link</button></div></form>`;
  return `<main><header class="page-head"><div><p class="eyebrow">Project</p><h1>${escapeText(settings.projectName)}</h1><p class="lede">${escapeText(projectPath)}</p></div><div class="head-actions"><button class="secondary" type="button" data-action="openWindow">Open in new window</button><button class="secondary" type="button" data-action="align">Align Appwrite config</button></div></header>${linksCard(settings, settings.gitRemote)}<form class="card" data-type="saveProject"><h2>Name</h2>${field("Project name", input("name", settings.projectName))}<div class="actions"><button type="button" data-action="send">Save name</button></div></form>${git}${appwrite}${env}<div class="split">${resourceColumn("Sites", "site", settings.sites)}${resourceColumn("Functions", "function", settings.functions)}</div></main>`;
}

function resourcePage(settings: ProjectSettings, group: "sites" | "functions", id: string, env: string): string {
  const resources = group === "sites" ? settings.sites : settings.functions;
  const resource = resources.find((item) => item.id === id);
  if (!resource) {
    return `<main><p class="empty">Resource not found.</p></main>`;
  }
  const kind = group === "sites" ? "Site" : "Function";
  const fields = group === "sites"
    ? `${field("Name", input("name", resource.name))}${field("Output directory", input("outputDirectory", resource.outputDirectory))}${field("Fallback file", input("fallbackFile", resource.fallbackFile))}${grid(field("Install command", input("installCommand", resource.installCommand)), field("Build command", input("buildCommand", resource.buildCommand)))}`
    : `${field("Name", input("name", resource.name))}${field("Command", input("command", resource.command))}`;
  const gitRemote = resource.gitRemote || settings.gitRemote;
  return `<main><header class="page-head"><div><p class="eyebrow">${kind}</p><h1>${escapeText(resource.name)}</h1></div><div class="head-actions"><button class="secondary" type="button" data-action="openWindow">Open in new window</button><button class="secondary" type="button" data-action="delete" data-group="${group}" data-id="${escapeAttr(resource.id)}">Delete…</button><button class="secondary" type="button" data-action="back">Back</button></div></header>${linksCard(settings, gitRemote)}<form class="card" data-type="saveResource"><h2>Settings</h2>${fields}<dl class="facts"><div><dt>ID</dt><dd><code>${escapeText(resource.id)}</code></dd></div></dl><div class="actions"><button type="button" data-action="send">Save</button></div></form>${gitSettingsForm(resource, group)}${env}${gitInfo(resource)}</main>`;
}

function envCard(settings: ProjectSettings, scope: "project" | "sites" | "functions", folder: string, files: EnvFileInfo[]): string {
  const target = scope === "project" ? "global variables of the Appwrite project" : scope === "sites" ? "variables of this site" : "variables of this function";
  const head = `<div class="card-head"><h2>Environment variables</h2><span class="badge">${files.length > 0 ? files.map((file) => file.name).join(" + ") : "No .env file"}</span></div>`;
  if (!folder) {
    return `<section class="card">${head}<p class="empty">This resource has no folder in appwrite.config.json, so there are no env files to show.</p></section>`;
  }
  const list = files.length > 0
    ? `<dl class="facts">${files.map((file) => `<div><dt>${file.name}</dt><dd>${file.keys} variable(s)</dd></div>`).join("")}</dl>`
    : `<p class="empty">No .env or .env.local file in <code>${escapeText(folder)}</code>.</p>`;
  if (!settings.projectId) {
    return `<section class="card">${head}<p class="meta">Folder: <code>${escapeText(folder)}</code></p>${list}<p class="hint">Link an Appwrite project to push or pull variables.</p></section>`;
  }
  const options = ENV_FILES.map((name) => `<option value="${name}"${name === (files[0]?.name ?? ".env") ? " selected" : ""}>${name}</option>`).join("");
  const push = files.length > 0 ? `<button type="button" data-action="send" data-type="envPush">Push to Appwrite</button>` : "";
  return `<form class="card" data-type="envPull">${head}<p class="meta">Folder: <code>${escapeText(folder)}</code></p>${list}${field("File", `<select name="file">${options}</select>`)}<p class="hint">Push creates new and changes existing ${target}. Pull writes the ${target} into the chosen file; other lines in it are kept.</p><div class="actions">${push}<button type="button" class="secondary" data-action="send" data-type="envPull">Pull from Appwrite</button></div></form>`;
}

function gitSettingsForm(resource: ResourceSummary, group: "sites" | "functions"): string {
  if (!resource.providerRepositoryId) {
    return "";
  }
  const entrypoint = group === "functions" ? field("Entrypoint", input("entrypoint", resource.entrypoint, "src/main.js")) : "";
  return `<form class="card" data-type="saveGitSettings"><div class="card-head"><h2>Git deploy settings</h2></div>${field("Root directory", input("rootDirectory", resource.providerRootDirectory, "./"))}${entrypoint}<p class="hint">Saved to appwrite.config.json. This resource deploys through Git, so the change takes effect with the next Git deployment.</p><div class="actions"><button type="button" data-action="send">Save Git settings</button></div></form>`;
}

function linksCard(settings: ProjectSettings, gitRemote: string): string {
  const appwrite = appwriteConsoleUrl(settings.endpoint, settings.projectId);
  const github = githubWebUrl(gitRemote);
  const rows = [
    appwrite ? linkRow("Appwrite", appwrite) : "",
    github ? linkRow("GitHub", github) : "",
  ].join("");
  if (!rows) {
    return "";
  }
  return `<section class="card"><h2>Links</h2><dl class="facts">${rows}</dl></section>`;
}

function linkRow(label: string, href: string): string {
  return `<div><dt>${label}</dt><dd><a href="${escapeAttr(href)}">${escapeText(href)}</a></dd></div>`;
}

function gitInfo(resource: ResourceSummary): string {
  const rows = [
    ["Repository", resource.providerRepositoryId],
    ["Owner", resource.providerOwner],
    ["Branch", resource.providerBranch],
    ["Root directory", resource.providerRootDirectory],
    ["Remote", resource.gitRemote],
  ].filter((entry) => entry[1]);
  if (rows.length === 0) {
    return "";
  }
  return `<section class="card"><div class="card-head"><h2>Git</h2><span class="badge">Read-only</span></div><dl class="facts">${rows.map(([label, value]) => `<div><dt>${label}</dt><dd><code>${escapeText(value)}</code></dd></div>`).join("")}</dl></section>`;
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
