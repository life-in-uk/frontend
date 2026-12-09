// Run via node tests/run-browser-suites.mjs travel-guides. All API data is synthetic.
import assert from "node:assert/strict";
import { GUIDE_LOCALES, GUIDE_UI } from "../src/guides/locales.ts";
import { GUIDE_INDEX_COPY } from "../src/guides/guideIndex.ts";
import { SITE_UI } from "../src/guides/siteUi.ts";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "./support/playwright-channel.mjs");
const base = new URL(process.env.FRONTEND_URL || "http://127.0.0.1:5179");
assert.equal(base.hostname, "127.0.0.1");

const category = "travel-guides";
const slug = "synthetic-travel";
const date = "2026-11-20T12:00:00Z";
const title = (locale) => `Fixture Travel Guide (${locale})`;
const hub = (locale) => `/${locale}/${category}`;
const article = (locale) => `${hub(locale)}/${slug}`;
const url = (path) => new URL(path, base).href;
const browser = await chromium.launch();

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 850 } });
  let published = [];
  let sourceListUnavailable = false;
  await page.route("**/api/**", (route) => {
    const [, , resource, first, segment, last] = new URL(route.request().url()).pathname.split("/");
    if (resource !== "guides" || (!first && sourceListUnavailable)) return route.fulfill({ status: 503, json: {} });
    const locale = first === "locales" ? segment : last ?? "zh-CN";
    const available = published.includes(locale);
    const meta = { slug, category, title: title(locale), summary: "Synthetic summary.", publishedAt: date, updatedAt: date };
    if (!first || first === "locales") return route.fulfill({ json: available ? [meta] : [] });
    if (!available || first !== slug) return route.fulfill({ status: 404, json: {} });
    const guide = { ...meta, content: `## Test content\n\n[Open Rail](/${locale}/travel#rail)\n`, sources: [], evidence: [] };
    return route.fulfill({ json: last ? { guide, locale, sourceRevisionId: null, contentHash: null } : guide });
  });

  async function checkHidden(locale) {
    await page.goto(url(hub(locale)));
    await page.getByText(GUIDE_INDEX_COPY[locale].empty, { exact: true }).waitFor();
    await page.locator('head meta[name="robots"][content^="noindex"]').waitFor({ state: "attached" });
    assert.equal(await page.locator(`a[href="${hub(locale)}"], a[href="${article(locale)}"]`).count(), 0);
    assert.ok(await page.locator(`footer a[href="/${locale}/travel"]`).count());

    await page.goto(url(article(locale)));
    await page.getByText(GUIDE_UI[locale].notFound, { exact: true }).waitFor();
    await page.locator('head meta[name="robots"][content^="noindex"]').waitFor({ state: "attached" });
  }
  await checkHidden("en");

  published = GUIDE_LOCALES;
  for (const locale of GUIDE_LOCALES) {
    await page.goto(url(hub(locale)));
    await page.locator(`main a[href="${article(locale)}"]`).waitFor();
    await page.locator(`footer a[href="${hub(locale)}"]`).waitFor();
    await page.locator(`main a[href="/${locale}/travel"]`).waitFor();
    await page.locator(`head link[rel="canonical"][href="${url(hub(locale))}"]`).waitFor({ state: "attached" });
    await page.locator(`main a[href="${article(locale)}"]`).click();
    await page.getByRole("heading", { level: 1, name: title(locale) }).waitFor();
    await page.locator(`head link[rel="canonical"][href="${url(article(locale))}"]`).waitFor({ state: "attached" });
    await page.locator(`main a[href="/${locale}/travel#rail"]`).waitFor();
  }

  await page.goto(url("/en"));
  await page.getByRole("button", { name: SITE_UI.en.navGroups.transport, exact: true }).click();
  await page.locator(`header a[href="${hub("en")}"]`).waitFor();
  await page.locator('header a[href="/en/travel"]').waitFor();

  published = ["zh-CN", "en", "ur"];
  await page.goto(url(hub("en")));
  await page.locator(`head link[hreflang="ur"][href="${url(hub("ur"))}"]`).waitFor({ state: "attached" });
  assert.equal(await page.locator('head link[hreflang="hi"]').count(), 0);
  await page.locator(`main a[href="${article("en")}"]`).click();
  await page.locator('.masthead-language select option[value="ur"]:enabled').waitFor({ state: "attached" });
  await page.locator(`head link[hreflang="ur"][href="${url(article("ur"))}"]`).waitFor({ state: "attached" });
  await page.locator('.masthead-language select option[value="hi"]:disabled').waitFor({ state: "attached" });
  await page.locator(".masthead-language select").selectOption("ur");
  await page.waitForURL(url(article("ur")));
  await page.getByRole("heading", { level: 1, name: title("ur") }).waitFor();
  assert.equal(await page.locator("html").getAttribute("dir"), "rtl");
  await page.locator('main a[href="/ur/travel#rail"]').click();
  await page.waitForURL(url("/ur/travel#rail"));
  await page.locator('[role="tab"][aria-selected="true"]').filter({ hasText: /ریل/ }).waitFor();

  await checkHidden("hi");

  published = ["en", "ur"];
  await checkHidden("zh-CN");
  await page.goto(url(hub("en")));
  await page.locator(`head link[hreflang="ur"][href="${url(hub("ur"))}"]`).waitFor({ state: "attached" });
  assert.equal(await page.locator('head link[hreflang="zh-CN"], head link[hreflang="x-default"]').count(), 0);
  await page.locator(`main a[href="${article("en")}"]`).click();
  await page.getByRole("heading", { level: 1, name: title("en") }).waitFor();
  await page.locator(`head link[hreflang="ur"][href="${url(article("ur"))}"]`).waitFor({ state: "attached" });
  await page.locator('.masthead-language select option[value="zh-CN"]:disabled').waitFor({ state: "attached" });
  assert.equal(await page.locator('head link[hreflang="zh-CN"], head link[hreflang="x-default"]').count(), 0);
  await page.locator(".masthead-language select").selectOption("ur");
  await page.waitForURL(url(article("ur")));
  await page.getByRole("heading", { level: 1, name: title("ur") }).waitFor();

  // A source-list outage affects the homepage's combined Guide cards separately.
  sourceListUnavailable = true;
  await page.goto(url("/en"));
  await page.getByText(SITE_UI.en.featured.error, { exact: true }).waitFor();
  await page.locator(`main a[href="${hub("en")}"]`).waitFor();
  assert.equal(await page.locator(`main a[href="${article("en")}"]`).count(), 0);
  await page.locator(`main a[href="${hub("en")}"]`).click();
  await page.locator(`main a[href="${article("en")}"]`).waitFor();
  sourceListUnavailable = false;

  published = [];
  await checkHidden("en");
} finally {
  await browser.close();
}
console.log("Travel Guides browser checks passed for empty, published, partial, translated-only and withdrawn inventories plus a source-list outage.");
