// Accessibility and mobile-polish regressions from the independent frontend review (2026-12-03), in a
// real browser with synthetic API data (no network):
//   M1  Urdu home search: an empty field is right to left (its placeholder followed LTR and was cut
//       off at the wrong end); typed text still follows its own direction (dir="auto").
//   M2  The search placeholder is never cut off: the whole one where it fits, its short form on
//       narrow inputs (8 widths × 5 locales).
//   M3  The brand link's accessible name contains its visible text (WCAG 2.5.3), then "Home".
//   M4  The skip link moves keyboard focus into <main> (not left on <body>), without a focus ring.
//   M8  Short footer language links and Guide section links are at least 24px wide (WCAG 2.5.8).
// Run against the dev server: node tests/run-browser-suites.mjs accessibility
import assert from "node:assert/strict";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const baseURL = process.env.FRONTEND_URL || "http://127.0.0.1:5179";
const LOCALES = ["zh-CN", "zh-TW", "en", "ur", "hi"];
const WIDTHS = [320, 375, 390, 430, 768, 1024, 1440, 1920];
const AT = "2026-11-20T10:00:00Z";
const SLUG = "renting-deposits-fees";
// Section names as short as the ones that produced 20px targets ("ویلز", "वेल्स").
const SHORT_SECTION = { "zh-CN": "威尔士", "zh-TW": "威爾斯", en: "Wales", ur: "ویلز", hi: "वेल्स" };

const list = (locale) => [{ slug: SLUG, category: "renting", title: `Deposits ${locale}`, summary: "Deposit summary.", publishedAt: AT, updatedAt: AT }];
const detail = (locale) => ({
  ...list(locale)[0], sources: [], evidence: [],
  content: ["## England", "Text.", "## Scotland", "Text.", `## ${SHORT_SECTION[locale]}`, "Text.", "## Northern Ireland", "Text.", "## More", "Text."].join("\n\n"),
});

const browser = await chromium.launch();
async function open(path, width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, isMobile: width < 768, hasTouch: width < 768 });
  const p = await context.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route(/\/api\//, (route) => {
    const path = new URL(route.request().url()).pathname;
    let m;
    if (path === "/api/guides") return route.fulfill({ json: list("zh-CN") });
    if ((m = /^\/api\/guides\/locales\/([^/]+)$/.exec(path))) return route.fulfill({ json: list(m[1]) });
    if ((m = /^\/api\/guides\/([^/]+)\/locales\/([^/]+)$/.exec(path)))
      return route.fulfill({ json: { locale: m[2], guide: detail(m[2]), sourceRevisionId: null, contentHash: null } });
    if (/^\/api\/guides\/[^/]+$/.test(path)) return route.fulfill({ json: detail("zh-CN") });
    return route.fulfill({ status: 503, json: {} }); // live cards are out of scope here
  });
  await p.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
  await p.goto(baseURL + path);
  return { p, context, errors };
}
const home = (locale) => (locale === "zh-CN" ? "/" : `/${locale}`);
const results = [];
async function check(name, fn) {
  try { await fn(); results.push(`PASS ${name}`); }
  catch (e) { results.push(`FAIL ${name}: ${e.message} @ ${(e.stack || "").split("\n").find((l) => l.includes("accessibility.browser.mjs")) ?? ""}`); process.exitCode = 1; }
}

/** The input's placeholder, the width it needs and the room inside the input (CSS px). */
const placeholderFit = (input) => input.evaluate((el) => {
  const style = getComputedStyle(el);
  const context = document.createElement("canvas").getContext("2d");
  context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  return { text: el.placeholder, needs: context.measureText(el.placeholder).width,
    room: el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) };
});

await check("M1: an empty Urdu search field is right to left; typed text follows its own direction", async () => {
  for (const width of [320, 390, 1440]) {
    const { p, context, errors } = await open("/ur", width);
    const input = p.locator("#home-search");
    await input.waitFor();
    const direction = () => input.evaluate((el) => ({ attr: el.getAttribute("dir"), computed: getComputedStyle(el).direction }));
    assert.deepEqual(await direction(), { attr: "rtl", computed: "rtl" }, `${width}: empty`);
    await input.fill("GP");
    assert.deepEqual(await direction(), { attr: "auto", computed: "ltr" }, `${width}: Latin query`);
    await input.fill("ویزا");
    assert.deepEqual(await direction(), { attr: "auto", computed: "rtl" }, `${width}: Urdu query`);
    await input.fill("");
    assert.equal((await direction()).computed, "rtl", `${width}: cleared`);
    assert.deepEqual(errors, []);
    await context.close();
  }
  const { p, context } = await open("/en", 390);
  assert.equal(await p.locator("#home-search").getAttribute("dir"), "ltr");
  await context.close();
});

