import type { LogEntry } from "./notificationLog.js";

export type NotificationsTab = "active" | "log";

export interface NotificationRow {
  /** "config" or "git". */
  kind: "config" | "git";
  label: string;
  minutes: number;
  /** True when the project has its own interval instead of the extension setting. */
  own: boolean;
}

export interface NotificationProject {
  name: string;
  path: string;
  rows: NotificationRow[];
}

const CSS = `
:root { color-scheme: light dark; }
* { box-sizing: border-box; }
body { margin: 0; padding: 32px 24px 56px; color: var(--vscode-foreground); background: var(--vscode-editor-background); font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); line-height: 1.5; }
main { max-width: 1000px; margin: 0 auto; display: grid; gap: 16px; }
header { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
h1 { margin: 0; font-size: 1.6rem; font-weight: 650; letter-spacing: -0.02em; flex: 1; }
h2 { margin: 0; font-size: 1.05rem; }
p { margin: 0; }
button { padding: 6px 14px; color: var(--vscode-button-foreground); background: var(--vscode-button-background); border: 0; border-radius: 6px; font: inherit; cursor: pointer; }
button:hover { background: var(--vscode-button-hoverBackground); }
button.secondary { color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); }
button.secondary:hover { background: var(--vscode-button-secondaryHoverBackground); }
button.link { padding: 0; color: var(--vscode-textLink-foreground); background: transparent; font-size: 1.05rem; font-weight: 650; text-align: left; }
button.link:hover { background: transparent; text-decoration: underline; }
button:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
.muted { color: var(--vscode-descriptionForeground); }
.card { padding: 14px 18px; border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); border-radius: 12px; display: grid; gap: 8px; }
.tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); }
button.tab { padding: 6px 14px; color: var(--vscode-foreground); background: transparent; border-radius: 6px 6px 0 0; border-bottom: 2px solid transparent; }
button.tab:hover { background: var(--vscode-toolbar-hoverBackground); }
button.tab[aria-selected="true"] { border-bottom-color: var(--vscode-focusBorder); font-weight: 650; }
.badge { display: inline-block; min-width: 16px; margin-left: 6px; padding: 0 5px; border-radius: 8px; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); font-size: 0.75rem; text-align: center; }
.entry { align-items: flex-start; }
.entry.unseen { border-left: 3px solid var(--vscode-focusBorder); padding-left: 10px; }
.entry.seen { opacity: 0.65; }
.entry .text { display: grid; gap: 2px; }
.actions { display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
.path { color: var(--vscode-descriptionForeground); font-size: 0.85rem; word-break: break-all; }
ul { margin: 0; padding: 0; list-style: none; display: grid; }
li { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 6px 0; border-top: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); }
`;

const SCRIPT = `
const vscode = acquireVsCodeApi();
document.body.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target.closest("[data-action]") : null;
  if (!target) return;
  vscode.postMessage({ type: target.dataset.action, path: target.dataset.path, kind: target.dataset.kind, id: target.dataset.id });
});
`;

/** The overview of every active notification, grouped by project. */
export function renderNotifications(projects: readonly NotificationProject[], log: readonly LogEntry[], tab: NotificationsTab, nonce: string, cspSource: string): string {
  const csp = `default-src 'none'; style-src ${cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'`;
  const unseen = log.filter((entry) => !entry.seen).length;
  const tabs = `<div class="tabs" role="tablist"><button type="button" class="tab" role="tab" aria-selected="${tab === "active"}" data-action="tab" data-kind="active">Active</button><button type="button" class="tab" role="tab" aria-selected="${tab === "log"}" data-action="tab" data-kind="log">Log${unseen > 0 ? `<span class="badge">${unseen}</span>` : ""}</button></div>`;
  const active = projects.length === 0
    ? `<p class="muted">No notifications are switched on. Open the details of a project (with an Appwrite project or Git remote linked) and use its Notifications card.</p>`
    : projects.map((project) => `<section class="card"><div><button type="button" class="link" data-action="details" data-path="${escapeAttr(project.path)}">${escapeText(project.name)}</button><p class="path">${escapeText(project.path)}</p></div><ul>${project.rows.map((row) => `<li><span>${escapeText(row.label)} <span class="muted">· every ${row.minutes} min${row.own ? "" : " (default)"}</span></span><button type="button" class="secondary" data-action="off" data-kind="${row.kind}" data-path="${escapeAttr(project.path)}">Turn off</button></li>`).join("")}</ul></section>`).join("");
  const body = tab === "log" ? renderLog(log, unseen) : active;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Notifications</title><style>${CSS}</style></head><body><main><header><button type="button" class="secondary" data-action="dashboard">← Dashboard</button><h1>Notifications</h1><button type="button" class="secondary" data-action="check">Check now</button></header>${tabs}${body}</main><script nonce="${nonce}">${SCRIPT}</script></body></html>`;
}

function renderLog(log: readonly LogEntry[], unseen: number): string {
  if (log.length === 0) {
    return `<p class="muted">No notifications received yet.</p>`;
  }
  const toolbar = `<div class="actions"><button type="button" class="secondary" data-action="seenAll"${unseen === 0 ? " disabled" : ""}>Mark all as seen</button><button type="button" class="secondary" data-action="clearLog">Clear log</button></div>`;
  const rows = log.map((entry) => {
    const solve = entry.kind === "config"
      ? `<button type="button" data-action="align" data-path="${escapeAttr(entry.projectPath)}">Align config</button>`
      : `<button type="button" data-action="details" data-path="${escapeAttr(entry.projectPath)}">Open project</button>`;
    const seen = entry.seen ? "" : `<button type="button" class="secondary" data-action="seen" data-id="${escapeAttr(entry.id)}">Mark as seen</button>`;
    return `<li class="entry ${entry.seen ? "seen" : "unseen"}"><div class="text"><span>${escapeText(entry.message)}</span><span class="muted">${escapeText(new Date(entry.time).toLocaleString())} · ${entry.kind === "config" ? "Config" : "Git"}</span></div><div class="actions">${seen}${solve}</div></li>`;
  }).join("");
  return `<section class="card">${toolbar}<ul>${rows}</ul></section>`;
}

function escapeText(value: string): string {
  return value.replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char] ?? char);
}

function escapeAttr(value: string): string {
  return escapeText(value).replace(/"/g, "&quot;");
}
