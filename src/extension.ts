import { readFileSync } from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import type { WizardPreset } from "./protocol.js";
import { deleteResource, type DeleteScope } from "./services/resourceDelete.js";
import { formatCommandError } from "./services/errors.js";
import { DetailsPanel } from "./details/detailsPanel.js";
import { CreatedProjectStore, CreatedProjectsTree, FILTER_LABELS, GroupNode, type ProjectFilter, type ProjectSort, PROJECTS_VIEW_ID, ProjectNode, ResourceNode, SORT_LABELS } from "./sidebar/projectTree.js";
import { DashboardPanel } from "./dashboard/dashboardPanel.js";
import { AccountsPanel } from "./webview/accountsPanel.js";
import { AutoAdd } from "./monitor/autoAdd.js";
import { ChangeMonitor } from "./monitor/changeMonitor.js";
import { notificationLog } from "./monitor/notificationLog.js";
import { NotificationsPanel } from "./monitor/notificationsPanel.js";
import { ToolsPanel } from "./tools/toolsPanel.js";
import { recheckProject } from "./services/recheck.js";
import { SharedTab } from "./shell/sharedTab.js";
import { setAlertPrefsAccess, setNonAppwriteSource } from "./services/projectFlags.js";
import { setWindowRegistry, windowStatus, WindowRegistry } from "./services/windowRegistry.js";
import { ProjectWizardPanel } from "./webview/panel.js";

