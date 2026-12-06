import type * as vscode from "vscode";
import type { SavedConnection } from "../protocol.js";
import { connectionId, isCloudEndpoint } from "../services/endpoint.js";

const LOGIN_STATE_KEY = "projectCreator.appwriteLogin";
const LOGIN_PASSWORD_KEY = "projectCreator.appwriteLoginPassword";
const CONNECTIONS_KEY = "projectCreator.appwriteConnections";
const passwordKey = (id: string): string => `${LOGIN_PASSWORD_KEY}.${id}`;

type StoredConnection = Omit<SavedConnection, "passwordSaved">;

/** The self-hosted Appwrite connections remembered by the extension. Passwords live in VS Code secret storage. */
export class AccountStore {
  constructor(private readonly context: vscode.ExtensionContext) {}

  private stored(): StoredConnection[] {
    return this.context.globalState.get<StoredConnection[]>(CONNECTIONS_KEY) ?? [];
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
      await this.save(
        { endpoint: legacy.endpoint, email: legacy.email, mfa: legacy.mfa ?? "", selfSigned: legacy.selfSigned === true },
        password,
      );
    }
  }

  async list(): Promise<SavedConnection[]> {
    await this.migrateLegacyLogin();
    const result: SavedConnection[] = [];
    for (const item of this.stored()) {
      result.push({ ...item, passwordSaved: (await this.context.secrets.get(passwordKey(item.id))) !== undefined });
    }
    return result;
  }

  password(id: string): Promise<string | undefined> {
    return Promise.resolve(this.context.secrets.get(passwordKey(id)));
  }

  async save(details: { endpoint: string; email: string; mfa: string; selfSigned: boolean }, password: string | undefined): Promise<void> {
    const id = connectionId(details.endpoint, details.email);
    const others = this.stored().filter((item) => item.id !== id);
    await this.context.globalState.update(CONNECTIONS_KEY, [...others, { id, ...details }]);
    if (password !== undefined) {
      await this.context.secrets.store(passwordKey(id), password);
    }
  }

  async forget(id: string): Promise<void> {
    await this.context.globalState.update(CONNECTIONS_KEY, this.stored().filter((item) => item.id !== id));
    await this.context.secrets.delete(passwordKey(id));
  }
}
