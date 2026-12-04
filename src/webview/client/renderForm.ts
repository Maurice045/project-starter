import type { AppwriteProjectSummary, GithubRepository } from "../../protocol.js";
import { banner, el, field } from "./dom.js";
import { renderFunctionChoices, renderSiteChoices } from "./renderResource.js";
import type { WizardSession } from "./session.js";
import { wizardScreens, wizardTitle, type WizardScreen } from "./wizardSteps.js";

export function renderForm(session: WizardSession): HTMLElement {
  const view = el("form", { attrs: { id: "wizard-form" } });
  view.append(
    el("h1", { text: "Project Starter: for Appwrite & Github Projects" }),
    renderStepHeader(session),
    renderScreen(session, currentScreen(session)),
    renderFooter(session),
  );
  return view;
}

function currentScreen(session: WizardSession): WizardScreen {
  const screens = wizardScreens(session);
  const index = Math.min(session.screenIndex, screens.length - 1);
  return screens[index] ?? "project";
}

function renderStepHeader(session: WizardSession): HTMLElement {
  const screens = wizardScreens(session);
  const index = Math.min(session.screenIndex, screens.length - 1);
  const screen = screens[index] ?? "project";
  const header = el("div", { className: "stepper" });
  header.append(el("p", { className: "lede", text: `Step ${index + 1} of ${screens.length}` }));
  const list = el("ol", { className: "step-track" });
  screens.forEach((item, itemIndex) => {
    const marker = el("li", {
      className: itemIndex === index ? "current" : itemIndex < index ? "done" : "",
      text: wizardTitle(item),
    });
    list.append(marker);
  });
  header.append(list, el("h2", { text: wizardTitle(screen) }));
  return header;
}

function renderScreen(session: WizardSession, screen: WizardScreen): HTMLElement {
  if (screen === "project") {
    return renderProject(session);
  }
  if (screen === "appwrite") {
    return renderAppwrite(session);
  }
  if (screen === "site") {
    return renderSiteChoices(session);
  }
  if (screen === "function") {
    return renderFunctionChoices(session);
  }
  if (screen === "push") {
    return renderPush(session);
  }
  return renderGit(session);
}

function renderPush(session: WizardSession): HTMLElement {
  const section = el("section", { className: "section" });
  section.append(el("h2", { text: "Push to Appwrite" }));
  section.append(el("p", {
    className: "hint",
    text: "Every check is green. Should the created sites and functions be pushed to Appwrite?",
  }));
  section.append(radios("pushResources", [
    ["no", "No"],
    ["yes", "Yes, push"],
  ], session.form.pushResources ? "yes" : "no"));
  return section;
}

function renderProject(session: WizardSession): HTMLElement {
  const section = el("section", { className: "section" });
  const root = textInput("rootFolder", session.form.rootFolder);
  if (session.form.intent === "add") {
    root.readOnly = true;
  }
  const browse = el("button", {
    className: "secondary",
    text: "Choose folder",
    attrs: { type: "button", "data-action": "pickFolder" },
  });
  const name = textInput("projectName", session.form.projectName, "my-project");
  section.append(el("h2", { text: "Project" }));
  const rootField = field("Parent folder", el("div", { className: "row" }, root, browse));
  const rootLabel = rootField.querySelector("label");
  if (rootLabel instanceof HTMLLabelElement) {
    rootLabel.htmlFor = "rootFolder";
  }
  if (session.form.intent === "create") {
    section.append(rootField);
  } else {
    section.append(field("Project folder", root));
  }
  const hint = nameHint(session);
  const nameField = field("Project name", name, hint);
  if (session.form.intent === "add") {
    name.readOnly = true;
  }
  section.append(nameField);
  if (session.form.intent === "create") {
    section.append(el("h2", { text: "Connect Appwrite?" }));
    section.append(radios("useAppwrite", [
      ["no", "No"],
      ["yes", "Yes, create or connect"],
    ], session.form.useAppwrite ? "yes" : "no"));
    section.append(el("h2", { text: "Connect a Git repository?" }));
    section.append(radios("useGit", [
      ["no", "No"],
      ["yes", "Yes, create or clone"],
    ], session.form.useGit ? "yes" : "no"));
  }
  return section;
}

