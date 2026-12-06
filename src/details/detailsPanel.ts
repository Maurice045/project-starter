import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { createAppwriteProject, loadAppwriteSnapshot } from "../services/appwriteService.js";
import { cloneRepository, configureGitRepository } from "../services/gitService.js";
import { applyPush, compareEnv, isEnvFileName, listRemoteVariables, planPull, planPush, parseEnv, writePull, type EnvScope } from "../services/envVars.js";
import { formatCommandError } from "../services/errors.js";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { scanProjectFolder } from "../services/projectScan.js";
import { readGitRemote } from "../sidebar/projectTree.js";
import { appwriteConsoleUrl, appwriteResourceUrl, githubWebUrl } from "./externalLinks.js";
import { readProjectSettings, updateGitSettings, updateProjectName, updateResourceSettings } from "../sidebar/projectConfig.js";
import { applyAlignState, loadAlignState, readAlignActions, renderAlign, renderAlignMessage, type AlignState } from "./alignPanel.js";
import { renderDetails } from "./detailsView.js";

type DetailsMode = { kind: "project"; projectPath: string } | { kind: "resource"; projectPath: string; group: "sites" | "functions"; id: string };
type View = DetailsMode | { kind: "align"; projectPath: string };

export class DetailsPanel {
  private static current: DetailsPanel | undefined;

  private view: View = { kind: "project", projectPath: "" };
  private returnTo: DetailsMode = { kind: "project", projectPath: "" };
  private alignState: AlignState = { local: {}, remote: {}, diffs: [] };
  private generation = 0;
  private onChanged: () => void = () => undefined;

  private constructor(private readonly panel: vscode.WebviewPanel, private readonly nonce: string) {
    this.panel.onDidDispose(() => {
      if (DetailsPanel.current === this) {
        DetailsPanel.current = undefined;
      }
    });
    this.panel.webview.onDidReceiveMessage((message: unknown) => {
      void this.onMessage(message);
    });
  }

  static async show(view: View, onChanged: () => void): Promise<void> {
    if (!DetailsPanel.current) {
      const panel = vscode.window.createWebviewPanel(
        "projectCreator.details",
        "Project details",
        vscode.ViewColumn.One,
        { enableScripts: true, retainContextWhenHidden: true },
      );
      DetailsPanel.current = new DetailsPanel(panel, randomBytes(16).toString("base64"));
    }
    DetailsPanel.current.onChanged = onChanged;
    await DetailsPanel.current.open(view);
  }

  /** Called after a site or function was deleted: leave its details page if it is open. */
  static resourceDeleted(projectPath: string, group: "sites" | "functions", id: string): void {
    const panel = DetailsPanel.current;
    if (!panel) {
      return;
    }
    const view = panel.view;
    if (view.kind === "resource" && view.projectPath === projectPath && view.group === group && view.id === id) {
      void panel.open({ kind: "project", projectPath });
    } else if (view.projectPath === projectPath) {
      void panel.paint();
    }
  }

  private async open(view: View): Promise<void> {
    if (view.kind === "align" && !(this.view.kind === "align" && this.view.projectPath === view.projectPath)) {
      this.returnTo = this.view.kind !== "align" && this.view.projectPath === view.projectPath
        ? this.view
        : { kind: "project", projectPath: view.projectPath };
    }
    this.view = view;
    this.panel.title = view.kind === "align" ? "Align Appwrite config" : view.kind === "project" ? "Project details" : "Resource details";
    this.panel.reveal();
    await this.paint();
  }

