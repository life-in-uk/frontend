// Strict validation of the sitemap and page list a release build has just
// written, against that build's own page inventory (expectedPages, from the
// backend content catalogue).
//
// The public /sitemap.xml is never an input to this: it is a product of the
// release that is live now (docs/seo/frontend-sitemap.md), so it legitimately
// lacks Guides published since, and lists Guides withdrawn since. Comparing it
// with a new build would block every content change. compareWithPublic reports
// the difference for the release record and can never fail a build.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GUIDE_LOCALE_HREFLANG } from "../../src/guides/locales.ts";
import { FAMILY_VISA_TOPICS } from "../../src/router.ts";
import { aliasFor, LOCALES, topicVerified } from "./inventory.mjs";
import { RELEASE_PAGES_FILE, SITEMAP_FILE } from "./sitemap.mjs";

const decode = (value) => value.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const duplicates = (values) => [...new Set(values.filter((value, index) => values.indexOf(value) !== index))];

/**
 * The catalogue a release may be built from. A partial or ambiguous API answer
 * must not become a release that silently withdraws pages; a deliberate
 * withdrawal still leaves every locale with published Guides.
 */
export function checkCatalogue(inventory) {
  const errors = [];
  for (const locale of LOCALES) {
    const list = inventory.lists[locale] ?? [];
    if (list.length === 0) errors.push(`content catalogue: no published Guides in ${locale}`);
    for (const slug of duplicates(list.map((guide) => guide.slug))) errors.push(`content catalogue: ${slug} is listed twice in ${locale}`);
    for (const guide of list) {
      const detail = inventory.details[locale]?.get(guide.slug);
      if (!detail) errors.push(`content catalogue: ${guide.slug} (${locale}) has no content`);
      // Not updatedAt: a translation's list row and content carry different dates by design.
      else if (detail.category !== guide.category)
        errors.push(`content catalogue: ${guide.slug} (${locale}) changed while it was being read; run the build again`);
    }
  }
  return [...errors, ...checkTopics(inventory)];
}

/**
 * Family & Visa topics and the Simplified Chinese Guide whose verified content
 * each shows (the same map as the backend's GuideSitemapController). While that
 * Guide is published the topic page must exist in every locale, so content that
 * stops matching the published Guide fails the build instead of dropping the page.
 */
const TOPIC_GUIDES = { "children-from-previous-relationship": "partner-visa-dependent-children" };

function checkTopics(inventory) {
  const errors = [];
  for (const topic of FAMILY_VISA_TOPICS) {
    const slug = TOPIC_GUIDES[topic];
    if (!slug) errors.push(`topic ${topic}: no Guide named in TOPIC_GUIDES`);
    else if (inventory.lists["zh-CN"].some((guide) => guide.slug === slug && guide.category === "family-visa"))
      for (const locale of LOCALES)
        if (!topicVerified(inventory, topic, locale)) errors.push(`topic ${topic} (${locale}): ${slug} is published, but the page's content is not verified against it`);
  }
  return errors;
}

