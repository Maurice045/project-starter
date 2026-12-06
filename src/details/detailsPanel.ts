import { SharedTab } from "../shell/sharedTab.js";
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
import { checkGitBehind, pullFastForward } from "../services/changeCheck.js";
import { applyAlignState, loadAlignState, readAlignActions, renderAlign, renderAlignMessage, type AlignState } from "./alignPanel.js";
import { getAlertPrefs, isNonAppwrite, minutes, saveAlertPrefs, type ConfigAlert } from "../services/projectFlags.js";
import { renderDetails, renderDomains, renderResourceList } from "./detailsView.js";
import { removeParts } from "../services/projectRemove.js";
import { windowStatus } from "../services/windowRegistry.js";
import { listRemoteResources, pullResource, pushResource } from "../services/resourceSync.js";
import { addSiteDomain, listSiteDomains, normalizeDomain, removeSiteDomain } from "../services/siteDomains.js";
import { setNoindex } from "../services/siteSeo.js";
import { executeAlign } from "../services/alignApply.js";
import type { AlignAction, AlignDiff } from "../services/alignDiff.js";
import { bucketModel, databaseModel, diffsForIds, overviewRows } from "../services/schemaModel.js";
import { renderDrill, renderOverview, renderSchemaFailure, renderSchemaMessage, type SchemaScope } from "./schemaView.js";

type DetailsMode = { kind: "project"; projectPath: string } | { kind: "resource"; projectPath: string; group: "sites" | "functions"; id: string };
type View = DetailsMode | { kind: "align"; projectPath: string };

export class DetailsPanel {
  private static current: DetailsPanel | undefined;