  private async paint(): Promise<void> {
    const generation = ++this.generation;
    const view = this.view;
    if (view.kind === "align") {
      try {
        await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "Comparing Appwrite config" }, async () => {
          this.alignState = await loadAlignState(view.projectPath);
        });
        if (generation !== this.generation) {
          return;
        }
        this.panel.webview.html = renderAlign(this.alignState.diffs, this.nonce, this.panel.webview);
      } catch (error) {
        if (generation !== this.generation) {
          return;
        }
        const text = error instanceof Error ? error.message : "Comparison failed.";
        this.panel.webview.html = renderAlignMessage(text, this.nonce, this.panel.webview);
        void vscode.window.showErrorMessage(text);
      }
      return;
    }
    const html = await renderDetails(view, this.nonce, this.panel.webview);
    if (generation !== this.generation) {
      return;
    }
    this.panel.webview.html = html;
  }

  private async onMessage(message: unknown): Promise<void> {
    const view = this.view;
    const navigation = readNavigation(message);
    if (navigation === "openWindow") {
      if (view.projectPath) {
        await vscode.commands.executeCommand("projectCreator.openProject", view.projectPath);
      }
      return;
    }
    if (navigation === "back") {
      if (view.kind === "align") {
        await this.open(this.returnTo);
        return;
      }
      if (view.kind === "resource") {
        await this.open({ kind: "project", projectPath: view.projectPath });
      }
      return;
    }
    if (view.kind === "align") {
      await this.onAlignMessage(message);
      return;
    }
    if (navigation && typeof navigation === "object" && navigation.type === "openResource") {
      await this.open({ kind: "resource", projectPath: view.projectPath, group: navigation.group, id: navigation.id });
      return;
    }
    if (navigation && typeof navigation === "object" && navigation.type === "delete") {
      await vscode.commands.executeCommand("projectCreator.deleteResource", { projectPath: view.projectPath, group: navigation.group, id: navigation.id });
      return;
    }
    if (navigation && typeof navigation === "object" && navigation.type === "add") {
      const command = navigation.kind === "function" ? "projectCreator.addFunction" : "projectCreator.addSite";
      await vscode.commands.executeCommand(command, { projectPath: view.projectPath });
      return;
    }
    const request = message && typeof message === "object" ? message as Record<string, unknown> : {};
    if (request.type === "openConsole") {
      await this.openConsole(view, request);
      return;
    }
    if (request.type === "openRepo") {
      const url = githubWebUrl(await readGitRemote(view.projectPath));
      if (url) {
        void vscode.env.openExternal(vscode.Uri.parse(url));
      }
      return;
    }
    if (request.type === "scanFolder") {
      await this.scanFolder(view.projectPath);
      return;
    }
    if (request.type === "envReady" || request.type === "envRefresh") {
      await this.loadRemoteEnv(view);
      return;
    }
    const envRequest = readEnvRequest(message);
    if (envRequest) {
      await this.runEnv(view, envRequest.type, envRequest.file, envRequest.keys);
      return;
    }
    if (isAlignRequest(message)) {
      await this.open({ kind: "align", projectPath: view.projectPath });
      return;
    }
    try {
      await handle(view, message);
      this.onChanged();
      await this.paint();
      void vscode.window.showInformationMessage("Saved.");
    } catch (error) {
      void vscode.window.showErrorMessage(error instanceof Error ? error.message : "Save failed.");
    }
  }

  private async openConsole(view: DetailsMode, request: Record<string, unknown>): Promise<void> {
    const settings = await readProjectSettings(view.projectPath);
    const group = request.group === "sites" || request.group === "functions" ? request.group : undefined;
    const id = typeof request.id === "string" ? request.id : "";
    const url = group && id
      ? appwriteResourceUrl(settings.endpoint, settings.projectId, group, id)
      : appwriteConsoleUrl(settings.endpoint, settings.projectId);
    if (url) {
      void vscode.env.openExternal(vscode.Uri.parse(url));
    }
  }

  /** Looks in the project folder for an appwrite.config.json and a Git repository, and shows what was found. */
  private async scanFolder(projectPath: string): Promise<void> {
    const scan = await scanProjectFolder(projectPath);
    const found: string[] = [];
    if (scan.appwrite.error) {
      void vscode.window.showWarningMessage(`appwrite.config.json could not be used: ${scan.appwrite.error}`);
    } else if (scan.appwrite.found) {
      found.push(scan.appwrite.projectId ? `an Appwrite project (${scan.appwrite.projectId})` : "an appwrite.config.json without a project ID");
    }
    if (scan.git.found) {
      found.push(scan.git.remote ? `a Git repository (${scan.git.remote})` : "a Git repository without a remote");
    }
    void vscode.window.showInformationMessage(found.length > 0 ? `Found ${found.join(" and ")}.` : "No appwrite.config.json or Git repository found in this folder.");
    this.onChanged();
    await this.paint();
  }

  /** Reads the variables in Appwrite and sends both columns' keys, with how they compare, to the page. */
  private async loadRemoteEnv(view: DetailsMode): Promise<void> {
    const generation = this.generation;
    try {
      const settings = await readProjectSettings(view.projectPath);
      if (!settings.projectId) {
        return;
      }
      const scope: EnvScope = view.kind === "project" ? { kind: "project" } : { kind: view.group, id: view.id };
      const resource = view.kind === "resource" ? (view.group === "sites" ? settings.sites : settings.functions).find((item) => item.id === view.id) : undefined;
      const directory = resource?.path ? path.join(view.projectPath, resource.path) : view.kind === "project" ? view.projectPath : "";
      const remote = await listRemoteVariables(scope, view.projectPath);
      const local: Record<string, Record<string, string>> = {};
      const remoteByFile: Record<string, Array<{ key: string; state: string }>> = {};
      for (const name of [".env", ".env.local"]) {
        const values = directory ? parseEnv(await readFile(path.join(directory, name), "utf8").catch(() => "")) : new Map<string, string>();
        const states = compareEnv(values, remote);
        local[name] = states.local;
        remoteByFile[name] = states.remote;
      }
      if (generation !== this.generation) {
        return;
      }
      void this.panel.webview.postMessage({ type: "envRemote", remote: remoteByFile, local });
    } catch (error) {
      void this.panel.webview.postMessage({ type: "envRemote", error: `Could not read the variables from Appwrite: ${formatCommandError(error)}`, remote: {}, local: {} });
    }
  }

  /** Pushes a local env file to Appwrite, or pulls Appwrite's variables into one, after showing what will change. */
  private async runEnv(view: DetailsMode, type: "envPush" | "envPull", fileName: string, keys: string[]): Promise<void> {
    if (!isEnvFileName(fileName)) {
      return;
    }
    if (keys.length === 0) {
      void vscode.window.showInformationMessage(type === "envPush" ? "Tick the local keys to push first." : "Tick the Appwrite keys to pull first.");
      return;
    }
    const chosen = new Set(keys);
    try {
      const settings = await readProjectSettings(view.projectPath);
      const scope: EnvScope = view.kind === "project" ? { kind: "project" } : { kind: view.group, id: view.id };
      const resource = view.kind === "resource" ? (view.group === "sites" ? settings.sites : settings.functions).find((item) => item.id === view.id) : undefined;
      if (view.kind === "resource" && !resource?.path) {
        throw new Error("This resource has no folder in appwrite.config.json.");
      }
      const directory = resource ? path.join(view.projectPath, resource.path) : view.projectPath;
      const file = path.join(directory, fileName);
      const target = scope.kind === "project" ? "the project's global variables" : `the ${scope.kind === "sites" ? "site" : "function"} variables of ${scope.id}`;
      const remote = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: "Reading variables from Appwrite" },
        () => listRemoteVariables(scope, view.projectPath),
      );
      if (type === "envPush") {
        const local = new Map([...parseEnv(await readFile(file, "utf8"))].filter(([key]) => chosen.has(key)));
        const plan = planPush(local, remote);
        if (plan.create.length + plan.update.length === 0) {
          void vscode.window.showInformationMessage(`Nothing to push: ${plan.unchanged} variable(s) already match.${plan.skipped.length ? ` Skipped: ${plan.skipped.join(", ")}.` : ""}`);
          return;
        }
        const summary = `Push ${fileName} to ${target}? Create ${plan.create.length} (${plan.create.map((item) => item.key).join(", ") || "none"}), change ${plan.update.length} (${plan.update.map((item) => item.key).join(", ") || "none"}).${plan.skipped.length ? ` Skipped: ${plan.skipped.join(", ")}.` : ""}`;
        if ((await vscode.window.showWarningMessage(summary, { modal: true }, "Push")) !== "Push") {
          return;
        }
        await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "Pushing variables to Appwrite" }, () => applyPush(scope, view.projectPath, plan));
        void vscode.window.showInformationMessage(`Pushed ${plan.create.length + plan.update.length} variable(s) to ${target}.`);
        await this.paint();
        return;
      }
      const existing = await readFile(file, "utf8").catch(() => "");
      const plan = planPull(remote.filter((item) => chosen.has(item.key)), parseEnv(existing));
      const skipped = plan.skippedSecret.length ? ` Secret variables cannot be read and were skipped: ${plan.skippedSecret.join(", ")}.` : "";
      if (plan.values.size === 0) {
        void vscode.window.showInformationMessage(`Nothing to pull: ${fileName} is already up to date.${skipped}`);
        return;
      }
      if (plan.changed.length > 0) {
        const summary = `Pull ${target} into ${fileName}? This replaces the local value of ${plan.changed.join(", ")}${plan.added.length ? ` and adds ${plan.added.join(", ")}` : ""}.${skipped}`;
        if ((await vscode.window.showWarningMessage(summary, { modal: true }, "Pull")) !== "Pull") {
          return;
        }
      }
      await writePull(file, plan);
      this.onChanged();
      await this.paint();
      void vscode.window.showInformationMessage(`Wrote ${plan.values.size} variable(s) to ${fileName}.${skipped}`);
    } catch (error) {
      void vscode.window.showErrorMessage(formatCommandError(error));
    }
  }

  private async onAlignMessage(message: unknown): Promise<void> {
    const actions = readAlignActions(message);
    if (!actions || this.view.kind !== "align") {
      return;
    }
    const projectPath = this.view.projectPath;
    try {
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "Aligning Appwrite config" }, async () => {
        await applyAlignState(projectPath, this.alignState, actions);
      });
      this.onChanged();
      await this.paint();
    } catch (error) {
      const text = error instanceof Error ? error.message : "Align failed.";
      void this.panel.webview.postMessage({ type: "failed", message: text });
      void vscode.window.showErrorMessage(text);
    }
  }
}

