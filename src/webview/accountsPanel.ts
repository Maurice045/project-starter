import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import * as vscode from "vscode";
import { AccountStore } from "../accounts/accountStore.js";
import type { HostToWebview, SavedConnection } from "../protocol.js";
import { handleAccountsMessage, type AccountsHost } from "./router.js";

/** The Accounts view: which GitHub and Appwrite accounts are signed in, and signing in or switching. Independent of the wizard. */
export class AccountsPanel implements AccountsHost {
  private static current: AccountsPanel | undefined;

  private readonly accounts: AccountStore;

  private constructor(
    private readonly panel: vscode.WebviewPanel,
    private readonly context: vscode.ExtensionContext,
    readonly output: vscode.OutputChannel,
  ) {
    this.accounts = new AccountStore(context);
    this.panel.webview.html = this.renderHtml();
    this.panel.onDidDispose(() => {
      AccountsPanel.current = undefined;
    });
    this.panel.webview.onDidReceiveMessage((message: unknown) => {
      void this.onMessage(message);
    });
    // The accounts can change outside this view (a terminal, the wizard), so look again when it is shown.
    this.panel.onDidChangeViewState((event) => {
      if (event.webviewPanel.visible) {
        void this.onMessage({ type: "ready" });
      }
    });
  }

  static show(context: vscode.ExtensionContext, output: vscode.OutputChannel): void {
    if (AccountsPanel.current) {
      AccountsPanel.current.panel.reveal(vscode.ViewColumn.Active);
      return;
    }
    const panel = vscode.window.createWebviewPanel(
      "projectCreator.accounts",
      "Project Starter: Accounts",
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, "dist", "webview")],
      },
    );
    AccountsPanel.current = new AccountsPanel(panel, context, output);
  }

  post(message: HostToWebview): void {
    void this.panel.webview.postMessage(message);
  }

  openExternal(url: string): void {
    void vscode.env.openExternal(vscode.Uri.parse(url));
  }

  runInTerminal(title: string, command: string, onClosed: () => void): void {
    const terminal = vscode.window.createTerminal({ name: title });
    terminal.show();
    terminal.sendText(process.platform === "win32" ? command : `${command} && exit`);
    const subscription = vscode.window.onDidCloseTerminal((closed) => {
      if (closed === terminal) {
        subscription.dispose();
        onClosed();
      }
    });
    this.context.subscriptions.push(subscription);
  }

  async confirm(message: string, action: string): Promise<boolean> {
    return (await vscode.window.showWarningMessage(message, { modal: true }, action)) === action;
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

  private async onMessage(message: unknown): Promise<void> {
    try {
      await handleAccountsMessage(this, message);
    } catch (error) {
      this.output.appendLine(error instanceof Error ? error.message : "Unknown error.");
    }
  }

  private renderHtml(): string {
    const nonce = randomBytes(16).toString("base64");
    const webview = this.panel.webview;
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview", "styles.css"));
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview", "main.js"));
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
      .replaceAll("__MODE__", "accounts")
      .replaceAll("__NONCE__", nonce)
      .replaceAll("__STYLE__", styleUri.toString())
      .replaceAll("__SCRIPT__", scriptUri.toString());
  }
}
