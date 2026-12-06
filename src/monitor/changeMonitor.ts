import path from "node:path";
import * as vscode from "vscode";
import { applyAlignState, loadAlignState } from "../details/alignPanel.js";
import type { AlignAction, AlignDiff } from "../services/alignDiff.js";
import { checkGitBehind, diffSignature, intervalMs, pullFastForward } from "../services/changeCheck.js";
import { formatCommandError } from "../services/errors.js";
import { detectKinds } from "../services/projectScan.js";
import type { CreatedProjectStore } from "../sidebar/projectTree.js";

type Kind = "config" | "git";

const STATE_KEY = "projectCreator.alertsSeen";
const FIRST_CHECK_DELAY_MS = 30_000;
const DEFAULT_MINUTES: Record<Kind, number> = { config: 60, git: 15 };

/** Periodically checks the listed projects and raises notifications, as set in the extension settings. */
export class ChangeMonitor implements vscode.Disposable {
  private readonly timers = new Map<Kind, ReturnType<typeof setInterval>>();
  private readonly first = new Map<Kind, ReturnType<typeof setTimeout>>();
  private readonly running = new Set<Kind>();
  private readonly subscription: vscode.Disposable;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly store: CreatedProjectStore,
    private readonly output: vscode.OutputChannel,
  ) {
    this.subscription = vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("projectCreator.alerts")) {
        this.schedule();
      }
    });
    this.schedule();
  }

  dispose(): void {
    this.clear();
    this.subscription.dispose();
  }

  /** Runs the enabled checks now, or both when `all` is set, and reports when nothing needs attention. */
  async runNow(all: boolean): Promise<void> {
    const kinds = (["config", "git"] as const).filter((kind) => all || this.enabled(kind));
    let notified = 0;
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "Checking projects for changes" }, async () => {
      for (const kind of kinds) {
        notified += await this.check(kind, true);
      }
    });
    if (notified === 0) {
      void vscode.window.showInformationMessage("No changes found: the configs are aligned and the repositories are up to date.");
    }
  }

  private enabled(kind: Kind): boolean {
    return vscode.workspace.getConfiguration(`projectCreator.alerts.${kind}`).get<boolean>("enabled", false);
  }

  private schedule(): void {
    this.clear();
    for (const kind of ["config", "git"] as const) {
      if (!this.enabled(kind)) {
        continue;
      }
      const minutes = vscode.workspace.getConfiguration(`projectCreator.alerts.${kind}`).get<number>("intervalMinutes", DEFAULT_MINUTES[kind]);
      this.first.set(kind, setTimeout(() => void this.check(kind, false), FIRST_CHECK_DELAY_MS));
      this.timers.set(kind, setInterval(() => void this.check(kind, false), intervalMs(minutes, DEFAULT_MINUTES[kind])));
    }
  }

  private clear(): void {
    for (const timer of this.timers.values()) {
      clearInterval(timer);
    }
    for (const timer of this.first.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this.first.clear();
  }

  private seen(): Record<string, string> {
    return this.context.globalState.get<Record<string, string>>(STATE_KEY) ?? {};
  }

  private async remember(key: string, value: string): Promise<void> {
    const next = { ...this.seen() };
    if (value) {
      next[key] = value;
    } else {
      delete next[key];
    }
    await this.context.globalState.update(STATE_KEY, next);
  }

  /** Checks every listed project. Returns how many notifications were shown. `force` ignores what was announced before. */
  private async check(kind: Kind, force: boolean): Promise<number> {
    if (this.running.has(kind)) {
      return 0;
    }
    this.running.add(kind);
    let notified = 0;
    try {
      const checkedRoots = new Set<string>();
      for (const project of this.store.list()) {
        const exists = await detectKinds(project.path).catch(() => undefined);
        if (!exists) {
          continue;
        }
        try {
          notified += kind === "config"
            ? await this.checkConfig(project, exists.appwrite, force)
            : await this.checkGit(project, checkedRoots, force);
        } catch (error) {
          this.output.appendLine(`[alerts:${kind}] ${project.name}: ${formatCommandError(error)}`);
        }
      }
    } finally {
      this.running.delete(kind);
    }
    return notified;
  }

  private async checkConfig(project: { name: string; path: string }, hasConfig: boolean, force: boolean): Promise<number> {
    if (!hasConfig) {
      return 0;
    }
    const state = await loadAlignState(project.path);
    let diffs = state.diffs;
    const key = `config:${project.path}`;
    if (diffs.length > 0 && this.configMode() === "auto") {
      diffs = await this.autoAlign(project, state, diffs);
    }
    const signature = diffSignature(diffs);
    if (!signature) {
      await this.remember(key, "");
      return 0;
    }
    if (!force && this.seen()[key] === signature) {
      return 0;
    }
    await this.remember(key, signature);
    void vscode.window.showWarningMessage(
      `${project.name}: appwrite.config.json no longer matches the Appwrite project (${diffs.length} difference${diffs.length === 1 ? "" : "s"}).`,
      "Review differences",
    ).then((choice) => {
      if (choice === "Review differences") {
        void vscode.commands.executeCommand("projectCreator.alignConfig", { projectPath: project.path });
      }
    });
    return 1;
  }

  private configMode(): "notify" | "auto" {
    return vscode.workspace.getConfiguration("projectCreator.alerts.config").get<string>("mode", "notify") === "auto" ? "auto" : "notify";
  }

  /** Aligns automatically in the configured direction. Returns the differences that still need a manual review. */
  private async autoAlign(
    project: { name: string; path: string },
    state: Awaited<ReturnType<typeof loadAlignState>>,
    diffs: AlignDiff[],
  ): Promise<AlignDiff[]> {
    const pull = vscode.workspace.getConfiguration("projectCreator.alerts.config").get<string>("autoDirection", "pullAppwriteToLocal") !== "pushLocalToAppwrite";
    // Pushing never deletes Appwrite resources on its own, and Git-linked sites and functions deploy through Git.
    const eligible = pull ? diffs : diffs.filter((diff) => diff.presence !== "remote-only" && !diff.appwriteBlocked);
    const remaining = diffs.filter((diff) => !eligible.includes(diff));
    if (eligible.length === 0) {
      return remaining;
    }
    const action: AlignAction = pull ? "config" : "appwrite";
    const choices: Record<string, AlignAction> = Object.fromEntries(eligible.map((diff) => [diff.id, action]));
    try {
      await applyAlignState(project.path, { ...state, diffs: eligible }, choices);
      void vscode.window.showInformationMessage(
        `${project.name}: ${eligible.length} difference${eligible.length === 1 ? "" : "s"} aligned automatically (${pull ? "Appwrite pulled to local" : "local pushed to Appwrite"}).`,
      );
      return remaining;
    } catch (error) {
      this.output.appendLine(`[alerts:config] ${project.name}: auto align failed: ${formatCommandError(error)}`);
      void vscode.window.showErrorMessage(`${project.name}: automatic align failed: ${formatCommandError(error)}`);
      return diffs;
    }
  }

  private async checkGit(project: { name: string; path: string }, checkedRoots: Set<string>, force: boolean): Promise<number> {
    const result = await checkGitBehind(project.path);
    if (!result || checkedRoots.has(result.root)) {
      return 0;
    }
    checkedRoots.add(result.root);
    const key = `git:${result.root}`;
    if (result.behind === 0) {
      await this.remember(key, "");
      return 0;
    }
    if (!force && this.seen()[key] === result.upstreamCommit) {
      return 0;
    }
    await this.remember(key, result.upstreamCommit);
    const latest = result.subjects[0] ? ` Latest: ${result.subjects[0]}` : "";
    void vscode.window.showInformationMessage(
      `${project.name} (${path.basename(result.root)}): ${result.behind} new commit${result.behind === 1 ? "" : "s"} on ${result.upstream}.${latest}`,
      "Pull (fast-forward)",
    ).then(async (choice) => {
      if (choice !== "Pull (fast-forward)") {
        return;
      }
      try {
        await pullFastForward(result.root);
        await this.remember(key, "");
        void vscode.window.showInformationMessage(`${project.name} is up to date.`);
      } catch (error) {
        void vscode.window.showErrorMessage(`Pull failed: ${formatCommandError(error)}`);
      }
    });
    return 1;
  }
}
