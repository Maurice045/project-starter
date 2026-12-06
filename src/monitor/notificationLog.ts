import * as vscode from "vscode";

export interface LogEntry {
  id: string;
  /** Epoch milliseconds. */
  time: number;
  kind: "config" | "git";
  projectName: string;
  projectPath: string;
  message: string;
  seen: boolean;
}

const STATE_KEY = "projectCreator.notificationLog";
const MAX_ENTRIES = 200;

/** Every notification that was raised, kept across sessions, with a seen flag. */
class NotificationLog {
  private context: vscode.ExtensionContext | undefined;
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChange = this.emitter.event;

  init(context: vscode.ExtensionContext): void {
    this.context = context;
    context.subscriptions.push(this.emitter);
  }

  /** Newest first. */
  list(): LogEntry[] {
    return this.context?.globalState.get<LogEntry[]>(STATE_KEY) ?? [];
  }

  unseen(): number {
    return this.list().filter((entry) => !entry.seen).length;
  }

  async add(entry: Omit<LogEntry, "id" | "time" | "seen">): Promise<void> {
    const next: LogEntry = { ...entry, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, time: Date.now(), seen: false };
    await this.save([next, ...this.list()].slice(0, MAX_ENTRIES));
  }

  /** Marks one entry (or, without an id, all entries) as seen. */
  async markSeen(id?: string): Promise<void> {
    await this.save(this.list().map((entry) => (id === undefined || entry.id === id ? { ...entry, seen: true } : entry)));
  }

  async clear(): Promise<void> {
    await this.save([]);
  }

  private async save(entries: LogEntry[]): Promise<void> {
    await this.context?.globalState.update(STATE_KEY, entries);
    this.emitter.fire();
  }
}

export const notificationLog = new NotificationLog();
