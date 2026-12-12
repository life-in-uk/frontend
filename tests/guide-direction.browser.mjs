// Run via node tests/run-browser-suites.mjs guide-direction. All API data is synthetic.
// Block direction and list numbering, in the hydrated app and on the prerendered page, with the same CSS:
// the QR-009 claim letter (locked text, tests/fixtures/qr009-claim-template.json) in all five languages,
// plus mixed-script and non-English Latin-script paragraphs. Direction only: no lang is inferred.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GUIDE_LOCALES, GUIDE_LOCALE_LANG, textDirection } from "../src/guides/locales.ts";
import { staticGuidePage } from "../src/seo/staticPages.ts";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "./support/playwright-channel.mjs");
const base = new URL(process.env.FRONTEND_URL || "http://127.0.0.1:5179");
assert.equal(base.hostname, "127.0.0.1");

const QR009 = JSON.parse(readFileSync(new URL("./fixtures/qr009-claim-template.json", import.meta.url), "utf8"));
const category = "travel-guides";
const slug = "direction-fixture";
const date = "2026-11-20T12:00:00Z";
const EXTRA = {
  ur: "\n\nUK261 کے تحت آپ کے حقوق یہاں دیے گئے ہیں۔\n\nRéclamation : remboursement du billet, s'il vous plaît.\n\n- GOV.UK — Make a court claim for money\n- CAA — Delays",
  other: "\n\nRéclamation : remboursement du billet, s'il vous plaît.\n\nSehr geehrte Damen und Herren,",
};
const content = (locale) => `## Fixture\n\n${QR009.sections[locale]}${locale === "ur" ? EXTRA.ur : EXTRA.other}\n`;
const guideFor = (locale) => ({ slug, category, title: `Direction fixture (${locale})`, summary: "Synthetic summary.", publishedAt: date, updatedAt: date,
  content: content(locale), sources: [], evidence: [] });
const CONTROLS = /[‎‏‪-‮⁦-⁩]/g;

/** What the reader sees, measured in the page: directions, numbering, comma placement, copy text, overflow. */
function measure() {
  const article = document.querySelector("article");
  const quote = [...article.querySelectorAll("blockquote")].find((q) => q.textContent.includes("Dear Customer Relations"));
  const ol = quote.querySelector("ol");
  const li = ol.querySelector("li");
  const dear = [...quote.querySelectorAll("p")].find((p) => p.textContent.startsWith("Dear Customer Relations"));
  const text = dear.firstChild;
  const range = document.createRange();
  range.setStart(text, 0); range.setEnd(text, 1); const first = range.getBoundingClientRect();
  range.setStart(text, text.length - 1); range.setEnd(text, text.length); const comma = range.getBoundingClientRect();
  const selection = getSelection(); selection.selectAllChildren(quote); const copied = selection.toString(); selection.removeAllRanges();
  const byText = (start) => [...article.querySelectorAll("p")].find((p) => p.textContent.startsWith(start));
  const dirOf = (el) => el && getComputedStyle(el).direction;
  const sources = [...article.querySelectorAll("ul")].find((ul) => ul.textContent.includes("Make a court claim"));
  return {
    pageDir: getComputedStyle(article).direction,
    quoteDir: getComputedStyle(quote).direction,
    quoteBorderSide: parseFloat(getComputedStyle(quote).borderLeftWidth) > 0 ? "left" : "right",
    listStyle: getComputedStyle(ol).listStyleType,
    listIndent: parseFloat(getComputedStyle(ol).paddingInlineStart),
    items: ol.querySelectorAll(":scope > li").length,
    markerInside: li.getBoundingClientRect().left - ol.getBoundingClientRect().left > 4,
    commaAfterFirstLetter: comma.left > first.left,
    copied,
    lang: [...quote.querySelectorAll("[lang]")].length + (quote.hasAttribute("lang") ? 1 : 0),
    mixedUrdu: dirOf(byText("UK261 کے")),
    french: dirOf(byText("Réclamation")),
    sourcesDir: dirOf(sources),
    overflow: document.documentElement.scrollWidth - innerWidth,
  };
}

