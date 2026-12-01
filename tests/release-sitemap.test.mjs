// A release build validates the sitemap it generated against its own inventory
// (the backend content catalogue), never against the public sitemap, which
// describes the release that is live now. At real size: the catalogue of
// 1 December 2026 (81 Guides × 5 locales, 465 URLs) and the same catalogue with
// four more Money Guides (485 URLs). The topic page needs its Guide's real
// text (fixtures/release-catalogue.json); every other Guide is generated.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expectedPages, loadInventory } from "../scripts/seo/inventory.mjs";
import { prerender } from "../scripts/seo/prerender.mjs";
import { writeRedirects } from "../scripts/seo/redirects.mjs";
import { checkCatalogue, checkReleaseSitemap, checkReleaseSitemapFiles, compareWithPublic } from "../scripts/seo/release-sitemap.mjs";
import { checkEmbeddedReleasePages, embedReleasePages, renderReleasePages, renderSitemap, sitemapEntries, sitemapLocs, transitionEntries } from "../scripts/seo/sitemap.mjs";
import { validateSeoOutput } from "../scripts/seo/validate.mjs";
import { publishSitemap } from "../scripts/edge/publish-sitemap.mjs";

const ORIGIN = "https://lifeinuk.info";
const LOCALES = ["zh-CN", "zh-TW", "en", "ur", "hi"];
const FIXTURE = JSON.parse(readFileSync(new URL("./fixtures/release-catalogue.json", import.meta.url), "utf8"));
const MONEY = ["money-new-one", "money-new-two", "money-new-three", "money-new-four"].map((slug) => [slug, "money"]);
const SHELL = '<!doctype html>\n<html lang="zh-CN">\n  <head>\n    <title>Life in UK</title>\n  </head>\n  <body>\n    <div id="root"></div>\n    <script type="module" crossorigin src="/assets/index-abc123.js"></script>\n  </body>\n</html>\n';
const LONG = "This paragraph explains the rule in plain words, with the details a reader needs before acting. ".repeat(4);

function detail(slug, category, locale) {
  if (slug === "partner-visa-dependent-children") return FIXTURE.topicGuide[locale];
  const title = `${slug} (${locale})`;
  return { slug, category, title, summary: `Summary of ${slug}.`, publishedAt: "2026-11-16T14:25:00Z", updatedAt: "2026-11-20T10:00:00Z", content: `# ${title}\n\n## What to do\n\n${LONG}\n`, sources: [], evidence: [] };
}
function catalogue(rows) {
  const lists = {};
  const details = {};
  for (const locale of LOCALES) {
    const all = rows.map(([slug, category]) => detail(slug, category, locale));
    lists[locale] = all.map(({ slug, category, title, summary, publishedAt, updatedAt }) => ({ slug, category, title, summary, publishedAt, updatedAt }));
    details[locale] = new Map(all.map((row) => [row.slug, row]));
  }
  return { lists, details };
}

const dirs = [];
/** The steps of build:release after the app build, on a catalogue. */
async function release(rows) {
  const inventory = catalogue(rows);
  const dir = mkdtempSync(join(tmpdir(), "release-sitemap-"));
  dirs.push(dir);
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), SHELL);
  writeFileSync(join(dir, "assets", "index-abc123.js"), "console.log(1)");
  await prerender({ distDir: dir, origin: ORIGIN, inventory });
  await writeRedirects(dir, expectedPages(inventory));
  const entries = sitemapEntries(dir, ORIGIN);
  const xml = renderSitemap(entries);
  const pagesJson = renderReleasePages(entries);
  writeFileSync(join(dir, "sitemap.xml"), xml);
  writeFileSync(join(dir, "release-pages.json"), pagesJson);
  embedReleasePages(dir, entries);
  return { dir, inventory, entries, xml, pagesJson, pages: expectedPages(inventory) };
}
const check = (r, change = {}) => checkReleaseSitemap({ xml: r.xml, pagesJson: r.pagesJson, pages: r.pages, inventory: r.inventory, origin: ORIGIN, ...change }).errors;
/** Everything build:release requires of an output. */
async function everything(r) {
  const seo = await validateSeoOutput({ distDir: r.dir, inventory: r.inventory, origin: ORIGIN, release: true });
  return [...seo.errors, ...checkCatalogue(r.inventory), ...checkReleaseSitemapFiles({ distDir: r.dir, pages: r.pages, inventory: r.inventory, origin: ORIGIN }).errors, ...checkEmbeddedReleasePages(r.dir, r.pages.map((p) => p.path))];
}
const has = (errors, pattern) => assert.ok(errors.some((e) => pattern.test(e)), `expected ${pattern} in:\n${errors.slice(0, 8).join("\n") || "(no errors)"}`);
const alter = (xml, from, to) => { assert.ok(xml.includes(from), `fixture has ${from}`); return xml.replace(from, to); };
const PAGE = `${ORIGIN}/en/money/uk-paye-tax-codes-national-insurance`;
const block = (xml, loc) => xml.split("\n").find((line) => line.includes(`<loc>${loc}</loc>`));

