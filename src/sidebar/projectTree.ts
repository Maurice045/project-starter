import { access, readFile } from "node:fs/promises";
import path from "node:path";
import * as vscode from "vscode";
import {
  CREATED_PROJECTS_STATE_KEY,
  removeProject,
  upsertProject,
  type CreatedProject,
  isCreatedProject,
} from "./projectStore.js";
import type { ResourceSummary } from "./projectConfig.js";

export const PROJECTS_VIEW_ID = "projectCreator.projects";

export class CreatedProjectStore {
  constructor(private readonly context: vscode.ExtensionContext) {}

  list(): CreatedProject[] {
    const stored = this.context.globalState.get<unknown>(CREATED_PROJECTS_STATE_KEY);
    if (!Array.isArray(stored)) {
      return [];
    }
    return stored.filter(isCreatedProject);
  }

  async add(project: CreatedProject): Promise<void> {
    await this.context.globalState.update(CREATED_PROJECTS_STATE_KEY, upsertProject(this.list(), project));
  }

  async remove(projectPath: string): Promise<void> {
    await this.context.globalState.update(CREATED_PROJECTS_STATE_KEY, removeProject(this.list(), projectPath));
  }
}

export type SidebarNode = ProjectNode | GroupNode | ResourceNode;

export class ProjectNode extends vscode.TreeItem {
  readonly nodeKind = "project" as const;
  readonly projectPath: string;

  constructor(readonly project: CreatedProject, exists: boolean) {
    super(project.name, vscode.TreeItemCollapsibleState.None);
    this.projectPath = project.path;
    this.description = exists ? project.path : "folder missing";
    this.tooltip = project.path;
    this.contextValue = "createdProject";
    this.iconPath = new vscode.ThemeIcon(exists ? "folder" : "warning");
    this.command = {
      command: "projectCreator.openProjectDetails",
      title: "Project details",
      arguments: [this],
    };
  }
}

export class GroupNode extends vscode.TreeItem {
  readonly nodeKind = "group" as const;

  constructor(
    readonly projectPath: string,
    readonly group: "sites" | "functions",
  ) {
    super(group === "sites" ? "Sites" : "Functions", vscode.TreeItemCollapsibleState.Expanded);
    this.contextValue = group === "sites" ? "siteGroup" : "functionGroup";
    this.iconPath = new vscode.ThemeIcon(group === "sites" ? "globe" : "symbol-method");
  }
}

export class ResourceNode extends vscode.TreeItem {
  readonly nodeKind = "resource" as const;

  constructor(
    readonly projectPath: string,
    readonly group: "sites" | "functions",
    readonly resource: ResourceSummary,
  ) {
    super(resource.name, vscode.TreeItemCollapsibleState.None);
    this.description = resource.providerBranch || resource.gitRemote || resource.path;
    this.contextValue = group === "sites" ? "siteResource" : "functionResource";
    this.iconPath = new vscode.ThemeIcon(resource.gitLinked ? "git-branch" : "file");
    this.command = {
      command: "projectCreator.openResourceDetails",
      title: "Open details",
      arguments: [this],
    };
  }
}

export class CreatedProjectsTree implements vscode.TreeDataProvider<SidebarNode>, vscode.Disposable {
  private readonly changes = new vscode.EventEmitter<SidebarNode | undefined>();
  readonly onDidChangeTreeData = this.changes.event;

  constructor(private readonly store: CreatedProjectStore) {}

  refresh(): void {
    this.changes.fire(undefined);
  }

  dispose(): void {
    this.changes.dispose();
  }

  getTreeItem(element: SidebarNode): vscode.TreeItem {
    return element;
  }

  async getChildren(): Promise<SidebarNode[]> {
    const projects = this.store.list();
    void vscode.commands.executeCommand("setContext", "projectCreator.hasProjects", projects.length > 0);
    return Promise.all(projects.map(async (project) => new ProjectNode(project, await pathExists(project.path))));
  }
}

export async function readGitRemote(projectPath: string): Promise<string> {
  try {
    const config = await readFile(path.join(projectPath, ".git", "config"), "utf8");
    const match = config.match(/\[remote "origin"\][^\[]*url\s*=\s*(\S+)/);
    return match?.[1] ?? "";
  } catch {
    return "";
  }
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}
