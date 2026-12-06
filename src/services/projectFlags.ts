/** Lets code outside the extension host wiring ask whether a project was marked as a non-Appwrite project. */
let source: (projectPath: string) => boolean = () => false;

export function setNonAppwriteSource(value: (projectPath: string) => boolean): void {
  source = value;
}

export function isNonAppwrite(projectPath: string): boolean {
  return source(projectPath);
}

/** What to do when the config of a project drifts from Appwrite: nothing, notify, or align automatically. */
export type ConfigAlert = "off" | "notify" | "push" | "pull";

/** The notifications of one project. Both are off until the user switches them on in the project details. */
export interface AlertPrefs {
  config: ConfigAlert;
  git: boolean;
  /** Minutes between two config checks of this project; 0 uses the interval of the extension settings. */
  configMinutes: number;
  /** Minutes between two Git checks of this project; 0 uses the interval of the extension settings. */
  gitMinutes: number;
}

const OFF: AlertPrefs = { config: "off", git: false, configMinutes: 0, gitMinutes: 0 };
let alertSource: (projectPath: string) => AlertPrefs = () => OFF;
let alertSink: (projectPath: string, prefs: AlertPrefs) => Promise<void> = async () => undefined;

export function setAlertPrefsAccess(read: (projectPath: string) => AlertPrefs, write: (projectPath: string, prefs: AlertPrefs) => Promise<void>): void {
  alertSource = read;
  alertSink = write;
}

export function getAlertPrefs(projectPath: string): AlertPrefs {
  return alertSource(projectPath);
}

export function saveAlertPrefs(projectPath: string, prefs: AlertPrefs): Promise<void> {
  return alertSink(projectPath, prefs);
}

/** Reads stored preferences defensively: anything unknown counts as off. */
export function parseAlertPrefs(value: unknown): AlertPrefs {
  const record = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const config = record.config === "notify" || record.config === "push" || record.config === "pull" ? record.config : "off";
  return { config, git: record.git === true, configMinutes: minutes(record.configMinutes), gitMinutes: minutes(record.gitMinutes) };
}

/** A project interval: at least 5 minutes, or 0 for "use the setting of the extension". */
export function minutes(value: unknown): number {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : 0;
  return Number.isFinite(number) && number > 0 ? Math.max(5, Math.round(number)) : 0;
}

/** Whether any notification of the project is switched on. */
export function hasActiveAlert(prefs: AlertPrefs): boolean {
  return prefs.config !== "off" || prefs.git;
}
