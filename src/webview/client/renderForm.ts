import type { AppwriteProjectSummary, GithubRepository } from "../../protocol.js";
import { isCloudEndpoint } from "../../services/endpoint.js";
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
  const status = cliStatus(session, "appwrite");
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
  const status = cliStatus(session, "github");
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

function cliStatus(session: WizardSession, cli: "appwrite" | "github"): HTMLElement | undefined {
  const snapshot = session.appwrite;
  const installed = cli === "appwrite" ? snapshot.installed : session.github.installed;
  const loggedIn = cli === "appwrite" ? snapshot.loggedIn : session.github.loggedIn;
  const message = cli === "appwrite" ? snapshot.message : session.github.message;
  const accountName = cli === "appwrite"
    ? snapshot.accountName
    : session.github.accounts.find((account) => account.kind === "user")?.login ?? "";
  const name = cli === "appwrite" ? "Appwrite" : "GitHub";
  const wrapper = el("div", {});
  if (!installed) {
    wrapper.append(
      banner(message || "CLI status is unknown.", "error"),
      fixButton(`Install ${name} CLI`, { "data-action": "fix", "data-fix": `${cli}Install` }),
      el("p", { className: "hint", text: "A terminal opens for this. When it finishes the status refreshes by itself; otherwise use Refresh." }),
    );
    return wrapper;
  }
  const login = session.login[cli];
  if (!loggedIn) {
    wrapper.append(banner(message || "CLI status is unknown.", "error"));
  } else if (cli === "appwrite") {
    const who = accountName ? `Signed in as ${accountName}` : "Signed in";
    wrapper.append(banner(snapshot.endpoint ? `${who} on ${snapshot.endpoint}.` : `${who}.`, "info"));
  } else {
    wrapper.append(banner(accountName ? `Signed in to github.com as ${accountName}.` : "Signed in to github.com.", "info"));
  }
  if (login.status === "waiting") {
    wrapper.append(loginWaiting(cli, login));
  } else {
    if (login.status === "error") {
      wrapper.append(banner(login.message || "Sign-in failed.", "error"));
    }
    if (cli === "appwrite") {
      wrapper.append(appwriteLoginForm(session, loggedIn));
    } else {
      wrapper.append(fixButton(loggedIn ? `Sign in with another ${name} account` : `Sign in to ${name}`, { "data-action": "login", "data-fix": cli }));
    }
  }
  return wrapper.childElementCount > 0 ? wrapper : undefined;
}

function appwriteLoginForm(session: WizardSession, loggedIn: boolean): HTMLElement {
  const form = session.loginForm;
  const cloud = isCloudEndpoint(form.endpoint);
  const box = el("div", { className: "login-box" });
  box.append(
    field("Appwrite endpoint", loginInput("loginEndpoint", form.endpoint, "https://cloud.appwrite.io/v1 (Appwrite Cloud)")),
    el("p", {
      className: "hint",
      text: cloud
        ? "Appwrite Cloud signs in through your browser. For a self-hosted instance, enter its endpoint, for example https://appwrite.example.com/v1."
        : "Self-hosted instance: sign in with the email and password of your Appwrite account.",
    }),
  );
  if (!cloud) {
    box.append(
      field("Email", loginInput("loginEmail", form.email, "you@example.com")),
      field("Password", loginInput("loginPassword", form.password, form.passwordSaved ? "Saved password is used when this stays empty" : "", "password")),
      field("MFA factor (only when MFA is on)", mfaSelect(form.mfa)),
    );
    if (form.mfa) {
      box.append(field("MFA code", loginInput("loginCode", form.code, "123456")));
    }
    const checkbox = el("input", { attrs: { type: "checkbox", "data-field": "loginSelfSigned", id: "loginSelfSigned" } });
    checkbox.checked = form.selfSigned;
    box.append(el("label", { className: "check" }, checkbox, "Accept a self-signed certificate"));
  }
  const remember = el("input", { attrs: { type: "checkbox", "data-field": "loginRemember", id: "loginRemember" } });
  remember.checked = form.remember;
  box.append(el("label", { className: "check" }, remember, cloud ? "Remember the endpoint" : "Remember these details (the password is kept in your system keychain)"));
  const name = cloud ? "Appwrite Cloud" : "this instance";
  box.append(fixButton(
    cloud ? (loggedIn ? "Sign in with another account in your browser" : "Sign in with your browser") : (loggedIn ? `Sign in to ${name} with another account` : `Sign in to ${name}`),
    { "data-action": "login", "data-fix": "appwrite" },
  ));
  if (form.hasSavedDetails || form.passwordSaved) {
    box.append(fixButton("Forget saved details", { "data-action": "loginForget" }));
  }
  return box;
}

function loginInput(id: string, value: string, placeholder: string, type = "text"): HTMLInputElement {
  const input = el("input", { attrs: { id, type, "data-field": id, autocomplete: type === "password" ? "off" : "off", spellcheck: "false" } });
  input.value = value;
  if (placeholder) {
    input.placeholder = placeholder;
  }
  return input;
}

function mfaSelect(selected: string): HTMLSelectElement {
  const select = el("select", { attrs: { id: "loginMfa", "data-field": "loginMfa" } });
  for (const [value, label] of [["", "No MFA"], ["totp", "Authenticator app"], ["email", "Email code"], ["phone", "SMS code"], ["recoveryCode", "Recovery code"]] as const) {
    const option = el("option", { text: label, attrs: { value } });
    option.selected = value === selected;
    select.append(option);
  }
  return select;
}

function loginWaiting(cli: "appwrite" | "github", login: WizardSession["login"]["appwrite"]): HTMLElement {
  const box = el("div", { className: "login-box", attrs: { role: "status" } });
  if (!login.code) {
    box.append(el("p", { className: "hint", text: "Starting the sign-in…" }));
  } else {
    box.append(
      el("p", { className: "hint", text: "Confirm this code in your browser. The page was opened for you." }),
      el("p", { className: "login-code", text: login.code }),
      fixButton("Open the page again", { "data-action": "loginOpen", "data-fix": cli }),
    );
  }
  box.append(
    el("p", { className: "hint", text: "Waiting for you to finish in the browser…" }),
    fixButton("Cancel", { "data-action": "loginCancel", "data-fix": cli }),
  );
  return box;
}

function endpointLine(endpoint: string, fallback: string): string {
  return endpoint ? `${fallback} Endpoint: ${endpoint}` : fallback;
}

export function selectedProject(session: WizardSession): AppwriteProjectSummary | undefined {
  return session.appwrite.projects.find((project) => project.id === session.form.existingProjectId);
}
