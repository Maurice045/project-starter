import { SharedTab } from "../shell/sharedTab.js";
import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { detectKinds, findProjects } from "../services/projectScan.js";
import type { ProjectScan } from "../protocol.js";
import type { CreatedProjectStore } from "../sidebar/projectTree.js";
import { notificationLog } from "../monitor/notificationLog.js";
import { windowStatus } from "../services/windowRegistry.js";
import { LINKS, renderDashboard, type DashboardProject, type ScanView } from "./dashboardView.js";

/** The tab that opens with the extension: settings, notifications, the project overview and information about the extension. */
export class DashboardPanel {
  private static current: DashboardPanel | undefined;
  private found: ProjectScan[] = [];
  private scanView: ScanView | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  private constructor(
    private readonly panel: vscode.WebviewPanel,
    private readonly context: vscode.ExtensionContext,
    private readonly store: CreatedProjectStore,
  ) {
    this.panel.onDidDispose(() => {
      if (DashboardPanel.current === this) {
        DashboardPanel.current = undefined;
      }
    });
    this.panel.webview.onDidReceiveMessage((message: unknown) => this.onMessage(message));
    this.panel.onDidChangeViewState((event) => {
      if (event.webviewPanel.visible) {
        void this.paint();
      }
    });
    const logSubscription = notificationLog.onDidChange(() => this.schedulePaint());
    this.panel.onDidDispose(() => logSubscription.dispose());
    void this.paint();
  }

  /** Opens the tab, or shows it again. `focus: false` leaves the cursor where it is. */
  static show(context: vscode.ExtensionContext, store: CreatedProjectStore, focus = true): void {
    if (DashboardPanel.current) {
      DashboardPanel.current.panel.reveal(undefined, !focus);
      return;
    }
    if (!focus && SharedTab.isOpen()) {
      // Another screen is shown in the tab: opening the sidebar must not replace it.
      return;
    }
    const panel = SharedTab.open("Project Starter", focus);
    DashboardPanel.current = new DashboardPanel(panel, context, store);
  }

  /** Called when the list of projects changed. */
  static refresh(): void {
    DashboardPanel.current?.schedulePaint();
  }

  private schedulePaint(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.paint(), 200);
  }

  private async paint(): Promise<void> {
    const favourites = new Set(this.store.favourites());
    const archived = new Set(this.store.archived());
    const nonAppwrite = new Set(this.store.nonAppwrite());
    const projects: DashboardProject[] = await Promise.all(this.store.sorted().map(async (project) => {
      const kinds = await detectKinds(project.path).catch(() => undefined);
      return { name: project.name, path: project.path, favourite: favourites.has(project.path), archived: archived.has(project.path), window: windowStatus(project.path), exists: kinds !== undefined, git: kinds?.git === true, appwrite: kinds?.appwrite === true && !nonAppwrite.has(project.path) };
    }));
    const packageJson = this.context.extension.packageJSON as { description?: string; version?: string };
    const nonce = randomBytes(16).toString("base64");
    this.panel.webview.html = renderDashboard(
      projects,
      { description: packageJson.description ?? "", version: packageJson.version ?? "" },
      nonce,
      this.panel.webview.cspSource,
      this.scanView,
      this.store.getDashboardPrefs(),
      notificationLog.unseen(),
    );
  }

  /** Lets the user pick a folder and shows the projects found in it, to tick the ones to add. */
  private async scan(): Promise<void> {
    const picked = await vscode.window.showOpenDialog({
      canSelectFiles: false,
      canSelectFolders: true,
      canSelectMany: false,
      openLabel: "Scan this folder",
    });
    const root = picked?.[0]?.fsPath;
    if (!root) {
      return;
    }
    const known = new Set(this.store.list().map((project) => project.path));
    const excluded = new Set(this.store.excluded());
    this.found = (await findProjects(root)).filter((project) => project.exists && !project.appwrite.error && !known.has(project.path));
    this.scanView = {
      root,
      items: this.found.map((project) => ({
        path: project.path,
        name: project.name,
        git: project.git.found,
        appwrite: project.appwrite.found,
        excluded: excluded.has(project.path),
      })),
    };
    await this.paint();
  }

  /** Adds the ticked projects and remembers which folders to leave out of later scans. */
  private async scanAdd(add: unknown, exclude: unknown): Promise<void> {
    const strings = (value: unknown): Set<string> => new Set(Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
    const toAdd = strings(add);
    const toExclude = strings(exclude);
    for (const project of this.found) {
      await this.store.setExcluded(project.path, toExclude.has(project.path));
      if (toAdd.has(project.path) && !toExclude.has(project.path)) {
        await this.store.add({
          name: project.name,
          path: project.path,
          createdAt: new Date().toISOString(),
          projectId: project.appwrite.projectId,
          endpoint: project.appwrite.endpoint,
          organizationId: project.appwrite.organizationId,
        });
      }
    }
    this.found = [];
    this.scanView = undefined;
    await vscode.commands.executeCommand("projectCreator.refreshProjects");
    await this.paint();
  }

  private onMessage(message: unknown): void {
    if (!message || typeof message !== "object") {
      return;
    }
    const { type, path, add, exclude } = message as { type?: unknown; path?: unknown; add?: unknown; exclude?: unknown };
    const target = typeof path === "string" && this.store.list().some((project) => project.path === path) ? path : "";
    if (type === "prefs") {
      const { view, filter } = message as { view?: unknown; filter?: unknown };
      void this.store.setDashboardPrefs(view === "grid" ? "grid" : "list", ["git", "appwrite", "archived"].includes(String(filter)) ? String(filter) : "all");
    } else if (type === "add") {
      void vscode.commands.executeCommand("projectCreator.open");
    } else if (type === "scan") {
      void this.scan();
    } else if (type === "scanAdd") {
      void this.scanAdd(add, exclude);
    } else if (type === "scanClose") {
      this.found = [];
      this.scanView = undefined;
      void this.paint();
    } else if (type === "favourite" && target) {
      void this.store.setFavourite(target, !this.store.favourites().includes(target)).then(() => this.paint());
    } else if (type === "archive" && target) {
      void this.store.setArchived(target, !this.store.archived().includes(target)).then(() => this.paint());
    } else if (type === "review") {
      // Opens the extension's page in the Extensions view, where the rating and the reviews can be written.
      void vscode.commands.executeCommand("extension.open", this.context.extension.id);
    } else if (type === "sponsor") {
      void vscode.env.openExternal(vscode.Uri.parse(LINKS.sponsor.href));
    } else if (type === "tools") {
      void vscode.commands.executeCommand("projectCreator.openTools");
    } else if (type === "notifications") {
      void vscode.commands.executeCommand("projectCreator.openNotifications");
    } else if (type === "accounts") {
      void vscode.commands.executeCommand("projectCreator.openAccounts");
    } else if (type === "settings") {
      void vscode.commands.executeCommand("workbench.action.openSettings", "@ext:code045.project-starter");
    } else if (type === "details" && target) {
      void vscode.commands.executeCommand("projectCreator.openProjectDetails", target);
    } else if (type === "open" && target) {
      void vscode.commands.executeCommand("projectCreator.openProject", target);
    }
  }
}
