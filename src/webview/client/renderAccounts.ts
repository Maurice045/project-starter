import type { AppwriteSession, GithubLogin } from "../../protocol.js";
import { banner, el, field, fixButton } from "./dom.js";
import type { LoginState, WizardSession } from "./session.js";

type Cli = "appwrite" | "github";

/** The Accounts view: which account each CLI is signed in with, with switching and signing in. */
export function renderAccounts(session: WizardSession): HTMLElement {
  const section = el("section", { className: "section" });
  section.append(
    el("h1", { text: "Accounts" }),
    el("p", { className: "hint", text: "The wizard, the project details and the change alerts use the accounts below. Check them, switch, or sign in to another one." }),
    renderGithubCard(session),
    renderAppwriteCard(session),
  );
  return section;
}

function card(title: string): HTMLElement {
  const box = el("div", { className: "account-card" });
  box.append(el("h3", { text: title }));
  return box;
}

function notInstalled(box: HTMLElement, name: string, cli: Cli, message: string): HTMLElement {
  box.append(
    banner(message || "CLI status is unknown.", "error"),
    fixButton(`Install ${name} CLI`, { "data-action": "fix", "data-fix": `${cli}Install` }),
    el("p", { className: "hint", text: "A terminal opens for this. When it finishes the status refreshes by itself; otherwise use Refresh." }),
    fixButton("Refresh", { "data-action": cli === "appwrite" ? "refreshAppwrite" : "refreshGithub" }),
  );
  return box;
}

function renderGithubCard(session: WizardSession): HTMLElement {
  const box = card("GitHub");
  const github = session.github;
  if (!github.installed) {
    return notInstalled(box, "GitHub", "github", github.message);
  }
  const active = github.logins.find((item) => item.active)?.login
    ?? github.accounts.find((account) => account.kind === "user")?.login ?? "";
  box.append(github.loggedIn
    ? banner(active ? `Signed in to github.com as ${active}.` : "Signed in to github.com.", "info")
    : banner(github.message || "Not signed in to GitHub.", "error"));
  const current = github.logins.find((item) => item.active);
  if (current) {
    box.append(accountRow(`${githubLabel(current)} · active`, undefined, undefined, { "data-action": "logout", "data-fix": "github", "data-login": current.login }));
  }
  const others = github.logins.filter((item) => !item.active);
  box.append(...others.map((item) => accountRow(
    githubLabel(item),
    { "data-action": "switch", "data-fix": "github", "data-login": item.login },
    undefined,
    { "data-action": "logout", "data-fix": "github", "data-login": item.login },
  )));
  return appendLoginActions(session, box, "github", github.loggedIn);
}

function githubLabel(item: GithubLogin): string {
  return `${item.login} · ${item.host}`;
}

function renderAppwriteCard(session: WizardSession): HTMLElement {
  const box = card("Appwrite");
  const appwrite = session.appwrite;
  if (!appwrite.installed) {
    return notInstalled(box, "Appwrite", "appwrite", appwrite.message);
  }
  if (appwrite.loggedIn) {
    const who = appwrite.accountEmail || appwrite.accountName || "an account";
    box.append(banner(`Signed in as ${who} on ${appwrite.endpoint || "an unknown endpoint"}.`, "info"));
  } else {
    box.append(banner(appwrite.message || "Not signed in to Appwrite.", "error"));
  }
  const active = appwrite.sessions.find((item) => item.active);
  if (appwrite.loggedIn && active) {
    box.append(accountRow(`${active.email || "account"} · ${active.endpoint}${aliasText(active)} · active`, undefined, undefined, {
      "data-action": "logout", "data-fix": "appwrite", "data-endpoint": active.endpoint, "data-email": active.email,
    }, {
      "data-action": "deleteAccount", "data-fix": "appwrite", "data-endpoint": active.endpoint, "data-email": active.email,
    }));
  }
  const others = otherAppwriteAccounts(session);
  if (others.length > 0) {
    box.append(el("h4", { text: "Switch to" }));
    for (const item of others) {
      const attrs: Record<string, string> = { "data-action": "switch", "data-fix": "appwrite", "data-endpoint": item.endpoint, "data-email": item.email };
      const saved = session.connections.some((connection) => connection.endpoint === item.endpoint && connection.email === item.email);
      const live = appwrite.sessions.some((entry) => entry.endpoint === item.endpoint && entry.email === item.email);
      box.append(accountRow(`${item.email || "account"} · ${item.endpoint}${aliasText(item)}${saved ? " · saved" : ""}`, attrs, saved ? {
        "data-action": "forgetConnection", "data-endpoint": item.endpoint, "data-email": item.email,
      } : undefined, live ? {
        "data-action": "logout", "data-fix": "appwrite", "data-endpoint": item.endpoint, "data-email": item.email,
      } : undefined, live ? {
        "data-action": "deleteAccount", "data-fix": "appwrite", "data-endpoint": item.endpoint, "data-email": item.email,
      } : undefined));
    }
  }
  return appendLoginActions(session, box, "appwrite", appwrite.loggedIn);
}