export function activate(context: vscode.ExtensionContext): void {
  SharedTab.init(context);
  const output = vscode.window.createOutputChannel("Project Creator");
  const store = new CreatedProjectStore(context);
  const projectsTree = new CreatedProjectsTree(store);
  context.subscriptions.push(output, projectsTree);
  setNonAppwriteSource((projectPath) => store.nonAppwrite().includes(projectPath));
  setAlertPrefsAccess((projectPath) => store.alertPrefs(projectPath), (projectPath, prefs) => store.setAlertPrefs(projectPath, prefs));
  const windows = new WindowRegistry(context);
  setWindowRegistry(windows);
  context.subscriptions.push(windows, windows.onDidChange(() => projectsTree.refresh()));
  const here = store.list().find((project) => windowStatus(project.path) === "this");
  if (here) {
    void store.markOpened(here.path);
    void vscode.window.showInformationMessage(`This project: ${here.name}`);
  }
  const view = vscode.window.createTreeView(PROJECTS_VIEW_ID, { treeDataProvider: projectsTree });
  context.subscriptions.push(view);
  context.subscriptions.push(projectsTree.onDidChangeTreeData(() => DashboardPanel.refresh()));
  // Opening the extension (its icon in the activity bar) opens the dashboard tab too.
  const openDashboardWithSidebar = (): boolean => vscode.workspace.getConfiguration("projectCreator.dashboard").get<boolean>("openWithSidebar", true);
  context.subscriptions.push(view.onDidChangeVisibility((event) => {
    if (event.visible && openDashboardWithSidebar()) {
      DashboardPanel.show(context, store, false);
    }
  }));
  if (view.visible && openDashboardWithSidebar()) {
    DashboardPanel.show(context, store, false);
  }
  const applyFilter = async (filter: ProjectFilter): Promise<void> => {
    await store.setFilter(filter);
    await vscode.commands.executeCommand("setContext", "projectCreator.filter", filter);
    projectsTree.refresh();
  };
  void vscode.commands.executeCommand("setContext", "projectCreator.filter", store.getFilter());
  projectsTree.onSummary = ({ shown, total, filter }) => {
    view.description = filter === "all" ? `${total} project(s)` : `${FILTER_LABELS[filter]}: ${shown} of ${total}`;
    void vscode.commands.executeCommand("setContext", "projectCreator.filter", filter);
    void vscode.commands.executeCommand("setContext", "projectCreator.filterActive", filter !== "all");
  };

  notificationLog.init(context);
  const monitor = new ChangeMonitor(context, store, output);
  context.subscriptions.push(monitor);
  context.subscriptions.push(new AutoAdd(store, output, () => projectsTree.refresh()));

  const rememberProject = async (project: {
    name: string;
    path: string;
    projectId: string;
    endpoint: string;
    organizationId: string;
  }): Promise<void> => {
    await store.add({ ...project, createdAt: new Date().toISOString() });
    projectsTree.refresh();
  };
  const openWizard = (preset?: WizardPreset): void => {
    ProjectWizardPanel.show(context, output, rememberProject, preset);
  };
  const openAdd = (item: unknown, addKind: "site" | "function"): void => {
    const projectPath = readProjectPath(item);
    if (!projectPath) {
      return;
    }
    const saved = store.list().find((project) => project.path === projectPath);
    const linked = readLinkedProject(projectPath);
    openWizard({
      intent: "add",
      addKind,
      rootFolder: projectPath,
      projectName: saved?.name || linked.projectName,
      projectId: saved?.projectId || linked.projectId,
      endpoint: saved?.endpoint || linked.endpoint,
      organizationId: saved?.organizationId || linked.organizationId,
    });
  };

  context.subscriptions.push(
    vscode.commands.registerCommand("projectCreator.open", () => openWizard()),
    vscode.commands.registerCommand("projectCreator.addSite", (item: unknown) => openAdd(item, "site")),
    vscode.commands.registerCommand("projectCreator.addFunction", (item: unknown) => openAdd(item, "function")),
    vscode.commands.registerCommand("projectCreator.filterAll", () => applyFilter("all")),
    vscode.commands.registerCommand("projectCreator.filterGit", () => applyFilter("git")),
    vscode.commands.registerCommand("projectCreator.filterAppwrite", () => applyFilter("appwrite")),
    vscode.commands.registerCommand("projectCreator.sortProjects", async () => {
      const current = store.getSort();
      const picked = await vscode.window.showQuickPick(
        (Object.keys(SORT_LABELS) as ProjectSort[]).map((sort) => ({
          label: SORT_LABELS[sort],
          description: sort === current ? "current" : "",
          sort,
        })),
        { title: "Sort the Projects list", placeHolder: "Alphabetical or most recently opened first" },
      );
      if (picked) {
        await store.setSort(picked.sort);
        projectsTree.refresh();
      }
    }),
    vscode.commands.registerCommand("projectCreator.toggleNonAppwrite", async (item: unknown) => {
      const projectPath = readProjectPath(item);
      if (projectPath) {
        await store.setNonAppwrite(projectPath, !store.nonAppwrite().includes(projectPath));
        projectsTree.refresh();
      }
    }),
    vscode.commands.registerCommand("projectCreator.openDashboard", () => DashboardPanel.show(context, store)),
    vscode.commands.registerCommand("projectCreator.recheckProject", async (projectPath: string) => {
      const result = await recheckProject(projectPath);
      const saved = store.list().find((project) => project.path === projectPath);
      if (saved && (result.filled.length > 0 || result.cleared.length > 0)) {
        const gone = result.cleared.includes("Appwrite project");
        await store.add({ ...saved, projectId: gone ? "" : saved.projectId, endpoint: gone ? "" : result.endpoint || saved.endpoint, organizationId: gone ? "" : result.organizationId || saved.organizationId });
        projectsTree.refresh();
      }
      return result.message;
    }),
    vscode.commands.registerCommand("projectCreator.openTools", () => ToolsPanel.show(store, () => projectsTree.refresh())),
    vscode.commands.registerCommand("projectCreator.openNotifications", () => NotificationsPanel.show(store)),
    vscode.commands.registerCommand("projectCreator.openAccounts", () => AccountsPanel.show(context, output)),
    vscode.commands.registerCommand("projectCreator.checkForChanges", () => monitor.runNow()),
    vscode.commands.registerCommand("projectCreator.refreshProjects", () => {
      projectsTree.refresh();
    }),
    vscode.commands.registerCommand("projectCreator.openProject", async (value: unknown) => {
      const projectPath = readProjectPath(value);
      if (!projectPath) {
        return;
      }
      void store.markOpened(projectPath);
      if (windowStatus(projectPath) === "other") {
        void vscode.window.showInformationMessage("Project opened in another window");
      }
      await vscode.commands.executeCommand("vscode.openFolder", vscode.Uri.file(projectPath), {
        forceNewWindow: true,
      });
    }),
    vscode.commands.registerCommand("projectCreator.alignConfig", (item: unknown) => {
      const projectPath = readProjectPath(item);
      if (projectPath) {
        void DetailsPanel.show({ kind: "align", projectPath }, () => projectsTree.refresh());
      }
    }),
    vscode.commands.registerCommand("projectCreator.openProjectDetails", (item: unknown) => {
      const projectPath = readProjectPath(item);
      if (projectPath) {
        void DetailsPanel.show({ kind: "project", projectPath }, () => projectsTree.refresh());
      }
    }),
    vscode.commands.registerCommand("projectCreator.openResourceDetails", (item: unknown) => {
      if (!(item instanceof ResourceNode)) {
        return;
      }
      void DetailsPanel.show({
        kind: "resource",
        projectPath: item.projectPath,
        group: item.group,
        id: item.resource.id,
      }, () => projectsTree.refresh());
    }),
    vscode.commands.registerCommand("projectCreator.deleteResource", async (item: unknown) => {
      const target = readResourceTarget(item);
      if (!target) {
        return;
      }
      const label = target.group === "sites" ? "site" : "function";
      const picked = await vscode.window.showQuickPick<{ label: string; description: string; scope: DeleteScope }>([
        { label: "Local only", description: `Remove ${label} ${target.id} from appwrite.config.json and delete its folder`, scope: "local" },
        { label: "Remote only", description: `Delete ${label} ${target.id} from Appwrite and keep the local files`, scope: "remote" },
        { label: "Both", description: "Delete it from Appwrite and from this project", scope: "both" },
      ], { title: `Delete ${label} ${target.id}`, placeHolder: "Where should it be deleted?" });
      if (!picked) {
        return;
      }
      const confirmed = await vscode.window.showWarningMessage(
        `Delete ${label} "${target.id}" (${picked.label.toLowerCase()})? This cannot be undone.`,
        { modal: true },
        "Delete",
      );
      if (confirmed !== "Delete") {
        return;
      }
      try {
        const message = await vscode.window.withProgress(
          { location: vscode.ProgressLocation.Notification, title: `Deleting ${label} ${target.id}` },
          () => deleteResource({ projectPath: target.projectPath, group: target.group, id: target.id, scope: picked.scope }),
        );
        projectsTree.refresh();
        DetailsPanel.resourceDeleted(target.projectPath, target.group, target.id);
        void vscode.window.showInformationMessage(message);
      } catch (error) {
        void vscode.window.showErrorMessage(formatCommandError(error));
      }
    }),
    vscode.commands.registerCommand("projectCreator.removeProject", async (item: unknown) => {
      const projectPath = readProjectPath(item);
      if (!projectPath) {
        return;
      }
      await store.remove(projectPath);
      if (AutoAdd.enabled()) {
        // Keeps automatic adding from putting a project back that was removed on purpose.
        await store.setExcluded(projectPath, true);
      }
      projectsTree.refresh();
    }),
  );
}

