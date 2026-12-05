import assert from "node:assert/strict";
import { test } from "node:test";
import { loginCommand, parseDeviceCode } from "../src/services/cliLogin.ts";

test("the Appwrite device code and page are read from the CLI output", () => {
  const output = "\nTo sign in, confirm the code below in your browser:\n\n  Code: 9M2K7PGQ\n  URL:  https://appwrite.io/oauth2/device?user_code=9M2K7PGQ\n\n";
  assert.deepEqual(parseDeviceCode("appwrite", output), {
    code: "9M2K7PGQ",
    url: "https://appwrite.io/oauth2/device?user_code=9M2K7PGQ",
  });
});

test("the GitHub one-time code and page are read from the CLI output", () => {
  const output = "\n! One-time code (D661-2733) copied to clipboard\nOpen this URL to continue in your web browser: https://github.com/login/device\n";
  assert.deepEqual(parseDeviceCode("github", output), { code: "D661-2733", url: "https://github.com/login/device" });
});

test("output without a complete code is not announced yet", () => {
  assert.equal(parseDeviceCode("github", "! One-time code (D661-2733) copied to clipboard\n"), undefined);
  assert.equal(parseDeviceCode("appwrite", "  Code: 9M2K7PGQ\n"), undefined);
});

test("both sign-ins run the browser flow without prompts", () => {
  assert.ok(loginCommand("github").args.includes("--web"));
  assert.equal(loginCommand("appwrite").command, "appwrite");
});

test("Appwrite Cloud and an empty endpoint use the browser, other endpoints are self-hosted", async () => {
  const { isCloudEndpoint } = await import("../src/services/endpoint.ts");
  assert.equal(isCloudEndpoint(""), true);
  assert.equal(isCloudEndpoint("https://cloud.appwrite.io/v1"), true);
  assert.equal(isCloudEndpoint("https://fra.cloud.appwrite.io/v1"), true);
  assert.equal(isCloudEndpoint("https://appwrite.example.com/v1"), false);
  assert.equal(isCloudEndpoint("https://cloud.appwrite.io.evil.test/v1"), false);
});

test("a self-hosted sign-in passes the endpoint and credentials, a cloud sign-in only the endpoint", () => {
  const selfHosted = loginCommand("appwrite", {
    target: "selfhosted",
    endpoint: "https://appwrite.example.com/v1",
    email: "me@example.com",
    password: "secret",
    mfa: "totp",
    code: "123456",
    selfSigned: true,
  }).args;
  assert.deepEqual(selfHosted, [
    "login", "--new", "--endpoint", "https://appwrite.example.com/v1",
    "--email", "me@example.com", "--password", "secret", "--self-signed", "true",
    "--mfa", "totp", "--code", "123456",
  ]);
  const cloud = loginCommand("appwrite", { target: "cloud", endpoint: "https://cloud.appwrite.io/v1", email: "x", password: "y", mfa: "", code: "", selfSigned: false }).args;
  assert.deepEqual(cloud, ["login", "--new", "--endpoint", "https://cloud.appwrite.io/v1"]);
});

test("a saved connection is matched by endpoint and email regardless of case and trailing slash", async () => {
  const { connectionId } = await import("../src/services/endpoint.ts");
  assert.equal(connectionId("https://A.example.com/v1/", " Me@Example.com "), connectionId("https://a.example.com/v1", "me@example.com"));
  assert.notEqual(connectionId("https://a.example.com/v1", "me@example.com"), connectionId("https://b.example.com/v1", "me@example.com"));
});
