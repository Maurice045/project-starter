import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import * as vscode from "vscode";
import { LAST_ROOT_STATE_KEY, type HostToWebview, type SavedConnection, type WizardPreset } from "../protocol.js";

const LOGIN_STATE_KEY = "projectCreator.appwriteLogin";
const LOGIN_PASSWORD_KEY = "projectCreator.appwriteLoginPassword";
const CONNECTIONS_KEY = "projectCreator.appwriteConnections";
const passwordKey = (id: string): string => `${LOGIN_PASSWORD_KEY}.${id}`;
import { connectionId, isCloudEndpoint } from "../services/endpoint.js";
import { handleWizardMessage, type WizardHost } from "./router.js";

export class ProjectWizardPanel implements WizardHost {
  private static current: ProjectWizardPanel | undefined;

  private abortController: AbortController | undefined;
  private creating = false;

  private constructor(
    private readonly panel: vscode.WebviewPanel,
    private readonly context: vscode.ExtensionContext,
    readonly output: vscode.OutputChannel,
    private readonly onCreated: (project: {
    name: string;
    path: string;
    projectId: string;
    endpoint: string;
    organizationId: string;
  }) => Promise<void>,
    private preset: WizardPreset | undefined,
  ) {
    this.panel.webview.html = this.renderHtml();
    this.panel.onDidDispose(() => this.dispose(), null, context.subscriptions);
    this.panel.webview.onDidReceiveMessage(
      (message: unknown) => {
        void this.onMessage(message);
      },
      null,
      context.subscriptions,
    );
  }