async function handle(mode: DetailsMode, message: unknown): Promise<void> {
  if (!message || typeof message !== "object" || !("type" in message)) {
    return;
  }
  const record = message as Record<string, unknown>;
  if (record.type === "rename") {
    const name = text(record.name).trim();
    if (!name) {
      throw new Error("Enter a name.");
    }
    if (mode.kind === "project") {
      await updateProjectName(mode.projectPath, name);
      return;
    }
    const current = await currentResource(mode);
    await updateResourceSettings(mode.projectPath, mode.group, mode.id, { ...current, name });
    return;
  }
  if (record.type === "linkGit" && mode.kind === "project") {
    if (record.mode === "clone") {
      await cloneRepository(mode.projectPath, text(record.remoteUrl));
      return;
    }
    await configureGitRepository(mode.projectPath, text(record.repoName), {
      mode: "new",
      owner: text(record.owner),
      repoName: text(record.repoName),
      visibility: record.visibility === "public" ? "public" : "private",
    });
    return;
  }
  if (record.type === "linkAppwrite" && mode.kind === "project") {
    if (record.mode === "existing") {
      const snapshot = await loadAppwriteSnapshot();
      const project = snapshot.projects.find((item) => item.id === text(record.projectId));
      if (!project) {
        throw new Error("Choose an existing Appwrite project.");
      }
      const { readFile, writeFile } = await import("node:fs/promises");
      const { join } = await import("node:path");
      const configPath = join(mode.projectPath, "appwrite.config.json");
      const config = JSON.parse(await readFile(configPath, "utf8").catch(() => "{}")) as Record<string, unknown>;
      config.projectId = project.id;
      config.endpoint = project.endpoint;
      config.organizationId = project.organizationId;
      await writeFile(configPath, `${JSON.stringify(config, null, 4)}\n`, "utf8");
      return;
    }
    const created = await createAppwriteProject(text(record.name), text(record.id), text(record.organizationId));
    const { readFile, writeFile } = await import("node:fs/promises");
    const { join } = await import("node:path");
    const configPath = join(mode.projectPath, "appwrite.config.json");
    const config = JSON.parse(await readFile(configPath, "utf8").catch(() => "{}")) as Record<string, unknown>;
    config.projectId = created.projectId;
    config.projectName = created.projectName;
    config.endpoint = created.endpoint;
    config.organizationId = created.organizationId;
    await writeFile(configPath, `${JSON.stringify(config, null, 4)}\n`, "utf8");
    return;
  }
  if (record.type === "saveResource" && mode.kind === "resource") {
    const current = await currentResource(mode);
    await updateResourceSettings(mode.projectPath, mode.group, mode.id, {
      name: current.name,
      outputDirectory: text(record.outputDirectory),
      fallbackFile: text(record.fallbackFile),
      installCommand: text(record.installCommand),
      buildCommand: text(record.buildCommand),
      command: text(record.command),
    });
    if ("rootDirectory" in record) {
      await updateGitSettings(mode.projectPath, mode.group, mode.id, {
        rootDirectory: text(record.rootDirectory),
        entrypoint: text(record.entrypoint),
      });
    }
  }
}

