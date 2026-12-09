// Release-build safeguards for the static SEO pages: the shared prerender
// pipeline plus validation must accept a correct build for any inventory size
// and reject missing pages, local origins, wrong hreflang, SPA-only output,
// fallback pages posing as translations and a missing redirect manifest. The
// reference static host must follow the documented hosting contract.
import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expectedPages } from "../scripts/seo/inventory.mjs";
import { GUIDE_LOCALES, GUIDE_LOCALE_HREFLANG } from "../src/guides/locales.ts";
import { sitemapEntries, transitionEntries } from "../scripts/seo/sitemap.mjs";
import { resolveReleaseOrigin } from "../scripts/seo/origin.mjs";
import { prerender } from "../scripts/seo/prerender.mjs";
import { REDIRECTS_FILE, writeRedirects } from "../scripts/seo/redirects.mjs";
import { createStaticHost } from "../scripts/seo/static-host.mjs";
import { validateSeoOutput } from "../scripts/seo/validate.mjs";

const ORIGIN = "https://lifeinuk.info";
const SHELL = '<!doctype html>\n<html lang="zh-CN">\n  <head>\n    <title>Life in UK</title>\n  </head>\n  <body>\n    <div id="root"></div>\n    <script type="module" crossorigin src="/assets/index-abc123.js"></script>\n  </body>\n</html>\n';

const LONG = "This paragraph explains the rule in plain words, with the details a tenant needs before acting. ".repeat(4);
function guide(slug, locale, category = "renting") {
  const title = `${slug} title (${locale})`;
  const meta = { slug, category, title, summary: `${slug} summary in ${locale}.`, publishedAt: "2026-11-16T14:25:00Z", updatedAt: "2026-11-16T14:25:00Z" };
  return {
    meta,
    detail: {
      ...meta,
      content: `# ${title}\n\n## What to do\n\n${LONG}\n\n- First step. [See the official source](#guide-evidence-key-one)\n`,
      sources: [{ key: "gov", organisation: "GOV.UK", title: "Source", url: "https://www.gov.uk/example", accessedAt: "2026-11-16T14:14:24Z" }],
      evidence: [{ key: "key-one", statement: "A statement from the source.", supports: [{ sourceKey: "gov", locator: "x", excerpt: null, note: null }] }],
    },
  };
}

/** Inventory from { locale: [[slug, category?], …] }. */
function inventory(spec) {
  const lists = {};
  const details = {};
  for (const locale of ["zh-CN", "zh-TW", "en", "ur", "hi"]) {
    const rows = (spec[locale] ?? []).map(([slug, category]) => guide(slug, locale, category));
    lists[locale] = rows.map((row) => row.meta);
    details[locale] = new Map(rows.map((row) => [row.meta.slug, row.detail]));
  }
  return { lists, details };
}

const BASE = {
  "zh-CN": [["renting-alpha"], ["renting-beta"], ["registering-with-a-gp", "health-nhs"]],
  en: [["renting-alpha"], ["registering-with-a-gp", "health-nhs"]],
  ur: [["renting-alpha"]],
};

async function build(inv, { origin = ORIGIN, release = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "seo-release-"));
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), SHELL);
  writeFileSync(join(dir, "assets", "index-abc123.js"), "console.log(1)");
  await prerender({ distDir: dir, origin, inventory: inv });
  if (release) await writeRedirects(dir, expectedPages(inv));
  return dir;
}

const validate = (dir, inv, origin = ORIGIN, release = true) => validateSeoOutput({ distDir: dir, inventory: inv, origin, release });

test("a correct release build validates, with counts taken from the inventory", async () => {
  const inv = inventory(BASE);
  const dir = await build(inv);
  const { errors, report } = await validate(dir, inv);
  assert.deepEqual(errors, []);
  // Guides: alpha ×3 locales, beta ×1, GP ×2. Hubs: renting zh-CN/en/ur, health zh-CN/en. Home pages: always five.
  // No Family & Visa Guide is published, so no topic page. Guide indexes: zh-CN, en, ur (the locales with a Guide).
  // zh-CN short URLs: 3 Guides + 2 hubs + the index (alias pages) + the root.
  // About pages: always five. zh-CN short URLs also include /about.
  assert.deepEqual(report.expected, { guides: 6, hubs: 5, homes: 5, topics: 0, indexes: 3, abouts: 5, aliases: 8 });
  assert.deepEqual(report.valid, { guide: 6, hub: 5, home: 5, topic: 0, index: 3, about: 5, alias: 7 });
  assert.equal(report.redirects, 8);
  rmSync(dir, { recursive: true });
});