  static show(
    context: vscode.ExtensionContext,
    output: vscode.OutputChannel,
    onCreated: (project: {
      name: string;
      path: string;
      projectId: string;
      endpoint: string;
      organizationId: string;
    }) => Promise<void>,
    preset?: WizardPreset,
  ): void {
    if (ProjectWizardPanel.current) {
      ProjectWizardPanel.current.preset = preset;
      ProjectWizardPanel.current.panel.reveal(vscode.ViewColumn.One);
      if (preset) {
        ProjectWizardPanel.current.post({ type: "preset", preset });
      }
      return;
    }
    const panel = vscode.window.createWebviewPanel(
      "projectCreator.wizard",
      "Project Starter: for Appwrite & Github Projects",
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, "dist", "webview")],
      },
    );
    ProjectWizardPanel.current = new ProjectWizardPanel(panel, context, output, onCreated, preset);
  }

  getPreset(): WizardPreset | undefined {
    return this.preset;
  }

  async rememberCreatedProject(project: {
    name: string;
    path: string;
    projectId: string;
    endpoint: string;
    organizationId: string;
  }): Promise<void> {
    await this.onCreated(project);
  }

  post(message: HostToWebview): void {
    void this.panel.webview.postMessage(message);
  }

  getExtensionPath(): string {
    return this.context.extensionUri.fsPath;
  }

  getLastRootFolder(): string {
    return this.context.globalState.get<string>(LAST_ROOT_STATE_KEY) ?? "";
  }

  async rememberRootFolder(rootFolder: string): Promise<void> {
    await this.context.globalState.update(LAST_ROOT_STATE_KEY, rootFolder);
  }

  isCreating(): boolean {
    return this.creating;
  }

  beginCreate(): AbortSignal {
    this.abortController?.abort();
    this.abortController = new AbortController();
    this.creating = true;
    return this.abortController.signal;
  }

  finishCreate(): void {
    this.creating = false;
    this.abortController = undefined;
  }

  cancelCreate(): void {
    this.abortController?.abort();
  }

  async pickFolder(): Promise<string | undefined> {
    const current = this.getLastRootFolder();
    const options: vscode.OpenDialogOptions = {
      canSelectFiles: false,
      canSelectFolders: true,
      canSelectMany: false,
      openLabel: "Choose folder",
      title: "Choose the parent folder for the new project",
    };
    if (current) {
      options.defaultUri = vscode.Uri.file(current);
    }
    const selected = await vscode.window.showOpenDialog(options);
    const folder = selected?.[0];
    if (!folder) {
      return undefined;
    }
    await this.rememberRootFolder(folder.fsPath);
    return folder.fsPath;
  }

  async openProject(projectPath: string): Promise<void> {
    await vscode.commands.executeCommand("vscode.openFolder", vscode.Uri.file(projectPath), {
      forceNewWindow: true,
    });
  }

  runInTerminal(title: string, command: string, onClosed: () => void): void {
    const terminal = vscode.window.createTerminal({ name: title });
    terminal.show();
    // The terminal closes itself after a successful run, which triggers the refresh. On failure it stays open.
    terminal.sendText(process.platform === "win32" ? command : `${command} && exit`);
    const subscription = vscode.window.onDidCloseTerminal((closed) => {
      if (closed === terminal) {
        subscription.dispose();
        onClosed();
      }
    });
    this.context.subscriptions.push(subscription);
  }

  private storedConnections(): Array<Omit<SavedConnection, "passwordSaved">> {
    return this.context.globalState.get<Array<Omit<SavedConnection, "passwordSaved">>>(CONNECTIONS_KEY) ?? [];
  }

  /** Moves the single sign-in of earlier versions into the list of saved connections. */
  private async migrateLegacyLogin(): Promise<void> {
    const legacy = this.context.globalState.get<{ endpoint?: string; email?: string; mfa?: string; selfSigned?: boolean }>(LOGIN_STATE_KEY);
    if (!legacy) {
      return;
    }
    const password = await this.context.secrets.get(LOGIN_PASSWORD_KEY);
    await this.context.globalState.update(LOGIN_STATE_KEY, undefined);
    await this.context.secrets.delete(LOGIN_PASSWORD_KEY);
    if (legacy.endpoint && legacy.email && !isCloudEndpoint(legacy.endpoint)) {
      await this.saveLogin(
        { endpoint: legacy.endpoint, email: legacy.email, mfa: legacy.mfa ?? "", selfSigned: legacy.selfSigned === true },
        password,
      );
    }
  }

  async listConnections(): Promise<SavedConnection[]> {
    await this.migrateLegacyLogin();
    const result: SavedConnection[] = [];
    for (const item of this.storedConnections()) {
      result.push({ ...item, passwordSaved: (await this.context.secrets.get(passwordKey(item.id))) !== undefined });
    }
    return result;
  }

  getSavedPassword(id: string): Promise<string | undefined> {
    return Promise.resolve(this.context.secrets.get(passwordKey(id)));
  }

  async saveLogin(details: { endpoint: string; email: string; mfa: string; selfSigned: boolean }, password: string | undefined): Promise<void> {
    const id = connectionId(details.endpoint, details.email);
    const others = this.storedConnections().filter((item) => item.id !== id);
    await this.context.globalState.update(CONNECTIONS_KEY, [...others, { id, ...details }]);
    if (password !== undefined) {
      await this.context.secrets.store(passwordKey(id), password);
    }
  }

  async forgetLogin(id: string): Promise<void> {
    await this.context.globalState.update(CONNECTIONS_KEY, this.storedConnections().filter((item) => item.id !== id));
    await this.context.secrets.delete(passwordKey(id));
  }

  async confirm(message: string, action: string): Promise<boolean> {
    return (await vscode.window.showWarningMessage(message, { modal: true }, action)) === action;
  }

  openExternal(url: string): void {
    void vscode.env.openExternal(vscode.Uri.parse(url));
  }

  private async onMessage(message: unknown): Promise<void> {
    try {
      await handleWizardMessage(this, message);
    } catch (error) {
      const text = error instanceof Error ? error.message : "Unknown error.";
      this.output.appendLine(text);
      this.post({ type: "failed", message: text });
      this.finishCreate();
    }
  }

  private renderHtml(): string {
    const nonce = randomBytes(16).toString("base64");
    const webview = this.panel.webview;
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview", "styles.css"),
    );
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview", "main.js"),
    );
    const htmlPath = vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview", "ui.html").fsPath;
    const csp = [
      "default-src 'none'",
      `style-src ${webview.cspSource} 'nonce-${nonce}'`,
      `script-src 'nonce-${nonce}' ${webview.cspSource}`,
      `font-src ${webview.cspSource}`,
      `img-src ${webview.cspSource} data:`,
    ].join("; ");
    return readFileSync(htmlPath, "utf8")
      .replaceAll("__CSP__", csp)
      .replaceAll("__NONCE__", nonce)
      .replaceAll("__STYLE__", styleUri.toString())
      .replaceAll("__SCRIPT__", scriptUri.toString());
  }

  private dispose(): void {
    this.cancelCreate();
    ProjectWizardPanel.current = undefined;
  }
}
