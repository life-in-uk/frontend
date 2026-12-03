// The published-content consistency check (scripts/seo/verify-published-content.mjs): a site built
// from the API passes, from a build directory and over HTTP; after content is published (new title,
// summary, body or updatedAt) the same, now stale, site fails with the specific differences, and a
// rebuild passes again. Recorded API fixtures only; no network.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadInventory } from "../scripts/seo/inventory.mjs";
import { prerender } from "../scripts/seo/prerender.mjs";
import { renderSitemap, sitemapEntries } from "../scripts/seo/sitemap.mjs";
import { createStaticHost } from "../scripts/seo/static-host.mjs";
import { parseArgs, sitemapLastmods, verifyPublishedContent } from "../scripts/seo/verify-published-content.mjs";

const ORIGIN = "https://lifeinuk.info";
const TEMPLATE = '<!doctype html>\n<html lang="zh-CN">\n  <head>\n    <meta charset="UTF-8" />\n    <title>Life in UK</title>\n  </head>\n  <body>\n    <div id="root"></div>\n  </body>\n</html>\n';
const recorded = JSON.parse(readFileSync(new URL("./fixtures/seo-api.json", import.meta.url), "utf8")).responses;
const listen = (server) => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${server.address().port}`)));
const close = (server) => new Promise((resolve) => server.close(resolve));

/** A Guide API answering from a mutable copy of the recorded fixture. */
async function fixtureApi() {
  const responses = structuredClone(recorded);
  const server = createServer((req, res) => {
    const path = new URL(req.url, "http://x").pathname;
    res.writeHead(path in responses ? 200 : 404, { "content-type": "application/json" });
    res.end(JSON.stringify(responses[path] ?? { code: "NOT_FOUND" }));
  });
  return { responses, server, base: await listen(server) };
}

/** A release-like build directory (prerendered pages + sitemap) from the API as it is now. */
async function build(api) {
  const dist = mkdtempSync(join(tmpdir(), "published-content-"));
  writeFileSync(join(dist, "index.html"), TEMPLATE);
  await prerender({ distDir: dist, origin: ORIGIN, inventory: await loadInventory(api) });
  writeFileSync(join(dist, "sitemap.xml"), renderSitemap(sitemapEntries(dist, ORIGIN)));
  return dist;
}

/** Publishes new content for one Guide in English, as an editorial publication would. */
function publish(responses, slug) {
  const detail = responses[`/api/guides/${slug}/locales/en`].guide;
  const row = responses["/api/guides/locales/en"].find((guide) => guide.slug === slug);
  const updatedAt = "2026-12-04T09:00:00Z";
  Object.assign(detail, { title: `${detail.title} (revised)`, summary: `${detail.summary} Revised.`, updatedAt,
    content: `${detail.content}\n\nA corrected paragraph.` });
  Object.assign(row, { title: detail.title, summary: detail.summary, updatedAt });
}

test("a fresh build matches the API; after publication the old build is stale and a rebuild matches again", async (t) => {
  const api = await fixtureApi();
  const dirs = [];
  t.after(async () => { await close(api.server); for (const dir of dirs) rmSync(dir, { recursive: true, force: true }); });
  const before = await build(api.base); dirs.push(before);

  const fresh = await verifyPublishedContent({ api: api.base, dist: before, origin: ORIGIN });
  assert.ok(fresh.checked > 5, `checks every published Guide page (${fresh.checked})`);
  assert.deepEqual(fresh.failures, []);

  const slug = "renting-deposits-fees";
  publish(api.responses, slug);
  const stale = await verifyPublishedContent({ api: api.base, dist: before, origin: ORIGIN });
  // The republished page is stale, and so is a page whose article links to it by its (old) title:
  // a rebuild after publication refreshes more than the published Guides themselves.
  assert.deepEqual(stale.failures.map((row) => row.path).sort(), [`/en/renting/${slug}`, "/en/renting/renting-tenancy-agreement"]);
  assert.deepEqual(stale.failures.find((row) => row.path === "/en/renting/renting-tenancy-agreement").problems,
    ["article body differs from the published content"]);
  const problems = stale.failures.find((row) => row.path === `/en/renting/${slug}`).problems.join("\n");
  for (const expected of [/<title> is .*published .*\(revised\)/, /meta description differs/, /JSON-LD dateModified is .*published updatedAt 2026-12-04T09:00:00Z/,
    /JSON-LD headline differs/, /article H1 is/, /sitemap lastmod is .*published updatedAt 2026-12-04T09:00:00Z/])
    assert.match(problems, expected);

  // The other Guides' scoped check still passes; a scoped check of the stale Guide fails.
  const scoped = await verifyPublishedContent({ api: api.base, dist: before, origin: ORIGIN, slugs: new Set(["graduate-visa-uk"]) });
  assert.ok(scoped.checked > 0 && scoped.failures.length === 0);
  assert.equal((await verifyPublishedContent({ api: api.base, dist: before, origin: ORIGIN, slugs: new Set([slug]) })).failures.length, 1);

  const after = await build(api.base); dirs.push(after);
  assert.deepEqual((await verifyPublishedContent({ api: api.base, dist: after, origin: ORIGIN })).failures, [], "the rebuild matches");
});

test("body-only and date-only changes are each detected; served over HTTP like the live site", async (t) => {
  const api = await fixtureApi();
  const dist = await build(api.base);
  const host = createStaticHost(dist);
  const site = await listen(host);
  t.after(async () => { await close(api.server); await close(host); rmSync(dist, { recursive: true, force: true }); });

  assert.deepEqual((await verifyPublishedContent({ api: api.base, site, origin: ORIGIN })).failures, []);

  const detail = api.responses["/api/guides/renting-tenancy-agreement/locales/en"].guide;
  detail.content += "\n\nOne more sentence.";
  let result = await verifyPublishedContent({ api: api.base, site, origin: ORIGIN });
  assert.deepEqual(result.failures, [{ path: "/en/renting/renting-tenancy-agreement", problems: ["article body differs from the published content"] }]);

  detail.content = recorded["/api/guides/renting-tenancy-agreement/locales/en"].guide.content;
  detail.updatedAt = "2026-12-05T00:00:00Z";
  result = await verifyPublishedContent({ api: api.base, site, origin: ORIGIN });
  const problems = result.failures.flatMap((row) => row.problems).join("\n");
  assert.match(problems, /JSON-LD dateModified/);
  assert.match(problems, /sitemap lastmod is .*2026-12-05/);
});

test("a missing page, a missing sitemap and an unknown scoped slug fail", async (t) => {
  const api = await fixtureApi();
  const dist = await build(api.base);
  t.after(async () => { await close(api.server); rmSync(dist, { recursive: true, force: true }); });
  rmSync(join(dist, "en", "renting", "renting-deposits-fees"), { recursive: true });
  rmSync(join(dist, "sitemap.xml"));
  const result = await verifyPublishedContent({ api: api.base, dist, origin: ORIGIN, slugs: new Set(["renting-deposits-fees", "no-such-guide"]) });
  const paths = result.failures.map((row) => row.path);
  assert.ok(paths.includes("/en/renting/renting-deposits-fees") && paths.includes("/sitemap.xml") && paths.includes("no-such-guide"), paths.join());
});

test("command line and sitemap parsing", () => {
  assert.throws(() => parseArgs(["--api", "https://x"]), /usage/);
  assert.throws(() => parseArgs(["--api", "https://x", "--dist", "d", "--site", "https://y"]), /usage/);
  assert.throws(() => parseArgs(["--api"]), /incomplete/);
  const parsed = parseArgs(["--api", "https://x/", "--site", "https://y/", "--slugs", "a, b"]);
  assert.deepEqual([parsed.api, parsed.site, parsed.dist, [...parsed.slugs]], ["https://x", "https://y", null, ["a", "b"]]);
  const map = sitemapLastmods('<urlset><url><loc>https://lifeinuk.info/en/a?x=1&amp;y=2</loc><lastmod>2026-01-01T00:00:00Z</lastmod></url><url><loc>https://lifeinuk.info/en</loc></url></urlset>');
  assert.deepEqual([...map], [["https://lifeinuk.info/en/a?x=1&y=2", "2026-01-01T00:00:00Z"], ["https://lifeinuk.info/en", null]]);
});
