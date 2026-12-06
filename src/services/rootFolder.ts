import { homedir } from "node:os";
import path from "node:path";
import * as vscode from "vscode";

/** The project root folder from the settings, as an absolute path, or "" when it is not set. */
export function getRootFolder(): string {
  const value = vscode.workspace.getConfiguration("projectCreator").get<string>("rootFolder", "").trim();
  const expanded = value === "~" || value.startsWith("~/") ? path.join(homedir(), value.slice(1)) : value;
  return expanded && path.isAbsolute(expanded) ? path.resolve(expanded) : "";
}

/** Returns the project root folder; when none is set, asks for one and saves it in the settings. */
export async function requireRootFolder(): Promise<string> {
  const current = getRootFolder();
  if (current) {
    return current;
  }
  const picked = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    openLabel: "Use as project root folder",
    title: "Choose the project root folder",
  });
  const folder = picked?.[0]?.fsPath;
  if (!folder) {
    return "";
  }
  await vscode.workspace.getConfiguration("projectCreator").update("rootFolder", folder, vscode.ConfigurationTarget.Global);
  return folder;
}
