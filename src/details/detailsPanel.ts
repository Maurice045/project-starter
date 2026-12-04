import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { createAppwriteProject, loadAppwriteSnapshot } from "../services/appwriteService.js";
import { cloneRepository, configureGitRepository } from "../services/gitService.js";
import { updateGitSettings, updateProjectName, updateResourceSettings } from "../sidebar/projectConfig.js";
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
  if (record.type === "saveProject" && mode.kind === "project") {
    await updateProjectName(mode.projectPath, text(record.name));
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
  if (record.type === "saveGitSettings" && mode.kind === "resource") {
    await updateGitSettings(mode.projectPath, mode.group, mode.id, {
      rootDirectory: text(record.rootDirectory),
      entrypoint: text(record.entrypoint),
    });
    return;
  }
  if (record.type === "saveResource" && mode.kind === "resource") {
    await updateResourceSettings(mode.projectPath, mode.group, mode.id, {
      name: text(record.name),
      outputDirectory: text(record.outputDirectory),
      fallbackFile: text(record.fallbackFile),
      installCommand: text(record.installCommand),
      buildCommand: text(record.buildCommand),
      command: text(record.command),
    });
  }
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

function isAlignRequest(message: unknown): message is { type: "align" } {
  return typeof message === "object" && message !== null && "type" in message && message.type === "align";
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}