test("growing the inventory grows the expected pages; no total is hardcoded", async () => {
  const inv = inventory({ ...BASE, hi: [["renting-gamma"]], "zh-CN": [...BASE["zh-CN"], ["renting-gamma"]] });
  const dir = await build(inv);
  const { errors, report } = await validate(dir, inv);
  assert.deepEqual(errors, []);
  assert.deepEqual(report.expected, { guides: 8, hubs: 6, homes: 5, topics: 0, indexes: 4, abouts: 5, aliases: 9 });
  rmSync(dir, { recursive: true });
});

test("a missing Guide page fails the release", async () => {
  const inv = inventory(BASE);
  const dir = await build(inv);
  rmSync(join(dir, "ur", "renting", "renting-alpha"), { recursive: true });
  const { errors } = await validate(dir, inv);
  assert.ok(errors.some((e) => e === "/ur/renting/renting-alpha: missing guide page"), errors.join("\n"));
  rmSync(dir, { recursive: true });
});

test("localhost canonicals fail the release, but are allowed in a local build", async () => {
  const inv = inventory(BASE);
  const dir = await build(inv, { origin: "http://127.0.0.1:5198" });
  const local = await validate(dir, inv, "http://127.0.0.1:5198", false);
  assert.deepEqual(local.errors, []);
  const release = await validate(dir, inv, "http://127.0.0.1:5198", true);
  assert.ok(release.errors.some((e) => e.startsWith("release origin must be public https")), release.errors.join("\n"));
  assert.ok(release.errors.some((e) => e.includes("local or private URL http://127.0.0.1:5198")));
  // Pages built for localhost do not pass as a release for the public origin either.
  const mismatch = await validate(dir, inv, ORIGIN, true);
  assert.ok(mismatch.errors.some((e) => e.includes("canonical http://127.0.0.1:5198")));
  rmSync(dir, { recursive: true });
});

test("incorrect hreflang fails the release", async () => {
  const inv = inventory(BASE);
  const dir = await build(inv);
  const file = join(dir, "en", "renting", "renting-alpha", "index.html");
  writeFileSync(file, readFileSync(file, "utf8").replace(/\n\s*<link rel="alternate" hreflang="ur"[^>]*>/, ""));
  const { errors } = await validate(dir, inv);
  assert.ok(errors.includes("/en/renting/renting-alpha: hreflang alternates do not match the published locales"), errors.join("\n"));
  rmSync(dir, { recursive: true });
});

test("SPA-only output fails the release", async () => {
  const inv = inventory(BASE);
  const dir = mkdtempSync(join(tmpdir(), "seo-spa-only-"));
  writeFileSync(join(dir, "index.html"), SHELL);
  const { errors } = await validate(dir, inv);
  assert.ok(errors.includes("SPA-only output: no prerendered pages were generated"), errors.join("\n"));
  // A page directory holding only the SPA shell is rejected too.
  const built = await build(inv);
  cpSync(join(built, "index.html"), join(built, "en", "renting", "renting-alpha", "index.html"));
  const shellOnly = await validate(built, inv);
  assert.ok(shellOnly.errors.includes("/en/renting/renting-alpha: no prerendered content (SPA shell only)"), shellOnly.errors.join("\n"));
  rmSync(dir, { recursive: true });
  rmSync(built, { recursive: true });
});

test("a fallback page posing as a translation fails the release", async () => {
  const inv = inventory(BASE);
  const dir = await build(inv);
  // renting-beta is published in zh-CN only; an English copy must not exist.
  mkdirSync(join(dir, "en", "renting", "renting-beta"), { recursive: true });
  cpSync(join(dir, "zh-CN", "renting", "renting-beta", "index.html"), join(dir, "en", "renting", "renting-beta", "index.html"));
  const { errors } = await validate(dir, inv);
  assert.ok(errors.includes("/en/renting/renting-beta: unexpected page (not a published Guide or hub in this locale)"), errors.join("\n"));
  rmSync(dir, { recursive: true });
});

