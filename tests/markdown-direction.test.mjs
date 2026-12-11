// Block direction for mixed-direction Guides: a block whose letters all run against its
// container (an English letter quoted on an Urdu page) gets its own `dir`; mixed text keeps the
// page direction. Direction only: no `lang` is ever inferred from the script.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { blockDir, letterDirection, parseMarkdown } from "../src/guides/markdown.ts";
import { GUIDE_DOMAINS } from "../src/guides/domains.ts";
import { NO_REFERENCES } from "../src/guides/titleReferences.ts";
import { renderBlocks, staticGuidePage } from "../src/seo/staticPages.ts";

const QR009 = JSON.parse(readFileSync(new URL("./fixtures/qr009-claim-template.json", import.meta.url), "utf8"));
const LOCALES = ["zh-CN", "zh-TW", "en", "ur", "hi"];
const toStatic = (source, locale) => renderBlocks(parseMarkdown(source), { locale, domain: GUIDE_DOMAINS.settlement, references: NO_REFERENCES });

test("letterDirection reads letters only and never names a language", () => {
  const cases = [
    ["Dear Customer Relations,", "ltr"],
    ["Réclamation : remboursement du billet, s'il vous plaît.", "ltr"], // French, Latin script
    ["Sehr geehrte Damen und Herren,", "ltr"], // German
    ["Home Office（GOV.UK）— Money laundering", "ltr"],
    ["航班取消、延误或被拒登机", "ltr"],
    ["फ़्लाइट रद्द, लेट या बोर्डिंग से इनकार", "ltr"],
    ["پرواز منسوخ، تاخیر یا سوار ہونے سے انکار", "rtl"],
    ["UK261 کے تحت میرے حقوق", null], // mixed: Urdu sentence starting with Latin
    ["CAA کی بتائی ہوئی مثالیں", null],
    ["- یہ پرواز اصل میں کون سی ایئرلائن چلا رہی ہے؟ — ‎\"Which airline is operating this flight?\"‎", null],
    ["£220 / £350 / £520", null], // no letters
    ["2026-12-11 · 3,500", null],
    ["", null],
  ];
  for (const [text, expected] of cases) assert.equal(letterDirection(text), expected, text);
});

test("blockDir turns a block only against its container", () => {
  assert.equal(blockDir("Dear Customer Relations,", "rtl"), "ltr");
  assert.equal(blockDir("Dear Customer Relations,", "ltr"), undefined);
  assert.equal(blockDir("پرواز منسوخ", "ltr"), "rtl");
  assert.equal(blockDir("پرواز منسوخ", "rtl"), undefined);
  assert.equal(blockDir("UK261 کے تحت", "rtl"), undefined);
  assert.equal(blockDir("£220", "rtl"), undefined);
});

test("the QR-009 fixture is the locked letter, byte for byte", () => {
  for (const locale of LOCALES) {
    const lines = QR009.sections[locale].split("\n");
    const letter = lines.slice(7, 38).join("\n") + "\n";
    assert.equal(createHash("sha256").update(letter).digest("hex"), QR009.templateSha256, locale);
  }
});

