import { runCommand } from "./cliEnv.js";

import { asRecord, extractJson, readString } from "./jsonOutput.js";

export interface SiteDomain {
  /** The rule behind the domain. */
  id: string;
  /** "deployment" is the URL of a single deployment; those are not listed. */
  trigger: string;
  domain: string;
  type: string;
  status: string;
}

/** The domains of a site: its own Appwrite domain and the custom domains. The URL Appwrite makes for every deployment, branch and commit is left out. */
export async function listSiteDomains(projectPath: string, siteId: string, signal?: AbortSignal): Promise<SiteDomain[]> {
  const result = await runCommand("appwrite", ["proxy", "list-rules", "--filter", `deploymentResourceId=${siteId}`, "--filter", "trigger!=deployment", "--limit", "100", "--json"], { cwd: projectPath, signal });
  const parsed = extractJson(result.stdout);
  const payload = asRecord(parsed);
  const rules = Array.isArray(parsed) ? parsed : Array.isArray(payload?.rules) ? payload.rules : [];
  return rules.flatMap((rule) => {
    const record = asRecord(rule);
    const domain = record ? readString(record, "domain") : "";
    return record && domain ? [{ id: readString(record, "$id"), trigger: readString(record, "trigger"), domain, type: readString(record, "type"), status: readString(record, "status") }] : [];
  }).sort((left, right) => left.domain.localeCompare(right.domain));
}

const DOMAIN_PATTERN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** A domain name without scheme, path or port, in lower case. Throws when it is not one. */
export function normalizeDomain(value: string): string {
  const domain = value.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  if (!DOMAIN_PATTERN.test(domain)) {
    throw new Error("Enter a domain name such as www.example.com (no https:// or path).");
  }
  return domain;
}

/** Adds a custom domain to a site. The domain still has to be verified through DNS. */
export async function addSiteDomain(projectPath: string, siteId: string, domain: string, signal?: AbortSignal): Promise<void> {
  await runCommand("appwrite", ["proxy", "create-site-rule", "--domain", normalizeDomain(domain), "--site-id", siteId, "--force"], { cwd: projectPath, signal });
}

/** Removes a custom domain of a site. It must be a rule of that site. */
export async function removeSiteDomain(projectPath: string, siteId: string, ruleId: string, signal?: AbortSignal): Promise<void> {
  const rule = (await listSiteDomains(projectPath, siteId, signal)).find((item) => item.id === ruleId);
  if (!rule || rule.trigger === "deployment") {
    throw new Error("This domain cannot be removed here.");
  }
  await runCommand("appwrite", ["proxy", "delete-rule", "--rule-id", ruleId, "--force"], { cwd: projectPath, signal });
}
