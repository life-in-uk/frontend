import { getGuides, getLocalizedGuides } from "./guides/api";
import { Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { SiteHeader } from "./components/site/SiteHeader";
import { SiteFooter } from "./components/site/SiteFooter";
import { HomePage } from "./pages/HomePage";
import "./routeStyles";
import { HealthGuidePage } from "./components/health/HealthGuidePage";
import { NotFoundPage } from "./components/health/NotFoundPage";
import { FamilyVisaGuidePage } from "./components/family-visa/FamilyVisaGuidePage";
import { MoneyGuidePage } from "./components/money/MoneyGuidePage";
import { GuidePage } from "./components/guides/GuidePage";
import {
  FamilyVisaHub,
  FamilyVisaTopicPage,
  HealthHub,
  LocalizedGuideIndex,
  AboutPage,
  MoneyHub,
  OwnerEditorialPage,
  RentingHub,
  SettlementHub,
  TravelPage,
  WorkVisaHub,
} from "./routeChunks";
import { GUIDE_DOMAINS, UNIVERSITY_CATEGORY } from "./guides/domains";
import { HOUSEHOLD_CATEGORY } from "./guides/household";
import { TRAVEL_GUIDES_CATEGORY } from "./guides/travelGuides";
import { applyGuideSeo, clearGuideSeo, homeAlternates, homeDescription } from "./guides/seo";
import { GUIDE_LOCALE_LANG, GUIDE_LOCALES, GUIDE_UI, guideHomePath, textDirection } from "./guides/locales";
import { useAvailableLocales } from "./components/site/pageLanguages";
import { currentPath, localeSwitchPath, matchRoute, pageRoute, routeLocale, subscribeToLocation } from "./router";
import type { GuideLocale } from "./guides/locales";
import { SITE_UI } from "./guides/siteUi";
import "./App.css";

/**
 * The skip link moves keyboard focus into the page, not only the scroll position: <main> is not
 * focusable, so without this focus stayed on <body> and some screen readers started from the top.
 */
function focusMain() {
  const main = document.getElementById("main");
  if (!main) return;
  if (!main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");
  main.focus({ preventScroll: true });
}

function App() {
  const path = useSyncExternalStore(subscribeToLocation, currentPath);
  const route = pageRoute(matchRoute(path));
  const section =
    route.name === "home" || route.name === "localized-home"
      ? "home"
      : (route.name === "hub" || route.name === "guide" || route.name === "localized-hub" || route.name === "localized-guide")
        ? route.domain
        : route.name === "travel"
          ? "travel"
          : route.name === "about"
            ? "about"
            : undefined;
  const hubDomain = route.name === "hub" ? route.domain : undefined;
  const familyVisaHub =
    hubDomain === "family-visa" || (route.name === "localized-hub" && route.domain === "family-visa");
  const workVisaHub =
    hubDomain === "work-visa" || (route.name === "localized-hub" && route.domain === "work-visa");
  const settlementHub =
    hubDomain === "settlement" || (route.name === "localized-hub" && route.domain === "settlement");
  const rentingHub =
    hubDomain === "renting" || (route.name === "localized-hub" && route.domain === "renting");
  const activeLocale = routeLocale(route);
  const [publishedSections, setPublishedSections] = useState<{ locale: GuideLocale; categories: Set<string> }>();
  useEffect(() => {
    const controller = new AbortController();
    // Simplified Chinese pages already read /api/guides (the same published list); reuse it
    // instead of a second, identical /api/guides/locales/zh-CN request on every page.
    (activeLocale === "zh-CN" ? getGuides(controller.signal) : getLocalizedGuides(activeLocale, controller.signal))
      .then((guides) => {
        if (!controller.signal.aborted)
          setPublishedSections({ locale: activeLocale, categories: new Set(guides.map((guide) => guide.category)) });
      })
      .catch(() => { if (!controller.signal.aborted) setPublishedSections(undefined); });
    return () => controller.abort();
  }, [activeLocale]);
  const categories = publishedSections?.locale === activeLocale ? publishedSections.categories : undefined;
  const universityAvailable = categories?.has(UNIVERSITY_CATEGORY) ?? false;
  const householdAvailable = categories?.has(HOUSEHOLD_CATEGORY) ?? false;
  const travelGuidesAvailable = categories?.has(TRAVEL_GUIDES_CATEGORY) ?? false;
  const educationAvailable = categories?.has("education") ?? false;
  // One language selector, in the header, on every public page: it keeps the same page in the
  // other language (localeSwitchPath), and pages that know which languages they exist in report
  // them (components/site/pageLanguages.ts) so the others are disabled.
  const headerSwitch =
    route.name === "owner-editorial" ? undefined : (next: GuideLocale) => localeSwitchPath(route, next);
  // The same languages as plain links in the footer (crawlable; the selector is a <select>).
  const pageLocales = useAvailableLocales();
  const footerLanguages = headerSwitch
    ? GUIDE_LOCALES.filter((candidate) => !pageLocales || pageLocales.includes(candidate)).flatMap((candidate) => {
        const href = headerSwitch(candidate);
        return href ? [{ locale: candidate, href }] : [];
      })
    : [];

  useEffect(() => {
    document.documentElement.lang = GUIDE_LOCALE_LANG[activeLocale];
    document.documentElement.dir = textDirection(activeLocale);
  }, [activeLocale]);

  useEffect(() => {
    // Home pages set their title with their SEO tags below.
    if (route.name === "home" || route.name === "localized-home") return;
    else if (hubDomain === "health") document.title = "健康与 NHS · Life in UK";
    else if (hubDomain === "money") document.title = "金钱与财务 · Life in UK";
    else if (workVisaHub)
      document.title = `${GUIDE_UI[activeLocale].domain["work-visa"]} · Life in UK`;
    // Settlement, Renting and Family & Visa hubs set their own title and SEO (useClusterHubSeo).
    else if (settlementHub || rentingHub || familyVisaHub) return;
    else if (route.name === "not-found")
      document.title = `${SITE_UI[activeLocale].notFound.title} · Life in UK`;
    else if (route.name === "owner-editorial")
      document.title = "Owner editorial · Life in UK";
  }, [route.name, hubDomain, familyVisaHub, workVisaHub, settlementHub, rentingHub, activeLocale]);

  // Home pages: one canonical per locale (/zh-CN, not /), the same tags as the prerendered page.
  const isHome = route.name === "home" || route.name === "localized-home";
  useEffect(() => {
    if (!isHome) return;
    const origin = window.location.origin;
    applyGuideSeo({
      locale: activeLocale,
      canonical: new URL(guideHomePath(activeLocale), origin).href,
      title: SITE_UI[activeLocale].homeTitle,
      description: homeDescription(activeLocale),
      alternates: homeAlternates(origin),
    });
    return () => clearGuideSeo(activeLocale);
  }, [isHome, activeLocale]);

  // Unknown routes: never indexable (the host also answers them with 404, see docs/seo-hosting.md).
  useEffect(() => {
    if (route.name !== "not-found") return;
    applyGuideSeo({ locale: activeLocale, canonical: null, title: `${SITE_UI[activeLocale].notFound.title} · Life in UK`, description: "", noIndex: true });
    return () => clearGuideSeo(activeLocale);
  }, [route.name, activeLocale]);

  useEffect(() => {
    if (route.name !== "owner-editorial") return;
    applyGuideSeo({ locale: "zh-CN", canonical: null, title: "Owner editorial · Life in UK", description: "", noIndex: true });
    return () => clearGuideSeo();
  }, [route.name]);

  return (
    <>
      <a className="skip-link" href="#main" onClick={focusMain}>
        {SITE_UI[activeLocale].skipLink}
      </a>
      <SiteHeader current={section} locale={activeLocale} switchPath={headerSwitch} universityAvailable={universityAvailable} educationAvailable={educationAvailable} householdAvailable={householdAvailable} travelGuidesAvailable={travelGuidesAvailable} />
      {/* Only in-app navigation to a page whose chunk is not loaded yet shows the
          fallback; main.tsx loads the first page's chunk before rendering. Keyed
          by path so the previous page unmounts at once (its head tags and other
          effects cleaned up), rather than staying mounted, hidden, until the
          next page's chunk arrives. */}
      <Suspense key={path} fallback={<main id="main" className="route-loading" aria-busy="true" />}>
        {route.name === "home" && <HomePage />}
        {route.name === "localized-home" && <HomePage key={route.locale} locale={route.locale} />}
        {route.name === "owner-editorial" && <OwnerEditorialPage />}
        {hubDomain === "health" && <HealthHub />}
        {hubDomain === "family-visa" && <FamilyVisaHub />}
        {hubDomain === "money" && <MoneyHub />}
        {hubDomain === "work-visa" && <WorkVisaHub />}
        {hubDomain === "settlement" && <SettlementHub />}
        {(route.name === "hub" || route.name === "localized-hub") && (route.domain === UNIVERSITY_CATEGORY || route.domain === "education" || route.domain === HOUSEHOLD_CATEGORY || route.domain === TRAVEL_GUIDES_CATEGORY) && (
          <LocalizedGuideIndex locale={activeLocale} domain={route.domain} />
        )}
        {route.name === "guide" && (route.domain === UNIVERSITY_CATEGORY || route.domain === "education" || route.domain === HOUSEHOLD_CATEGORY || route.domain === TRAVEL_GUIDES_CATEGORY) && (
          <GuidePage key={route.slug} domain={GUIDE_DOMAINS[route.domain]} slug={route.slug} />
        )}
        {hubDomain === "renting" && <RentingHub />}
        {route.name === "guide" && route.domain === "health" && (
          <HealthGuidePage key={route.slug} slug={route.slug} />
        )}
        {route.name === "guide" && route.domain === "family-visa" && (
          <FamilyVisaGuidePage key={route.slug} slug={route.slug} />
        )}
        {route.name === "topic" && (
          <FamilyVisaTopicPage key={`${activeLocale}:${route.topic}`} topic={route.topic} locale={activeLocale} />
        )}
        {route.name === "guide" && route.domain === "money" && (
          <MoneyGuidePage key={route.slug} slug={route.slug} />
        )}
        {route.name === "guide" && route.domain === "work-visa" && (
          <GuidePage key={route.slug} domain={GUIDE_DOMAINS["work-visa"]} slug={route.slug} />
        )}
        {route.name === "guide" && route.domain === "settlement" && (
          <GuidePage key={route.slug} domain={GUIDE_DOMAINS.settlement} slug={route.slug} />
        )}
        {route.name === "guide" && route.domain === "renting" && (
          <GuidePage key={route.slug} domain={GUIDE_DOMAINS.renting} slug={route.slug} />
        )}
        {route.name === "localized-index" && <LocalizedGuideIndex locale={route.locale} />}
        {route.name === "about" && <AboutPage locale={route.locale} />}
        {/* Health keeps its editorial landing page and Guide look in every locale. */}
        {route.name === "localized-hub" && route.domain === "health" && <HealthHub key={route.locale} locale={route.locale} />}
        {route.name === "localized-hub" && route.domain === "money" && <MoneyHub key={route.locale} locale={route.locale} />}
        {route.name === "localized-hub" && route.domain === "work-visa" && <WorkVisaHub key={route.locale} locale={route.locale} />}
        {route.name === "localized-hub" && route.domain === "settlement" && <SettlementHub key={route.locale} locale={route.locale} />}
        {route.name === "localized-hub" && route.domain === "renting" && <RentingHub key={route.locale} locale={route.locale} />}
        {route.name === "localized-hub" && route.domain === "family-visa" && <FamilyVisaHub key={route.locale} locale={route.locale} />}
        {route.name === "localized-guide" && route.domain === "health" && (
          <HealthGuidePage key={`${route.locale}:${route.slug}`} slug={route.slug} locale={route.locale} />
        )}
        {route.name === "localized-guide" && route.domain !== "health" && (
          <GuidePage key={`${route.locale}:${route.slug}`} domain={GUIDE_DOMAINS[route.domain]} slug={route.slug} locale={route.locale} />
        )}
        {route.name === "travel" && <TravelPage key={activeLocale} locale={activeLocale} />}
        {route.name === "not-found" && <NotFoundPage locale={activeLocale} />}
      </Suspense>
      <SiteFooter locale={activeLocale} universityAvailable={universityAvailable} educationAvailable={educationAvailable} householdAvailable={householdAvailable} travelGuidesAvailable={travelGuidesAvailable} languages={footerLanguages} />
    </>
  );
}
export default App;
