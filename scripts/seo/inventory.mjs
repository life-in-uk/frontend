// The published content inventory: the single source of truth for which
// static pages must exist. Loaded from the Guide API (published translations
// only; missing translations are omitted by the API, so a Simplified Chinese
// fallback can never be mistaken for a translation).
import { GUIDE_DOMAINS } from "../../src/guides/domains.ts";
import { GUIDE_LOCALES, guideHomePath, localizedGuidePath } from "../../src/guides/locales.ts";
import { FAMILY_VISA_TOPICS, familyVisaTopicPath } from "../../src/router.ts";
import { STATIC_HUB_DOMAINS, staticTopic } from "../../src/seo/staticPages.ts";
import { withRetryOn429 } from "./retry.mjs";

export const LOCALES = GUIDE_LOCALES;
export const HOME_PATHS = new Set(["/", "/zh-CN", "/zh-TW", "/en", "/ur", "/hi"]);

const domainByCategory = new Map(Object.values(GUIDE_DOMAINS).map((domain) => [domain.category, domain.id]));
export const domainIdFor = (category) => domainByCategory.get(category);

/** Per request: a stalled API fails the build or check instead of holding it until the job times out. */
export const API_TIMEOUT_MS = 60_000;

async function getJson(api, path, timeoutMs = API_TIMEOUT_MS) {
  let response;
  try {
    response = await withRetryOn429(() => fetch(api + path, { signal: AbortSignal.timeout(timeoutMs) }));
  } catch (error) {
    const reason = error.name === "TimeoutError" ? `no response within ${timeoutMs / 1000} s` : error.cause?.code ?? error.message;
    throw new Error(`Guide API unreachable at ${api}${path} (${reason}); start the backend or set API_BASE`);
  }
  if (!response.ok) throw new Error(`Guide API ${path}: HTTP ${response.status}`);
  return response.json();
}

/**
 * { lists: { locale: GuideMetadata[] }, details: { locale: Map<slug, GuideDetail> } }
 * Only Guides in a known section are kept. With `slugs`, every list is still loaded
 * but details only for those Guides (a scoped check; not enough to prerender a site).
 */
export async function loadInventory(apiBase, { slugs, timeoutMs } = {}) {
  const api = apiBase.replace(/\/$/, "");
  const lists = {};
  const details = {};
  for (const locale of LOCALES) {
    const list = await getJson(api, locale === "zh-CN" ? "/api/guides" : `/api/guides/locales/${locale}`, timeoutMs);
    if (!Array.isArray(list)) throw new Error(`Guide API ${locale} list is not a list`);
    lists[locale] = list.filter((guide) => domainIdFor(guide.category));
    details[locale] = new Map();
    for (const meta of lists[locale]) {
      if (slugs && !slugs.has(meta.slug)) continue;
      const detail = locale === "zh-CN"
        ? await getJson(api, `/api/guides/${encodeURIComponent(meta.slug)}`, timeoutMs)
        : (await getJson(api, `/api/guides/${encodeURIComponent(meta.slug)}/locales/${locale}`, timeoutMs))?.guide;
      if (!detail || detail.slug !== meta.slug || typeof detail.content !== "string") throw new Error(`Guide API returned ${detail?.slug ?? "no Guide"} for ${meta.slug} (${locale})`);
      details[locale].set(meta.slug, detail);
    }
  }
  return { lists, details };
}

/** Whether a Family & Visa topic shows verified (indexable) content in a locale, as the production app decides. */
export function topicVerified(inventory, topic, locale) {
  return staticTopic({
    topic, locale, source: inventory.lists["zh-CN"], sourceDetails: inventory.details["zh-CN"], localeDetails: inventory.details[locale],
  }).verified;
}

/**
 * Every canonical page the inventory requires, with its expected alternates:
 * one page per published Guide per published locale, one hub per section
 * per locale in which that section has a published Guide, the five home
 * pages (/{locale}), and each Family & Visa topic page in the locales where
 * its content is verified.
 */
export function expectedPages(inventory) {
  const pages = guidePages(inventory);
  for (const domainId of STATIC_HUB_DOMAINS) {
    const category = GUIDE_DOMAINS[domainId].category;
    const locales = LOCALES.filter((locale) => inventory.lists[locale].some((guide) => guide.category === category));
    for (const locale of locales)
      pages.push({
        kind: "hub", locale, domainId, path: localizedGuidePath(locale, domainId),
        alternates: locales.map((alt) => ({ locale: alt, path: localizedGuidePath(alt, domainId) })),
      });
  }
  // The all-Guides index, in every locale with a published Guide (frontend-only: not in the backend sitemap).
  const indexLocales = LOCALES.filter((locale) => inventory.lists[locale].length > 0);
  for (const locale of indexLocales)
    pages.push({
      kind: "index", locale, path: `/${locale}/guides`,
      alternates: indexLocales.map((alt) => ({ locale: alt, path: `/${alt}/guides` })),
    });
  // The About and editorial-policy page, in every locale (frontend-only, like the index).
  const abouts = LOCALES.map((locale) => ({ locale, path: `/${locale}/about` }));
  for (const about of abouts) pages.push({ kind: "about", ...about, alternates: abouts });
  const homes = LOCALES.map((locale) => ({ locale, path: guideHomePath(locale) }));
  for (const home of homes) pages.push({ kind: "home", ...home, alternates: homes });
  for (const topic of FAMILY_VISA_TOPICS) {
    const locales = LOCALES.filter((locale) => topicVerified(inventory, topic, locale));
    const alternates = locales.map((locale) => ({ locale, path: familyVisaTopicPath(locale, topic) }));
    for (const alt of alternates) pages.push({ kind: "topic", topic, ...alt, alternates });
  }
  return pages;
}

/** One page per published Guide per published locale, with its hreflang alternates. */
export function guidePages(inventory) {
  const pages = [];
  const guideLocales = new Map();
  for (const locale of LOCALES)
    for (const guide of inventory.lists[locale]) guideLocales.set(guide.slug, [...(guideLocales.get(guide.slug) ?? []), locale]);
  for (const locale of LOCALES) {
    for (const guide of inventory.lists[locale]) {
      const domainId = domainIdFor(guide.category);
      const locales = guideLocales.get(guide.slug);
      pages.push({
        kind: "guide", locale, domainId, slug: guide.slug, title: guide.title, summary: guide.summary,
        path: localizedGuidePath(locale, domainId, guide.slug),
        alternates: locales.map((alt) => ({ locale: alt, path: localizedGuidePath(alt, domainId, guide.slug) })),
      });
    }
  }
  return pages;
}

/** The site root: a zh-CN short URL for /zh-CN, but it is the app shell (dist/index.html), so it has no alias page. */
export const ROOT_ALIAS = "/";

/** zh-CN short URLs (/renting/…, /renting, / for /zh-CN) for the /zh-CN/… canonical pages. */
export function aliasFor(page) {
  if (page.locale !== "zh-CN") return null;
  return page.path === "/zh-CN" ? ROOT_ALIAS : page.path.replace(/^\/zh-CN/, "");
}
