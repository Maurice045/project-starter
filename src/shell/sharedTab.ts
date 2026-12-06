import * as vscode from "vscode";

type Listener<T> = (value: T) => unknown;

/**
 * One editor tab for every Project Starter screen (dashboard, tools, accounts, wizard, details).
 * A screen gets a stand-in for a webview panel. Opening another screen replaces the one shown:
 * the previous screen is disposed, like when its own tab is closed, so each screen keeps working as before.
 */
export class SharedTab {
  private static extensionUri: vscode.Uri | undefined;
  private static real: vscode.WebviewPanel | undefined;
  private static active: Screen | undefined;

  static init(context: vscode.ExtensionContext): void {
    SharedTab.extensionUri = context.extensionUri;
  }

  /** Names what a screen is still busy with, so a notification can say it carries on after another screen replaces it. */
  static onBusy(panel: vscode.WebviewPanel, notice: () => string | undefined): void {
    (panel as unknown as Screen).setBusy(notice);
  }

  /** Whether the tab is open. */
  static isOpen(): boolean {
    return SharedTab.real !== undefined;
  }

  static open(title: string, focus = true): vscode.WebviewPanel {
    if (!SharedTab.extensionUri) {
      throw new Error("The shared tab is not initialised.");
    }
    let real = SharedTab.real;
    if (real) {
      real.reveal(undefined, !focus);
    } else {
      real = vscode.window.createWebviewPanel(
        "projectCreator.shell",
        title,
        { viewColumn: vscode.ViewColumn.Active, preserveFocus: !focus },
        {
          enableScripts: true,
          retainContextWhenHidden: true,
          localResourceRoots: [vscode.Uri.joinPath(SharedTab.extensionUri, "dist", "webview")],
        },
      );
      const created = real;
      SharedTab.real = created;
      created.onDidDispose(() => {
        SharedTab.real = undefined;
        const screen = SharedTab.active;
        SharedTab.active = undefined;
        screen?.end();
      });
      created.webview.onDidReceiveMessage((message: unknown) => SharedTab.active?.deliver(message));
      created.onDidChangeViewState((event) => SharedTab.active?.visibility(event.webviewPanel.visible));
    }
    const previous = SharedTab.active;
    const notice = previous?.busyNotice();
    if (notice) {
      void vscode.window.showInformationMessage(notice);
    }
    const screen: Screen = new Screen(real, title, (): boolean => SharedTab.active === screen);
    SharedTab.active = screen;
    previous?.end();
    real.title = title;
    real.webview.html = "<!DOCTYPE html><html><body></body></html>";
    return screen as unknown as vscode.WebviewPanel;
  }
}

class Screen {
  private html = "";
  private panelTitle: string;
  private ended = false;
  private readonly messages: Array<Listener<unknown>> = [];
  private readonly disposals: Array<() => unknown> = [];
  private readonly views: Array<Listener<{ webviewPanel: Screen }>> = [];

  readonly webview: Record<string, unknown>;

  constructor(
    private readonly real: vscode.WebviewPanel,
    title: string,
    private readonly isActive: () => boolean,
  ) {
    this.panelTitle = title;
    const self = this;
    this.webview = {
      get html(): string {
        return self.html;
      },
      set html(value: string) {
        self.html = value;
        if (self.isActive()) {
          self.real.webview.html = value;
        }
      },
      postMessage: (message: unknown): Thenable<boolean> => (this.isActive() ? this.real.webview.postMessage(message) : Promise.resolve(false)),
      onDidReceiveMessage: (listener: Listener<unknown>, thisArg?: unknown, disposables?: vscode.Disposable[]): vscode.Disposable => this.listen(this.messages, listener, thisArg, disposables),
      asWebviewUri: (uri: vscode.Uri): vscode.Uri => this.real.webview.asWebviewUri(uri),
      get cspSource(): string {
        return self.real.webview.cspSource;
      },
    };
  }

  private busy: () => string | undefined = () => undefined;

  setBusy(notice: () => string | undefined): void {
    this.busy = notice;
  }

  busyNotice(): string | undefined {
    return this.busy();
  }

  get title(): string {
    return this.panelTitle;
  }

  set title(value: string) {
    this.panelTitle = value;
    if (this.isActive()) {
      this.real.title = value;
    }
  }

  get visible(): boolean {
    return this.isActive() && this.real.visible;
  }

  reveal(column?: vscode.ViewColumn, preserveFocus?: boolean): void {
    if (this.isActive()) {
      this.real.reveal(column, preserveFocus);
    }
  }

  onDidDispose(listener: () => unknown, thisArg?: unknown, disposables?: vscode.Disposable[]): vscode.Disposable {
    const bound = (): unknown => listener.call(thisArg);
    this.disposals.push(bound);
    const disposable = new vscode.Disposable(() => {
      const index = this.disposals.indexOf(bound);
      if (index >= 0) {
        this.disposals.splice(index, 1);
      }
    });
    disposables?.push(disposable);
    return disposable;
  }

  onDidChangeViewState(listener: Listener<{ webviewPanel: Screen }>, thisArg?: unknown, disposables?: vscode.Disposable[]): vscode.Disposable {
    return this.listen(this.views, listener, thisArg, disposables);
  }

  dispose(): void {
    if (this.isActive()) {
      this.real.dispose();
    } else {
      this.end();
    }
  }

  deliver(message: unknown): void {
    for (const listener of [...this.messages]) {
      void listener(message);
    }
  }

  visibility(visible: boolean): void {
    if (!visible) {
      return;
    }
    for (const listener of [...this.views]) {
      void listener({ webviewPanel: this });
    }
  }

  /** Called when another screen takes the tab or the tab was closed. */
  end(): void {
    if (this.ended) {
      return;
    }
    this.ended = true;
    for (const listener of [...this.disposals]) {
      void listener();
    }
  }

  private listen<T>(target: Array<Listener<T>>, listener: Listener<T>, thisArg?: unknown, disposables?: vscode.Disposable[]): vscode.Disposable {
    const bound: Listener<T> = (value) => listener.call(thisArg, value);
    target.push(bound);
    const disposable = new vscode.Disposable(() => {
      const index = target.indexOf(bound);
      if (index >= 0) {
        target.splice(index, 1);
      }
    });
    disposables?.push(disposable);
    return disposable;
  }
}
