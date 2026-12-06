export interface DashboardProject {
  name: string;
  path: string;
  exists: boolean;
  git: boolean;
  appwrite: boolean;
  favourite?: boolean;
  archived?: boolean;
  window?: "this" | "other" | "none";
}

/** One folder found by "Scan for projects". */
export interface ScanItem {
  path: string;
  name: string;
  git: boolean;
  appwrite: boolean;
  excluded: boolean;
}

export interface ScanView {
  root: string;
  items: ScanItem[];
}

export interface DashboardInfo {
  description: string;
  version: string;
}

export const LINKS = {
  website: { label: "code045.nl", href: "https://code045.nl" },
  github: { label: "github.com/WeAreCode045", href: "https://github.com/WeAreCode045" },
  support: { label: "support@code045.nl", href: "mailto:support@code045.nl" },
  sponsor: { label: "Sponsor", href: "https://github.com/sponsors/WeAreCode045" },
} as const;

const ICONS = {
  notifications: `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 1.5a.75.75 0 0 1 .75.75v.6A4 4 0 0 1 12 6.8V10l1.5 2v.75h-11V12L4 10V6.8a4 4 0 0 1 3.25-3.95v-.6A.75.75 0 0 1 8 1.5ZM6.5 13.5h3a1.5 1.5 0 0 1-3 0Z"/></svg>`,
  tools: `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M10.5 1.5a3.5 3.5 0 0 0-3.2 4.9L1.7 12a1.4 1.4 0 0 0 2 2l5.6-5.6a3.5 3.5 0 0 0 4.9-3.2c0-.4-.1-.8-.2-1.100L11.900 6 10 4.100l1.900-1.900c-.4-.4-.9-.7-1.400-.7Z"/></svg>`,
  accounts: `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm0 1.5c-2.5 0-5 1.2-5 3.2V14h10v-1.3c0-2-2.5-3.2-5-3.2Z"/></svg>`,
  star: `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 1.2l2 4.3 4.7.6-3.5 3.2.9 4.6L8 11.5l-4.1 2.4.9-4.6L1.3 6.1 6 5.5Z"/></svg>`,
  archive: `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M1.5 2.5h13v3h-13v-3Zm1 4h11v7h-11v-7Zm3 1.5v1.5h5V8h-5Z"/></svg>`,
  list: `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M2 3h12v2H2V3Zm0 4h12v2H2V7Zm0 4h12v2H2v-2Z"/></svg>`,
  grid: `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M2 2h5v5H2V2Zm7 0h5v5H9V2ZM2 9h5v5H2V9Zm7 0h5v5H9V9Z"/></svg>`,
  settings: `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M6.9 1h2.2l.3 1.7c.4.1.8.3 1.1.5l1.5-.8 1.5 1.5-.8 1.5c.2.3.4.7.5 1.1L15 7v2l-1.7.3c-.1.4-.3.8-.5 1.1l.8 1.5-1.5 1.5-1.5-.8c-.3.2-.7.4-1.1.5L9.1 15H6.9l-.3-1.7c-.4-.1-.8-.3-1.1-.5l-1.5.8-1.5-1.5.8-1.5c-.2-.3-.4-.7-.5-1.1L1 9V7l1.7-.3c.1-.4.3-.8.5-1.1l-.8-1.5 1.5-1.5 1.5.8c.3-.2.7-.4 1.1-.5ZM8 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z"/></svg>`,
};

