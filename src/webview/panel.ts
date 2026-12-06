import { SharedTab } from "../shell/sharedTab.js";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import * as vscode from "vscode";
import { LAST_ROOT_STATE_KEY, type HostToWebview, type SavedConnection, type WizardPreset } from "../protocol.js";
import { AccountStore } from "../accounts/accountStore.js";
import { handleWizardMessage, type WizardHost } from "./router.js";

export class ProjectWizardPanel implements WizardHost {
  private static current: ProjectWizardPanel | undefined;

  private readonly accounts: AccountStore;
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
    this.accounts = new AccountStore(context);
    SharedTab.onBusy(this.panel, () => (this.creating ? "The project is still being created. It continues in the background." : undefined));
    this.panel.webview.html = this.renderHtml();
    // Signing in or switching happens in the Accounts view, so look again when the wizard is shown.
    this.panel.onDidChangeViewState((event) => {
      if (event.webviewPanel.visible) {
        void this.onMessage({ type: "refreshAppwrite" });
        void this.onMessage({ type: "refreshGithub" });
      }
    }, null, context.subscriptions);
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
    const panel = SharedTab.open("Project Starter: for Appwrite & Github Projects");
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

  listConnections(): Promise<SavedConnection[]> {
    return this.accounts.list();
  }

  getSavedPassword(id: string): Promise<string | undefined> {
    return this.accounts.password(id);
  }

  saveLogin(details: { endpoint: string; email: string; mfa: string; selfSigned: boolean }, password: string | undefined): Promise<void> {
    return this.accounts.save(details, password);
  }

  forgetLogin(id: string): Promise<void> {
    return this.accounts.forget(id);
  }

  openAccounts(): void {
    void vscode.commands.executeCommand("projectCreator.openAccounts");
  }

  async confirm(message: string, action: string): Promise<boolean> {
    return (await vscode.window.showWarningMessage(message, { modal: true }, action)) === action;
  }

  openExternal(url: string): void {
    void vscode.env.openExternal(vscode.Uri.parse(url));
  }

  private async onMessage(message: unknown): Promise<void> {
    if (message && typeof message === "object" && (message as { type?: unknown }).type === "backToDashboard") {
      if (this.creating) {
        void vscode.window.showInformationMessage("Wait until the project has been created before leaving this screen.");
      } else {
        void vscode.commands.executeCommand("projectCreator.openDashboard");
      }
      return;
    }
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
      .replaceAll("__MODE__", "wizard")
      .replaceAll("__NONCE__", nonce)
      .replaceAll("__STYLE__", styleUri.toString())
      .replaceAll("__SCRIPT__", scriptUri.toString());
  }

  private dispose(): void {
    // When another screen only takes over the tab, a running creation keeps going; closing the tab cancels it.
    if (!SharedTab.isOpen()) {
      this.cancelCreate();
    }
    ProjectWizardPanel.current = undefined;
  }
}
