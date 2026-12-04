import { readFileSync } from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import type { WizardPreset } from "./protocol.js";
import { DetailsPanel } from "./details/detailsPanel.js";
import { CreatedProjectStore, CreatedProjectsTree, GroupNode, PROJECTS_VIEW_ID, ProjectNode, ResourceNode } from "./sidebar/projectTree.js";
import { ProjectWizardPanel } from "./webview/panel.js";

export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel("Project Creator");
  const store = new CreatedProjectStore(context);
  const projectsTree = new CreatedProjectsTree(store);
  context.subscriptions.push(output, projectsTree);
  context.subscriptions.push(vscode.window.registerTreeDataProvider(PROJECTS_VIEW_ID, projectsTree));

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
    vscode.commands.registerCommand("projectCreator.refreshProjects", () => {
      projectsTree.refresh();
    }),
    vscode.commands.registerCommand("projectCreator.openProject", async (value: unknown) => {
      const projectPath = readProjectPath(value);
      if (!projectPath) {
        return;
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
    vscode.commands.registerCommand("projectCreator.removeProject", async (item: unknown) => {
      const projectPath = readProjectPath(item);
      if (!projectPath) {
        return;
      }
      await store.remove(projectPath);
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
