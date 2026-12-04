import { PROGRESS_STEPS, type ProgressStatus, type ProgressStepId } from "../../protocol.js";
import { el } from "./dom.js";
import type { WizardSession } from "./session.js";

const MARKERS: Record<ProgressStatus, string> = {
  pending: "·",
  active: "…",
  done: "✓",
  error: "!",
};

export function renderProgress(session: WizardSession): HTMLElement {
  if (session.phase === "loading") {
    return el("p", { text: "Loading wizard…", attrs: { role: "status" } });
  }
  const view = el("section");
  view.append(
    el("h1", { text: "Creating project" }),
    el("p", { className: "lede", text: session.form.projectName || "New project" }),
  );
  if (session.error) {
    view.append(el("div", { className: "banner error", text: session.error, attrs: { role: "alert" } }));
  }
  if (session.phase === "done") {
    view.append(el("div", { className: "banner", text: `Project opened: ${session.projectPath}`, attrs: { role: "status" } }));
  }
  const list = el("ol", { className: "steps" });
  PROGRESS_STEPS.forEach((step, index) => {
    list.append(renderStep(step.id, step.label, session.steps[step.id], index + 1));
  });
  view.append(list);
  const actions = el("div", { className: "actions" });
  if (session.phase === "running") {
    actions.append(el("button", {
      className: "secondary",
      text: "Cancel",
      attrs: { type: "button", "data-action": "cancel" },
    }));
  } else {
    actions.append(el("button", {
      className: "secondary",
      text: "Back to wizard",
      attrs: { type: "button", "data-action": "back" },
    }));
  }
  view.append(actions);
  return view;
}

function renderStep(
  id: ProgressStepId,
  label: string,
  state: WizardSession["steps"][ProgressStepId],
  index: number,
): HTMLElement {
  const item = el("li", { className: `step ${state.status}`, attrs: { "data-step": id } });
  const copy = el("div");
  copy.append(el("strong", { text: label }));
  if (state.message) {
    copy.append(el("p", { text: state.message }));
  }
  item.append(el("span", { className: "marker", text: state.status === "pending" ? String(index) : MARKERS[state.status] }), copy);
  return item;
}
