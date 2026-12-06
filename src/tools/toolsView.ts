import type { ToolId, ToolList, ToolResult } from "./toolsService.js";

export const TOOLS: Array<{ id: ToolId; icon: string; title: string; text: string; action: string }> = [
  { id: "githubImport", icon: "⇩", title: "Bulk import from GitHub", text: "Clone the GitHub repositories that are not on this computer yet into the project root folder, one folder per owner or organisation.", action: "Clone selected" },
  { id: "appwriteImport", icon: "☁", title: "Bulk import from Appwrite", text: "Pull the Appwrite projects that are not on this computer yet into the project root folder, one folder per organisation.", action: "Import selected" },
  { id: "appwriteCreate", icon: "✚", title: "Appwrite multi create", text: "Create the local Appwrite projects again that no longer exist on the Appwrite endpoint you are signed in to.", action: "Create selected" },
  { id: "gitCreate", icon: "⎇", title: "Git multi create", text: "Create GitHub repositories in bulk for the projects that have no Git repository yet.", action: "Create selected" },
];

export type ToolsState =
  | { kind: "home"; notice?: string }
  | { kind: "loading"; title: string }
  | { kind: "list"; tool: ToolId; list: ToolList }
  | { kind: "running"; title: string; done: number; total: number; label: string }
  | { kind: "result"; title: string; results: ToolResult[] }
  | { kind: "error"; title: string; message: string };

const CSS = `
:root { color-scheme: light dark; }
* { box-sizing: border-box; }
body { margin: 0; padding: 32px 24px 56px; color: var(--vscode-foreground); background: var(--vscode-editor-background); font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); line-height: 1.5; }
main { max-width: 1000px; margin: 0 auto; display: grid; gap: 20px; }
header { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
h1 { margin: 0; font-size: 1.6rem; font-weight: 650; letter-spacing: -0.02em; }
h2 { margin: 0; font-size: 1.1rem; }
h3 { margin: 12px 0 4px; font-size: 0.95rem; }
p { margin: 0; }
button { padding: 6px 14px; color: var(--vscode-button-foreground); background: var(--vscode-button-background); border: 0; border-radius: 6px; font: inherit; cursor: pointer; }
button:hover { background: var(--vscode-button-hoverBackground); }
button.secondary { color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); }
button.secondary:hover { background: var(--vscode-button-secondaryHoverBackground); }
button:disabled { opacity: 0.5; cursor: default; }
button:focus-visible, .tool-card:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; }
.tool-card { display: grid; gap: 6px; align-content: start; padding: 16px; color: var(--vscode-foreground); background: transparent; border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); border-radius: 12px; text-align: left; font: inherit; cursor: pointer; }
.tool-card:hover { background: var(--vscode-list-hoverBackground); }
.tool-card strong { font-size: 1rem; }
.tool-card .text { color: var(--vscode-descriptionForeground); font-size: 0.9rem; }
.tool-icon { font-size: 1.6rem; line-height: 1; }
.muted { color: var(--vscode-descriptionForeground); }
.panel { padding: 16px 18px; border: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); border-radius: 12px; display: grid; gap: 10px; }
.options { display: flex; gap: 16px; flex-wrap: wrap; }
.options label { display: grid; gap: 4px; }
select { padding: 5px 8px; color: var(--vscode-dropdown-foreground); background: var(--vscode-dropdown-background); border: 1px solid var(--vscode-dropdown-border, transparent); font: inherit; }
ul { margin: 0; padding: 0; list-style: none; display: grid; }
li.row { padding: 6px 0; border-bottom: 1px solid var(--vscode-panel-border, var(--vscode-widget-border)); }
li.row label { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 2px 10px; align-items: center; cursor: pointer; }
li.row .detail { grid-column: 2; color: var(--vscode-descriptionForeground); font-size: 0.85rem; word-break: break-all; }
.bar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.ok { color: var(--vscode-testing-iconPassed, #3fb950); }
.fail { color: var(--vscode-errorForeground); }
progress { width: 100%; }
`;