const browser = await chromium.launch();
const failures = [];
try {
  for (const width of [375, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.route("**/api/**", (route) => {
      const [, , resource, first, segment, last] = new URL(route.request().url()).pathname.split("/");
      if (resource !== "guides") return route.fulfill({ status: 503, json: {} });
      const locale = first === "locales" ? segment : last ?? "zh-CN";
      const guide = guideFor(locale);
      const meta = { slug, category, title: guide.title, summary: guide.summary, publishedAt: date, updatedAt: date };
      if (!first || first === "locales") return route.fulfill({ json: [meta] });
      if (first !== slug) return route.fulfill({ status: 404, json: {} });
      return route.fulfill({ json: last ? { guide, locale, sourceRevisionId: null, contentHash: null } : guide });
    });
    const prerendered = await browser.newPage({ viewport: { width, height: 900 } });
    await prerendered.route("**/*", (route) => route.abort());
    for (const locale of GUIDE_LOCALES) {
      await page.goto(new URL(`/${locale}/${category}/${slug}`, base).href);
      await page.locator("article blockquote", { hasText: "Dear Customer Relations" }).waitFor();
      const app = await page.evaluate(measure);
      const css = await page.evaluate(() => [...document.querySelectorAll("style")].map((style) => style.textContent).join("\n"));
      const guide = guideFor(locale);
      const html = staticGuidePage({ origin: "https://lifeinuk.info", locale, domainId: category, guide, published: [guide], availableLocales: [...GUIDE_LOCALES] }).body;
      await prerendered.setContent(`<!doctype html><html lang="${GUIDE_LOCALE_LANG[locale]}" dir="${textDirection(locale)}"><head><meta charset="utf-8"><style>${css}</style></head><body>${html}</body></html>`);
      const pre = await prerendered.evaluate(measure);
      const label = `${locale} @${width}px`;
      try {
        for (const [name, view] of [["app", app], ["prerendered", pre]]) {
          assert.equal(view.pageDir, textDirection(locale), `${label} ${name}: page direction`);
          assert.equal(view.quoteDir, "ltr", `${label} ${name}: the English letter reads left to right`);
          assert.equal(view.quoteBorderSide, "left", `${label} ${name}: quote border at the letter's start`);
          assert.equal(view.listStyle, "decimal", `${label} ${name}: numbered requests`);
          assert.ok(view.listIndent > 0 && view.markerInside, `${label} ${name}: numbers have room and are visible`);
          assert.equal(view.items, 3, `${label} ${name}: three numbered requests`);
          assert.ok(view.commaAfterFirstLetter, `${label} ${name}: "Dear Customer Relations," ends with its comma on the right`);
          assert.equal((view.copied.match(CONTROLS) ?? []).length, 0, `${label} ${name}: copied letter has no control characters`);
          assert.ok(view.copied.includes("Dear Customer Relations,") && view.copied.includes("[Address, email, phone]"), `${label} ${name}: copied text in order`);
          assert.equal(view.lang, 0, `${label} ${name}: no lang inferred`);
          assert.equal(view.french, "ltr", `${label} ${name}: French (Latin script) paragraph LTR, no lang`);
          assert.ok(view.overflow <= 1, `${label} ${name}: page does not widen (${view.overflow}px)`);
          if (locale === "ur") {
            assert.equal(view.mixedUrdu, "rtl", `${label} ${name}: mixed Urdu sentence starting with UK261 stays RTL`);
            assert.equal(view.sourcesDir, "ltr", `${label} ${name}: an all-Latin list turns LTR as a whole`);
          }
        }
        assert.deepEqual({ ...pre, copied: pre.copied.replace(/\s+/g, " ").trim() }, { ...app, copied: app.copied.replace(/\s+/g, " ").trim() }, `${label}: app and prerendered page agree`);
      } catch (error) {
        failures.push(error.message);
      }
    }
    await page.close();
    await prerendered.close();
  }
} finally {
  await browser.close();
}
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("guide-direction: QR-009 letter and mixed-script fixtures agree in the app and on the prerendered page, 5 languages × 375/1280 px");