test("QR-009 letter: left-to-right on the Urdu page, nothing added elsewhere, no lang, no control characters", () => {
  for (const locale of LOCALES) {
    const html = toStatic(QR009.sections[locale], locale);
    const quote = html.slice(html.lastIndexOf("<blockquote"), html.lastIndexOf("</blockquote>"));
    assert.doesNotMatch(html, / lang="/, `${locale}: no lang inferred`);
    if (locale === "ur") {
      assert.match(quote, /^<blockquote dir="ltr">/, "letter turns LTR on the Urdu page");
      assert.doesNotMatch(quote.slice(quote.indexOf(">") + 1), / dir="/, "children inherit; not re-marked");
    } else {
      assert.doesNotMatch(html, / dir="/, `${locale}: LTR page, nothing to turn`);
    }
    assert.match(quote, /<ol><li>Compensation of/, `${locale}: three numbered requests`);
    assert.equal((quote.match(/<li>/g) ?? []).length, 8, locale);
    // The rendered text adds no characters: no bidi controls beyond those already in the source.
    const controls = (s) => (s.match(/[‎‏‪-‮⁦-⁩]/g) ?? []).length;
    assert.equal(controls(html), controls(QR009.sections[locale]), locale);
  }
  // Mixed Urdu items (gloss + English phrase) keep the page direction.
  assert.doesNotMatch(toStatic(QR009.sections.ur, "ur").slice(toStatic(QR009.sections.ur, "ur").lastIndexOf("</blockquote>")), / dir="/);
});

test("lists turn as a whole when every item does, else item by item", () => {
  const all = toStatic("- GOV.UK — Make a court claim for money\n- CAA — Delays", "ur");
  assert.match(all, /^<ul dir="ltr"><li>GOV/);
  const mixed = toStatic("- CAA — Delays\n- یورپی یونین", "ur");
  assert.match(mixed, /^<ul><li dir="ltr">CAA/);
  assert.match(mixed, /<li>یورپی یونین<\/li>/);
  assert.equal(toStatic("- 航班\n- 取消", "zh-CN"), "<ul><li>航班</li><li>取消</li></ul>");
  // An Urdu quotation on an English page turns RTL (symmetric rule).
  assert.match(toStatic("> پرواز منسوخ ہو گئی", "en"), /^<blockquote dir="rtl">/);
});

test("the app and the prerendered page give the same direction attributes in every language", async (t) => {
  const vite = await createServer({ configFile: false, appType: "custom", logLevel: "silent", server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
  t.after(() => vite.close());
  const { GuideMarkdown } = await vite.ssrLoadModule("/src/components/guides/GuideMarkdown.tsx");
  const app = (source, locale) => renderToStaticMarkup(createElement(GuideMarkdown, {
    domain: GUIDE_DOMAINS.settlement, locale, blocks: parseMarkdown(source), evidence: new Map(), sources: new Map(), open: new Set(), onToggle() {},
  }));
  const dirs = (html) => [...html.matchAll(/<(blockquote|p|ul|ol|li)( dir="(ltr|rtl)")?[ >]/g)].map((m) => `${m[1]}:${m[3] ?? "-"}`).join(",");
  const extra = "\n\n- GOV.UK — Make a court claim for money\n- CAA — Delays\n\n- CAA — Delays\n- یورپی یونین\n\nRéclamation : remboursement du billet.";
  for (const locale of LOCALES) {
    const source = QR009.sections[locale] + extra;
    assert.equal(dirs(app(source, locale)), dirs(toStatic(source, locale)), locale);
    assert.doesNotMatch(app(source, locale), / lang="/, locale);
  }
});

test("a prerendered checklist carries the app's task-list class, so no bullet is drawn beside ☐/☑", () => {
  assert.equal(toStatic("- [ ] one\n- [x] two", "en"), '<ul class="task-list"><li>☐ one</li><li>☑ two</li></ul>');
  assert.equal(toStatic("- [ ] one\n- plain", "en"), "<ul><li>☐ one</li><li>plain</li></ul>");
});

test("the prerendered Guide wraps its body in .guide-body, like the app", () => {
  const guide = { slug: "x", category: "settlement", title: "T", summary: "S", publishedAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z",
    content: "# T\n\nتعارف۔\n\n1. ایک\n2. دو", sources: [], evidence: [] };
  const page = staticGuidePage({ origin: "https://lifeinuk.info", locale: "ur", domainId: "settlement", guide, published: [guide], availableLocales: ["ur"] });
  assert.match(page.body, /<div class="guide-body"><p>تعارف۔<\/p>\n<ol><li>ایک<\/li><li>دو<\/li><\/ol><\/div>/);
});