const SCRIPT = `
const vscode = acquireVsCodeApi();
const rows = () => [...document.querySelectorAll("input.pick")];
function update() {
  const picked = rows().filter((box) => box.checked).length;
  const count = document.getElementById("count");
  if (count) count.textContent = picked + " of " + rows().length + " selected";
  const run = document.getElementById("run");
  if (run) run.disabled = picked === 0;
  const all = document.getElementById("all");
  if (all) all.checked = picked > 0 && picked === rows().length;
}
document.body.addEventListener("change", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (target.id === "all") { for (const box of rows()) box.checked = target.checked; }
  update();
});
document.body.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target.closest("[data-action],[data-tool]") : null;
  if (!target) return;
  if (target.dataset.tool) { vscode.postMessage({ type: "open", tool: target.dataset.tool }); return; }
  if (target.dataset.action === "run") {
    const keys = rows().filter((box) => box.checked).map((box) => box.value);
    const options = {};
    for (const select of document.querySelectorAll("select[data-option]")) options[select.dataset.option] = select.value;
    vscode.postMessage({ type: "run", keys, options });
    return;
  }
  vscode.postMessage({ type: target.dataset.action });
});
update();
`;

export function renderTools(state: ToolsState, nonce: string, cspSource: string): string {
  const csp = `default-src 'none'; style-src ${cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Tools</title><style>${CSS}</style></head><body><main>${renderBody(state)}</main><script nonce="${nonce}">${SCRIPT}</script></body></html>`;
}

function renderBody(state: ToolsState): string {
  const back = `<button type="button" class="secondary" data-action="home">← Tools</button>`;
  switch (state.kind) {
    case "home":
      return `<header><button type="button" class="secondary" data-action="dashboard">← Dashboard</button><h1>Tools</h1></header>${state.notice ? `<p class="muted">${escapeText(state.notice)}</p>` : ""}<div class="cards">${TOOLS.map((tool) => `<button type="button" class="tool-card" data-tool="${tool.id}"><span class="tool-icon" aria-hidden="true">${tool.icon}</span><strong>${escapeText(tool.title)}</strong><span class="text">${escapeText(tool.text)}</span></button>`).join("")}</div>`;
    case "loading":
      return `<header>${back}<h1>${escapeText(state.title)}</h1></header><p class="muted">Loading…</p>`;
    case "running":
      return `<header><h1>${escapeText(state.title)}</h1></header><div class="panel"><progress max="${state.total}" value="${state.done}"></progress><p>${state.done} of ${state.total} done. Working on ${escapeText(state.label)}…</p></div>`;
    case "error":
      return `<header>${back}<h1>${escapeText(state.title)}</h1></header><p class="fail">${escapeText(state.message)}</p>`;
    case "result":
      return `<header>${back}<h1>${escapeText(state.title)}</h1></header><div class="panel"><p>${state.results.filter((result) => result.ok).length} succeeded, ${state.results.filter((result) => !result.ok).length} failed.</p><ul>${state.results.map((result) => `<li class="row"><strong class="${result.ok ? "ok" : "fail"}">${result.ok ? "✓" : "✗"} ${escapeText(result.label)}</strong><span class="muted">${escapeText(result.message)}</span></li>`).join("")}</ul></div>`;
    case "list": {
      const tool = TOOLS.find((item) => item.id === state.tool);
      const { list } = state;
      const groups = [...new Set(list.items.map((item) => item.group))];
      const options = list.options.length > 0
        ? `<div class="options">${list.options.map((option) => `<label>${escapeText(option.label)}<select data-option="${escapeAttr(option.name)}">${option.choices.map((choice) => `<option value="${escapeAttr(choice.value)}"${choice.value === option.value ? " selected" : ""}>${escapeText(choice.label)}</option>`).join("")}</select></label>`).join("")}</div>`
        : "";
      const rows = groups.map((group) => `<h3>${escapeText(group)}</h3><ul>${list.items.filter((item) => item.group === group).map((item) => `<li class="row"><label><input type="checkbox" class="pick" value="${escapeAttr(item.key)}"><strong>${escapeText(item.label)}</strong><span class="detail">${escapeText(item.detail)}</span></label></li>`).join("")}</ul>`).join("");
      const controls = list.items.length > 0
        ? `<div class="bar"><label><input type="checkbox" id="all"> Select all</label><span id="count" class="muted"></span><button type="button" id="run" data-action="run" disabled>${escapeText(tool?.action ?? "Start")}</button></div>`
        : "";
      return `<header>${back}<h1>${escapeText(tool?.title ?? "Tool")}</h1></header>${list.message ? `<p class="muted">${escapeText(list.message)}</p>` : ""}<div class="panel">${options}${controls}${rows}</div>`;
    }
  }
}

function escapeText(value: string): string {
  return value.replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char] ?? char);
}

function escapeAttr(value: string): string {
  return escapeText(value).replace(/"/g, "&quot;");
}