test("zh-CN short URLs: canonical on /zh-CN/…, a 301 in the manifest, never a separate canonical", async () => {
  const inv = inventory(BASE);
  const dir = await build(inv);
  const manifest = JSON.parse(readFileSync(join(dir, REDIRECTS_FILE), "utf8")).redirects;
  assert.deepEqual(manifest.map((row) => `${row.from} ${row.to} ${row.status}`), [
    "/ /zh-CN 301",
    "/about /zh-CN/about 301",
    "/guides /zh-CN/guides 301",
    "/health /zh-CN/health 301",
    "/health/registering-with-a-gp /zh-CN/health/registering-with-a-gp 301",
    "/renting /zh-CN/renting 301",
    "/renting/renting-alpha /zh-CN/renting/renting-alpha 301",
    "/renting/renting-beta /zh-CN/renting/renting-beta 301",
  ]);
  const aliasHtml = readFileSync(join(dir, "renting", "renting-alpha", "index.html"), "utf8");
  assert.match(aliasHtml, /<link rel="canonical" href="https:\/\/lifeinuk\.info\/zh-CN\/renting\/renting-alpha"/);
  // The root keeps the app shell (served for app-only routes); hosts redirect it instead.
  assert.match(readFileSync(join(dir, "index.html"), "utf8"), /<div id="root"><\/div>/);
  // Internal links go straight to /zh-CN/…: a link to a short URL (a 301) fails the release.
  const zhHome = join(dir, "zh-CN", "index.html");
  const homeHtml = readFileSync(zhHome, "utf8");
  assert.ok(!/href="\/(renting|health)[/"]/.test(homeHtml) && homeHtml.includes('href="/zh-CN/renting"'));
  writeFileSync(zhHome, homeHtml.replace('href="/zh-CN/renting"', 'href="/renting"'));
  assert.ok((await validate(dir, inv)).errors.some((error) => error.includes("internal link /renting is a redirecting short URL")));
  writeFileSync(zhHome, homeHtml);
  rmSync(join(dir, REDIRECTS_FILE));
  const { errors } = await validate(dir, inv);
  assert.ok(errors.includes(`${REDIRECTS_FILE} missing`), errors.join("\n"));
  rmSync(dir, { recursive: true });
});

test("the release origin must be explicit, https and public", () => {
  assert.equal(resolveReleaseOrigin("https://lifeinuk.info"), "https://lifeinuk.info");
  assert.equal(resolveReleaseOrigin("https://lifeinuk.info/"), "https://lifeinuk.info");
  for (const bad of [undefined, "", "http://lifeinuk.info", "https://localhost", "https://127.0.0.1", "https://192.168.1.5",
    "https://10.0.0.1", "https://site.local", "https://[::1]", "https://lifeinuk.info/en", "not a url"])
    assert.throws(() => resolveReleaseOrigin(bad), String(bad));
});