/** " (also: host, host)" for the other endpoints of the same Appwrite instance. */
function aliasText(item: AppwriteSession): string {
  const hosts = (item.aliases ?? []).map((alias) => alias.replace(/^https?:\/\//, "").replace(/\/v1\/?$/, ""));
  return hosts.length > 0 ? ` (also: ${hosts.join(", ")})` : "";
}

/** CLI sessions plus saved self-hosted connections that have no live CLI session, minus the active account. */
function otherAppwriteAccounts(session: WizardSession): AppwriteSession[] {
  const seen = new Set<string>();
  const result: AppwriteSession[] = [];
  const key = (endpoint: string, email: string): string => `${endpoint.replace(/\/+$/, "").toLowerCase()}|${email.toLowerCase()}`;
  for (const item of session.appwrite.sessions) {
    seen.add(key(item.endpoint, item.email));
    for (const alias of item.aliases ?? []) {
      seen.add(key(alias, item.email));
    }
    if (!(item.active && session.appwrite.loggedIn)) {
      result.push(item);
    }
  }
  for (const item of session.connections) {
    if (!seen.has(key(item.endpoint, item.email))) {
      result.push({ endpoint: item.endpoint, email: item.email, active: false });
    }
  }
  return result;
}

function accountRow(
  label: string,
  switchAttrs?: Record<string, string>,
  forgetAttrs?: Record<string, string>,
  logoutAttrs?: Record<string, string>,
  deleteAttrs?: Record<string, string>,
): HTMLElement {
  const row = el("div", { className: "account-row" }, el("span", { className: "account-label", text: label }));
  if (switchAttrs) {
    row.append(fixButton("Switch", switchAttrs));
  }
  if (forgetAttrs) {
    row.append(fixButton("Forget", forgetAttrs));
  }
  if (logoutAttrs) {
    row.append(fixButton("Sign out", logoutAttrs));
  }
  if (deleteAttrs) {
    row.append(fixButton("Delete", deleteAttrs));
  }
  return row;
}

function appendLoginActions(session: WizardSession, box: HTMLElement, cli: Cli, loggedIn: boolean): HTMLElement {
  const login = session.login[cli];
  if (login.status === "waiting") {
    box.append(loginWaiting(cli, login));
    return box;
  }
  if (login.status === "error") {
    box.append(banner(login.message || "The action failed.", "error"));
  }
  if (cli === "github") {
    box.append(fixButton(loggedIn ? "Sign in with another GitHub account" : "Sign in to GitHub", { "data-action": "login", "data-fix": "github" }));
    return box;
  }
  if (!session.loginOpen.appwrite) {
    box.append(fixButton(loggedIn ? "Sign in with another account…" : "Sign in…", { "data-action": "loginShow", "data-fix": "appwrite" }));
    return box;
  }
  box.append(appwriteLoginPanel(session));
  return box;
}

function appwriteLoginPanel(session: WizardSession): HTMLElement {
  const form = session.loginForm;
  const box = el("div", { className: "login-box" });
  box.append(el("h4", { text: "Where do you want to sign in?" }));
  const choice = el("fieldset", { className: "choices" });
  for (const [value, label] of [["cloud", "Appwrite Cloud"], ["selfhosted", "Self-hosted endpoint"]] as const) {
    const input = el("input", { attrs: { type: "radio", name: "loginTarget", value, "data-field": "loginTarget" } });
    input.checked = form.target === value;
    choice.append(el("label", { className: "choice" }, input, label));
  }
  box.append(choice);
  if (form.target === "cloud") {
    box.append(
      el("p", { className: "hint", text: "You sign in through your browser. A code is shown here to confirm." }),
      fixButton("Sign in with your browser", { "data-action": "login", "data-fix": "appwrite" }),
    );
  } else if (form.target === "selfhosted") {
    box.append(...selfHostedFields(session));
  }
  box.append(fixButton("Close", { "data-action": "loginClose", "data-fix": "appwrite" }));
  return box;
}

function selfHostedFields(session: WizardSession): HTMLElement[] {
  const form = session.loginForm;
  const nodes: HTMLElement[] = [];
  if (session.connections.length > 0) {
    const select = el("select", { attrs: { id: "loginSaved", "data-field": "loginSaved" } });
    select.append(el("option", { text: "New connection", attrs: { value: "" } }));
    for (const item of session.connections) {
      const option = el("option", { text: `${item.email} · ${item.endpoint}`, attrs: { value: item.id } });
      option.selected = item.id === form.savedId;
      select.append(option);
    }
    nodes.push(field("Saved connections", select));
  }
  const saved = session.connections.find((item) => item.id === form.savedId);
  nodes.push(
    field("Endpoint", loginInput("loginEndpoint", form.endpoint, "https://appwrite.example.com/v1")),
    field("Email", loginInput("loginEmail", form.email, "you@example.com")),
    field("Password", loginInput("loginPassword", form.password, saved?.passwordSaved ? "The saved password is used when this stays empty" : "", "password")),
    field("MFA factor (only when MFA is on)", mfaSelect(form.mfa)),
  );
  if (form.mfa) {
    nodes.push(field("MFA code", loginInput("loginCode", form.code, "123456")));
  }
  const selfSigned = el("input", { attrs: { type: "checkbox", "data-field": "loginSelfSigned", id: "loginSelfSigned" } });
  selfSigned.checked = form.selfSigned;
  const remember = el("input", { attrs: { type: "checkbox", "data-field": "loginRemember", id: "loginRemember" } });
  remember.checked = form.remember;
  nodes.push(
    el("label", { className: "check" }, selfSigned, "Accept a self-signed certificate"),
    el("label", { className: "check" }, remember, "Save this connection (the password is kept in your system keychain)"),
    fixButton("Sign in", { "data-action": "login", "data-fix": "appwrite" }),
  );
  return nodes;
}

function loginInput(id: string, value: string, placeholder: string, type = "text"): HTMLInputElement {
  const input = el("input", { attrs: { id, type, "data-field": id, autocomplete: "off", spellcheck: "false" } });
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

function loginWaiting(cli: Cli, login: LoginState): HTMLElement {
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
    el("p", { className: "hint", text: "Waiting for you to finish…" }),
    fixButton("Cancel", { "data-action": "loginCancel", "data-fix": cli }),
  );
  return box;
}
