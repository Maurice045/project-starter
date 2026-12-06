import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { readNoindex, robotsFolder, setNoindex } from "../src/services/siteSeo.ts";

async function site(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "seo-"));
}

test("noindex goes into the public folder and can be removed again", async () => {
  const dir = await site();
  await mkdir(path.join(dir, "public"));
  assert.equal(await readNoindex(dir, "dist"), false);
  await setNoindex(dir, "dist", true);
  assert.equal(await readNoindex(dir, "dist"), true);
  assert.match(await readFile(path.join(dir, "public", "robots.txt"), "utf8"), /Disallow: \//);
  await setNoindex(dir, "dist", false);
  assert.equal(await readNoindex(dir, "dist"), false);
  await assert.rejects(stat(path.join(dir, "public", "robots.txt")));
});

test("other robots.txt rules are kept", async () => {
  const dir = await site();
  await mkdir(path.join(dir, "static"));
  await writeFile(path.join(dir, "static", "robots.txt"), "Sitemap: https://example.com/sitemap.xml\n");
  await setNoindex(dir, "build", true);
  await setNoindex(dir, "build", true);
  const content = await readFile(path.join(dir, "static", "robots.txt"), "utf8");
  assert.equal(content.match(/Disallow: \//g)?.length, 1);
  assert.ok(content.startsWith("User-agent: *\nDisallow: /\n"));
  await setNoindex(dir, "build", false);
  assert.equal((await readFile(path.join(dir, "static", "robots.txt"), "utf8")).trim(), "Sitemap: https://example.com/sitemap.xml");
});

test("a plain static site gets the file next to its index.html", async () => {
  const dir = await site();
  await writeFile(path.join(dir, "index.html"), "<html></html>");
  assert.equal(await robotsFolder(dir, "./"), dir);
  const empty = await site();
  assert.equal(await robotsFolder(empty, "dist"), path.join(empty, "public"));
});

test("a noindex meta is added to a static index.html and removed again", async () => {
  const dir = await site();
  const file = path.join(dir, "index.html");
  await writeFile(file, "<html>\n<head>\n  <title>x</title>\n</head>\n<body></body>\n</html>\n");
  const changed = await setNoindex(dir, "./", true);
  assert.ok(changed.includes(file));
  await setNoindex(dir, "./", true);
  const html = await readFile(file, "utf8");
  assert.equal(html.match(/name="robots"/g)?.length, 1);
  assert.equal(await readNoindex(dir, "./"), true);
  await setNoindex(dir, "./", false);
  assert.equal(await readFile(file, "utf8"), "<html>\n<head>\n  <title>x</title>\n</head>\n<body></body>\n</html>\n");
  assert.equal(await readNoindex(dir, "./"), false);
});

test("a custom domain is checked and cleaned up", async () => {
  const { normalizeDomain } = await import("../src/services/siteDomains.ts");
  assert.equal(normalizeDomain(" https://WWW.Example.com/ "), "www.example.com");
  assert.throws(() => normalizeDomain("not a domain"));
  assert.throws(() => normalizeDomain("example.com/path"));
});

test("the rule is written as plain robots.txt lines and an older marked block is replaced", async () => {
  const dir = await site();
  await mkdir(path.join(dir, "public"));
  await writeFile(path.join(dir, "public", "robots.txt"), "# project-starter:noindex\nUser-agent: *\nDisallow: /\n# /project-starter:noindex\n");
  await setNoindex(dir, "dist", true);
  assert.equal(await readFile(path.join(dir, "public", "robots.txt"), "utf8"), "User-agent: *\nDisallow: /\n");
  await setNoindex(dir, "dist", false);
  await assert.rejects(stat(path.join(dir, "public", "robots.txt")));
});

test("Allow rules are switched off while noindex is on and come back afterwards", async () => {
  const dir = await site();
  await mkdir(path.join(dir, "public"));
  const original = "# project-starter:noindex\nUser-agent: *\nDisallow: /\n# /project-starter:noindex\n\nUser-agent: *\nAllow: /\nadmin\n\nSitemap: https://example.com/sitemap.xml\n";
  const file = path.join(dir, "public", "robots.txt");
  await writeFile(file, original);
  await setNoindex(dir, "dist", true);
  const on = await readFile(file, "utf8");
  assert.ok(on.startsWith("User-agent: *\nDisallow: /\n"));
  assert.ok(!/^Allow:/m.test(on));
  assert.match(on, /# \(noindex\) Allow: \//);
  await setNoindex(dir, "dist", true);
  assert.equal(await readFile(file, "utf8"), on);
  await setNoindex(dir, "dist", false);
  assert.equal(await readFile(file, "utf8"), "User-agent: *\nAllow: /\nadmin\n\nSitemap: https://example.com/sitemap.xml\n");
});