const CSS = `
:root { color-scheme: light dark; }
* { box-sizing: border-box; }
body { margin: 0; padding: 32px 24px 56px; color: var(--vscode-foreground); background: var(--vscode-editor-background); font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); line-height: 1.5; }
main { max-width: 1000px; margin: 0 auto; display: grid; gap: 20px; }
header { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; }
h1 { margin: 0; font-size: 1.6rem; font-weight: 650; letter-spacing: -0.02em; }
h2 { margin: 0; font-size: 1rem; font-weight: 650; }
.bar { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
button { padding: 6px 14px; color: var(--vscode-button-foreground); background: var(--vscode-button-background); border: 0; border-radius: 6px; font: inherit; cursor: pointer; }
button.icon { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; padding: 0; }
button.bell { position: relative; }
.bell-count { position: absolute; top: -5px; right: -5px; min-width: 16px; height: 16px; padding: 0 4px; border-radius: 8px; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); font-size: 0.7rem; line-height: 16px; text-align: center; }
button:hover { background: var(--vscode-button-hoverBackground); }
button.secondary { color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); }
button.secondary:hover { background: var(--vscode-button-secondaryHoverBackground); }
button:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
.toolbar { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
.views { display: flex; gap: 0; }
.view { border-radius: 0; }
select { padding: 5px 8px; color: var(--vscode-dropdown-foreground); background: var(--vscode-dropdown-background); border: 1px solid var(--vscode-dropdown-border, transparent); border-radius: 0; font: inherit; }
.view[aria-pressed="true"] { color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
.corner button.icon { width: 28px; height: 28px; }
.corner button.on { color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
.scan { padding: 16px 18px; border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); border-radius: 12px; display: grid; gap: 10px; }
.scan ul { margin: 0; padding: 0; list-style: none; display: grid; gap: 8px; }
.scan li { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 4px 12px; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); }
.scan label { display: inline-flex; gap: 6px; align-items: center; }
.scan .path { grid-column: 2; }
.projects { display: grid; gap: 10px; margin: 0; padding: 0; list-style: none; }
.projects.grid { grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); }
.project { position: relative; display: grid; gap: 8px; padding: 14px 84px 14px 16px; border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); border-radius: 12px; background: var(--vscode-editorWidget-background, transparent); }
.project:hover { background: var(--vscode-list-hoverBackground); }
.project .main { display: grid; gap: 4px; min-width: 0; }
.project h3 { margin: 0; font-size: 1rem; }
.titlebar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
button.link { padding: 0; color: inherit; background: transparent; border-radius: 0; font: inherit; font-weight: inherit; text-align: left; }
button.link:hover { background: transparent; text-decoration: underline; }
h3 button.link { font-size: 1rem; font-weight: 650; }
.links { display: flex; gap: 16px; flex-wrap: wrap; margin-top: 2px; }
.links button.link { color: var(--vscode-textLink-foreground); font-size: 0.9rem; }
.corner { position: absolute; top: 10px; right: 10px; display: flex; gap: 4px; }
.path { margin: 0; color: var(--vscode-descriptionForeground); word-break: break-all; font-size: 0.85rem; }
.badges { display: flex; gap: 6px; flex-wrap: wrap; }
.badge { padding: 1px 10px; border-radius: 999px; background: #d4d4d4; color: #2b2b2b; font-size: 0.72rem; font-weight: 600; }
.badge.open { background: var(--vscode-badge-background, #4d78cc); color: var(--vscode-badge-foreground, #fff); }
.badge.warn { background: var(--vscode-inputValidation-warningBackground, #d4d4d4); color: var(--vscode-foreground); }
.actions { display: flex; gap: 6px; flex-wrap: wrap; }
.empty { margin: 0; color: var(--vscode-descriptionForeground); }
.footer { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px; align-items: stretch; }
.info { padding: 16px 18px; border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); border-radius: 12px; display: grid; gap: 8px; }
.info p { margin: 0; }
.info dl { display: grid; grid-template-columns: max-content 1fr; gap: 4px 16px; margin: 0; }
.info dt { color: var(--vscode-descriptionForeground); }
.info dd { margin: 0; }
a { color: var(--vscode-textLink-foreground); }
[hidden] { display: none !important; }
.info { align-content: start; }
.review .actions { margin-top: 4px; }
`;

