import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

// Older versions wrapped the rule in these comment lines; they are still removed.
const START = "# project-starter:noindex";
const END = "# /project-starter:noindex";
const BLOCK = "User-agent: *\nDisallow: /\n";

async function isDirectory(target: string): Promise<boolean> {
  return stat(target).then((info) => info.isDirectory(), () => false);
}

async function isFile(target: string): Promise<boolean> {
  return stat(target).then((info) => info.isFile(), () => false);
}

/**
 * The folder whose robots.txt ends up at the root of the site: a public or static folder of the
 * project, or the output folder of a plain static site. A new public folder is the fallback.
 */
export async function robotsFolder(siteFolder: string, outputDirectory: string): Promise<string> {
  for (const name of ["public", "static"]) {
    if (await isDirectory(path.join(siteFolder, name))) {
      return path.join(siteFolder, name);
    }
  }
  const output = path.resolve(siteFolder, outputDirectory || ".");
  if (!path.relative(siteFolder, output).startsWith("..") && (await isFile(path.join(output, "index.html")))) {
    return output;
  }
  return path.join(siteFolder, "public");
}

const META = `<meta name="robots" content="noindex, nofollow" data-project-starter="noindex">`;
const META_PATTERN = /[ \t]*<meta\b[^>]*data-project-starter="noindex"[^>]*>[ \t]*\r?\n?/gi;

/** The static index.html files of a site: its own, the one in the output folder and the one in a public folder. */
async function indexFiles(siteFolder: string, outputDirectory: string): Promise<string[]> {
  const output = path.resolve(siteFolder, outputDirectory || ".");
  const inside = (target: string): boolean => !path.relative(siteFolder, target).startsWith("..");
  const found: string[] = [];
  for (const folder of [siteFolder, output, path.join(siteFolder, "public"), path.join(siteFolder, "static")]) {
    const file = path.join(folder, "index.html");
    if (inside(file) && !found.includes(file) && (await isFile(file))) {
      found.push(file);
    }
  }
  return found;
}

async function setMeta(file: string, on: boolean): Promise<boolean> {
  const html = await readFile(file, "utf8");
  const cleaned = html.replace(META_PATTERN, "");
  let next = cleaned;
  if (on) {
    if (!/<\/head>/i.test(cleaned)) {
      return false;
    }
    next = cleaned.replace(/([ \t]*)<\/head>/i, (_match, indent: string) => `${indent}  ${META}\n${indent}</head>`);
  }
  if (next === html) {
    return false;
  }
  await writeFile(file, next, "utf8");
  return true;
}

function strip(content: string): string {
  const withoutBlock = content.replace(new RegExp(`${START}[\\s\\S]*?${END}\\n?`, "g"), "");
  const withoutGroup = withoutBlock.replace(/^[ \t]*User-agent:[ \t]*\*[ \t]*\r?\n[ \t]*Disallow:[ \t]*\/[ \t]*\r?\n?/gim, "");
  // Allow lines that were switched off for noindex come back as they were.
  return withoutGroup.replace(/^[ \t]*Disallow:[ \t]*\/[ \t]*\r?\n?/gim, "").replace(/^# \(noindex\) /gm, "");
}

/** Whether the site keeps crawlers out: a robots.txt that disallows everything, or a noindex meta in an index.html. */
export async function readNoindex(siteFolder: string, outputDirectory: string): Promise<boolean> {
  const content = await readFile(path.join(await robotsFolder(siteFolder, outputDirectory), "robots.txt"), "utf8").catch(() => "");
  if (/^[ \t]*Disallow:[ \t]*\/[ \t]*$/im.test(content)) {
    return true;
  }
  for (const file of await indexFiles(siteFolder, outputDirectory)) {
    if (/data-project-starter="noindex"/i.test(await readFile(file, "utf8").catch(() => ""))) {
      return true;
    }
  }
  return false;
}

/** Adds or removes the noindex rules: the robots.txt block and a noindex meta in every static index.html. Returns the files that changed. */
export async function setNoindex(siteFolder: string, outputDirectory: string, on: boolean): Promise<string[]> {
  const changed = [await setRobots(siteFolder, outputDirectory, on)];
  for (const file of await indexFiles(siteFolder, outputDirectory)) {
    if (await setMeta(file, on)) {
      changed.push(file);
    }
  }
  return changed.filter((file) => file !== "");
}

async function setRobots(siteFolder: string, outputDirectory: string, on: boolean): Promise<string> {
  const folder = await robotsFolder(siteFolder, outputDirectory);
  const file = path.join(folder, "robots.txt");
  const current = await readFile(file, "utf8").catch(() => "");
  const restored = strip(current).trim();
  // An Allow rule for the same crawlers would win over "Disallow: /", so it is switched off while noindex is on.
  const rest = on ? restored.replace(/^([ \t]*Allow:.*)$/gim, "# (noindex) $1") : restored;
  if (on) {
    await mkdir(folder, { recursive: true });
    // First in the file, so it takes precedence over any rule that was already there.
    await writeFile(file, `${BLOCK}${rest ? `\n${rest.replace(/^\s+/, "")}\n` : ""}`, "utf8");
  } else if (current === "") {
    return "";
  } else if (rest.replace(/^User-agent:.*$/gim, "").trim() === "") {
    await rm(file, { force: true });
  } else {
    await writeFile(file, `${rest}\n`, "utf8");
  }
  return file;
}
