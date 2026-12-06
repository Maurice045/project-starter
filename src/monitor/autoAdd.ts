import { watch, type FSWatcher } from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import { getRootFolder } from "../services/rootFolder.js";
import { findProjects } from "../services/projectScan.js";
import type { CreatedProjectStore } from "../sidebar/projectTree.js";

const DEBOUNCE_MS = 4000;
const STARTUP_DELAY_MS = 5000;

/** Adds the projects that appear in the configured project root folder to the list. */
export class AutoAdd implements vscode.Disposable {
  private watcher: FSWatcher | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private readonly subscription: vscode.Disposable;

  constructor(
    private readonly store: CreatedProjectStore,
    private readonly output: vscode.OutputChannel,
    private readonly onAdded: () => void,
  ) {
    this.subscription = vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("projectCreator.autoAdd") || event.affectsConfiguration("projectCreator.rootFolder")) {
        this.start();
      }
    });
    this.start(STARTUP_DELAY_MS);
  }

  dispose(): void {
    this.stop();
    this.subscription.dispose();
  }

  static enabled(): boolean {
    return vscode.workspace.getConfiguration("projectCreator.autoAdd").get<boolean>("enabled", false);
  }

  private stop(): void {
    this.watcher?.close();
    this.watcher = undefined;
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private start(delay = 0): void {
    this.stop();
    const root = getRootFolder();
    if (!AutoAdd.enabled() || !root) {
      return;
    }
    try {
      this.watcher = watch(root, { recursive: true }, (_event, name) => {
        const changed = String(name ?? "").split(path.sep);
        const inside = changed.some((part, index) => part === "node_modules" || (part === ".git" && index < changed.length - 1));
        if (!inside) {
          this.schedule(DEBOUNCE_MS);
        }
      });
      this.watcher.on("error", (error) => this.output.appendLine(`[auto add] watching ${root} failed: ${error.message}`));
    } catch (error) {
      this.output.appendLine(`[auto add] cannot watch ${root}: ${error instanceof Error ? error.message : String(error)}`);
    }
    this.schedule(delay);
  }

  private schedule(delay: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.scan(), delay);
  }

  private async scan(): Promise<void> {
    const root = getRootFolder();
    if (this.running || !AutoAdd.enabled() || !root) {
      return;
    }
    this.running = true;
    try {
      const known = new Set(this.store.list().map((project) => project.path));
      const excluded = new Set(this.store.excluded());
      const added: string[] = [];
      for (const project of await findProjects(root)) {
        if (!project.exists || project.appwrite.error || known.has(project.path) || excluded.has(project.path)) {
          continue;
        }
        await this.store.add({
          name: project.name,
          path: project.path,
          createdAt: new Date().toISOString(),
          projectId: project.appwrite.projectId,
          endpoint: project.appwrite.endpoint,
          organizationId: project.appwrite.organizationId,
        });
        added.push(project.name);
      }
      if (added.length > 0) {
        this.onAdded();
        void vscode.window.showInformationMessage(`Added to Project Starter: ${added.join(", ")}`);
      }
    } catch (error) {
      this.output.appendLine(`[auto add] ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.running = false;
    }
  }
}