/** The <url> entries of a sitemap, repeated entries included. */
function parseSitemap(xml) {
  return [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(([, body]) => ({
    locs: [...body.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => decode(m[1])),
    lastmods: [...body.matchAll(/<lastmod>([^<]*)<\/lastmod>/g)].map((m) => decode(m[1])),
    alternates: [...body.matchAll(/<xhtml:link rel="alternate" hreflang="([^"]+)" href="([^"]+)"\/>/g)].map((m) => `${decode(m[1])} ${decode(m[2])}`),
  }));
}

/** Problems with a generated sitemap and release page list, for exactly these canonical pages. */
export function checkReleaseSitemap({ xml, pagesJson, pages, inventory, origin }) {
  const errors = [];
  const fail = (message) => errors.push(`${SITEMAP_FILE}: ${message}`);
  const url = (path) => `${origin}${path}`;
  const expected = new Map(pages.map((page) => [url(page.path), page]));
  const aliases = new Set(pages.map(aliasFor).filter(Boolean).map((path) => (path === "/" ? `${origin}/` : url(path))));
  for (const path of duplicates(pages.map((page) => page.path))) fail(`the inventory requires ${path} twice`);

  const entries = parseSitemap(xml);
  if ((xml.match(/<loc>/g) ?? []).length !== entries.length) fail("every <url> must have exactly one <loc>");
  const listed = entries.flatMap((entry) => entry.locs);
  const set = new Set(listed);
  for (const loc of expected.keys()) if (!set.has(loc)) fail(`missing ${loc}`);
  for (const loc of duplicates(listed)) fail(`lists ${loc} more than once`);
  for (const loc of set)
    if (!expected.has(loc)) fail(`${aliases.has(loc) ? "lists the redirecting short URL" : "unexpected URL"} ${loc}`);

  for (const entry of entries) {
    const page = expected.get(entry.locs[0]);
    if (!page) continue;
    // hreflang: exactly the locales the page is published in, plus x-default → zh-CN when it exists.
    const want = page.alternates.map((alt) => `${GUIDE_LOCALE_HREFLANG[alt.locale]} ${url(alt.path)}`);
    const zh = page.alternates.find((alt) => alt.locale === "zh-CN");
    if (zh) want.push(`x-default ${url(zh.path)}`);
    if (JSON.stringify([...entry.alternates].sort()) !== JSON.stringify(want.sort())) fail(`${entry.locs[0]}: hreflang alternates are not the published locales`);
    // Reciprocity, so no alternate points at a page that does not point back.
    for (const alt of page.alternates) {
      const back = expected.get(url(alt.path));
      if (!back?.alternates.some((row) => row.path === page.path)) fail(`${entry.locs[0]}: ${url(alt.path)} does not link back`);
    }
    const wantMod = page.kind === "guide" ? [inventory.details[page.locale].get(page.slug).updatedAt] : [];
    if (JSON.stringify(entry.lastmods) !== JSON.stringify(wantMod)) fail(`${entry.locs[0]}: lastmod ${entry.lastmods.join(", ") || "missing"}, expected ${wantMod[0] ?? "none"}`);
  }

  let paths = null;
  try { paths = JSON.parse(pagesJson).pages; } catch { /* reported below */ }
  if (!Array.isArray(paths)) errors.push(`${RELEASE_PAGES_FILE}: no pages array`);
  else {
    for (const page of pages) if (!paths.includes(page.path)) errors.push(`${RELEASE_PAGES_FILE}: missing ${page.path}`);
    for (const path of duplicates(paths)) errors.push(`${RELEASE_PAGES_FILE}: lists ${path} more than once`);
    for (const path of new Set(paths)) if (!expected.has(url(path))) errors.push(`${RELEASE_PAGES_FILE}: unexpected page ${path}`);
  }
  return { errors, count: set.size };
}

/** checkReleaseSitemap for the files a build wrote to distDir. */
export function checkReleaseSitemapFiles({ distDir, pages, inventory, origin }) {
  const read = (name) => { try { return readFileSync(join(distDir, name), "utf8"); } catch { return ""; } };
  return checkReleaseSitemap({ xml: read(SITEMAP_FILE), pagesJson: read(RELEASE_PAGES_FILE), pages, inventory, origin });
}

/** What this release adds and withdraws, as information only. `fetchImpl` failures are reported, never thrown. */
export async function compareWithPublic({ api, pages, fetchImpl = fetch }) {
  try {
    const response = await fetchImpl(`${api}/sitemap.xml`, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) return [`public sitemap not compared (HTTP ${response.status})`];
    const live = new Set([...(await response.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(decode(m[1])).pathname));
    const own = new Set(pages.map((page) => page.path));
    const added = [...own].filter((path) => !live.has(path)).sort();
    const removed = [...live].filter((path) => !own.has(path)).sort();
    const some = (list) => (list.length ? ` (${list.slice(0, 5).join(", ")}${list.length > 5 ? ", …" : ""})` : "");
    return [`${live.size} URLs in ${api}/sitemap.xml now, ${own.size} in this release`, `added: ${added.length}${some(added)}`, `withdrawn: ${removed.length}${some(removed)}`];
  } catch (error) {
    return [`public sitemap not compared (${error.message})`];
  }
}