test("the reference static host follows the hosting contract", async () => {
  const inv = inventory(BASE);
  const dir = await build(inv);
  const server = createStaticHost(dir);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = (path) => fetch(base + path, { redirect: "manual" });
  try {
    for (const path of ["/en/renting/renting-alpha", "/en/renting/renting-alpha/", "/ur/renting"]) {
      const response = await get(path);
      assert.equal(response.status, 200, path);
      assert.equal(response.headers.get("cache-control"), "no-cache", path);
      assert.match(await response.text(), new RegExp(`<link rel="canonical" href="${ORIGIN}${path.replace(/\/$/, "")}"`), path);
    }
    const alias = await get("/renting/renting-alpha?ref=x");
    assert.equal(alias.status, 301);
    assert.equal(alias.headers.get("location"), "/zh-CN/renting/renting-alpha?ref=x");
    const root = await get("/?ref=x");
    assert.equal(root.status, 301);
    assert.equal(root.headers.get("location"), "/zh-CN?ref=x");
    // Home pages are prerendered, with their own canonical.
    for (const path of ["/zh-CN", "/en", "/ur/"]) {
      const response = await get(path);
      assert.equal(response.status, 200, path);
      assert.match(await response.text(), new RegExp(`<link rel="canonical" href="${ORIGIN}${path.replace(/\/$/, "")}"`), path);
    }
    const spa = await get("/travel");
    assert.equal(spa.status, 200);
    assert.match(await spa.text(), /<div id="root"><\/div>/, "app routes fall back to the SPA shell");
    const asset = await get("/assets/index-abc123.js");
    assert.equal(asset.headers.get("cache-control"), "public, max-age=31536000, immutable");
    assert.equal((await get("/assets/missing.js")).status, 404);
    assert.equal((await get("/%E0%A4%A")).status, 400);
    // App-only routes answer 200 with the shell; unknown paths, unknown or untranslated Guide slugs answer 404 with a noindex page.
    // (The topic page is app-only here: no Family & Visa Guide is published in this inventory.)
    for (const path of ["/ur/travel", "/zh-CN/travel", "/hi/guides", "/family-visa/topics/children-from-previous-relationship", "/en/family-visa/topics/children-from-previous-relationship", "/owner/editorial/batches"]) {
      const response = await get(path);
      assert.equal(response.status, 200, path);
      assert.doesNotMatch(await response.text(), /noindex/, path);
    }
    for (const path of ["/en/renting/no-such-guide", "/hi/renting/renting-alpha", "/renting/no-such-guide", "/en/no-such-section", "/no-such-page", "/en/travel/x", "/family-visa/topics/unknown"]) {
      const response = await get(path);
      assert.equal(response.status, 404, path);
      const html = await response.text();
      assert.match(html, /<meta name="robots" content="noindex"/, path);
      assert.doesNotMatch(html, /rel="canonical"|application\/ld\+json/, path);
      assert.match(html, /<script type="module"/, `${path}: the app still loads and shows its not-found page`);
    }
  } finally {
    server.close();
    rmSync(dir, { recursive: true });
  }
});