let r1, r2;
before(async () => { r1 = await release(FIXTURE.catalogue); r2 = await release([...FIXTURE.catalogue, ...MONEY]); });
after(() => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true }); });

test("the current release: 465 URLs pass every release check", async () => {
  assert.equal(r1.pages.length, 465);
  assert.equal(sitemapLocs(r1.xml).size, 465);
  assert.deepEqual(await everything(r1), []);
});

test("R2 after Money publication: 485 URLs pass every release check", async () => {
  assert.equal(r2.pages.length, 485);
  assert.equal(sitemapLocs(r2.xml).size, 485);
  assert.deepEqual(await everything(r2), []);
});

test("an old public sitemap never affects the result; the difference is only reported", async () => {
  const answer = (body, status = 200) => async () => new Response(body, { status });
  const notes = await compareWithPublic({ api: ORIGIN, pages: r2.pages, fetchImpl: answer(r1.xml) });
  assert.match(notes.join("\n"), /465 URLs .* 485 in this release\nadded: 20 .*\nwithdrawn: 0/);
  for (const fetchImpl of [answer("", 503), answer("not xml"), answer("<loc>not a url</loc>"), async () => { throw new TypeError("network"); }])
    assert.ok((await compareWithPublic({ api: ORIGIN, pages: r2.pages, fetchImpl })).length > 0);
  // The validator takes no public sitemap: there is nothing live it could read.
  const fetchBefore = globalThis.fetch;
  globalThis.fetch = () => { throw new Error("validation must not use the network"); };
  try { assert.deepEqual(await everything(r2), []); } finally { globalThis.fetch = fetchBefore; }
});

