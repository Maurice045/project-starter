import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { getAlertPrefs, hasActiveAlert, saveAlertPrefs } from "../services/projectFlags.js";
import { SharedTab } from "../shell/sharedTab.js";
import type { CreatedProjectStore } from "../sidebar/projectTree.js";
import { notificationLog } from "./notificationLog.js";
import { renderNotifications, type NotificationProject, type NotificationsTab } from "./notificationsView.js";

const CONFIG_LABELS = {
  notify: "Appwrite config differs: notify me",
  push: "Appwrite config differs: push local to Appwrite automatically",
  pull: "Appwrite config differs: pull Appwrite to local automatically",
} as const;

/** The overview of all active notifications, with a way to switch each one off. */
export class NotificationsPanel {
  private static current: NotificationsPanel | undefined;
  private tab: NotificationsTab = "active";

  private constructor(private readonly panel: vscode.WebviewPanel, private readonly store: CreatedProjectStore) {
    const subscription = notificationLog.onDidChange(() => this.paint());
    this.panel.onDidDispose(() => {
      subscription.dispose();
      if (NotificationsPanel.current === this) {
        NotificationsPanel.current = undefined;
      }
    });
    this.panel.webview.onDidReceiveMessage((message: unknown) => void this.onMessage(message));
    this.paint();
  }

  static show(store: CreatedProjectStore): void {
    if (NotificationsPanel.current) {
      NotificationsPanel.current.panel.reveal();
      return;
    }
    NotificationsPanel.current = new NotificationsPanel(SharedTab.open("Project Starter: Notifications"), store);
  }

  /** The projects that have a notification on, with the interval that applies to each. */
  private projects(): NotificationProject[] {
    const setting = (kind: "config" | "git", fallback: number): number => {
      const value = vscode.workspace.getConfiguration(`projectCreator.alerts.${kind}`).get<number>("intervalMinutes", fallback);
      return Math.max(5, Math.round(Number.isFinite(value) ? value : fallback));
    };
    return this.store.list().flatMap((project) => {
      const prefs = getAlertPrefs(project.path);
      if (!hasActiveAlert(prefs)) {
        return [];
      }
      const rows: NotificationProject["rows"] = [];
      if (prefs.config !== "off") {
        rows.push({ kind: "config", label: CONFIG_LABELS[prefs.config], minutes: prefs.configMinutes || setting("config", 60), own: prefs.configMinutes > 0 });
      }
      if (prefs.git) {
        rows.push({ kind: "git", label: "Git repository has new commits: notify me", minutes: prefs.gitMinutes || setting("git", 15), own: prefs.gitMinutes > 0 });
      }
      return [{ name: project.name, path: project.path, rows }];
    });
  }

  private paint(): void {
    this.panel.webview.html = renderNotifications(this.projects(), notificationLog.list(), this.tab, randomBytes(16).toString("base64"), this.panel.webview.cspSource);
  }

  private async onMessage(message: unknown): Promise<void> {
    if (!message || typeof message !== "object") {
      return;
    }
    const { type, path, kind, id } = message as { type?: unknown; path?: unknown; kind?: unknown; id?: unknown };
    if (type === "dashboard") {
      void vscode.commands.executeCommand("projectCreator.openDashboard");
    } else if (type === "check") {
      void vscode.commands.executeCommand("projectCreator.checkForChanges");
    } else if (type === "tab" && (kind === "active" || kind === "log")) {
      this.tab = kind;
      this.paint();
    } else if (type === "seen" && typeof id === "string") {
      await notificationLog.markSeen(id);
    } else if (type === "seenAll") {
      await notificationLog.markSeen();
    } else if (type === "clearLog") {
      await notificationLog.clear();
    } else if (type === "align" && typeof path === "string") {
      void vscode.commands.executeCommand("projectCreator.alignConfig", { projectPath: path });
    } else if (type === "details" && typeof path === "string") {
      void vscode.commands.executeCommand("projectCreator.openProjectDetails", path);
    } else if (type === "off" && typeof path === "string" && (kind === "config" || kind === "git")) {
      const prefs = getAlertPrefs(path);
      await saveAlertPrefs(path, kind === "config" ? { ...prefs, config: "off" } : { ...prefs, git: false });
      this.paint();
    }
  }
}