export function deactivate(): void {}

function readLinkedProject(projectPath: string): { projectName: string; projectId: string; endpoint: string; organizationId: string } {
  const fallback = {
    projectName: path.basename(projectPath),
    projectId: "",
    endpoint: "",
    organizationId: "",
  };
  try {
    const parsed = JSON.parse(readFileSync(path.join(projectPath, "appwrite.config.json"), "utf8")) as {
      projectName?: unknown;
      projectId?: unknown;
      endpoint?: unknown;
      organizationId?: unknown;
    };
    return {
      projectName: typeof parsed.projectName === "string" && parsed.projectName ? parsed.projectName : fallback.projectName,
      projectId: typeof parsed.projectId === "string" ? parsed.projectId : "",
      endpoint: typeof parsed.endpoint === "string" ? parsed.endpoint : "",
      organizationId: typeof parsed.organizationId === "string" ? parsed.organizationId : "",
    };
  } catch {
    return fallback;
  }
}

function readResourceTarget(item: unknown): { projectPath: string; group: "sites" | "functions"; id: string } | undefined {
  if (item instanceof ResourceNode) {
    return { projectPath: item.projectPath, group: item.group, id: item.resource.id };
  }
  if (item && typeof item === "object" && "projectPath" in item && "group" in item && "id" in item) {
    const { projectPath, group, id } = item as { projectPath: unknown; group: unknown; id: unknown };
    if (typeof projectPath === "string" && typeof id === "string" && (group === "sites" || group === "functions")) {
      return { projectPath, group, id };
    }
  }
  return undefined;
}

function readProjectPath(item: unknown): string | undefined {
  if (typeof item === "string") {
    return item;
  }
  if (item instanceof ProjectNode || item instanceof GroupNode || item instanceof ResourceNode) {
    return item.projectPath;
  }
  if (item && typeof item === "object" && "projectPath" in item && typeof item.projectPath === "string") {
    return item.projectPath;
  }
  if (!item || typeof item !== "object" || !("project" in item)) {
    return undefined;
  }
  const project = (item as { project?: { path?: unknown } }).project;
  return typeof project?.path === "string" ? project.path : undefined;
}