test("the build script validates its own files and has no other use of a live sitemap", () => {
  const script = readFileSync(new URL("../scripts/build-release.mjs", import.meta.url), "utf8");
  assert.match(script, /errors\.push\(\.\.\.checkCatalogue\(inventory\)\)/);
  assert.match(script, /const sitemap = checkReleaseSitemapFiles\(\{ distDir: DIST, pages, inventory, origin \}\);\s*errors\.push\(\.\.\.sitemap\.errors\)/);
  assert.match(script, /errors\.push\(\.\.\.checkEmbeddedReleasePages/);
  assert.match(script, /for \(const line of await compareWithPublic\(\{ api: API, pages \}\)\) console\.log/);
  assert.equal(script.match(/compareWithPublic\(/g).length, 1);
  assert.doesNotMatch(script, /fetch\(/);
});

test("a stale sitemap in the output fails: R1's file with R2's pages, and R2's with R1's", () => {
  const behind = check(r2, { xml: r1.xml });
  assert.equal(behind.filter((e) => /missing https/.test(e)).length, 20);
  const ahead = check(r1, { xml: r2.xml });
  assert.equal(ahead.filter((e) => /unexpected URL/.test(e)).length, 20);
});

test("a missing, duplicate, unexpected or redirecting URL fails", () => {
  const row = block(r2.xml, PAGE);
  has(check(r2, { xml: alter(r2.xml, row, "") }), /missing .*uk-paye/);
  has(check(r2, { xml: alter(r2.xml, row, `${row}\n${row}`) }), /lists .*uk-paye.* more than once/);
  has(check(r2, { xml: alter(r2.xml, row, `${row}\n  <url><loc>${ORIGIN}/en/money/unknown</loc></url>`) }), /unexpected URL .*unknown/);
  has(check(r2, { xml: alter(r2.xml, row, `${row}\n  <url><loc>${ORIGIN}/money</loc></url>`) }), /redirecting short URL .*\/money$/);
  has(check(r2, { xml: alter(r2.xml, row, `${row}\n  <url><loc>${ORIGIN}/</loc></url>`) }), /redirecting short URL/);
  has(check(r2, { xml: alter(r2.xml, `<loc>${PAGE}</loc>`, "<loc>https://example.com/en</loc>") }), /unexpected URL https:\/\/example.com/);
  has(check(r2, { xml: alter(r2.xml, row, row.replace("</loc>", `</loc><loc>${ORIGIN}/en</loc>`)) }), /exactly one <loc>/);
  has(check(r2, { xml: "" }), /missing/);
});

test("release-pages.json: missing, duplicate, unexpected or unreadable fails", () => {
  const pages = JSON.parse(r2.pagesJson).pages;
  has(check(r2, { pagesJson: JSON.stringify({ pages: pages.slice(1) }) }), /release-pages\.json: missing/);
  has(check(r2, { pagesJson: JSON.stringify({ pages: [...pages, pages[0]] }) }), /release-pages\.json: lists .* more than once/);
  has(check(r2, { pagesJson: JSON.stringify({ pages: [...pages, "/en/nope"] }) }), /release-pages\.json: unexpected page/);
  for (const pagesJson of ["", "{}", "{bad"]) has(check(r2, { pagesJson }), /no pages array/);
});

test("wrong hreflang or lastmod in the sitemap fails", () => {
  const row = block(r2.xml, PAGE);
  const swap = (from, to) => check(r2, { xml: alter(r2.xml, row, alter(row, from, to)) });
  has(swap('hreflang="ur"', 'hreflang="ar"'), /hreflang alternates/);
  has(swap('hreflang="en-GB"', 'hreflang="en"'), /hreflang alternates/);
  has(swap(/<xhtml:link[^>]*x-default[^>]*>/.exec(row)[0], ""), /hreflang alternates/);
  has(swap(/<xhtml:link[^>]*"hi"[^>]*>/.exec(row)[0], ""), /hreflang alternates/);
  has(swap("/ur/money/uk-paye", "/ur/money/another"), /hreflang alternates/);
  has(swap("2026-11-20T10:00:00Z", "2026-11-21T10:00:00Z"), /lastmod/);
  has(swap("<lastmod>2026-11-20T10:00:00Z</lastmod>", ""), /lastmod missing/);
  has(check(r2, { xml: alter(r2.xml, block(r2.xml, `${ORIGIN}/en/money`), block(r2.xml, `${ORIGIN}/en/money`).replace("</loc>", "</loc><lastmod>2026-11-20</lastmod>")) }), /expected none/);
});

test("an inventory with one-way alternates fails", () => {
  const pages = r2.pages.map((page) => (page.path === "/en/about" ? { ...page, alternates: page.alternates.filter((a) => a.locale !== "ur") } : page));
  has(check(r2, { pages }), /\/ur\/about: .*\/en\/about does not link back/);
});

test("a page with a wrong canonical, a noindex or wrong hreflang fails the build", async () => {
  const file = join(r1.dir, "en/money/uk-paye-tax-codes-national-insurance/index.html");
  const html = readFileSync(file, "utf8");
  const rebuilt = (next) => {
    writeFileSync(file, next);
    const entries = sitemapEntries(r1.dir, ORIGIN);
    return check(r1, { xml: renderSitemap(entries), pagesJson: renderReleasePages(entries) });
  };
  try {
    has(rebuilt(alter(html, `rel="canonical" href="${PAGE}"`, `rel="canonical" href="${ORIGIN}/en/money"`)), /missing .*uk-paye/);
    has(rebuilt(alter(html, "</head>", '<meta name="robots" content="noindex"></head>')), /missing .*uk-paye/);
    has(rebuilt(alter(html, 'hreflang="hi"', 'hreflang="bn"')), /hreflang alternates/);
    has((await validateSeoOutput({ distDir: r1.dir, inventory: r1.inventory, origin: ORIGIN, release: true })).errors, /uk-paye.*hreflang/);
  } finally { writeFileSync(file, html); }
});

test("a partial or inconsistent catalogue fails", () => {
  const fresh = () => catalogue(FIXTURE.catalogue);
  assert.deepEqual(checkCatalogue(fresh()), []);
  let c = fresh(); c.lists.ur = []; has(checkCatalogue(c), /no published Guides in ur/);
  c = fresh(); c.lists.en.push(c.lists.en[0]); has(checkCatalogue(c), /listed twice in en/);
  c = fresh(); c.details.hi.delete(c.lists.hi[0].slug); has(checkCatalogue(c), /has no content/);
  c = fresh(); c.lists.en[0] = { ...c.lists.en[0], category: "health-nhs" }; has(checkCatalogue(c), /changed while it was being read/);
  c = fresh(); c.details["zh-CN"].set("partner-visa-dependent-children", { ...FIXTURE.topicGuide["zh-CN"], content: "# Rewritten", evidence: [], updatedAt: FIXTURE.topicGuide["zh-CN"].updatedAt }); has(checkCatalogue(c), /topic .*not verified/);
});

test("an unreachable or failing content catalogue stops the build", async () => {
  const server = createServer((req, res) => res.writeHead(500).end("{}"));
  const base = await new Promise((done) => server.listen(0, "127.0.0.1", () => done(`http://127.0.0.1:${server.address().port}`)));
  await assert.rejects(loadInventory(base), /HTTP 500/);
  await new Promise((done) => server.close(done));
  await assert.rejects(loadInventory(base), /unreachable/);
});

test("withdrawal: a release without a Guide passes, and its old URL may not stay in the sitemap", async () => {
  const gone = "uk-paye-tax-codes-national-insurance";
  const rows = FIXTURE.catalogue.filter(([slug]) => slug !== gone);
  const less = await release(rows);
  assert.equal(less.pages.length, 460);
  assert.deepEqual(check(less), []);
  assert.deepEqual(checkCatalogue(less.inventory), []);
  assert.equal(check(less, { xml: r1.xml }).filter((e) => e.includes("unexpected URL") && e.includes(gone)).length, 5);
  assert.match((await compareWithPublic({ api: ORIGIN, pages: less.pages, fetchImpl: async () => new Response(r1.xml) })).join("\n"), /withdrawn: 5/);
  const both = transitionEntries(sitemapLocs(r1.xml), less.entries);
  assert.equal(both.length, 460);
  assert.ok(!both.some((entry) => entry.loc.includes(gone)), "it leaves the public sitemap before the switch");
});

test("R1 → R2 and rollback R2 → R1 keep the two phases: intersection first, then exactly the release's own sitemap", async () => {
  for (const [from, to] of [[r1, r2], [r2, r1]]) {
    const state = { xml: from.xml, pages: from.pagesJson };
    const calls = [];
    const aws = (args) => { calls.push(args.slice(0, 2).join(" ")); return args[1] === "create-invalidation" ? { Invalidation: { Id: "I1" } } : ""; };
    const fetchImpl = async (url) => ({ status: 200, ok: true, headers: new Headers({ server: "AmazonS3" }), text: async () => (String(url).endsWith("release-pages.json") ? state.pages : state.xml) });
    const run = (phase) => publishSitemap({ phase, distDir: to.dir, bucket: "b", distribution: "E1", execute: true, log() {}, aws, fetchImpl, waitMs: 0, attempts: 1 });
    const one = await run("transition");
    assert.equal(sitemapLocs(one.xml).size, 465);
    assert.deepEqual(calls, ["s3 cp", "s3 cp", "cloudfront create-invalidation", "cloudfront wait"]);
    Object.assign(state, { xml: one.xml, pages: one.pages });
    if (to === r2) await assert.rejects(run("full"), /does not match this release/, "post-deployment verification still guards phase 2");
    Object.assign(state, { xml: to.xml, pages: to.pagesJson });
    const two = await run("full");
    assert.equal(two.xml, to.xml);
    assert.deepEqual(check(to, { xml: two.xml, pagesJson: two.pages }), []);
  }
});
