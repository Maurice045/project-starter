import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import * as vscode from "vscode";

export type WindowStatus = "this" | "other" | "none";

interface Entry {
  folders: string[];
  seen: number;
}

const BEAT_MS = 4000;
const STALE_MS = 12000;

function norm(folder: string): string {
  return path.resolve(folder).replace(/[\\/]+$/, "");
}

/**
 * Lets every editor window know which folders the other windows have open.
 * Windows share the extension's global storage folder, so each one writes a
 * small heartbeat entry into one JSON file there.
 */
export class WindowRegistry implements vscode.Disposable {
  private readonly file: string;
  private readonly id = vscode.env.sessionId;
  private readonly timer: NodeJS.Timeout;
  private readonly changes = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changes.event;
  private lastOther = "";

  constructor(context: vscode.ExtensionContext) {
    const dir = context.globalStorageUri.fsPath;
    mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, "open-windows.json");
    this.beat();
    this.timer = setInterval(() => this.beat(), BEAT_MS);
  }

  private read(): Record<string, Entry> {
    try {
      const parsed = JSON.parse(readFileSync(this.file, "utf8")) as Record<string, Entry>;
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  private beat(): void {
    const now = Date.now();
    const entries = this.read();
    for (const [id, entry] of Object.entries(entries)) {
      if (id !== this.id && (!entry || now - entry.seen > STALE_MS)) {
        delete entries[id];
      }
    }
    entries[this.id] = { folders: this.currentFolders(), seen: now };
    try {
      writeFileSync(this.file, JSON.stringify(entries));
    } catch {
      // Best effort: a failed write only hides the badge.
    }
    const other = JSON.stringify(this.otherFolders().sort());
    if (other !== this.lastOther) {
      this.lastOther = other;
      this.changes.fire();
    }
  }

  currentFolders(): string[] {
    return (vscode.workspace.workspaceFolders ?? []).map((folder) => norm(folder.uri.fsPath));
  }

  private otherFolders(): string[] {
    const now = Date.now();
    return Object.entries(this.read())
      .filter(([id, entry]) => id !== this.id && entry && now - entry.seen <= STALE_MS)
      .flatMap(([, entry]) => entry.folders ?? []);
  }

  status(projectPath: string): WindowStatus {
    const target = norm(projectPath);
    if (this.currentFolders().includes(target)) {
      return "this";
    }
    return this.otherFolders().includes(target) ? "other" : "none";
  }

  dispose(): void {
    clearInterval(this.timer);
    const entries = this.read();
    delete entries[this.id];
    try {
      writeFileSync(this.file, JSON.stringify(entries));
    } catch {
      // Ignore.
    }
    this.changes.dispose();
  }
}

let registry: WindowRegistry | undefined;

export function setWindowRegistry(value: WindowRegistry): void {
  registry = value;
}

export function windowStatus(projectPath: string): WindowStatus {
  return registry?.status(projectPath) ?? "none";
}

export const WINDOW_LABELS: Record<Exclude<WindowStatus, "none">, string> = {
  this: "this project",
  other: "project opened in another window",
};