/** The stored values of a site or function, so a change to one setting leaves the others alone. */
async function currentResource(mode: Extract<DetailsMode, { kind: "resource" }>) {
  const settings = await readProjectSettings(mode.projectPath);
  const resource = (mode.group === "sites" ? settings.sites : settings.functions).find((item) => item.id === mode.id);
  if (!resource) {
    throw new Error(`Resource ${mode.id} was not found.`);
  }
  return {
    name: resource.name,
    outputDirectory: resource.outputDirectory,
    fallbackFile: resource.fallbackFile,
    installCommand: resource.installCommand,
    buildCommand: resource.buildCommand,
    command: resource.command,
  };
}

function readNavigation(message: unknown): "back" | "openWindow" | { type: "openResource"; group: "sites" | "functions"; id: string } | { type: "add"; kind: "site" | "function" } | { type: "delete"; group: "sites" | "functions"; id: string } | undefined {
  if (!message || typeof message !== "object" || !("type" in message)) {
    return undefined;
  }
  const record = message as Record<string, unknown>;
  if (record.type === "back") {
    return "back";
  }
  if (record.type === "openWindow") {
    return "openWindow";
  }
  if (record.type === "openResource" && (record.group === "sites" || record.group === "functions") && typeof record.id === "string") {
    return { type: "openResource", group: record.group, id: record.id };
  }
  if (record.type === "delete" && (record.group === "sites" || record.group === "functions") && typeof record.id === "string") {
    return { type: "delete", group: record.group, id: record.id };
  }
  if (record.type === "add" && (record.kind === "site" || record.kind === "function")) {
    return { type: "add", kind: record.kind };
  }
  return undefined;
}

function readEnvRequest(message: unknown): { type: "envPush" | "envPull"; file: string; keys: string[] } | undefined {
  if (!message || typeof message !== "object") {
    return undefined;
  }
  const record = message as Record<string, unknown>;
  if ((record.type === "envPush" || record.type === "envPull") && typeof record.file === "string") {
    const keys = Array.isArray(record.keys) ? record.keys.filter((key): key is string => typeof key === "string") : [];
    return { type: record.type, file: record.file, keys };
  }
  return undefined;
}

function isAlignRequest(message: unknown): message is { type: "align" } {
  return typeof message === "object" && message !== null && "type" in message && message.type === "align";
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}
