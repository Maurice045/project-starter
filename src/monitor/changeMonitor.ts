import path from "node:path";
import * as vscode from "vscode";
import { applyAlignState, loadAlignState } from "../details/alignPanel.js";
import type { AlignAction, AlignDiff } from "../services/alignDiff.js";
import { checkGitBehind, diffSignature, projectIntervalMs, pullFastForward } from "../services/changeCheck.js";
import { formatCommandError } from "../services/errors.js";
import { detectKinds } from "../services/projectScan.js";
import { getAlertPrefs } from "../services/projectFlags.js";
import { notificationLog } from "./notificationLog.js";
import type { CreatedProjectStore } from "../sidebar/projectTree.js";

type Kind = "config" | "git";

const STATE_KEY = "projectCreator.alertsSeen";
const FIRST_CHECK_DELAY_MS = 30_000;
const TICK_MS = 60_000;
const DEFAULT_MINUTES: Record<Kind, number> = { config: 60, git: 15 };

/** Periodically checks the listed projects and raises notifications, as set per project in its details. */
export class ChangeMonitor implements vscode.Disposable {
  private timer: ReturnType<typeof setInterval> | undefined;
  private first: ReturnType<typeof setTimeout> | undefined;
  private readonly lastRun = new Map<string, number>();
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

  /** Runs both checks now for the projects that have notifications switched on, and reports when nothing needs attention. */
  async runNow(): Promise<void> {
    const kinds = ["config", "git"] as const;
    if (!this.store.list().some((project) => this.wants("config", project.path) || this.wants("git", project.path))) {
      void vscode.window.showInformationMessage("No project has notifications switched on. Turn them on in the details of a project.");
      return;
    }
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

  /** Whether the project has this kind of notification switched on. */
  private wants(kind: Kind, projectPath: string): boolean {
    const prefs = getAlertPrefs(projectPath);
    return kind === "config" ? prefs.config !== "off" : prefs.git;
  }

  /** One tick a minute; every project is checked when its own (or the default) interval has passed. */
  private schedule(): void {
    this.clear();
    this.first = setTimeout(() => void this.tick(), FIRST_CHECK_DELAY_MS);
    this.timer = setInterval(() => void this.tick(), TICK_MS);
  }

  private async tick(): Promise<void> {
    for (const kind of ["config", "git"] as const) {
      await this.check(kind, false);
    }
  }

  /** The minutes between two checks of a project: its own interval, else the extension setting. */
  private dueAfterMs(kind: Kind, projectPath: string): number {
    const prefs = getAlertPrefs(projectPath);
    const setting = vscode.workspace.getConfiguration(`projectCreator.alerts.${kind}`).get<number>("intervalMinutes", DEFAULT_MINUTES[kind]);
    return projectIntervalMs(kind === "config" ? prefs.configMinutes : prefs.gitMinutes, setting, DEFAULT_MINUTES[kind]);
  }

  private clear(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
    if (this.first) {
      clearTimeout(this.first);
    }
    this.timer = undefined;
    this.first = undefined;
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
        if (!this.wants(kind, project.path)) {
          continue;
        }
        const runKey = `${kind}:${project.path}`;
        if (!force && Date.now() - (this.lastRun.get(runKey) ?? 0) < this.dueAfterMs(kind, project.path) - TICK_MS / 2) {
          continue;
        }
        this.lastRun.set(runKey, Date.now());
        const exists = await detectKinds(project.path).catch(() => undefined);
        if (!exists) {
          continue;
        }
        if (this.store.nonAppwrite().includes(project.path)) {
          exists.appwrite = false;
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
    if (diffs.length > 0 && getAlertPrefs(project.path).config !== "notify") {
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
    const text = `${project.name}: appwrite.config.json no longer matches the Appwrite project (${diffs.length} difference${diffs.length === 1 ? "" : "s"}).`;
    await notificationLog.add({ kind: "config", projectName: project.name, projectPath: project.path, message: text });
    void vscode.window.showWarningMessage(
      text,
      "Review differences",
    ).then((choice) => {
      if (choice === "Review differences") {
        void vscode.commands.executeCommand("projectCreator.alignConfig", { projectPath: project.path });
      }
    });
    return 1;
  }

  /** Aligns automatically in the configured direction. Returns the differences that still need a manual review. */
  private async autoAlign(
    project: { name: string; path: string },
    state: Awaited<ReturnType<typeof loadAlignState>>,
    diffs: AlignDiff[],
  ): Promise<AlignDiff[]> {
    const pull = getAlertPrefs(project.path).config === "pull";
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
    const text = `${project.name} (${path.basename(result.root)}): ${result.behind} new commit${result.behind === 1 ? "" : "s"} on ${result.upstream}.${latest}`;
    await notificationLog.add({ kind: "git", projectName: project.name, projectPath: project.path, message: text });
    void vscode.window.showInformationMessage(
      text,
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
