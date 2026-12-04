import { functionFrameworks, functionTemplatesForFramework, siteTemplatesForFramework } from "../../services/templateModel.js";
import { el, field } from "./dom.js";
import type { WizardSession } from "./session.js";

export function renderSiteChoices(session: WizardSession): HTMLElement {
  const templates = siteTemplatesForFramework(session.catalog.siteTemplates, session.form.sitePlatformKey);
  const selected = templates.find((template) => template.key === session.form.siteTemplateKey);
  return renderResourceBlock({
    title: "Site",
    skipLabel: "No",
    question: "Create a site?",
    enabledField: "siteEnabled",
    enabled: session.form.siteEnabled,
    methodField: "siteMethod",
    method: session.form.siteMethod,
    nameField: "siteName",
    name: session.form.siteName,
    idField: "siteId",
    id: session.form.siteId,
    templateField: "siteTemplateKey",
    templatePlaceholder: "Choose a site template",
    templateChoices: templates.map((template) => [template.key, template.name]),
    templateKey: session.form.siteTemplateKey,
    templateHint: selected?.tagline ?? "Files are pulled from the Appwrite catalog.",
    platformChoices: session.catalog.frameworks.map((framework) => [framework.key, framework.name]),
    platformField: "sitePlatformKey",
    platformKey: session.form.sitePlatformKey,
    repositoryField: "siteRepository",
    repository: session.form.siteRepository,
    domainField: "siteDomain",
    domain: session.form.siteDomain,
  });
}

export function renderFunctionChoices(session: WizardSession): HTMLElement {
  const templates = functionTemplatesForFramework(session.catalog.functionTemplates, session.form.functionFramework);
  const selected = templates.find((template) => template.id === session.form.functionTemplateKey);
  const runtimes = (selected?.runtimes ?? []).filter((runtime) => runtime.name.startsWith(`${session.form.functionFramework}-`) || runtime.name === session.form.functionFramework);
  return renderResourceBlock({
    title: "Function",
    skipLabel: "No",
    question: "Create a function?",
    enabledField: "functionEnabled",
    enabled: session.form.functionEnabled,
    methodField: "functionMethod",
    method: session.form.functionMethod,
    nameField: "functionName",
    name: session.form.functionName,
    idField: "functionId",
    id: session.form.functionId,
    templateField: "functionTemplateKey",
    templatePlaceholder: "Choose a function template",
    templateChoices: templates.map((template) => [template.id, template.name]),
    templateKey: session.form.functionTemplateKey,
    templateHint: selected?.tagline ?? "Files are pulled from the Appwrite catalog.",
    platformChoices: functionFrameworks(session.catalog.functionTemplates).map((framework) => [framework.key, framework.name]),
    platformField: "functionFramework",
    platformKey: session.form.functionFramework,
    runtimeChoices: runtimes.map((runtime) => [runtime.name, runtime.name]),
    runtimeField: "functionRuntime",
    runtime: session.form.functionRuntime,
    repositoryField: "functionRepository",
    repository: session.form.functionRepository,
    domainField: "functionDomain",
    domain: session.form.functionDomain,
  });
}

function renderResourceBlock(options: {
  title: string;
  skipLabel: string;
  question: string;
  enabledField: string;
  enabled: boolean;
  methodField: string;
  method: "template" | "empty" | "git";
  nameField: string;
  name: string;
  idField: string;
  id: string;
  templateField: string;
  templatePlaceholder: string;
  templateChoices: Array<[string, string]>;
  templateKey: string;
  templateHint: string;
  platformChoices?: Array<[string, string]>;
  platformField?: string;
  platformKey?: string;
  runtimeChoices?: Array<[string, string]>;
  runtimeField?: string;
  runtime?: string;
  repositoryField: string;
  repository: string;
  domainField: string;
  domain: string;
}): HTMLElement {
  const section = el("section", { className: "section" });
  section.append(el("h2", { text: options.question }));
  section.append(radios(options.enabledField, [
    ["no", options.skipLabel],
    ["yes", "Yes"],
  ], options.enabled ? "yes" : "no"));
  if (!options.enabled) {
    return section;
  }
  section.append(field("Name", textInput(options.nameField, options.name, "Defaults to the project name")));
  section.append(field("ID", textInput(options.idField, options.id, "Defaults to the project name")));
  section.append(field("Custom domain (optional)", textInput(options.domainField, options.domain, "app.example.com")));
  section.append(el("p", { className: "hint", text: "Attached after the push, so choose to push on the last step. Point a CNAME record for the domain at your Appwrite project's endpoint host first." }));
  section.append(el("hr", { className: "separator" }));
  const method = options.method === "empty" || options.method === "git" ? options.method : "template";
  section.append(radios(options.methodField, [
    ["template", "Create from a template"],
    ["empty", "Empty folder"],
    ["git", "Clone a Git repository"],
  ], method));
  if (method === "git") {
    section.append(field("Git-URL", textInput(options.repositoryField, options.repository, "https://github.com/owner/repo.git")));
    section.append(el("p", { className: "hint", text: "The repository is cloned into this site or function folder." }));
    return section;
  }
  if (method === "empty") {
    const folder = options.title === "Site" ? "sites" : "functions";
    section.append(el("p", { className: "hint", text: `Only the ${folder}/<id> folder is created.` }));
    return section;
  }
  if (method === "template") {
    if (options.platformField && options.platformChoices) {
      section.append(field("Framework", choiceSelect(options.platformField, "Choose a framework", options.platformChoices, options.platformKey ?? "")));
    }
    section.append(field("Template", choiceSelect(options.templateField, options.templatePlaceholder, options.templateChoices, options.templateKey)));
    section.append(el("p", { className: "hint", text: options.templateHint }));
    if (options.runtimeField && options.runtimeChoices) {
      section.append(field("Runtime", choiceSelect(options.runtimeField, "Choose a runtime", options.runtimeChoices, options.runtime ?? "")));
    }
  }
  return section;
}

function radios(name: string, choices: Array<[string, string]>, selected: string): HTMLElement {
  const group = el("fieldset", { className: "choices" });
  for (const [value, label] of choices) {
    const input = el("input", { attrs: { type: "radio", name, value, "data-field": name } });
    input.checked = value === selected;
    group.append(el("label", { className: "choice" }, input, label));
  }
  return group;
}

function textInput(id: string, value: string, placeholder: string): HTMLInputElement {
  const input = el("input", { attrs: { id, type: "text", "data-field": id, autocomplete: "off", spellcheck: "false" } });
  input.value = value;
  input.placeholder = placeholder;
  return input;
}

function choiceSelect(id: string, placeholder: string, choices: Array<[string, string]>, selected: string): HTMLSelectElement {
  const select = el("select", { attrs: { id, "data-field": id } });
  select.append(el("option", { text: placeholder, attrs: { value: "" } }));
  for (const [value, label] of choices) {
    const option = el("option", { text: label, attrs: { value } });
    option.selected = value === selected;
    select.append(option);
  }
  return select;
}

