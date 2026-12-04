import { spawn } from "node:child_process";
import { buildEnv } from "./cliEnv.js";
import { isCloudEndpoint } from "./endpoint.js";
import { redactSecrets } from "./errors.js";

export type LoginProvider = "appwrite" | "github";

export interface DeviceCode {
  code: string;
  url: string;
}

const LOGIN_TIMEOUT_MS = 10 * 60 * 1000;

/** Reads the one-time code and the page to confirm it on from what a CLI prints while it waits for the browser. */
export function parseDeviceCode(provider: LoginProvider, output: string): DeviceCode | undefined {
  if (provider === "appwrite") {
    const code = output.match(/Code:\s*([A-Za-z0-9-]{4,})/)?.[1];
    const url = output.match(/URL:\s*(https:\/\/\S+)/)?.[1];
    return code && url ? { code, url } : undefined;
  }
  const code = output.match(/one-time code \(([A-Za-z0-9-]{4,})\)/i)?.[1];
  const url = output.match(/(https:\/\/github\.com\/login\/device\S*)/)?.[1];
  return code && url ? { code, url } : undefined;
}

export interface AppwriteCredentials {
  endpoint: string;
  email: string;
  password: string;
  mfa: string;
  code: string;
  selfSigned: boolean;
}

export function loginCommand(provider: LoginProvider, credentials?: AppwriteCredentials): { command: string; args: string[] } {
  if (provider === "appwrite") {
    const args = ["login", "--new"];
    if (credentials?.endpoint) {
      args.push("--endpoint", credentials.endpoint);
    }
    if (credentials && !isCloudEndpoint(credentials.endpoint)) {
      args.push("--email", credentials.email, "--password", credentials.password, "--self-signed", credentials.selfSigned ? "true" : "false");
      if (credentials.mfa && credentials.code) {
        args.push("--mfa", credentials.mfa, "--code", credentials.code);
      }
    }
    return { command: "appwrite", args };
  }
  return { command: "gh", args: ["auth", "login", "--hostname", "github.com", "--git-protocol", "https", "--web", "--skip-ssh-key"] };
}

/**
 * Starts the CLI's browser sign-in without a terminal. `onCode` receives the code to confirm in the browser;
 * the promise resolves when the CLI reports success and rejects on failure, timeout or abort.
 */
export function runLogin(
  provider: LoginProvider,
  onCode: (code: DeviceCode) => void,
  signal: AbortSignal,
  credentials?: AppwriteCredentials,
): Promise<void> {
  const { command, args } = loginCommand(provider, credentials);
  const secret = credentials?.password ?? "";
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { env: buildEnv(process.env), stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let output = "";
    let announced = false;
    const timer = setTimeout(() => child.kill(), LOGIN_TIMEOUT_MS);
    const finish = (error?: Error): void => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    };
    const onAbort = (): void => {
      child.kill();
      finish(new Error("Sign-in cancelled."));
    };
    signal.addEventListener("abort", onAbort);
    const read = (chunk: Buffer): void => {
      output += chunk.toString();
      if (!announced) {
        const found = parseDeviceCode(provider, output);
        if (found) {
          announced = true;
          onCode(found);
        }
      }
    };
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    child.on("error", (error) => {
      const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
      finish(new Error(missing ? `${command} is not installed.` : error.message));
    });
    child.on("close", (code) => {
      if (signal.aborted) {
        return;
      }
      if (code === 0) {
        finish();
      } else {
        const detail = redactSecrets(output.trim().split("\n").slice(-3).join(" "));
        finish(new Error((secret ? detail.split(secret).join("***") : detail) || "Sign-in failed."));
      }
    });
  });
}
