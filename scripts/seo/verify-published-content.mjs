// Published-content consistency: every published Guide page (or the --slugs given) must show
// exactly what the Guide API publishes now. For each Guide and locale, the expected page is
// rebuilt with the prerender's own renderer (staticGuidePage) from the API and compared with the
// served or built HTML:
//   - <title>, meta description, canonical, hreflang and JSON-LD (headline, datePublished,
//     dateModified), as one exact head block;
//   - the whole <article>: H1, summary, update date, body and evidence;
//   - the sitemap <lastmod>, which must equal the Guide's updatedAt.
// It fails closed: an unreachable, stalled (60 s per request), malformed or incomplete API answer is
// an error (exit 2), and the full check also requires the Guide pages in the sitemap (the pages with
// a <lastmod>) to be exactly the published ones, so an empty or partial Guide list cannot pass by
// checking fewer pages.
//
// Run it after a fresh frontend build (--dist) and after that build is deployed (--site). It is
// meant to fail on an older artifact after new content is published: that artifact is stale by
// design (a rollback, or a build made before publication), so never use it to vet one.
//
//   node scripts/seo/verify-published-content.mjs --api https://lifeinuk.info --dist dist
//   node scripts/seo/verify-published-content.mjs --api https://lifeinuk.info --site https://lifeinuk.info [--slugs a,b]
//
// Read-only: GET requests only.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { escapeHtml, renderHead, staticGuidePage } from "../../src/seo/staticPages.ts";
import { API_TIMEOUT_MS, guidePages, loadInventory } from "./inventory.mjs";
import { withRetryOn429 } from "./retry.mjs";

/** Parses the command line; exported for tests. */
export function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!["--api", "--dist", "--site", "--origin", "--slugs"].includes(key) || argv[i + 1] === undefined) throw new Error(`unknown or incomplete option ${key}`);
    args[key.slice(2)] = argv[++i];
  }
  if (!args.api || !!args.dist === !!args.site) throw new Error("usage: --api <Guide API base> (--dist <dir> | --site <base URL>) [--origin <public origin>] [--slugs a,b]");
  return {
    api: args.api.replace(/\/$/, ""),
    dist: args.dist ?? null,
    site: args.site ? args.site.replace(/\/$/, "") : null,
    origin: (args.origin ?? "https://lifeinuk.info").replace(/\/$/, ""),
    slugs: args.slugs ? new Set(args.slugs.split(",").map((slug) => slug.trim()).filter(Boolean)) : null,
  };
}

const between = (html, start, end) => {
  const from = html.indexOf(start);
  const to = from < 0 ? -1 : html.indexOf(end, from);
  return to < 0 ? null : html.slice(from, to + end.length);
};
const attr = (html, pattern) => html.match(pattern)?.[1] ?? null;
const unescape = (value) => value?.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&") ?? null;
function articleDates(html) {
  const json = attr(html, /<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/);
  try {
    const article = (JSON.parse(json)["@graph"] ?? []).find((item) => item["@type"] === "Article");
    return { modified: article?.dateModified ?? null, headline: article?.headline ?? null };
  } catch { return { modified: null, headline: null }; }
}

/** The sitemap's <lastmod> per <loc>. */
export function sitemapLastmods(xml) {
  const map = new Map();
  for (const [, body] of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = attr(body, /<loc>([^<]+)<\/loc>/);
    if (loc) map.set(unescape(loc), unescape(attr(body, /<lastmod>([^<]+)<\/lastmod>/)));
  }
  return map;
}

/** Compares one page's HTML with the page the published Guide requires; returns the differences. */
export function comparePage(html, expected, guide, lastmod) {
  const problems = [];
  const fullHead = `<title>${escapeHtml(expected.head.title)}</title>\n    ${renderHead(expected.head)}`;
  if (!html.includes(fullHead)) {
    const title = unescape(attr(html, /<title>([\s\S]*?)<\/title>/));
    if (title !== expected.head.title) problems.push(`<title> is "${title}", published "${expected.head.title}"`);
    const description = unescape(attr(html, /<meta name="description" content="([^"]*)"/));
    if (description !== expected.head.description) problems.push("meta description differs from the published summary");
    const canonical = attr(html, /<link rel="canonical" href="([^"]+)"/);
    if (canonical !== expected.head.canonical) problems.push(`canonical is ${canonical}, expected ${expected.head.canonical}`);
    const { modified, headline } = articleDates(html);
    if (modified !== guide.updatedAt) problems.push(`JSON-LD dateModified is ${modified}, published updatedAt ${guide.updatedAt}`);
    if (headline !== guide.title) problems.push("JSON-LD headline differs from the published title");
    if (problems.length === 0) problems.push("head tags (hreflang or structured data) differ from the published Guide");
  }
  const article = between(expected.body, "<article>", "</article>");
  if (!article || !html.includes(article)) {
    const h1 = unescape(attr(html, /<article>\s*<h1>([\s\S]*?)<\/h1>/));
    problems.push(h1 === guide.title ? "article body differs from the published content" : `article H1 is "${h1}", published "${guide.title}"`);
  }
  if (lastmod !== guide.updatedAt) problems.push(`sitemap lastmod is ${lastmod ?? "missing"}, published updatedAt ${guide.updatedAt}`);
  return problems;
}