test("unknown-path contract: app-only routes are real routes, never prerendered pages; 404.html is noindex", async () => {
  const { spaRoutes, isSpaRoute, NOT_FOUND_FILE, SPA_ROUTES_FILE } = await import("../scripts/seo/routes.mjs");
  const { matchRoute } = await import("../src/router.ts");
  const inv = inventory(BASE);
  const routes = spaRoutes(expectedPages(inv));
  for (const path of routes.paths) assert.notEqual(matchRoute(path).name, "not-found", path);
  // Home pages are prerendered pages; only the root (the shell, redirected by hosts) stays an app route.
  assert.ok(routes.paths.includes("/") && !["/zh-CN", "/en", "/ur"].some((path) => routes.paths.includes(path)));
  for (const path of routes.paths) assert.ok(!["guide", "localized-guide", "hub", "localized-hub"].includes(matchRoute(path).name), `${path} must be prerendered, not app-only`);
  assert.ok(isSpaRoute("/owner/editorial/x", routes) && !isSpaRoute("/owner", routes));
  const dir = await build(inv);
  try {
    assert.deepEqual(JSON.parse(readFileSync(join(dir, SPA_ROUTES_FILE), "utf8")).paths, routes.paths);
    assert.match(readFileSync(join(dir, NOT_FOUND_FILE), "utf8"), /<title>Page not found · Life in UK<\/title>/);
    // A 404 page that could be indexed fails the release.
    writeFileSync(join(dir, NOT_FOUND_FILE), SHELL);
    const { errors } = await validate(dir, inv);
    assert.ok(errors.some((error) => error.includes("404.html: no noindex")), errors.join("\n"));
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("Guide JSON-LD: one Article + BreadcrumbList matching the page; hubs carry none; a mismatch fails the release", async () => {
  const inv = inventory(BASE);
  const dir = await build(inv);
  try {
    const html = readFileSync(join(dir, "ur/renting/renting-alpha/index.html"), "utf8");
    const scripts = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)];
    assert.equal(scripts.length, 1);
    const graph = JSON.parse(scripts[0][1])["@graph"];
    const [article, crumbs] = ["Article", "BreadcrumbList"].map((type) => graph.find((node) => node["@type"] === type));
    assert.equal(article["@type"], "Article");
    assert.equal(article.headline, "renting-alpha title (ur)");
    assert.equal(article.inLanguage, "ur");
    assert.equal(article.url, `${ORIGIN}/ur/renting/renting-alpha`);
    assert.equal(article.dateModified, "2026-11-16T14:25:00Z");
    assert.equal(article.author, undefined);
    assert.deepEqual(article.publisher, { "@id": `${ORIGIN}/#organization` }, "the site publishes; no author");
    assert.deepEqual(crumbs.itemListElement.map((row) => row.item), [`${ORIGIN}/ur`, `${ORIGIN}/ur/renting`, `${ORIGIN}/ur/renting/renting-alpha`]);
    assert.doesNotMatch(readFileSync(join(dir, "ur/renting/index.html"), "utf8"), /application\/ld\+json/);
    // An Organization claiming more than the site's name and URL fails the release.
    const org = `{"@type":"Organization","@id":"${ORIGIN}/#organization","name":"Life in UK","url":"${ORIGIN}/"}`;
    assert.ok(html.includes(org));
    writeFileSync(join(dir, "ur/renting/renting-alpha/index.html"), html.replace(org, org.replace("}", ',"logo":"x"}')));
    assert.ok((await validate(dir, inv)).errors.includes("/ur/renting/renting-alpha: the Organization must be the site's name and URL only"));
    // Tampered headline: the release must fail.
    writeFileSync(join(dir, "ur/renting/renting-alpha/index.html"), html.replace('"headline":"renting-alpha title (ur)"', '"headline":"Something else"'));
    const { errors } = await validate(dir, inv);
    assert.ok(errors.some((error) => error.includes("/ur/renting/renting-alpha: Article JSON-LD does not match the page")), errors.join("\n"));
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("rebuilding never creates freshness: identical pages from the same inventory, dates only from the published Guide", async () => {
  const inv = inventory(BASE);
  const first = await build(inv);
  await new Promise((resolve) => setTimeout(resolve, 1100)); // a later wall-clock second
  const second = await build(inv);
  try {
    const { readdirSync, statSync } = await import("node:fs");
    const files = (dir, base = dir) => readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path, base) : [path.slice(base.length)];
    });
    const list = files(first).filter((path) => path.endsWith(".html") || path.endsWith(".json")).sort();
    assert.deepEqual(files(second).filter((path) => path.endsWith(".html") || path.endsWith(".json")).sort(), list);
    for (const path of list) assert.equal(readFileSync(join(second, path), "utf8"), readFileSync(join(first, path), "utf8"), `${path} changed on rebuild`);
    const html = readFileSync(join(first, "en/renting/renting-alpha/index.html"), "utf8");
    const article = JSON.parse(/<script type="application\/ld\+json"[^>]*>([^<]*)<\/script>/.exec(html)[1])["@graph"][0];
    assert.equal(article.dateModified, inv.details.en.get("renting-alpha").updatedAt);
    assert.equal(article.datePublished, inv.details.en.get("renting-alpha").publishedAt);
    assert.match(html, new RegExp(`<time datetime="${article.dateModified}">`), "the visible Updated date is the same value");
  } finally {
    rmSync(first, { recursive: true });
    rmSync(second, { recursive: true });
  }
});

test("university Guides add five-language pages and only published locale hubs", async () => {
  const category = "university-applications-student-visas";
  const locales = ["zh-CN", "zh-TW", "en", "ur", "hi"];
  const baseline = expectedPages(inventory(BASE));
  const spec = Object.fromEntries(locales.map((locale) => [
    locale, [...(BASE[locale] ?? []), ...Array.from({ length: 9 }, (_, i) => [`university-fixture-${i}`, category])],
  ]));
  const inv = inventory(spec);
  const pages = expectedPages(inv);
  // Guide indexes follow the published locales (two more here), so they are compared separately.
  const withoutIndex = (rows) => rows.filter((row) => row.kind !== "index");
  assert.deepEqual(withoutIndex(pages).filter((row) => row.domainId !== category), withoutIndex(baseline));
  assert.equal(withoutIndex(pages).length - withoutIndex(baseline).length, 50);
  assert.deepEqual(pages.filter((row) => row.kind === "index").map((row) => row.path), locales.map((locale) => `/${locale}/guides`));
  const { matchRoute, localeSwitchPath } = await import("../src/router.ts");
  const path = `/ur/${category}/university-fixture-0`;
  const route = matchRoute(path);
  assert.deepEqual(route, { name: "localized-guide", locale: "ur", domain: category, slug: "university-fixture-0" });
  assert.equal(localeSwitchPath(route, "zh-TW"), path.replace("/ur/", "/zh-TW/"));
  assert.deepEqual(matchRoute(`/en/${category}`), { name: "localized-hub", locale: "en", domain: category });
  const { availableHomeTopics } = await import("../src/home/topics.ts");
  assert.equal(availableHomeTopics(false).some(({ id }) => id === category), false);
  assert.equal(availableHomeTopics(true).filter(({ id }) => id === category).length, 1);
  const dir = await build(inv);
  try {
    const { errors } = await validate(dir, inv);
    assert.deepEqual(errors, []);
    const html = readFileSync(join(dir, path, "index.html"), "utf8");
    assert.match(html, /<html lang="ur" dir="rtl"/);
    assert.match(html, /hreflang="en-GB"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Education adds only published locale pages and leads with overseas arrivals", async () => {
  const school = "education";
  const university = "university-applications-student-visas";
  const arrivals = "joining-school-after-moving-to-uk";
  const stages = "uk-school-stages-and-year-groups";
  const locales = ["zh-CN", "zh-TW", "en", "ur", "hi"];
  const waveOne = [stages, "joining-school-during-gcses-england", arrivals,
    "in-year-school-admissions-england", "sixth-form-or-fe-college-england"];
  const existing = Object.fromEntries(locales.map((locale) => [locale,
    [...(BASE[locale] ?? []), ["uk-undergraduate-application-timeline", university]]]));
  const withSchool = Object.fromEntries(locales.map((locale) => [locale,
    [...existing[locale], ...waveOne.map((slug) => [slug, school])]]));
  const full = expectedPages(inventory(withSchool));
  assert.equal(full.filter((page) => page.domainId === school).length, 30);
  assert.deepEqual(full.filter((page) => page.domainId !== school), expectedPages(inventory(existing)));

  // Simulate an absent Guide locale and an absent university section in Hindi.
  withSchool.hi = withSchool.hi.filter(([slug, category]) => slug !== arrivals && category !== university);
  const inv = inventory(withSchool);
  const pages = expectedPages(inv);
  const path = `/ur/${school}/${arrivals}`;
  const page = pages.find((item) => item.path === path);
  assert.deepEqual(page.alternates.map(({ locale }) => locale), ["zh-CN", "zh-TW", "en", "ur"]);
  const { availableHomeTopics, topicHref } = await import("../src/home/topics.ts");
  // Without published Education Guides the section is not offered at all (no placeholder, no link).
  const educationLink = (available) => {
    const topic = availableHomeTopics(false, available).find(({ id }) => id === school);
    return topic && topicHref(topic, "ur");
  };
  assert.equal(educationLink(false), undefined);
  assert.equal(educationLink(true), "/ur/education");

  const dir = await build(inv);
  try {
    assert.deepEqual((await validate(dir, inv)).errors, []);
    const html = readFileSync(join(dir, path, "index.html"), "utf8");
    assert.match(html, /<html lang="ur" dir="rtl"/);
    assert.ok(html.includes(`rel="canonical" href="${ORIGIN}${path}"`));
    assert.match(html, /hreflang="en-GB"/);
    const urHub = readFileSync(join(dir, "ur", school, "index.html"), "utf8").split('<main id="main"')[1];
    assert.ok(urHub.indexOf(path) < urHub.indexOf(`/ur/${school}/${stages}`));
    assert.ok(urHub.includes(`href="/ur/${university}"`));
    const hiHub = readFileSync(join(dir, "hi", school, "index.html"), "utf8");
    assert.ok(!hiHub.includes(`href="/hi/${university}"`));
    const universityTerms = {
      "zh-CN": /大学/, "zh-TW": /大學/, en: /university/i,
      ur: /یونیورسٹی/, hi: /विश्वविद्यालय/,
    };
    for (const locale of locales) {
      const hubHtml = readFileSync(join(dir, locale, school, "index.html"), "utf8");
      const description = /<meta name="description" content="([^"]+)"/.exec(hubHtml)?.[1];
      assert.ok(description, `missing Education description for ${locale}`);
      assert.doesNotMatch(description, universityTerms[locale]);
    }
    const host = createStaticHost(dir);
    await new Promise((resolve) => host.listen(0, "127.0.0.1", resolve));
    try {
      const res = await fetch(`http://127.0.0.1:${host.address().port}/hi/${school}/${arrivals}`);
      assert.equal(res.status, 404);
    } finally {
      await new Promise((resolve) => host.close(resolve));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Education Wave 2 adds 30 Guide URLs and keeps related links local and publication-aware", async () => {
  const school = "education";
  const university = "university-applications-student-visas";
  const arrivals = "joining-school-after-moving-to-uk";
  const inYear = "in-year-school-admissions-england";
  const reception = "primary-school-reception-applications-england";
  const year7 = "secondary-school-year-7-applications-england";
  const appeals = "choosing-a-school-and-admission-appeals-england";
  const eal = "english-language-support-at-school-england";
  const send = "send-school-support-england";
  const routines = "school-meals-attendance-and-transport-england";
  const locales = ["zh-CN", "zh-TW", "en", "ur", "hi"];
  const waveOne = [arrivals, inYear, "uk-school-stages-and-year-groups",
    "joining-school-during-gcses-england", "sixth-form-or-fe-college-england"];
  const waveTwo = [reception, year7, appeals, eal, send, routines];
  const earlier = Object.fromEntries(locales.map((locale) => [locale, [
    ...(BASE[locale] ?? []), ["uk-undergraduate-application-timeline", university],
    ...waveOne.map((slug) => [slug, school]),
  ]]));
  const both = Object.fromEntries(locales.map((locale) => [locale,
    [...earlier[locale], ...waveTwo.map((slug) => [slug, school])]]));
  const before = expectedPages(inventory(earlier));
  const full = expectedPages(inventory(both));
  assert.equal(full.length - before.length, 30);
  assert.deepEqual(full.filter((page) => page.domainId !== school || !waveTwo.includes(page.slug)), before);
  assert.equal(full.filter((page) => page.domainId === school).length, 60);

  both.hi = both.hi.filter(([slug]) => slug !== appeals);
  const inv = inventory(both);
  const dir = await build(inv);
  try {
    assert.deepEqual((await validate(dir, inv)).errors, []);
    const page = (locale, slug) => readFileSync(join(dir, locale, school, slug, "index.html"), "utf8");
    const hub = page("ur", "").split('<main id="main"')[1];
    const order = [arrivals, reception, year7, appeals, eal, send, routines];
    for (const [index, slug] of order.entries()) {
      const link = hub.indexOf(`href="/ur/education/${slug}"`);
      assert.ok(link >= 0, slug);
      if (index > 0) assert.ok(hub.indexOf(`href="/ur/education/${order[index - 1]}"`) < link);
    }
    assert.match(page("ur", inYear), new RegExp(`href="/ur/education/${appeals}"`));
    assert.doesNotMatch(page("hi", inYear), new RegExp(`href="/hi/education/${appeals}"`));
    const appeal = page("ur", appeals);
    assert.match(appeal, /<html lang="ur" dir="rtl"/);
    assert.match(appeal, /hreflang="en-GB"/);
    assert.doesNotMatch(appeal, /hreflang="hi"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Household hubs and details use the published locale inventory and canonical URLs", async () => {
  const category = "household-services";
  const slug = "uk-home-insurance-buildings-contents";
  const inv = inventory({ "zh-CN": [[slug, category]], en: [[slug, category]], ur: [[slug, category]] });
  const dir = await build(inv);
  try {
    const { errors } = await validate(dir, inv);
    assert.deepEqual(errors, []);
    const hub = readFileSync(join(dir, "ur", category, "index.html"), "utf8");
    const article = readFileSync(join(dir, "ur", category, slug, "index.html"), "utf8");
    assert.match(hub, /<html lang="ur" dir="rtl">/);
    assert.ok(hub.includes(`href="/ur/${category}/${slug}"`));
    assert.ok(article.includes(`rel="canonical" href="${ORIGIN}/ur/${category}/${slug}"`));
    assert.ok(article.includes(`hreflang="en-GB" href="${ORIGIN}/en/${category}/${slug}"`));
    assert.doesNotMatch(article, /hreflang="hi"/);
    assert.ok(!expectedPages(inv).some((page) => page.path.startsWith(`/hi/${category}`)));
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("every page links its other language versions, and a page no other page links to fails the release", async () => {
  const inv = inventory(BASE);
  const dir = await build(inv);
  const en = join(dir, "en", "renting", "renting-alpha", "index.html");
  assert.match(readFileSync(en, "utf8"), /<footer class="static-footer">[\s\S]*href="\/ur\/renting\/renting-alpha" hreflang="ur"/);
  writeFileSync(en, readFileSync(en, "utf8").replace(/<footer class="static-footer">[\s\S]*?<\/footer>/, ""));
  let { errors } = await validate(dir, inv);
  assert.ok(errors.includes("/en/renting/renting-alpha: no link to its ur version /ur/renting/renting-alpha"), errors.join("\n"));
  // Remove every link to the Urdu page: it becomes an orphan.
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(join(d, e.name)) : e.name === "index.html" ? [join(d, e.name)] : []);
  for (const file of walk(dir)) if (!file.includes(join("ur", "renting", "renting-alpha")))
    writeFileSync(file, readFileSync(file, "utf8").replaceAll('href="/ur/renting/renting-alpha"', 'href="#"'));
  ({ errors } = await validate(dir, inv));
  assert.ok(errors.includes("/ur/renting/renting-alpha: orphan page (no other prerendered page links to it)"), errors.join("\n"));
  rmSync(dir, { recursive: true });
});

test("Travel Guide builds follow each locale's publication and withdrawal", async (t) => {
  const slug = "synthetic-travel";
  const category = "travel-guides";
  let previousEntries = [];
  for (const locales of [[], GUIDE_LOCALES, ["zh-CN", "en", "ur"], ["en", "ur"], []]) {
    const inv = inventory(Object.fromEntries(locales.map((locale) => [locale, [[slug, category]]])));
    for (const locale of locales) {
      const fixture = inv.details[locale].get(slug);
      fixture.content += `
[Open Rail](/${locale}/travel#rail)
`;
    }
    const dist = await build(inv);
    t.after(() => rmSync(dist, { recursive: true }));
    const { errors } = await validate(dist, inv);
    assert.deepEqual(errors, []);
    const sitemap = sitemapEntries(dist, ORIGIN);
    const entries = sitemap.filter(({ loc }) => loc.includes(`/${category}`));
    const expected = locales.flatMap((locale) => [`${ORIGIN}/${locale}/${category}`, `${ORIGIN}/${locale}/${category}/${slug}`]).sort();
    assert.deepEqual(entries.map(({ loc }) => loc), expected);
    for (const entry of entries) {
      const isArticle = entry.loc.endsWith(`/${slug}`);
      const alternates = locales.map((locale) => ({
        hreflang: GUIDE_LOCALE_HREFLANG[locale],
        href: `${ORIGIN}/${locale}/${category}${isArticle ? `/${slug}` : ""}`,
      }));
      const fallback = alternates.find(({ hreflang }) => hreflang === "zh-CN");
      if (fallback) alternates.push({ hreflang: "x-default", href: fallback.href });
      assert.deepEqual(entry.alternates, alternates);
    }
    const host = createStaticHost(dist);
    await new Promise((resolve) => host.listen(0, "127.0.0.1", resolve));
    try {
      const base = `http://127.0.0.1:${host.address().port}`;
      for (const locale of GUIDE_LOCALES) {
        const hubPath = `/${locale}/${category}`;
        const published = locales.includes(locale);
        const home = await (await fetch(`${base}/${locale}`)).text();
        assert.equal(home.includes(`href="${hubPath}"`), published);
        assert.equal(home.includes(`/${category}/${slug}`), published, "home cannot expose fallback Travel Guides");
        const hub = await fetch(base + hubPath);
        const detail = await fetch(`${base + hubPath}/${slug}`);
        assert.equal(hub.status, published ? 200 : 404);
        assert.equal(detail.status, published ? 200 : 404);
        if (published) {
          assert.ok((await hub.text()).includes(`href="/${locale}/travel"`));
          assert.ok((await detail.text()).includes(`href="/${locale}/travel#rail"`));
        } else {
          assert.match(await hub.text(), /name="robots" content="noindex"/);
        }
      }
    } finally {
      await new Promise((resolve) => host.close(resolve));
    }
    if (previousEntries.some(({ loc }) => loc.includes(`/${category}`))) {
      const transition = transitionEntries(new Set(previousEntries.map(({ loc }) => loc)), sitemap);
      assert.deepEqual(transition.filter(({ loc }) => loc.includes(`/${category}`)), entries);
      assert.ok(transition.some(({ loc }) => loc === `${ORIGIN}/en`));
    }
    previousEntries = sitemap;
  }
});
