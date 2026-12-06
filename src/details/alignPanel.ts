import type * as vscode from "vscode";
import { executeAlign } from "../services/alignApply.js";
import { alignChoiceLabels, alignPresenceText, compareConfigs, type AlignAction, type AlignDiff, type AlignKind } from "../services/alignDiff.js";
import { pullRemoteConfig, readLocalConfig } from "../services/alignRemote.js";

const GROUPS: Array<[AlignKind, string]> = [
  ["database", "Databases"],
  ["table", "Tables"],
  ["column", "Columns"],
  ["index", "Indexes"],
  ["bucket", "Buckets"],
  ["site", "Sites"],
  ["function", "Functions"],
];

export interface AlignState {
  local: Record<string, unknown>;
  remote: Record<string, unknown>;
  diffs: AlignDiff[];
}

export async function loadAlignState(projectPath: string): Promise<AlignState> {
  const local = await readLocalConfig(projectPath);
  const remote = await pullRemoteConfig(local);
  return { local, remote, diffs: compareConfigs(local, remote) };
}

export async function applyAlignState(projectPath: string, state: AlignState, actions: Record<string, AlignAction>): Promise<void> {
  // Differences without a choice are skipped for now: they stay as they are and are not pushed along.
  const chosen = state.diffs.filter((diff) => actions[diff.id] !== undefined);
  if (chosen.length === 0) {
    throw new Error("Choose a correction for at least one difference.");
  }
  await executeAlign(projectPath, state.local, state.remote, chosen, actions, state.diffs.filter((diff) => !chosen.includes(diff)));
}

export function renderAlign(diffs: AlignDiff[], nonce: string, webview: vscode.Webview): string {
  const grouped = GROUPS.map(([kind, label]) => {
    const items = diffs.filter((diff) => diff.kind === kind).map((diff) => renderDiff(diff)).join("");
    return items ? `<h2>${escapeText(label)}</h2>${items}` : "";
  }).join("");
  const body = diffs.length === 0
    ? `${backButton()}<h2>No differences</h2><p>appwrite.config.json matches the Appwrite project.</p>`
    : `${backButton()}${grouped}<p id="status"></p><button id="apply" type="button">Apply corrections</button><p>Differences set to "Skip for now" are left as they are and show up again next time. Updating Appwrite applies only the selected resources. Deleting a column or changing its type can change data. Sites and functions with a Git link only get their settings updated in Appwrite; their code is never pushed.</p>`;
  const apply = diffs.length === 0
    ? ""
    : `document.getElementById("apply").addEventListener("click",()=>{const actions={};for(const group of document.querySelectorAll("[data-diff]")){const selected=group.querySelector("input:checked");if(selected&&selected.value!=="skip"){actions[group.dataset.diff]=selected.value;}}const status=document.getElementById("status");if(Object.keys(actions).length===0){status.textContent="Choose a correction for at least one difference, or go back.";return;}document.getElementById("apply").disabled=true;status.textContent="Working…";vscode.postMessage({type:"apply",actions});});window.addEventListener("message",(event)=>{if(event.data?.type==="failed"){document.getElementById("apply").disabled=false;document.getElementById("status").textContent=event.data.message;}});`;
  const script = `<script nonce="${nonce}">const vscode=acquireVsCodeApi();document.getElementById("back").addEventListener("click",()=>vscode.postMessage({type:"back"}));document.getElementById("openWindow").addEventListener("click",()=>vscode.postMessage({type:"openWindow"}));${apply}</script>`;
  return page(body, script, nonce, webview);
}