  private view: View = { kind: "project", projectPath: "" };
  private returnTo: DetailsMode = { kind: "project", projectPath: "" };
  private alignState: AlignState = { local: {}, remote: {}, diffs: [] };
  private generation = 0;
  private schema: { projectPath: string; state?: AlignState | undefined; error?: string | undefined; loading: boolean; database?: string | undefined; bucket?: string | undefined; failure?: { scope: SchemaScope; text: string } | undefined } = { projectPath: "", loading: false };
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
      const panel = SharedTab.open("Project details");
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
    if (typeof request.type === "string" && request.type.startsWith("schema")) {
      await this.onSchema(view, request);
      return;
    }
    if (request.type === "openConsole") {
      await this.openConsole(view, request);
      return;
    }
    if ((request.type === "domainsReady" || request.type === "domainsRefresh") && view.kind === "resource" && view.group === "sites") {
      void this.panel.webview.postMessage({ type: "domainsHtml", html: renderDomains("Loading…") });
      try {
        void this.panel.webview.postMessage({ type: "domainsHtml", html: renderDomains(await listSiteDomains(view.projectPath, view.id)) });
      } catch (error) {
        void this.panel.webview.postMessage({ type: "domainsHtml", html: renderDomains(`Could not read the domains: ${formatCommandError(error)}`) });
      }
      return;
    }
    if (request.type === "addDomain" && view.kind === "resource" && view.group === "sites") {
      try {
        await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "Adding the domain" }, () => addSiteDomain(view.projectPath, view.id, typeof request.domain === "string" ? request.domain : ""));
        void vscode.window.showInformationMessage("Domain added. Point its DNS at Appwrite so it can be verified; its status is shown in the list.");
        void this.panel.webview.postMessage({ type: "domainsHtml", html: renderDomains(await listSiteDomains(view.projectPath, view.id)), clear: true });
      } catch (error) {
        void vscode.window.showErrorMessage(formatCommandError(error));
      }
      return;
    }
    if ((request.type === "resourcePush" || request.type === "resourcePull") && view.kind === "resource") {
      await this.syncResource(view, request.type === "resourcePush");
      return;
    }
    if (request.type === "resourcesReady" && view.kind === "project") {
      void this.checkGitDivergence(view.projectPath);
      await this.loadResourceLists(view.projectPath);
      return;
    }
    if ((request.type === "listPush" || request.type === "listPull") && (request.group === "sites" || request.group === "functions") && typeof request.id === "string") {
      await this.syncResource({ kind: "resource", projectPath: view.projectPath, group: request.group, id: request.id }, request.type === "listPush");
      return;
    }
    if (request.type === "removeProject" && view.kind === "project") {
      await this.removeProject(view.projectPath, request.options);
      return;
    }
    if (request.type === "openDomain" && typeof request.domain === "string") {
      try {
        void vscode.env.openExternal(vscode.Uri.parse(`https://${normalizeDomain(request.domain)}`));
      } catch (error) {
        void vscode.window.showErrorMessage(formatCommandError(error));
      }
      return;
    }
    if (request.type === "removeDomain" && view.kind === "resource" && view.group === "sites" && typeof request.id === "string") {
      const name = typeof request.domain === "string" ? request.domain : "this domain";
      if ((await vscode.window.showWarningMessage(`Remove ${name} from this site? The domain stops serving it.`, { modal: true }, "Remove")) !== "Remove") {
        return;
      }
      try {
        await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "Removing the domain" }, () => removeSiteDomain(view.projectPath, view.id, request.id as string));
        void this.panel.webview.postMessage({ type: "domainsHtml", html: renderDomains(await listSiteDomains(view.projectPath, view.id)) });
      } catch (error) {
        void vscode.window.showErrorMessage(formatCommandError(error));
      }
      return;
    }
    if (request.type === "noindex" && typeof request.on === "boolean" && view.kind === "resource" && view.group === "sites") {
      try {
        const settings = await readProjectSettings(view.projectPath);
        const site = settings.sites.find((item) => item.id === view.id);
        if (!site?.path) {
          throw new Error("This site has no folder in appwrite.config.json.");
        }
        const files = await setNoindex(path.join(view.projectPath, site.path), site.outputDirectory, request.on);
        const names = files.map((file) => path.relative(view.projectPath, file)).join(", ") || "no files";
        void vscode.window.showWarningMessage(`${request.on ? "noindex added" : "noindex removed"} (${names}). Deploy the site for this to take effect.`);
      } catch (error) {
        void vscode.window.showErrorMessage(formatCommandError(error));
        await this.paint();
      }
      return;
    }
    if (request.type === "recheck") {
      try {
        const message = await vscode.window.withProgress(
          { location: vscode.ProgressLocation.Notification, title: "Checking the Appwrite project" },
          () => vscode.commands.executeCommand<string>("projectCreator.recheckProject", view.projectPath),
        );
        void vscode.window.showInformationMessage(message ?? "Checked.");
        this.onChanged();
        await this.paint();
      } catch (error) {
        void vscode.window.showErrorMessage(formatCommandError(error));
      }
      return;
    }
    if (request.type === "dashboard") {
      await vscode.commands.executeCommand("projectCreator.openDashboard");
      return;
    }
    if (request.type === "setAlerts") {
      const current = getAlertPrefs(view.projectPath);
      const config = request.config === "off" || request.config === "notify" || request.config === "push" || request.config === "pull" ? (request.config as ConfigAlert) : current.config;
      await saveAlertPrefs(view.projectPath, {
        config,
        git: typeof request.git === "boolean" ? request.git : current.git,
        configMinutes: request.configMinutes === undefined ? current.configMinutes : minutes(request.configMinutes),
        gitMinutes: request.gitMinutes === undefined ? current.gitMinutes : minutes(request.gitMinutes),
      });
      return;
    }
    if (request.type === "toggleAppwrite") {
      await vscode.commands.executeCommand("projectCreator.toggleNonAppwrite", view.projectPath);
      this.onChanged();
      await this.paint();
      return;
    }
    if (request.type === "gitPull") {
      await this.pullLocal(view.projectPath);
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
      if (message && typeof message === "object" && (message as { type?: unknown }).type === "linkAppwrite" && isNonAppwrite(view.projectPath)) {
        // A linked project is an Appwrite project, so the "non-Appwrite" mark no longer applies.
        await vscode.commands.executeCommand("projectCreator.toggleNonAppwrite", view.projectPath);
      }
      this.onChanged();
      await this.paint();
      void vscode.window.showInformationMessage("Saved.");
    } catch (error) {
      void vscode.window.showErrorMessage(error instanceof Error ? error.message : "Save failed.");
    }
  }

  private async onSchema(view: DetailsMode, request: Record<string, unknown>): Promise<void> {
    if (view.kind !== "project") {
      return;
    }
    if (this.schema.projectPath !== view.projectPath) {
      this.schema = { projectPath: view.projectPath, loading: false };
    }
    const scope: SchemaScope | undefined = request.scope === "database" || request.scope === "storage" ? request.scope : undefined;
    const id = typeof request.id === "string" ? request.id : "";
    if (request.type === "schemaReady") {
      if (!this.schema.state && !this.schema.loading) {
        await this.loadSchema(view.projectPath);
      } else {
        this.postSchema();
      }
    } else if (request.type === "schemaDismiss") {
      this.schema.failure = undefined;
      this.postSchema();
    } else if (request.type === "schemaRefresh") {
      this.schema.failure = undefined;
      await this.loadSchema(view.projectPath);
    } else if (request.type === "schemaOpen" && scope && id) {
      if (scope === "database") {
        this.schema.database = id;
      } else {
        this.schema.bucket = id;
      }
      this.postSchema();
    } else if (request.type === "schemaBack" && scope) {
      if (scope === "database") {
        this.schema.database = undefined;
      } else {
        this.schema.bucket = undefined;
      }
      this.postSchema();
    } else if (request.type === "schemaResolve" && scope && id && (request.choice === "config" || request.choice === "appwrite")) {
      const diff = this.schema.state?.diffs.find((item) => item.id === id && inScope(item, scope) && item.presence !== "changed");
      if (diff) {
        await this.applySchema(view.projectPath, scope, [diff], request.choice);
      }
    } else if (request.type === "schemaApply" && scope && (request.direction === "push" || request.direction === "pull")) {
      const ids = Array.isArray(request.ids) ? request.ids.filter((item): item is string => typeof item === "string") : [];
      const selected = diffsForIds(this.schema.state?.diffs ?? [], ids).filter((item) => inScope(item, scope));
      if (selected.length === 0) {
        void vscode.window.showInformationMessage("Tick the items to push or pull first.");
        return;
      }
      await this.applySchema(view.projectPath, scope, selected, request.direction === "push" ? "appwrite" : "config");
    }
  }

  private postDivergence(scope: "appwrite" | "github", text: string, pull = false): void {
    void this.panel.webview.postMessage({ type: "divergence", scope, text, pull });
  }

  /** Updates the local repository from GitHub; only a fast-forward, so nothing is merged behind your back. */
  private async pullLocal(projectPath: string): Promise<void> {
    const result = await checkGitBehind(projectPath);
    if (!result) {
      void vscode.window.showErrorMessage("Could not reach the remote repository.");
      return;
    }
    try {
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Pulling ${result.upstream}` }, () => pullFastForward(result.root));
      void vscode.window.showInformationMessage("The local repository is up to date.");
    } catch (error) {
      void vscode.window.showErrorMessage(`Pull failed: ${formatCommandError(error)}`);
    }
    await this.checkGitDivergence(projectPath);
  }

  /** Warns on the GitHub tab when the local branch and its remote branch are not at the same commit. */
  private async checkGitDivergence(projectPath: string): Promise<void> {
    const result = await checkGitBehind(projectPath);
    if (!result || (result.behind === 0 && result.ahead === 0)) {
      this.postDivergence("github", "");
      return;
    }
    const parts = [result.behind > 0 ? `${result.behind} commit${result.behind === 1 ? "" : "s"} behind` : "", result.ahead > 0 ? `${result.ahead} commit${result.ahead === 1 ? "" : "s"} ahead of` : ""].filter(Boolean);
    this.postDivergence("github", `Local is ${parts.join(" and ")} ${result.upstream}.`, result.behind > 0);
  }

  private async loadSchema(projectPath: string): Promise<void> {
    this.schema.loading = true;
    this.schema.error = undefined;
    this.postSchema();
    try {
      const state = await loadAlignState(projectPath);
      if (this.schema.projectPath === projectPath) {
        this.schema.state = state;
      }
    } catch (error) {
      this.schema.state = undefined;
      this.schema.error = `Could not compare with Appwrite: ${formatCommandError(error)}`;
    }
    this.schema.loading = false;
    this.postSchema();
  }

  private postSchema(): void {
    const { state, error, loading } = this.schema;
    const html = (scope: SchemaScope): string => {
      if (loading || (!state && !error)) {
        return renderSchemaMessage("Comparing appwrite.config.json with Appwrite…", false);
      }
      if (error || !state) {
        return renderSchemaMessage(error ?? "No data.");
      }
      const open = scope === "database" ? this.schema.database : this.schema.bucket;
      if (open) {
        const key = scope === "database" ? "tablesDB" : "buckets";
        const names = [...(state.local[key] as Array<{ $id?: string; name?: string }> | undefined ?? []), ...(state.remote[key] as Array<{ $id?: string; name?: string }> | undefined ?? [])];
        const name = names.find((item) => item.$id === open)?.name || open;
        return renderDrill(name, scope === "database" ? databaseModel(state.local, state.remote, state.diffs, open) : bucketModel(state.local, state.remote, state.diffs, open));
      }
      return renderOverview(scope, overviewRows(state.local, state.remote, state.diffs, scope === "database" ? "database" : "bucket"));
    };
    const failure = this.schema.failure;
    const withFailure = (scope: SchemaScope): string => (failure?.scope === scope && !loading ? renderSchemaFailure(failure.text) : "") + html(scope);
    const count = this.schema.state?.diffs.length ?? 0;
    this.postDivergence("appwrite", count > 0 ? `appwrite.config.json differs from the Appwrite project (${count} difference${count === 1 ? "" : "s"}).` : "");
    void this.panel.webview.postMessage({ type: "schemaHtml", database: withFailure("database"), storage: withFailure("storage") });
  }

  /** Applies chosen differences after showing what will happen, then compares again. */
  private async applySchema(projectPath: string, scope: SchemaScope, selected: AlignDiff[], choice: AlignAction): Promise<void> {
    const state = this.schema.state;
    if (!state) {
      return;
    }
    const destructive = selected.filter((diff) => (choice === "appwrite" && diff.presence === "remote-only") || (choice === "config" && diff.presence === "local-only"));
    const where = choice === "appwrite" ? "Appwrite" : "appwrite.config.json";
    const warning = destructive.length > 0
      ? ` This deletes from ${where}: ${destructive.map((diff) => (diff.field ? `${diff.title}.${diff.field}` : diff.title)).join(", ")}. Deleting a column or a table can remove data.`
      : "";
    const summary = `${choice === "appwrite" ? "Push to Appwrite" : "Pull into appwrite.config.json"}: ${selected.length} change${selected.length === 1 ? "" : "s"}.${warning}`;
    if ((await vscode.window.showWarningMessage(summary, { modal: true }, "Apply")) !== "Apply") {
      return;
    }
    try {
      const choices = Object.fromEntries(selected.map((diff) => [diff.id, choice]));
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "Applying changes" }, () => executeAlign(
        projectPath,
        state.local,
        state.remote,
        selected,
        choices,
        state.diffs.filter((diff) => !selected.includes(diff)),
      ));
      void vscode.window.showInformationMessage(`Applied ${selected.length} change${selected.length === 1 ? "" : "s"}.`);
      this.onChanged();
      this.schema.failure = undefined;
    } catch (error) {
      const text = formatCommandError(error);
      this.schema.failure = { scope, text };
      void vscode.window.showErrorMessage(text);
    }
    await this.loadSchema(projectPath);
  }

  /** Removes the chosen parts of a project after a clear confirmation, then returns to the dashboard. */
  private async removeProject(projectPath: string, raw: unknown): Promise<void> {
    const options = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    const parts = { folder: options.folder === true, appwrite: options.appwrite === true, git: options.git === true };
    const list = options.list === true || parts.folder;
    if (!list && !parts.folder && !parts.appwrite && !parts.git) {
      void vscode.window.showInformationMessage("Tick what to remove first.");
      return;
    }
    const settings = await readProjectSettings(projectPath, await readGitRemote(projectPath));
    const lines = [
      parts.git ? `• the GitHub repository ${settings.gitRemote}` : "",
      parts.appwrite ? `• the Appwrite project ${settings.projectId} with all its data` : "",
      parts.folder ? `• the folder ${projectPath} with all its files` : "",
      list ? "• the project from the Project Starter list" : "",
    ].filter(Boolean);
    const open = windowStatus(projectPath) === "none" ? "" : " This folder is open in an editor window.";
    const picked = await vscode.window.showWarningMessage(`Remove ${settings.projectName || projectPath}? This permanently deletes:\n${lines.join("\n")}\nThis cannot be undone.${open}`, { modal: true }, "Remove");
    if (picked !== "Remove") {
      return;
    }
    const outcomes = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: "Removing the project" },
      () => removeParts({ projectPath, projectId: settings.projectId, gitRemote: settings.gitRemote }, parts),
    );
    const failed = outcomes.filter((outcome) => !outcome.ok);
    if (list && !failed.some((outcome) => outcome.label === "Local folder")) {
      await vscode.commands.executeCommand("projectCreator.removeProject", projectPath);
    }
    if (failed.length > 0) {
      void vscode.window.showErrorMessage(`Could not remove: ${failed.map((outcome) => `${outcome.label} (${outcome.message})`).join("; ")}`);
    }
    const done = outcomes.filter((outcome) => outcome.ok).map((outcome) => outcome.label);
    if (list || done.length > 0) {
      void vscode.window.showInformationMessage(`Removed: ${[...done, ...(list && !failed.some((outcome) => outcome.label === "Local folder") ? ["from the list"] : [])].join(", ")}.`);
    }
    this.onChanged();
    if (list && !failed.some((outcome) => outcome.label === "Local folder")) {
      await vscode.commands.executeCommand("projectCreator.openDashboard");
    } else {
      await this.paint();
    }
  }

  /** Compares the sites and functions in the config with the ones in Appwrite and shows what exists on one side only. */
  private async loadResourceLists(projectPath: string): Promise<void> {
    const settings = await readProjectSettings(projectPath);
    if (!settings.projectId) {
      return;
    }
    try {
      const [sites, functions] = await Promise.all([listRemoteResources(projectPath, "sites"), listRemoteResources(projectPath, "functions")]);
      void this.panel.webview.postMessage({ type: "resourcesHtml", sites: renderResourceList("site", settings.sites, sites), functions: renderResourceList("function", settings.functions, functions) });
    } catch {
      // Without a connection to Appwrite the lists stay as they are: the local ones.
    }
  }

  /** Pushes a resource without a Git link to Appwrite, or pulls it from there, after a confirmation. */
  private async syncResource(view: Extract<DetailsMode, { kind: "resource" }>, push: boolean): Promise<void> {
    const settings = await readProjectSettings(view.projectPath);
    const resource = (view.group === "sites" ? settings.sites : settings.functions).find((item) => item.id === view.id);
    if (push && (!resource || resource.providerRepositoryId)) {
      void vscode.window.showWarningMessage(resource ? "This resource has a Git link: it deploys through Git." : "This resource is not in the project.");
      return;
    }
    const kind = view.group === "sites" ? "site" : "function";
    const name = resource?.name ?? view.id;
    const question = push
      ? `Push ${kind} ${name} to Appwrite? Its local settings and code replace the remote ones and a new deployment starts.`
      : !resource
        ? `Pull ${kind} ${name} from Appwrite into this project? It is added to appwrite.config.json and its code is downloaded.`
        : resource.providerRepositoryId
          ? `Pull the settings of ${kind} ${name} from Appwrite into appwrite.config.json? Its code comes from Git and is not touched.`
          : `Pull ${kind} ${name} from Appwrite? Its settings and latest code overwrite the local ones in ${resource.path}; files that exist only locally are kept.`;
    if ((await vscode.window.showWarningMessage(question, { modal: true }, push ? "Push" : "Pull")) === undefined) {
      return;
    }
    try {
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `${push ? "Pushing" : "Pulling"} ${name}` },
        () => (push ? pushResource(view.projectPath, view.group, view.id) : pullResource(view.projectPath, view.group, view.id, { code: !resource?.providerRepositoryId })),
      );
      void vscode.window.showInformationMessage(push ? `Pushed ${name}. The deployment is building in Appwrite.` : `Pulled ${name} from Appwrite.`);
      this.onChanged();
      await this.paint();
    } catch (error) {
      void vscode.window.showErrorMessage(formatCommandError(error));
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

function inScope(diff: AlignDiff, scope: SchemaScope): boolean {
  return scope === "storage" ? diff.kind === "bucket" : diff.kind === "database" || diff.kind === "table" || diff.kind === "column" || diff.kind === "index";
}
