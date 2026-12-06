import assert from "node:assert/strict";
import { test } from "node:test";
import { LINKS, renderDashboard } from "../src/dashboard/dashboardView.ts";

const info = { description: "A <b>starter</b>", version: "3.0.0" };

test("the dashboard lists projects with their kind and has the buttons and the information block", () => {
  const html = renderDashboard(
    [
      { name: "App", path: "/work/app", exists: true, git: true, appwrite: true },
      { name: "Old & gone", path: "/work/\"gone\"", exists: false, git: false, appwrite: false },
    ],
    info,
    "nonce1",
    "csp-source",
  );
  assert.match(html, /data-action="add"/);
  assert.match(html, /data-action="settings"/);
  assert.match(html, /data-action="notifications"/);
  assert.match(html, /data-action="sponsor"/);
  assert.match(html, /completely free to use/);
  assert.match(html, /data-view="list"/);
  assert.match(html, /data-view="grid"/);
  assert.match(html, /data-git="1" data-appwrite="1"/);
  assert.match(html, /Folder missing/);
  assert.match(html, /Old &amp; gone/);
  assert.ok(!html.includes('data-path="/work/"gone""'));
  assert.match(html, /A &lt;b&gt;starter&lt;\/b&gt;/);
  assert.match(html, /3\.0\.0/);
  assert.ok(html.includes(`href="${LINKS.website.href}"`));
  assert.ok(html.includes(`href="${LINKS.github.href}"`));
  assert.ok(html.includes('href="mailto:support@code045.nl"'));
  assert.match(html, /data-action="review"/);
  assert.match(html, /Enjoying Project Starter\?/);
  assert.match(html, /script-src 'nonce-nonce1'/);
});

test("the dashboard explains an empty list", () => {
  assert.match(renderDashboard([], info, "n", "c"), /No projects yet/);
});

test("favourites come first and archived projects are marked for the archive filter", () => {
  const html = renderDashboard(
    [
      { name: "Plain", path: "/p/plain", exists: true, git: false, appwrite: false },
      { name: "Fav", path: "/p/fav", exists: true, git: false, appwrite: false, favourite: true },
      { name: "Old", path: "/p/old", exists: true, git: false, appwrite: false, archived: true },
    ],
    info,
    "n",
    "c",
  );
  assert.ok(html.indexOf(">Fav<") < html.indexOf(">Plain<"));
  assert.match(html, /data-archived="1"/);
  assert.match(html, /<option value="archived">/);
  assert.match(html, /data-action="favourite"/);
  assert.match(html, /data-action="archive"/);
});

test("the scan result lists checkboxes, an exclude option and the excluded results toggle", () => {
  const html = renderDashboard([], info, "n", "c", {
    root: "/work",
    items: [
      { path: "/work/a", name: "a", git: true, appwrite: false, excluded: false },
      { path: "/work/b", name: "b", git: false, appwrite: true, excluded: true },
    ],
  });
  assert.match(html, /data-action="scanAdd"/);
  assert.match(html, /Exclude from future scans/);
  assert.match(html, /Show excluded results \(1\)/);
  assert.match(html, /data-path="\/work\/a" data-excluded="0"/);
  assert.match(html, /data-path="\/work\/b" data-excluded="1"/);
});
