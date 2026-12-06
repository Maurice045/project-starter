import type { AppwriteProjectSummary, GithubRepository } from "../../protocol.js";
import { banner, el, field, fixButton } from "./dom.js";
import { renderFunctionChoices, renderSiteChoices } from "./renderResource.js";
import type { WizardSession } from "./session.js";
import { appwriteReady, githubReady, usesGit, wizardScreens, wizardTitle, type WizardScreen } from "./wizardSteps.js";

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
  if (screen === "start") {
    return renderStart(session);
  }
  if (screen === "scan") {
    return renderScan(session);
  }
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
  if (screen === "user") {
    return renderUser(session);
  }
  if (screen === "push") {
    return renderPush(session);
  }
  return renderGit(session);
}

function renderUser(session: WizardSession): HTMLElement {
  const section = el("section", { className: "section" });
  section.append(el("h2", { text: "Add a first user to the project?" }));
  section.append(radios("userEnabled", [
    ["no", "No"],
    ["yes", "Yes"],
  ], session.form.userEnabled ? "yes" : "no"));
  if (!session.form.userEnabled) {
    return section;
  }
  section.append(field("Name", textInput("userName", session.form.userName, "Name of the user")));
  section.append(field("Email", textInput("userEmail", session.form.userEmail, "user@example.com")));
  section.append(el("p", {
    className: "hint",
    text: session.appwrite.accountName || session.appwrite.accountEmail
      ? "Name and email default to the Appwrite account that is signed in to the CLI."
      : "Enter the name and email of the user.",
  }));
  section.append(radios("userPasswordMode", [
    ["generate", "Generate a password"],
    ["enter", "Enter a password"],
  ], session.form.userGeneratePassword ? "generate" : "enter"));
  if (session.form.userGeneratePassword) {
    section.append(el("p", { className: "hint", text: "The generated password is shown on the last screen. Copy it then and change it after the first sign-in." }));
  } else {
    const password = el("input", { attrs: { id: "userPassword", type: "password", "data-field": "userPassword", autocomplete: "new-password", spellcheck: "false" } });
    password.value = session.userPassword;
    section.append(field("Password (at least 8 characters)", password));
  }
  return section;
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

const START_OPTIONS: Array<{ value: "scratch" | "appwrite" | "git" | "import"; title: string; text: string; icon: string }> = [
  { value: "scratch", title: "From scratch", text: "Create a new folder, and optionally a new Appwrite project, a site, a function, and a GitHub repository.", icon: "+" },
  { value: "appwrite", title: "From an Appwrite project", text: "Start from an existing Appwrite project. Its sites and functions are pulled into a new folder.", icon: "▲" },
  { value: "git", title: "From a Git repository", text: "Clone a repository. It is scanned for an Appwrite project and linked when it has one.", icon: "⎇" },
  { value: "import", title: "Existing local project", text: "Add a folder on this computer that already is a project, or scan a folder for projects.", icon: "▣" },
];

function renderStart(session: WizardSession): HTMLElement {
  const section = el("section", { className: "section" });
  section.append(el("p", { className: "hint", text: "How do you want to add a project?" }));
  const grid = el("div", { className: "start-grid", attrs: { role: "group", "aria-label": "How to start" } });
  const current = session.form.intent === "import" ? "import" : session.form.source;
  for (const option of START_OPTIONS) {
    const selected = session.startChosen && option.value === current;
    const card = el("button", {
      className: selected ? "start-card selected" : "start-card",
      attrs: { type: "button", "data-action": "startChoice", "data-value": option.value, "aria-pressed": String(selected) },
    });
    card.append(
      el("span", { className: "start-icon", text: option.icon, attrs: { "aria-hidden": "true" } }),
      el("strong", { text: option.title }),
      el("span", { className: "hint", text: option.text }),
    );
    grid.append(card);
  }
  section.append(grid);
  return section;
}

/** Adds the notice that an account is needed below a question that was answered with yes. */
function withSignInRequired(section: HTMLElement, name: string): HTMLElement {
  section.append(
    banner(`You are not signed in to ${name}. Sign in in the Accounts view (the user icon in the sidebar), then come back here.`, "error"),
    fixButton("Open Accounts", { "data-action": "openAccounts" }),
    fixButton("Refresh", { "data-action": name === "Appwrite" ? "refreshAppwrite" : "refreshGithub" }),
  );
  return section;
}

function renderFoundProjects(session: WizardSession): HTMLElement {
  const section = el("section", { className: "section" });
  const found = session.found;
  if (!found || found.root !== session.form.rootFolder.trim()) {
    section.append(el("p", { className: "hint", text: "Scanning the folder…", attrs: { role: "status" } }));
    return section;
  }
  section.append(el("p", { className: "hint", text: `${found.projects.length} project(s) found in ${found.root}. Folders with a Git repository or an appwrite.config.json count as a project.` }));
  const list = el("ul", { className: "scan-list" });
  for (const project of found.projects) {
    const box = el("input", { attrs: { type: "checkbox", "data-field": "foundProject", value: project.path, id: `found-${project.path}` } });
    box.checked = session.selected.includes(project.path);
    const kinds = [project.git.found ? "Git" : "", project.appwrite.found ? "Appwrite" : ""].filter((kind) => kind.length > 0).join(" + ");
    const item = el("li", { className: "scan-row found" });
    item.append(
      el("label", { className: "check" }, box, `${project.name} · ${kinds}`),
      el("p", { className: "hint", text: project.path }),
    );
    if (project.appwrite.error) {
      item.append(el("p", { className: "hint warn", text: project.appwrite.error }));
    }
    list.append(item);
  }
  section.append(list);
  if (session.importState.status === "error") {
    section.append(banner(session.importState.message || "The projects could not be added.", "error"));
  }
  if (session.importState.status === "done") {
    section.append(banner("The projects were added to the Projects list.", "info"));
  }
  return section;
}

function renderScan(session: WizardSession): HTMLElement {
  if (session.importMode === "scan") {
    return renderFoundProjects(session);
  }
  const section = el("section", { className: "section" });
  const scan = session.scan;
  if (!scan || scan.path !== session.form.rootFolder.trim()) {
    section.append(el("p", { className: "hint", text: "Scanning the folder…", attrs: { role: "status" } }));
    return section;
  }
  section.append(el("p", { className: "hint", text: scan.path }));
  const rows = el("ul", { className: "scan-list" });
  const git = scan.git;
  rows.append(scanRow(
    git.found,
    git.found ? "Git repository found" : "No Git repository found",
    git.found ? [git.remote ? `Remote: ${git.remote}` : "No remote origin", git.branch ? `Branch: ${git.branch}` : ""] : ["The project is added without a repository."],
  ));
  const appwrite = scan.appwrite;
  rows.append(scanRow(
    appwrite.found && !appwrite.error,
    appwrite.found ? "appwrite.config.json found" : "No appwrite.config.json found",
    appwrite.error
      ? [appwrite.error]
      : appwrite.found
        ? [
          appwrite.projectId ? `Project: ${appwrite.projectName || appwrite.projectId} (${appwrite.projectId})` : "No project id in the file",
          appwrite.endpoint ? `Endpoint: ${appwrite.endpoint}` : "",
          `${appwrite.sites} site(s), ${appwrite.functions} function(s)`,
        ]
        : ["The project is added without an Appwrite link."],
  ));
  section.append(rows);
  if (session.importState.status === "error") {
    section.append(banner(session.importState.message || "The project could not be added.", "error"));
  }
  if (session.importState.status === "done") {
    section.append(banner("The project was added to the Projects list.", "info"));
  }
  return section;
}

function scanRow(found: boolean, title: string, details: string[]): HTMLElement {
  const item = el("li", { className: found ? "scan-row found" : "scan-row missing" });
  item.append(el("strong", { text: `${found ? "✓" : "–"} ${title}` }));
  for (const detail of details.filter((line) => line.length > 0)) {
    item.append(el("p", { className: "hint", text: detail }));
  }
  return item;
}

function renderProject(session: WizardSession): HTMLElement {
  const section = el("section", { className: "section" });
  if (session.form.intent === "import") {
    const folder = textInput("rootFolder", session.form.rootFolder);
    const browse = el("button", { className: "secondary", text: "Choose folder", attrs: { type: "button", "data-action": "pickFolder" } });
    section.append(field("Project folder", el("div", { className: "row" }, folder, browse)));
    section.append(el("p", {
      className: "hint",
      text: session.validation?.code === "root-missing"
        ? "The folder does not exist."
        : "The folder is scanned for a Git repository and an appwrite.config.json.",
    }));
    section.append(el("p", { className: "hint", text: "Or search the folder for all projects it contains:" }), fixButton("Scan folder for existing projects", { "data-action": "scanProjects" }));
    return section;
  }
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
  if (session.form.intent === "create" && session.form.source === "scratch") {
    section.append(el("div", { className: "toggles" },
      toggle("useAppwrite", "Add Appwrite", session.form.useAppwrite),
      toggle("useGit", "Add GitHub", session.form.useGit)));
  }
  return section;
}

function toggle(name: string, label: string, on: boolean): HTMLElement {
  const input = el("input", { attrs: { type: "checkbox", role: "switch", "data-field": name } });
  input.checked = on;
  return el("label", { className: "toggle" }, input, el("span", { className: "track" }), el("span", { text: label }));
}

function renderAppwrite(session: WizardSession): HTMLElement {
  const section = el("section", { className: "section" });
  section.append(el("h2", { text: "Appwrite-project" }));
  const fromAppwrite = session.form.source === "appwrite";
  if (!appwriteReady(session)) {
    return withSignInRequired(section, "Appwrite");
  }
  if (!fromAppwrite) {
    section.append(radios("appwriteMode", [
      ["new", "New Appwrite project"],
      ["existing", "Existing Appwrite project"],
    ], session.form.appwriteMode));
  } else {
    section.append(el("p", { className: "hint", text: "Choose the project to start from. Its sites and functions are pulled into the new folder." }));
  }
  if (session.form.appwriteMode === "new" && !fromAppwrite) {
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
  if (session.form.source === "appwrite") {
    section.append(el("h2", { text: "Create a GitHub repository for it?" }));
    section.append(radios("useGit", [
      ["no", "No"],
      ["yes", "Yes, create a new repository and push the pulled project"],
    ], session.form.useGit ? "yes" : "no"));
    if (!session.form.useGit) {
      return section;
    }
  }
  if (!githubReady(session)) {
    return withSignInRequired(section, "GitHub");
  }
  const fixedMode = session.form.source !== "scratch";
  const mode = session.form.source === "git" ? "clone" : session.form.source === "appwrite" ? "new" : session.form.gitMode;
  if (!fixedMode) {
    section.append(radios("gitMode", [
      ["new", "Create a new GitHub repository"],
      ["clone", "Clone an existing repository"],
    ], session.form.gitMode === "clone" ? "clone" : "new"));
  }
  if (mode !== "clone") {
    section.append(field("Owner", ownerSelect(session)));
    section.append(field("Repository name", textInput("repoName", session.form.repoName, session.form.projectName || "repository")));
    section.append(field("Visibility", visibilitySelect(session.form.visibility)));
  } else {
    section.append(field("Existing repository", repoSelect(session)));
    section.append(field("Clone-URL", textInput("remoteUrl", session.form.remoteUrl, "git@github.com:owner/repo.git")));
    if (session.form.source === "git") {
      section.append(renderRepoScan(session));
    }
  }
  if (usesGit(session)) {
    section.append(el("button", {
      className: "secondary",
      text: "Refresh GitHub",
      attrs: { type: "button", "data-action": "refreshGithub" },
    }));
  }
  return section;
}

function renderRepoScan(session: WizardSession): HTMLElement {
  const box = el("div", { className: "scan-row" });
  const url = session.form.remoteUrl.trim();
  const scan = session.repoScan;
  if (!url) {
    box.append(el("p", { className: "hint", text: "Choose a repository to scan it for an Appwrite project." }));
    return box;
  }
  if (!scan || scan.repo !== url) {
    box.append(el("p", { className: "hint", text: "Scanning the repository…", attrs: { role: "status" } }));
    return box;
  }
  if (scan.status === "found") {
    box.append(
      el("strong", { text: "✓ appwrite.config.json found" }),
      el("p", { className: "hint", text: scan.projectId ? `Project: ${scan.projectName || scan.projectId} (${scan.projectId})` : "No project id in the file." }),
      el("p", { className: "hint", text: [scan.endpoint ? `Endpoint: ${scan.endpoint}` : "", `${scan.sites} site(s), ${scan.functions} function(s)`].filter((part) => part).join(" · ") }),
    );
  } else if (scan.status === "none") {
    box.append(el("strong", { text: "– No appwrite.config.json in the repository" }), el("p", { className: "hint", text: "It is added as a plain Git project." }));
  } else {
    box.append(el("p", { className: "hint", text: scan.message || "The repository is scanned after cloning." }));
  }
  if (scan.message && scan.status !== "unknown") {
    box.append(el("p", { className: "hint warn", text: scan.message }));
  }
  return box;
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
      text: session.form.intent === "import"
        ? (session.importMode === "scan" ? `Add ${session.selected.length} project(s)` : "Add project")
        : session.form.intent === "add"
        ? (session.form.addKind === "function" ? "Add function" : "Add site")
        : "Create project",
      attrs: { type: "button", "data-action": session.form.intent === "import" ? "importProject" : "create", id: "createButton" },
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

function endpointLine(endpoint: string, fallback: string): string {
  return endpoint ? `${fallback} Endpoint: ${endpoint}` : fallback;
}

export function selectedProject(session: WizardSession): AppwriteProjectSummary | undefined {
  return session.appwrite.projects.find((project) => project.id === session.form.existingProjectId);
}