function renderAppwrite(session: WizardSession): HTMLElement {
  const section = el("section", { className: "section" });
  section.append(el("h2", { text: "Appwrite-project" }));
  const status = cliStatus(session.appwrite.installed, session.appwrite.loggedIn, session.appwrite.message, session.appwrite.accountName, "appwrite");
  if (status) {
    section.append(status);
  }
  section.append(radios("appwriteMode", [
    ["new", "New Appwrite project"],
    ["existing", "Existing Appwrite project"],
  ], session.form.appwriteMode));
  if (session.form.appwriteMode === "new") {
    section.append(field("Organization", organizationSelect(session)));
    section.append(field("Name", textInput("appwriteProjectName", session.form.appwriteProjectName, "Defaults to the project name")));
    section.append(field("ID", textInput("appwriteProjectId", session.form.appwriteProjectId, "Defaults to the project name")));
    section.append(el("p", {
      className: "hint",
      text: endpointLine(session.appwrite.endpoint, "Name and ID default to the project name."),
    }));
  } else {
    section.append(field("Project", projectSelect(session)));
  }
  section.append(el("button", {
    className: "secondary",
    text: "Refresh Appwrite",
    attrs: { type: "button", "data-action": "refreshAppwrite" },
  }));
  return section;
}

function renderGit(session: WizardSession): HTMLElement {
  const section = el("section", { className: "section" });
  section.append(el("h2", { text: "Git-repository" }));
  const status = cliStatus(session.github.installed, session.github.loggedIn, session.github.message, "", "github");
  if (status) {
    section.append(status);
  }
  section.append(radios("gitMode", [
    ["new", "Create a new GitHub repository"],
    ["clone", "Clone an existing repository"],
  ], session.form.gitMode === "clone" ? "clone" : "new"));
  if (session.form.gitMode !== "clone") {
    section.append(field("Owner", ownerSelect(session)));
    section.append(field("Repository name", textInput("repoName", session.form.repoName, session.form.projectName || "repository")));
    section.append(field("Visibility", visibilitySelect(session.form.visibility)));
  } else {
    section.append(field("Existing repository", repoSelect(session)));
    section.append(field("Clone-URL", textInput("remoteUrl", session.form.remoteUrl, "git@github.com:owner/repo.git")));
  }
  if (session.form.useGit) {
    section.append(el("button", {
      className: "secondary",
      text: "Refresh GitHub",
      attrs: { type: "button", "data-action": "refreshGithub" },
    }));
  }
  return section;
}

function renderFooter(session: WizardSession): HTMLElement {
  const screens = wizardScreens(session);
  const index = Math.min(session.screenIndex, screens.length - 1);
  const last = index >= screens.length - 1;
  const footer = el("div", { className: "actions" });
  const previous = el("button", {
    className: "secondary",
    text: "Previous",
    attrs: { type: "button", "data-action": "previous" },
  });
  previous.disabled = index === 0;
  footer.append(previous);
  if (last) {
    const create = el("button", {
      text: session.form.intent === "add"
        ? (session.form.addKind === "function" ? "Add function" : "Add site")
        : "Create project",
      attrs: { type: "button", "data-action": "create", id: "createButton" },
    });
    create.disabled = session.blockReason.length > 0;
    footer.append(create);
  } else {
    const next = el("button", {
      text: "Next",
      attrs: { type: "button", "data-action": "next", id: "nextButton" },
    });
    next.disabled = session.blockReason.length > 0;
    footer.append(next);
  }
  if (session.blockReason) {
    footer.append(el("span", { className: "hint", text: session.blockReason }));
  }
  return footer;
}

function textInput(id: string, value: string, placeholder = ""): HTMLInputElement {
  const input = el("input", {
    attrs: {
      id,
      type: "text",
      "data-field": id,
      autocomplete: "off",
      spellcheck: "false",
    },
  });
  input.value = value;
  if (placeholder) {
    input.placeholder = placeholder;
  }
  return input;
}

function nameHint(session: WizardSession): HTMLElement {
  const validation = session.validation;
  if (!validation || session.form.projectName.trim().length === 0) {
    return el("p", { className: "hint", text: "Slug, at most 36 characters. This also becomes the folder name." });
  }
  const message = el("p", {
    className: validation.code === "ok" || validation.code === "exists-empty" ? "hint ok" : validation.code === "exists" ? "hint warn" : "hint error",
    text: validation.message,
  });
  const fix = nameFix(session, validation.code);
  if (!fix) {
    return message;
  }
  return el("div", {}, message, fix);
}

