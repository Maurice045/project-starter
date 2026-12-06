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
import { detectKinds } from "../services/projectScan.js";
import { WINDOW_LABELS, windowStatus } from "../services/windowRegistry.js";

export type ProjectFilter = "all" | "git" | "appwrite";

export const FILTER_LABELS: Record<ProjectFilter, string> = {
  all: "All projects",
  git: "Git repositories",
  appwrite: "Appwrite projects",
};

const FILTER_STATE_KEY = "projectCreator.projectFilter";
const FAVOURITES_KEY = "projectCreator.favouriteProjects";
const ARCHIVED_KEY = "projectCreator.archivedProjects";
const EXCLUDED_KEY = "projectCreator.excludedFromScans";

export interface ProjectKinds {
  git: boolean;
  appwrite: boolean;
}

export function matchesFilter(kinds: ProjectKinds, filter: ProjectFilter): boolean {
  return filter === "all" || (filter === "git" ? kinds.git : kinds.appwrite);
}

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

  private paths(key: string): string[] {
    const value = this.context.globalState.get<unknown>(key);
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  }

  private async setMember(key: string, projectPath: string, member: boolean): Promise<void> {
    const rest = this.paths(key).filter((item) => item !== projectPath);
    await this.context.globalState.update(key, member ? [...rest, projectPath] : rest);
  }

  favourites(): string[] {
    return this.paths(FAVOURITES_KEY);
  }

  archived(): string[] {
    return this.paths(ARCHIVED_KEY);
  }

  /** Folders the user asked to leave out of later scans. */
  excluded(): string[] {
    return this.paths(EXCLUDED_KEY);
  }

  setFavourite(projectPath: string, on: boolean): Promise<void> {
    return this.setMember(FAVOURITES_KEY, projectPath, on);
  }

  setArchived(projectPath: string, on: boolean): Promise<void> {
    return this.setMember(ARCHIVED_KEY, projectPath, on);
  }

  setExcluded(projectPath: string, on: boolean): Promise<void> {
    return this.setMember(EXCLUDED_KEY, projectPath, on);
  }

  getFilter(): ProjectFilter {
    const value = this.context.globalState.get<string>(FILTER_STATE_KEY);
    return value === "git" || value === "appwrite" ? value : "all";
  }

  async setFilter(filter: ProjectFilter): Promise<void> {
    await this.context.globalState.update(FILTER_STATE_KEY, filter);
  }

  async remove(projectPath: string): Promise<void> {
    await this.setMember(FAVOURITES_KEY, projectPath, false);
    await this.setMember(ARCHIVED_KEY, projectPath, false);
    await this.context.globalState.update(CREATED_PROJECTS_STATE_KEY, removeProject(this.list(), projectPath));
  }
}

export type SidebarNode = ProjectNode | GroupNode | ResourceNode;

export class ProjectNode extends vscode.TreeItem {
  readonly nodeKind = "project" as const;
  readonly projectPath: string;

  constructor(readonly project: CreatedProject, exists: boolean, readonly kinds: ProjectKinds = { git: false, appwrite: false }) {
    super(project.name, vscode.TreeItemCollapsibleState.None);
    this.projectPath = project.path;
    const badges = [kinds.git ? "Git" : "", kinds.appwrite ? "Appwrite" : ""].filter((badge) => badge.length > 0).join(" + ");
    const open = windowStatus(project.path);
    this.description = exists ? [open === "none" ? "" : WINDOW_LABELS[open], badges, project.path].filter((part) => part.length > 0).join(" · ") : "folder missing";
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

  /** Set by the extension so the view can show the active filter and counts. */
  onSummary: (summary: { shown: number; total: number; filter: ProjectFilter }) => void = () => undefined;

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
    const filter = this.store.getFilter();
    const nodes = await Promise.all(projects.map(async (project) => {
      const exists = await pathExists(project.path);
      const kinds = exists ? await detectKinds(project.path) : { git: false, appwrite: false };
      return new ProjectNode(project, exists, kinds);
    }));
    const shown = nodes.filter((node) => matchesFilter(node.kinds, filter));
    this.onSummary({ shown: shown.length, total: nodes.length, filter });
    return shown;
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