const SCRIPT = `
const vscode = acquireVsCodeApi();
const saved = { view: document.body.dataset.view, filter: document.body.dataset.filter };
const filterValues = ["git", "appwrite", "archived"];
let view = saved.view === "grid" ? "grid" : "list";
let filter = filterValues.includes(saved.filter) ? saved.filter : "all";
const list = document.getElementById("projects");
function remember() { vscode.postMessage({ type: "prefs", view, filter }); }
function apply() {
  list.className = "projects " + view;
  for (const button of document.querySelectorAll(".view")) button.setAttribute("aria-pressed", String(button.dataset.view === view));
  document.getElementById("filter").value = filter;
  let shown = 0;
  for (const item of list.children) {
    const archived = item.dataset.archived === "1";
    const visible = filter === "archived" ? archived : !archived && (filter === "all" || item.dataset[filter] === "1");
    item.hidden = !visible;
    if (visible) shown += 1;
  }
  document.getElementById("none").hidden = shown !== 0;
  document.getElementById("none").textContent = filter === "archived" ? "No archived projects." : (list.children.length === 0 ? "No projects yet. Choose Add new to create or add one." : "No projects match this filter.");
  const showExcluded = document.getElementById("showExcluded");
  for (const row of document.querySelectorAll("[data-scan-item]")) row.hidden = row.dataset.excluded === "1" && !(showExcluded && showExcluded.checked);
}
document.body.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target.closest("button") : null;
  if (!target) return;
  if (target.dataset.view) { view = target.dataset.view; apply(); remember(); return; }
  if (target.dataset.action === "scanAdd") {
    const rows = [...document.querySelectorAll("[data-scan-item]")];
    const add = rows.filter((row) => row.querySelector(".pick").checked).map((row) => row.dataset.path);
    const exclude = rows.filter((row) => row.querySelector(".skip").checked).map((row) => row.dataset.path);
    vscode.postMessage({ type: "scanAdd", add, exclude });
    return;
  }
  if (target.dataset.action) vscode.postMessage({ type: target.dataset.action, path: target.dataset.path });
});
document.body.addEventListener("change", (event) => {
  if (event.target && event.target.id === "showExcluded") apply();
});
document.getElementById("filter").addEventListener("change", (event) => { filter = event.target.value; apply(); remember(); });
apply();
`;

export function renderDashboard(projects: readonly DashboardProject[], info: DashboardInfo, nonce: string, cspSource: string, scan?: ScanView, prefs: { view: string; filter: string } = { view: "list", filter: "all" }, unseen = 0): string {
  const csp = `default-src 'none'; style-src ${cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'`;
  const ordered = [...projects].sort((a, b) => Number(b.favourite === true) - Number(a.favourite === true));
  const cards = ordered.map(renderProject).join("");
  const scanBlock = scan ? renderScan(scan) : "";
  const body = `<main>
<header><h1>Project Starter</h1><div class="bar">
<button type="button" data-action="add">Add new</button>
<button type="button" class="secondary" data-action="scan">Scan for projects</button>
<button type="button" class="secondary icon" data-action="tools" title="Tools" aria-label="Tools">${ICONS.tools}</button>
<button type="button" class="secondary icon bell" data-action="notifications" title="${unseen > 0 ? `Notifications (${unseen} new)` : "Notifications"}" aria-label="${unseen > 0 ? `Notifications, ${unseen} new` : "Notifications"}">${ICONS.notifications}${unseen > 0 ? `<span class="bell-count">${unseen > 99 ? "99+" : unseen}</span>` : ""}</button>
<button type="button" class="secondary icon" data-action="accounts" title="Accounts" aria-label="Accounts">${ICONS.accounts}</button>
<button type="button" class="secondary icon" data-action="settings" title="Settings" aria-label="Settings">${ICONS.settings}</button>
</div></header>
${scanBlock}<section aria-labelledby="projects-title">
<div class="toolbar"><h2 id="projects-title">Projects (${projects.length})</h2>
<div class="bar"><select id="filter" aria-label="Filter">
<option value="all">All</option>
<option value="git">Git</option>
<option value="appwrite">Appwrite</option>
<option value="archived">Archived</option></select>
<div class="views" role="group" aria-label="View">
<button type="button" class="view secondary icon" data-view="list" title="List" aria-label="List">${ICONS.list}</button>
<button type="button" class="view secondary icon" data-view="grid" title="Grid" aria-label="Grid">${ICONS.grid}</button></div></div></div>
<ul id="projects" class="projects list">${cards}</ul>
<p id="none" class="empty"${projects.length === 0 ? "" : " hidden"}>${projects.length === 0 ? "No projects yet. Choose Add new to create or add one." : "No projects match this filter."}</p>
</section>
<div class="footer"><section class="info" aria-labelledby="about-title"><h2 id="about-title">About this extension</h2>
<p>${escapeText(info.description)}</p>
<dl><dt>Version</dt><dd>${escapeText(info.version)}</dd>
<dt>Website</dt><dd><a href="${LINKS.website.href}">${LINKS.website.label}</a></dd>
<dt>GitHub</dt><dd><a href="${LINKS.github.href}">${LINKS.github.label}</a></dd>
<dt>Support</dt><dd><a href="${LINKS.support.href}">${LINKS.support.label}</a></dd></dl></section>
<section class="info review" aria-labelledby="review-title"><h2 id="review-title">Enjoying Project Starter?</h2>
<p>I would really appreciate it if you left a review and a short comment to let me know you value the extension. Knowing that it is being used keeps me motivated to keep developing it. You can do this from the Extensions view of your editor. Thank you!</p>
<p>Project Starter is completely free to use. Sponsoring the project with a small donation for the work that goes into it, is of course very much appreciated.</p>
<div class="actions"><button type="button" data-action="review">Leave a review</button><button type="button" class="secondary" data-action="sponsor">Sponsor</button></div></section></div>
</main>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Project Starter</title><style>${CSS}</style></head><body data-view="${escapeAttr(prefs.view)}" data-filter="${escapeAttr(prefs.filter)}">${body}<script nonce="${nonce}">${SCRIPT}</script></body></html>`;
}

