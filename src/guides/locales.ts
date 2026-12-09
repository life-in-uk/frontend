import { EDUCATION_COPY } from "./education.ts";
import { HOUSEHOLD_CATEGORY, HOUSEHOLD_COPY } from "./household.ts";
import { TRAVEL_GUIDES_CATEGORY, TRAVEL_GUIDES_COPY } from "./travelGuides.ts";
import type { GuideDomainId } from "./domains.ts";

export const UNIVERSITY_COPY = {
  "zh-CN": { title: "大学申请与学生签证", description: "了解本科申请、录取、英格兰学生资助和英国学生签证。" },
  "zh-TW": { title: "大學申請與學生簽證", description: "了解大學本科申請、錄取、英格蘭學生資助及英國學生簽證。" },
  en: { title: "University Applications & Student Visas", description: "Guides to undergraduate applications, offers, Student Finance England and UK Student visas." },
  ur: { title: "یونیورسٹی میں درخواست اور اسٹوڈنٹ ویزا", description: "انڈرگریجویٹ درخواستوں، داخلے کی پیشکشوں، انگلینڈ میں طلبہ کی مالی معاونت اور برطانوی اسٹوڈنٹ ویزے کی رہنمائی۔" },
  hi: { title: "विश्वविद्यालय आवेदन और छात्र वीज़ा", description: "स्नातक आवेदन, दाख़िले के प्रस्ताव, इंग्लैंड में छात्र वित्त और यूके छात्र वीज़ा की मार्गदर्शिकाएँ।" },
} as const;

export const GUIDE_LOCALES = ["zh-CN", "zh-TW", "en", "ur", "hi"] as const;
export type GuideLocale = (typeof GUIDE_LOCALES)[number];

export const GUIDE_LOCALE_LABELS: Record<GuideLocale, string> = {
  "zh-CN": "简体中文",
  "zh-TW": "繁體中文",
  en: "English",
  ur: "اردو",
  hi: "हिन्दी",
};

export const GUIDE_LOCALE_LANG: Record<GuideLocale, string> = {
  "zh-CN": "zh-CN",
  "zh-TW": "zh-TW",
  en: "en-GB",
  ur: "ur",
  hi: "hi",
};

/** BCP 47 hreflang values shared with the backend sitemap output. */
export const GUIDE_LOCALE_HREFLANG: Record<GuideLocale, string> = {
  "zh-CN": "zh-CN",
  "zh-TW": "zh-TW",
  en: "en-GB",
  ur: "ur",
  hi: "hi",
};