await check("M2: the search placeholder is never cut off (8 widths × 5 locales); the whole one where it fits", async () => {
  for (const locale of LOCALES) {
    let wholeShown = false;
    for (const width of WIDTHS) {
      const { p, context } = await open(home(locale), width);
      const input = p.locator("#home-search");
      await input.waitFor();
      await p.evaluate(() => document.fonts.ready);
      await p.waitForTimeout(50);
      const fit = await placeholderFit(input);
      assert.ok(fit.needs <= fit.room + 0.5, `${locale} ${width}: "${fit.text}" needs ${fit.needs.toFixed(0)}px, has ${fit.room.toFixed(0)}px`);
      if (/GP/.test(fit.text)) wholeShown = true;
      await context.close();
    }
    assert.ok(wholeShown, `${locale}: the whole placeholder with its examples is shown at some width`);
  }
  // Resizing a page switches between the forms without a reload.
  const { p, context } = await open("/zh-CN", 1440);
  const input = p.locator("#home-search");
  await input.waitFor();
  assert.match(await input.getAttribute("placeholder"), /例如/);
  await p.setViewportSize({ width: 320, height: 800 });
  await p.waitForFunction(() => !document.querySelector("#home-search").placeholder.includes("例如"));
  await context.close();
});

await check("M3: the brand link's accessible name contains its visible text, then Home (5 locales, phone and desktop)", async () => {
  const HOME = { "zh-CN": "首页", "zh-TW": "首頁", en: "Home", ur: "صفحۂ اول", hi: "मुखपृष्ठ" };
  for (const locale of LOCALES) for (const width of [390, 1440]) {
    const { p, context } = await open(`/${locale}/renting/${SLUG}`, width);
    const brand = p.locator(".masthead-brand");
    await brand.waitFor();
    const visible = (await brand.innerText()).replace(/\s+/g, " ").trim();
    const snapshot = await brand.ariaSnapshot();
    const name = (/link "([^"]*)"/.exec(snapshot)?.[1] ?? "").replace(/\s+/g, " ").trim();
    assert.equal(await brand.getAttribute("aria-label"), null, `${locale} ${width}: no aria-label overriding the visible text`);
    assert.ok(visible.length > 0 && name.startsWith("Life in UK."), `${locale} ${width}: name "${name}"`);
    for (const part of visible.split(" ")) assert.ok(name.includes(part), `${locale} ${width}: "${part}" of the visible text is not in the name "${name}"`);
    assert.ok(name.endsWith(HOME[locale]), `${locale} ${width}: name "${name}" ends with ${HOME[locale]}`);
    await context.close();
  }
});

await check("M4: the skip link moves focus into <main>; the next Tab continues inside the page", async () => {
  for (const [path, width] of [["/en/health", 1440], [`/ur/renting/${SLUG}`, 390], ["/hi", 1440]]) {
    const { p, context } = await open(path, width);
    await p.locator("main").first().waitFor();
    await p.keyboard.press("Tab");
    assert.equal(await p.evaluate(() => document.activeElement.className), "skip-link", `${path}: first Tab`);
    assert.ok(await p.locator(".skip-link").evaluate((el) => el.getBoundingClientRect().top >= 0), `${path}: skip link shown when focused`);
    await p.keyboard.press("Enter");
    const focused = await p.evaluate(() => ({ id: document.activeElement.id, tag: document.activeElement.tagName,
      outline: getComputedStyle(document.activeElement).outlineStyle }));
    assert.deepEqual(focused, { id: "main", tag: "MAIN", outline: "none" }, path);
    await p.keyboard.press("Tab");
    assert.ok(await p.evaluate(() => document.getElementById("main").contains(document.activeElement)), `${path}: the next Tab stays in the page content`);
    await context.close();
  }
});

await check("M8: footer language links and Guide section links are at least 24px wide (ur, hi, en; 320 and 1440)", async () => {
  for (const locale of ["ur", "hi", "en"]) for (const width of [320, 1440]) {
    const { p, context } = await open(`/${locale}/renting/${SLUG}`, width);
    await p.locator(".guide-toc a").first().waitFor({ state: "attached" });
    if (!(await p.locator(".guide-toc").evaluate((el) => el.open))) await p.locator(".guide-toc summary").click();
    const sizes = await p.locator(".guide-toc a, .site-footer-nav a").evaluateAll((els) => els
      .filter((el) => el.getBoundingClientRect().width > 0)
      .map((el) => ({ text: el.textContent.trim(), w: el.getBoundingClientRect().width, h: el.getBoundingClientRect().height })));
    if (locale !== "ur") assert.ok(sizes.some((s) => s.text === "اردو"), `${locale}: the short Urdu footer link is checked`);
    const small = sizes.filter((s) => s.w < 24 || s.h < 24);
    assert.deepEqual(small, [], `${locale} ${width}: targets under 24px`);
    assert.ok(sizes.some((s) => s.text === SHORT_SECTION[locale]), `${locale}: the short section link is checked`);
    await context.close();
  }
});

await browser.close();
for (const line of results) console.log(line);
