import type { FunctionTemplateOption, SiteTemplateFramework, SiteTemplateOption } from "../protocol.js";

export function sortTemplatesFirstStarter<T extends { name: string; starter: boolean }>(templates: readonly T[]): T[] {
  return [...templates].sort((left, right) => {
    if (left.starter !== right.starter) {
      return left.starter ? -1 : 1;
    }
    return left.name.localeCompare(right.name);
  });
}

export function siteTemplatesForFramework(templates: readonly SiteTemplateOption[], frameworkKey: string): SiteTemplateOption[] {
  return sortTemplatesFirstStarter(templates.filter((template) => template.frameworks.some((framework) => framework.key === frameworkKey)));
}

export function functionTemplatesForFramework(
  templates: readonly FunctionTemplateOption[],
  frameworkKey: string,
): FunctionTemplateOption[] {
  return sortTemplatesFirstStarter(templates.filter((template) => template.runtimes.some((runtime) => runtimeLanguage(runtime.name) === frameworkKey)));
}

export function functionFrameworks(templates: readonly FunctionTemplateOption[]): Array<{ key: string; name: string }> {
  const labels: Record<string, string> = { node: "Node.js", python: "Python", php: "PHP", ruby: "Ruby" };
  const keys = new Set<string>();
  for (const template of templates) {
    for (const runtime of template.runtimes) {
      keys.add(runtimeLanguage(runtime.name));
    }
  }
  return [...keys].sort().map((key) => ({ key, name: labels[key] ?? key }));
}

export function preferredRuntime(names: readonly string[], frameworkKey: string): string {
  const matches = names.filter((name) => runtimeLanguage(name) === frameworkKey);
  return [...matches].sort((left, right) => runtimeVersion(right) - runtimeVersion(left))[0] ?? "";
}

function runtimeLanguage(name: string): string {
  return name.split("-")[0] ?? name;
}

function runtimeVersion(name: string): number {
  const match = name.match(/(\d+(?:\.\d+)?)/);
  return match ? Number(match[1]) : 0;
}

export function siteTemplatesForPlatform(
  templates: readonly SiteTemplateOption[],
  platformKey: string,
): SiteTemplateOption[] {
  return templates.filter((template) => template.frameworks.some((framework) => framework.key === platformKey));
}

export function frameworkForPlatform(
  template: SiteTemplateOption,
  platformKey: string,
): SiteTemplateFramework | undefined {
  return template.frameworks.find((framework) => framework.key === platformKey);
}

export function fillTemplateValue(
  value: string,
  context: { endpoint: string; projectId: string; projectName: string },
): string {
  const replacements: Record<string, string> = {
    "{apiEndpoint}": context.endpoint,
    "{projectId}": context.projectId,
    "{projectName}": context.projectName,
  };
  return value.replace(/\{(?:apiEndpoint|projectId|projectName)\}/g, (token) => replacements[token] ?? token);
}

export function resourceIdFromName(name: string, explicitId: string): string {
  const source = explicitId.trim() || name.trim();
  const id = source.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || id.length > 36) {
    throw new Error(`'${source}' is not a valid ID. Use a slug of at most 36 characters.`);
  }
  return id;
}

const DOMAIN_PATTERN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

/** Returns the lowercase domain, an empty string for no domain, or throws for an invalid one. */
export function normalizeDomain(value: string): string {
  const domain = value.trim().toLowerCase();
  if (domain && !DOMAIN_PATTERN.test(domain)) {
    throw new Error(`'${value.trim()}' is not a valid domain. Use a host name such as app.example.com, without https:// or a path.`);
  }
  return domain;
}

/** Turns free text into a valid project name: lowercase letters, numbers and single hyphens, at most 36 characters. */
export function slugifyName(value: string, maxLength = 36): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, maxLength)
    .replace(/-+$/, "");
}

export function gitTagFromRemoteOutput(pattern: string, output: string): string {
  for (const line of output.split("\n")) {
    const fields = line.trim().split(/\s+/);
    const ref = fields[1] ?? "";
    if (ref.startsWith("refs/tags/")) {
      return ref.slice("refs/tags/".length);
    }
  }
  throw new Error(`No git tag found for template version ${pattern}.`);
}