export const GUIDE_UI: Record<GuideLocale, {
  language: string; home: string; loading: string; notFound: string; notFoundText: string;
  unavailable: string; retry: string; updated: string; evidenceCount: string; evidenceIntro: string;
  evidenceLink: string; related: string; newWindow: string; evidenceLabel: string;
  evidenceMissing: string; sourceMissing: string; noSource: string; exampleSource: string;
  locator: string; excerpt: string; note: string; accessed: string;
  /** Heading of a long Guide's section list. */
  onThisPage: string;
  domain: Record<GuideDomainId, string>;
}> = {
  "zh-CN": { language: "语言", home: "首页", loading: "正在加载指南…", notFound: "没有找到这篇指南", notFoundText: "链接可能有误，或者这篇指南暂时不在了。", unavailable: "指南暂时无法加载", retry: "请稍后再试。", updated: "更新于", evidenceCount: "处标注了依据", evidenceIntro: "文中标着依据链接的地方，可以点开查看这句话依据的资料和机构。", evidenceLink: "查看依据", related: "相关指南", newWindow: "（在新窗口打开）", evidenceLabel: "这句话的依据", evidenceMissing: "这条依据暂时无法显示。文末列出了本文使用的全部来源。", sourceMissing: "来源信息暂缺。", noSource: "这条依据暂时没有可显示的来源。", exampleSource: "价格举例 · 非官方资料", locator: "原文位置", excerpt: "原文摘录", note: "说明", accessed: "查阅日期", onThisPage: "本页内容", domain: { [TRAVEL_GUIDES_CATEGORY]: TRAVEL_GUIDES_COPY["zh-CN"].title, [HOUSEHOLD_CATEGORY]: HOUSEHOLD_COPY["zh-CN"].title, education: EDUCATION_COPY["zh-CN"].title, "university-applications-student-visas": UNIVERSITY_COPY["zh-CN"].title, health: "健康与 NHS", "family-visa": "家庭与签证", money: "金钱与财务", "work-visa": "工作签证", settlement: "永居与入籍", renting: "租房与入住" } },
  "zh-TW": { language: "語言", home: "首頁", loading: "正在載入指南…", notFound: "找不到這篇指南", notFoundText: "連結可能有誤，或這篇指南暫時無法使用。", unavailable: "指南暫時無法載入", retry: "請稍後再試。", updated: "更新於", evidenceCount: "處標註了依據", evidenceIntro: "文中標示依據連結的地方，可以點開查看這句話所依據的資料和機構。", evidenceLink: "查看依據", related: "相關指南", newWindow: "（在新視窗開啟）", evidenceLabel: "這句話的依據", evidenceMissing: "這條依據暫時無法顯示。本文使用的來源列於文末。", sourceMissing: "來源資料暫缺。", noSource: "這條依據暫時沒有可顯示的來源。", exampleSource: "價格示例 · 非官方資料", locator: "原文位置", excerpt: "原文摘錄", note: "說明", accessed: "查閱日期", onThisPage: "本頁內容", domain: { [TRAVEL_GUIDES_CATEGORY]: TRAVEL_GUIDES_COPY["zh-TW"].title, [HOUSEHOLD_CATEGORY]: HOUSEHOLD_COPY["zh-TW"].title, education: EDUCATION_COPY["zh-TW"].title, "university-applications-student-visas": UNIVERSITY_COPY["zh-TW"].title, health: "健康與 NHS", "family-visa": "家庭與簽證", money: "金錢與財務", "work-visa": "工作簽證", settlement: "永居與入籍", renting: "租房與入住" } },
  en: { language: "Language", home: "Home", loading: "Loading guide…", notFound: "Guide not found", notFoundText: "The link may be incorrect, or this guide is not currently available.", unavailable: "Guide temporarily unavailable", retry: "Please try again later.", updated: "Updated", evidenceCount: "evidence references", evidenceIntro: "Select an evidence link to see the source and organisation behind that statement.", evidenceLink: "View evidence", related: "Related guides", newWindow: "(opens in a new window)", evidenceLabel: "Evidence for this statement", evidenceMissing: "This evidence cannot be displayed. All sources used are listed at the end.", sourceMissing: "Source details are unavailable.", noSource: "No source is currently available for this evidence.", exampleSource: "Price example · unofficial source", locator: "Source location", excerpt: "Source excerpt", note: "Note", accessed: "Accessed", onThisPage: "On this page", domain: { [TRAVEL_GUIDES_CATEGORY]: TRAVEL_GUIDES_COPY["en"].title, [HOUSEHOLD_CATEGORY]: HOUSEHOLD_COPY["en"].title, education: EDUCATION_COPY["en"].title, "university-applications-student-visas": UNIVERSITY_COPY["en"].title, health: "Health and NHS", "family-visa": "Family and visas", money: "Money and finance", "work-visa": "Work visas", settlement: "Settlement and citizenship", renting: "Renting and moving in" } },
  ur: { language: "زبان", home: "صفحۂ اول", loading: "رہنمائی لوڈ ہو رہی ہے…", notFound: "رہنمائی نہیں ملی", notFoundText: "لنک غلط ہو سکتا ہے یا یہ رہنمائی فی الحال دستیاب نہیں۔", unavailable: "رہنمائی عارضی طور پر دستیاب نہیں", retry: "براہِ کرم بعد میں دوبارہ کوشش کریں۔", updated: "تازہ کاری", evidenceCount: "حوالہ جات", evidenceIntro: "کسی دعوے کے پیچھے موجود ماخذ اور ادارہ دیکھنے کے لیے حوالہ کھولیں۔", evidenceLink: "حوالہ دیکھیں", related: "متعلقہ رہنمائی", newWindow: "(نئی ونڈو میں کھلے گا)", evidenceLabel: "اس بیان کا ماخذ", evidenceMissing: "یہ حوالہ فی الحال نہیں دکھایا جا سکتا۔ تمام ماخذ آخر میں درج ہیں۔", sourceMissing: "ماخذ کی تفصیل دستیاب نہیں۔", noSource: "اس حوالے کے لیے فی الحال کوئی ماخذ دستیاب نہیں۔", exampleSource: "قیمت کی مثال · غیر سرکاری ماخذ", locator: "ماخذ میں مقام", excerpt: "ماخذ کا اقتباس", note: "وضاحت", accessed: "دیکھنے کی تاریخ", onThisPage: "اس صفحے پر", domain: { [TRAVEL_GUIDES_CATEGORY]: TRAVEL_GUIDES_COPY["ur"].title, [HOUSEHOLD_CATEGORY]: HOUSEHOLD_COPY["ur"].title, education: EDUCATION_COPY["ur"].title, "university-applications-student-visas": UNIVERSITY_COPY["ur"].title, health: "صحت اور NHS", "family-visa": "خاندان اور ویزا", money: "رقم اور مالیات", "work-visa": "ورک ویزا", settlement: "مستقل رہائش اور شہریت", renting: "کرایہ داری اور منتقلی" } },
  hi: { language: "भाषा", home: "मुखपृष्ठ", loading: "मार्गदर्शिका लोड हो रही है…", notFound: "मार्गदर्शिका नहीं मिली", notFoundText: "लिंक गलत हो सकता है या यह मार्गदर्शिका अभी उपलब्ध नहीं है।", unavailable: "मार्गदर्शिका अभी उपलब्ध नहीं है", retry: "कृपया बाद में फिर प्रयास करें।", updated: "अपडेट", evidenceCount: "साक्ष्य संदर्भ", evidenceIntro: "किसी कथन के पीछे का स्रोत और संस्था देखने के लिए साक्ष्य लिंक चुनें।", evidenceLink: "साक्ष्य देखें", related: "संबंधित मार्गदर्शिकाएँ", newWindow: "(नई विंडो में खुलेगा)", evidenceLabel: "इस कथन का आधार", evidenceMissing: "यह साक्ष्य अभी नहीं दिखाया जा सकता। सभी स्रोत अंत में दिए गए हैं।", sourceMissing: "स्रोत का विवरण उपलब्ध नहीं है।", noSource: "इस साक्ष्य के लिए अभी कोई स्रोत उपलब्ध नहीं है।", exampleSource: "कीमत का उदाहरण · गैर-आधिकारिक स्रोत", locator: "स्रोत में स्थान", excerpt: "स्रोत का अंश", note: "टिप्पणी", accessed: "देखने की तारीख", onThisPage: "इस पेज पर", domain: { [TRAVEL_GUIDES_CATEGORY]: TRAVEL_GUIDES_COPY["hi"].title, [HOUSEHOLD_CATEGORY]: HOUSEHOLD_COPY["hi"].title, education: EDUCATION_COPY["hi"].title, "university-applications-student-visas": UNIVERSITY_COPY["hi"].title, health: "स्वास्थ्य और NHS", "family-visa": "परिवार और वीज़ा", money: "धन और वित्त", "work-visa": "वर्क वीज़ा", settlement: "स्थायी निवास और नागरिकता", renting: "किराए पर घर और रहने आना" } },
};

export function isGuideLocale(value: string): value is GuideLocale {
  return (GUIDE_LOCALES as readonly string[]).includes(value);
}

export function textDirection(locale: GuideLocale): "ltr" | "rtl" {
  return locale === "ur" ? "rtl" : "ltr";
}

export function localizedGuidePath(
  locale: GuideLocale,
  domain: string,
  slug?: string,
): string {
  return `/${locale}/${domain}${slug ? `/${encodeURIComponent(slug)}` : ""}`;
}

/**
 * In-app navigation path for a locale: always the canonical prefixed route
 * (`/zh-CN/health/:slug`, `/en/health/:slug`). The original Simplified
 * Chinese short routes (`/health/:slug`) still work, and permanently redirect
 * on the public host (dist/seo-redirects.json), but nothing links to them, so
 * no internal link goes through a redirect.
 */
export function guideRoutePath(
  locale: GuideLocale,
  domain: string,
  slug?: string,
): string {
  return localizedGuidePath(locale, domain, slug);
}

/** A locale's home page, also its canonical URL (`/` redirects to `/zh-CN`). */
export function guideHomePath(locale: GuideLocale): string {
  return `/${locale}`;
}