function renderDiff(diff: AlignDiff): string {
  const labels = alignChoiceLabels(diff);
  const appwrite = diff.appwriteBlocked && diff.presence !== "changed"
    ? `<p>This resource has a Git link and does not exist in Appwrite yet. Create it in Appwrite and connect the repository there.</p>`
    : `<label><input type="radio" name="${escapeAttr(diff.id)}" value="appwrite"> ${labels.appwrite}</label>${diff.appwriteBlocked ? `<p class="hint">Git-linked: only the settings are updated in Appwrite. The code is not pushed; it deploys through Git.</p>` : ""}`;
  const detail = diff.detail.split("\n").map((line) => escapeText(line)).join("<br>");
  const changes = diff.presence === "changed" ? `<p>${detail}</p>` : "";
  return `<section data-diff="${escapeAttr(diff.id)}"><h3>${escapeText(diff.field ? `${diff.title} · ${diff.field}` : diff.title)}</h3><p>${escapeText(alignPresenceText(diff.presence))}</p>${changes}<label><input type="radio" name="${escapeAttr(diff.id)}" value="skip" checked> Skip for now</label><label><input type="radio" name="${escapeAttr(diff.id)}" value="config"> ${labels.config}</label>${appwrite}</section>`;
}

export function renderAlignMessage(message: string, nonce: string, webview: vscode.Webview): string {
  const script = `<script nonce="${nonce}">const vscode=acquireVsCodeApi();document.getElementById("back").addEventListener("click",()=>vscode.postMessage({type:"back"}));document.getElementById("openWindow").addEventListener("click",()=>vscode.postMessage({type:"openWindow"}));</script>`;
  return page(`${backButton()}<h2>Align Appwrite config</h2><p>${escapeText(message)}</p>`, script, nonce, webview);
}

function backButton(): string {
  return `<div class="toolbar"><button id="back" class="secondary" type="button">Back</button><button id="openWindow" class="secondary" type="button">Open in new window</button></div>`;
}

function page(body: string, script: string, nonce: string, webview: vscode.Webview): string {
  const csp = `default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'`;
  const style = `
    body{margin:0;padding:32px 24px 56px;color:var(--vscode-foreground);background:var(--vscode-editor-background);font-family:var(--vscode-font-family);font-size:var(--vscode-font-size);line-height:1.5}
    main{max-width:860px;margin:0 auto}
    .toolbar{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 18px}
    h2{margin:22px 0 10px;font-size:0.72rem;font-weight:650;letter-spacing:0.06em;text-transform:uppercase}
    section{margin:0 0 12px;padding:14px 16px;border:1px solid var(--vscode-panel-border,var(--vscode-widget-border));border-radius:12px;background:var(--vscode-editorWidget-background,transparent)}
    section h3{margin:0 0 6px;font-size:1rem;font-weight:650}
    section p{margin:6px 0;color:var(--vscode-descriptionForeground)}
    label{display:flex;gap:8px;align-items:flex-start;margin:8px 0}
    button{padding:7px 14px;color:var(--vscode-button-foreground);background:var(--vscode-button-background);border:0;border-radius:6px;font:inherit;cursor:pointer}
    button:hover{background:var(--vscode-button-hoverBackground)}
    button.secondary{color:var(--vscode-button-secondaryForeground);background:var(--vscode-button-secondaryBackground)}
    button.secondary:hover{background:var(--vscode-button-secondaryHoverBackground)}
    button:focus{outline:1px solid var(--vscode-focusBorder);outline-offset:1px}
    #apply{margin-top:8px}
  `;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><style>${style}</style></head><body><main>${body}</main>${script}</body></html>`;
}

export function readAlignActions(message: unknown): Record<string, AlignAction> | undefined {
  if (!message || typeof message !== "object" || !("type" in message) || message.type !== "apply" || !("actions" in message)) {
    return undefined;
  }
  const actions = message.actions;
  if (!actions || typeof actions !== "object" || Array.isArray(actions)) {
    return undefined;
  }
  const parsed: Record<string, AlignAction> = {};
  for (const [id, value] of Object.entries(actions)) {
    if (value === "config" || value === "appwrite") {
      parsed[id] = value;
    }
  }
  return parsed;
}

function escapeText(value: string): string {
  return value.replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char] ?? char);
}

function escapeAttr(value: string): string {
  return escapeText(value).replace(/"/g, "&quot;");
}
