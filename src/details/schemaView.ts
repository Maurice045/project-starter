import type { OverviewRow, DrillModel, SchemaRow } from "../services/schemaModel.js";

export type SchemaScope = "database" | "storage";

const NAMES: Record<SchemaScope, { title: string; one: string }> = {
  database: { title: "Databases", one: "database" },
  storage: { title: "Buckets", one: "bucket" },
};

function escapeText(value: string): string {
  return value.replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char] ?? char);
}

function escapeAttr(value: string): string {
  return escapeText(value).replace(/"/g, "&quot;");
}

function button(action: string, label: string, attrs = "", secondary = true): string {
  return `<button type="button" class="${secondary ? "secondary" : ""}" data-action="${action}"${attrs}>${escapeText(label)}</button>`;
}

export function renderSchemaMessage(message: string, retry = true): string {
  return `<p class="empty">${escapeText(message)}</p>${retry ? `<div class="actions">${button("schemaRefresh", "Refresh")}</div>` : ""}`;
}

/** The error of the last apply, kept visible above the lists until the next action. */
export function renderSchemaFailure(text: string): string {
  return `<div class="schema-error" role="alert"><strong>The changes could not be applied.</strong><pre>${escapeText(text)}</pre><button type="button" class="secondary" data-action="schemaDismiss">Dismiss</button></div>`;
}

export function renderOverview(scope: SchemaScope, rows: readonly OverviewRow[]): string {
  const names = NAMES[scope];
  const head = `<div class="card-head"><h2>${names.title}</h2><div class="card-tools">${button("schemaRefresh", "Refresh")}</div></div>`;
  if (rows.length === 0) {
    return `${head}<p class="empty">No ${names.one}s in appwrite.config.json or in Appwrite.</p>`;
  }
  const items = rows.map((row) => {
    const status = row.state === "same" ? "in sync"
      : row.state === "differs" ? `${row.differences} difference${row.differences === 1 ? "" : "s"}`
      : row.state === "local-only" ? "only in appwrite.config.json" : "only in Appwrite";
    const actions = row.state === "local-only"
      ? `${button("schemaResolve", "Remove from config", ` data-id="${escapeAttr(row.diffId)}" data-choice="config"`)}${button("schemaResolve", "Create in Appwrite", ` data-id="${escapeAttr(row.diffId)}" data-choice="appwrite"`, false)}`
      : row.state === "remote-only"
        ? `${button("schemaResolve", "Remove from Appwrite", ` data-id="${escapeAttr(row.diffId)}" data-choice="appwrite"`)}${button("schemaResolve", "Add to config", ` data-id="${escapeAttr(row.diffId)}" data-choice="config"`, false)}`
        : "";
    return `<li class="schema-item"><div><button type="button" class="link" data-action="schemaOpen" data-id="${escapeAttr(row.id)}">${escapeText(row.name)}</button> <code>${escapeText(row.id)}</code><span class="state">${escapeText(status)}</span></div><div class="actions">${actions}</div></li>`;
  }).join("");
  return `${head}<ul class="schema-list">${items}</ul>`;
}

function renderRows(rows: readonly SchemaRow[], side: "left" | "right"): string {
  if (rows.length === 0) {
    return `<li class="empty">Nothing here.</li>`;
  }
  const labels = side === "left" ? { only: "only in config", differs: "differs", same: "in sync" } : { only: "only in Appwrite", differs: "differs", same: "in sync" };
  return rows.map((row) => `<li data-state="${row.state}" data-depth="${row.depth}" style="margin-left:${row.depth * 18}px"><label><input type="checkbox" class="pick" value="${escapeAttr(row.id)}"${row.checkable ? "" : " disabled"}><span><strong>${escapeText(row.label)}</strong> <span class="state">${escapeText(row.hint)}</span></span></label><span class="state">${labels[row.state]}</span></li>`).join("");
}

export function renderDrill(title: string, model: DrillModel): string {
  const head = `<div class="card-head"><div class="card-tools"><button type="button" class="icon ghost" data-action="schemaBack" title="Back" aria-label="Back">←</button><h2>${escapeText(title)}</h2></div><div class="card-tools">${button("schemaRefresh", "Refresh")}</div></div>`;
  if (model.note && model.left.length + model.right.length === 0) {
    return `${head}<p class="empty">${escapeText(model.note)}</p>`;
  }
  const bar = (side: "left" | "right", filter: string): string => `<div class="schema-bar"><label class="check"><input type="checkbox" data-select-all="${side}"> Select all</label><button type="button" class="link filter" data-filter-side="${side}" aria-pressed="false" title="Show only the items that are not in sync">${filter}</button></div>`;
  return `${head}<div class="env-cols"><div class="env-col"><h3>Local (appwrite.config.json)</h3>${bar("left", "Only local")}<ul class="env-list" data-side="left">${renderRows(model.left, "left")}</ul></div><div class="env-mid"><button type="button" class="icon secondary" data-action="schemaApply" data-direction="push" title="Push the ticked items to Appwrite" aria-label="Push the ticked items to Appwrite">→</button><button type="button" class="icon secondary" data-action="schemaApply" data-direction="pull" title="Pull the ticked items from Appwrite into the config" aria-label="Pull the ticked items from Appwrite into the config">←</button></div><div class="env-col"><h3>Appwrite</h3>${bar("right", "Not in local")}<ul class="env-list" data-side="right">${renderRows(model.right, "right")}</ul></div></div><p class="hint">Tick items on either side. The right arrow makes Appwrite match the config (an item that only exists in Appwrite is deleted there). The left arrow makes the config match Appwrite (an item that only exists in the config is removed from it).</p>`;
}