function nameFix(session: WizardSession, code: string): HTMLElement | undefined {
  if (session.form.intent === "add") {
    return undefined;
  }
  if (code === "format" || code === "length") {
    return fixButton("Fix the name", { "data-action": "fixName" });
  }
  if (code === "exists") {
    return fixButton("Use a free name", { "data-action": "fix", "data-fix": "freeName" });
  }
  if (code === "root-missing") {
    return fixButton("Create the folder", { "data-action": "fix", "data-fix": "createRoot" });
  }
  return undefined;
}

function fixButton(text: string, attrs: Record<string, string>): HTMLElement {
  return el("button", { className: "secondary fix", text, attrs: { type: "button", ...attrs } });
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

function organizationSelect(session: WizardSession): HTMLSelectElement {
  const select = el("select", { attrs: { id: "organizationId", "data-field": "organizationId" } });
  select.append(el("option", { text: "Choose an organization", attrs: { value: "" } }));
  for (const organization of session.appwrite.organizations) {
    const option = el("option", { text: organization.name, attrs: { value: organization.id } });
    option.selected = organization.id === session.form.organizationId;
    select.append(option);
  }
  select.disabled = !session.appwrite.loggedIn;
  return select;
}

function projectSelect(session: WizardSession): HTMLSelectElement {
  const select = el("select", { attrs: { id: "existingProjectId", "data-field": "existingProjectId" } });
  select.append(el("option", { text: "Choose a project", attrs: { value: "" } }));
  for (const project of session.appwrite.projects) {
    const label = project.organizationName ? `${project.name} (${project.organizationName})` : project.name;
    const option = el("option", { text: label, attrs: { value: project.id } });
    option.selected = project.id === session.form.existingProjectId;
    select.append(option);
  }
  select.disabled = !session.appwrite.loggedIn;
  return select;
}

function ownerSelect(session: WizardSession): HTMLSelectElement {
  const select = el("select", { attrs: { id: "gitOwner", "data-field": "gitOwner" } });
  select.append(el("option", { text: "Choose an account", attrs: { value: "" } }));
  for (const account of session.github.accounts) {
    const label = account.kind === "user" ? `${account.login} (personal)` : account.login;
    const option = el("option", { text: label, attrs: { value: account.login } });
    option.selected = account.login === session.form.gitOwner;
    select.append(option);
  }
  select.disabled = !session.github.loggedIn;
  return select;
}

function visibilitySelect(visibility: WizardSession["form"]["visibility"]): HTMLSelectElement {
  const select = el("select", { attrs: { id: "visibility", "data-field": "visibility" } });
  for (const [value, label] of [["private", "Private"], ["public", "Public"]] as const) {
    const option = el("option", { text: label, attrs: { value } });
    option.selected = value === visibility;
    select.append(option);
  }
  return select;
}

function repoSelect(session: WizardSession): HTMLSelectElement {
  const select = el("select", { attrs: { id: "repoPick", "data-action": "pickRepo" } });
  select.append(el("option", { text: "Choose a repository or paste a URL", attrs: { value: "" } }));
  for (const repo of session.github.repos) {
    select.append(repoOption(repo, session.form.remoteUrl));
  }
  select.disabled = !session.github.loggedIn;
  return select;
}

function repoOption(repo: GithubRepository, remoteUrl: string): HTMLOptionElement {
  const option = el("option", { text: repo.nameWithOwner, attrs: { value: repo.sshUrl } });
  option.selected = repo.sshUrl === remoteUrl;
  return option;
}

function cliStatus(installed: boolean, loggedIn: boolean, message: string, accountName: string, cli: "appwrite" | "github"): HTMLElement | undefined {
  if (!installed || !loggedIn) {
    const label = cli === "appwrite" ? "Appwrite CLI" : "GitHub CLI";
    const fix = installed
      ? fixButton(`Sign in to ${cli === "appwrite" ? "Appwrite" : "GitHub"}`, { "data-action": "fix", "data-fix": `${cli}Login` })
      : fixButton(`Install ${label}`, { "data-action": "fix", "data-fix": `${cli}Install` });
    return el("div", {}, banner(message || "CLI status is unknown.", "error"), fix, el("p", {
      className: "hint",
      text: "A terminal opens for this. When it finishes the status refreshes by itself; otherwise use Refresh.",
    }));
  }
  if (accountName) {
    return banner(`Signed in as ${accountName}.`, "info");
  }
  return undefined;
}

function endpointLine(endpoint: string, fallback: string): string {
  return endpoint ? `${fallback} Endpoint: ${endpoint}` : fallback;
}

export function selectedProject(session: WizardSession): AppwriteProjectSummary | undefined {
  return session.appwrite.projects.find((project) => project.id === session.form.existingProjectId);
}
