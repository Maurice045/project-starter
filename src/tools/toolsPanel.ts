import { SharedTab } from "../shell/sharedTab.js";
import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { formatCommandError } from "../services/errors.js";
import { requireRootFolder } from "../services/rootFolder.js";
import type { CreatedProjectStore } from "../sidebar/projectTree.js";
import {
  listAppwriteCreate,
  listAppwriteImport,
  listGitCreate,
  listGithubImport,
  runAppwriteCreate,
  runAppwriteImport,
  runGitCreate,
  runGithubImport,
  type ToolContext,
  type ToolId,
  type ToolList,
  type ToolResult,
} from "./toolsService.js";
import { renderTools, TOOLS, type ToolsState } from "./toolsView.js";

/** The Tools view: bulk import and bulk create, each with a list to choose from first. */
export class ToolsPanel {
  private static current: ToolsPanel | undefined;
  private state: ToolsState = { kind: "home" };
  private tool: ToolId | undefined;
  private list: ToolList = { items: [], options: [], message: "" };
  private root = "";
  private busy = false;
  /** Set when another screen took over the tab while a run was going on. */
  private left = false;

  private constructor(
    private readonly panel: vscode.WebviewPanel,
    private readonly store: CreatedProjectStore,
    private readonly onChanged: () => void,
  ) {
    SharedTab.onBusy(this.panel, () => (this.busy && this.state.kind === "running" ? `${this.state.title} continues in the background. You will be notified when it is done.` : undefined));
    this.panel.onDidDispose(() => {
      this.left = true;
      if (ToolsPanel.current === this) {
        ToolsPanel.current = undefined;
      }
    });
    this.panel.webview.onDidReceiveMessage((message: unknown) => void this.onMessage(message));
    this.paint();
  }

  static show(store: CreatedProjectStore, onChanged: () => void): void {
    if (ToolsPanel.current) {
      ToolsPanel.current.panel.reveal();
      return;
    }
    const panel = SharedTab.open("Project Starter: Tools");
    ToolsPanel.current = new ToolsPanel(panel, store, onChanged);
  }

  private paint(): void {
    this.panel.webview.html = renderTools(this.state, randomBytes(16).toString("base64"), this.panel.webview.cspSource);
  }

  private set(state: ToolsState): void {
    this.state = state;
    this.paint();
  }

  private context(): ToolContext {
    return {
      projects: this.store.list(),
      root: this.root,
      add: async (project) => {
        await this.store.add(project);
        this.onChanged();
      },
    };
  }

  private async onMessage(message: unknown): Promise<void> {
    if (!message || typeof message !== "object" || this.busy) {
      return;
    }
    const record = message as Record<string, unknown>;
    if (record.type === "dashboard") {
      void vscode.commands.executeCommand("projectCreator.openDashboard");
    } else if (record.type === "home") {
      this.set({ kind: "home" });
    } else if (record.type === "open" && TOOLS.some((tool) => tool.id === record.tool)) {
      await this.open(record.tool as ToolId);
    } else if (record.type === "run" && this.tool && this.state.kind === "list") {
      const keys = new Set(Array.isArray(record.keys) ? record.keys.filter((key): key is string => typeof key === "string") : []);
      const options = record.options && typeof record.options === "object" ? record.options as Record<string, string> : {};
      await this.run(this.tool, keys, options);
    }
  }

  private async open(tool: ToolId): Promise<void> {
    const title = TOOLS.find((item) => item.id === tool)?.title ?? "Tool";
    this.busy = true;
    this.set({ kind: "loading", title });
    try {
      if (tool === "githubImport" || tool === "appwriteImport") {
        this.root = await requireRootFolder();
        if (!this.root) {
          this.set({ kind: "home", notice: "Choose a project root folder first (setting: Project Starter › Root Folder)." });
          return;
        }
      }
      const ctx = this.context();
      this.list = tool === "githubImport" ? await listGithubImport(ctx)
        : tool === "appwriteImport" ? await listAppwriteImport(ctx)
        : tool === "appwriteCreate" ? await listAppwriteCreate(ctx)
        : await listGitCreate(ctx);
      this.tool = tool;
      this.set({ kind: "list", tool, list: this.list });
    } catch (error) {
      this.set({ kind: "error", title, message: formatCommandError(error) });
    } finally {
      this.busy = false;
    }
  }

  private async run(tool: ToolId, keys: ReadonlySet<string>, options: Record<string, string>): Promise<void> {
    const items = this.list.items.filter((item) => keys.has(item.key));
    if (items.length === 0) {
      return;
    }
    const title = TOOLS.find((item) => item.id === tool)?.title ?? "Tool";
    this.busy = true;
    const progress = (done: number, total: number, label: string): void => this.set({ kind: "running", title, done, total, label });
    progress(0, items.length, items[0]?.label ?? "");
    try {
      const ctx = this.context();
      let results: ToolResult[];
      if (tool === "githubImport") {
        results = await runGithubImport(ctx, items, progress);
      } else if (tool === "appwriteImport") {
        results = await runAppwriteImport(ctx, items, progress);
      } else if (tool === "appwriteCreate") {
        const known = new Set((this.list.options.find((option) => option.name === "organizationId")?.choices ?? []).map((choice) => choice.value));
        results = await runAppwriteCreate(ctx, items, options, known, progress);
        for (const [index, result] of results.entries()) {
          const path = items[index]?.key;
          if (result.ok && path) {
            await this.store.setNonAppwrite(path, false);
          }
        }
      } else {
        results = await runGitCreate(ctx, items, options, progress);
      }
      this.onChanged();
      const failed = results.filter((result) => !result.ok);
      if (this.left) {
        void vscode.window.showInformationMessage(`${title}: ${results.length - failed.length} done${failed.length > 0 ? `, ${failed.length} failed (${failed.map((result) => result.label).join(", ")})` : ""}.`);
        return;
      }
      if (failed.length === 0) {
        void vscode.window.showInformationMessage(`${title}: ${results.length} item${results.length === 1 ? "" : "s"} done.`);
        await vscode.commands.executeCommand("projectCreator.openDashboard");
        return;
      }
      this.set({ kind: "result", title, results });
    } catch (error) {
      this.set({ kind: "error", title, message: formatCommandError(error) });
    } finally {
      this.busy = false;
    }
  }
}