async function reader({ dist, site, timeoutMs = API_TIMEOUT_MS }) {
  if (dist) return async (path) => {
    try { return await readFile(join(dist, path === "/sitemap.xml" ? "sitemap.xml" : join(path, "index.html")), "utf8"); }
    catch { return null; }
  };
  return async (path) => {
    const response = await withRetryOn429(() => fetch(site + path, { headers: { "cache-control": "no-cache" }, redirect: "manual", signal: AbortSignal.timeout(timeoutMs) }));
    return response.status === 200 ? response.text() : null;
  };
}

/** Returns { checked, failures: [{ path, problems }] }. */
export async function verifyPublishedContent(options) {
  const inventory = await loadInventory(options.api, { slugs: options.slugs ?? undefined, timeoutMs: options.timeoutMs });
  const pages = guidePages(inventory).filter((page) => !options.slugs || options.slugs.has(page.slug));
  const read = await reader(options);
  const sitemap = await read("/sitemap.xml");
  const lastmods = sitemap ? sitemapLastmods(sitemap) : new Map();
  const failures = [];
  if (options.slugs) for (const slug of options.slugs)
    if (!pages.some((page) => page.slug === slug)) failures.push({ path: slug, problems: ["not a published Guide in the API"] });
  if (!sitemap) failures.push({ path: "/sitemap.xml", problems: ["missing"] });
  if (pages.length === 0) failures.push({ path: options.api, problems: ["the Guide API lists no published Guide pages: nothing was compared"] });
  // Completeness (whole-site check): the Guide pages the target serves (sitemap entries with a
  // <lastmod>; only Guide pages have one) must be exactly the ones the API publishes.
  if (!options.slugs && sitemap) {
    const published = new Set(pages.map((page) => `${options.origin}${page.path}`));
    const served = [...lastmods].filter(([, lastmod]) => lastmod).map(([loc]) => loc);
    for (const loc of served) if (!published.has(loc))
      failures.push({ path: new URL(loc).pathname, problems: ["in the sitemap but not published by the API (withdrawn, or the API answered incompletely)"] });
    for (const loc of published) if (!lastmods.get(loc))
      failures.push({ path: new URL(loc).pathname, problems: ["published by the API but not a Guide page in the sitemap"] });
  }
  let next = 0;
  const work = async () => {
    while (next < pages.length) {
      const page = pages[next++];
      const guide = inventory.details[page.locale].get(page.slug);
      const expected = staticGuidePage({ origin: options.origin, locale: page.locale, domainId: page.domainId, guide,
        published: inventory.lists[page.locale], availableLocales: page.alternates.map((row) => row.locale) });
      const html = await read(page.path);
      const problems = html === null ? ["page missing (not HTTP 200 / not in the build)"]
        : comparePage(html, expected, guide, lastmods.get(expected.head.canonical) ?? null);
      if (problems.length) failures.push({ path: page.path, problems });
    }
  };
  await Promise.all(Array.from({ length: options.dist ? 1 : 4 }, work));
  return { checked: pages.length, failures };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const options = parseArgs(process.argv.slice(2));
    const { checked, failures } = await verifyPublishedContent(options);
    for (const failure of failures.sort((a, b) => a.path.localeCompare(b.path)))
      console.log(`FAIL ${failure.path}\n  - ${failure.problems.join("\n  - ")}`);
    const target = options.dist ?? options.site;
    console.log(failures.length
      ? `Published content check FAILED: ${new Set(failures.map((row) => row.path)).size} path(s) in ${target} do not match ${options.api} (${checked} published Guide pages compared)`
      : `Published content check passed: ${checked} Guide pages in ${target} match ${options.api} (title, metadata, JSON-LD, article, sitemap lastmod)`);
    process.exitCode = failures.length ? 1 : 0;
  } catch (error) {
    console.error(`verify-published-content: ${error.message}`);
    process.exitCode = 2;
  }
}