function renderProject(project: DashboardProject): string {
  const badges = [
    project.git ? `<span class="badge">Git</span>` : "",
    project.appwrite ? `<span class="badge">Appwrite</span>` : "",
    project.exists ? "" : `<span class="badge warn">Folder missing</span>`,
    project.window === "this" ? `<span class="badge open">This project</span>` : "",
    project.window === "other" ? `<span class="badge open">Project opened in another window</span>` : "",
  ].join("");
  const path = escapeAttr(project.path);
  const favourite = project.favourite === true;
  const archived = project.archived === true;
  const star = `<button type="button" class="secondary icon${favourite ? " on" : ""}" data-action="favourite" data-path="${path}" aria-pressed="${favourite}" title="${favourite ? "Remove from favourites" : "Add to favourites"}" aria-label="${favourite ? "Remove from favourites" : "Add to favourites"}">${ICONS.star}</button>`;
  const archive = `<button type="button" class="secondary icon${archived ? " on" : ""}" data-action="archive" data-path="${path}" aria-pressed="${archived}" title="${archived ? "Restore from archive" : "Archive"}" aria-label="${archived ? "Restore from archive" : "Archive"}">${ICONS.archive}</button>`;
  const run = project.exists ? `<button type="button" class="link" data-action="open" data-path="${path}">Run project</button>` : "";
  return `<li class="project" data-git="${project.git ? 1 : 0}" data-appwrite="${project.appwrite ? 1 : 0}" data-archived="${archived ? 1 : 0}"><div class="corner">${star}${archive}</div><div class="main"><div class="titlebar"><h3><button type="button" class="link" data-action="details" data-path="${path}">${escapeText(project.name)}</button></h3><div class="badges">${badges}</div></div><p class="path">${escapeText(project.path)}</p><div class="links"><button type="button" class="link" data-action="details" data-path="${path}">Project details</button>${run}</div></div></li>`;
}

function renderScan(scan: ScanView): string {
  const rows = scan.items.map((item) => {
    const path = escapeAttr(item.path);
    const badges = [item.git ? "Git" : "", item.appwrite ? "Appwrite" : ""].filter(Boolean).map((badge) => `<span class="badge">${badge}</span>`).join("");
    return `<li data-scan-item data-path="${path}" data-excluded="${item.excluded ? 1 : 0}"><label><input type="checkbox" class="pick" aria-label="Add ${escapeAttr(item.name)}"${item.excluded ? "" : " checked"}><strong>${escapeText(item.name)}</strong></label><div class="badges">${badges}</div><label><input type="checkbox" class="skip"${item.excluded ? " checked" : ""}>Exclude from future scans</label><p class="path">${escapeText(item.path)}</p></li>`;
  }).join("");
  const excludedCount = scan.items.filter((item) => item.excluded).length;
  return `<section class="scan" aria-labelledby="scan-title"><h2 id="scan-title">Projects found in ${escapeText(scan.root)}</h2>
${scan.items.length === 0 ? `<p class="empty">No new projects found.</p>` : `<ul>${rows}</ul>`}
${excludedCount > 0 ? `<label><input type="checkbox" id="showExcluded">Show excluded results (${excludedCount})</label>` : ""}
<div class="bar"><button type="button" data-action="scanAdd">Add selected</button><button type="button" class="secondary" data-action="scanClose">Close</button></div></section>`;
}

function escapeText(value: string): string {
  return value.replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char] ?? char);
}

function escapeAttr(value: string): string {
  return escapeText(value).replace(/"/g, "&quot;");
}
