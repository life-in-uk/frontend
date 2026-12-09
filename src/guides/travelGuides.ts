import type { GuideLocale } from "./locales";

export const TRAVEL_GUIDES_CATEGORY = "travel-guides";

export const TRAVEL_GUIDES_COPY: Readonly<Record<GuideLocale, { title: string; description: string }>> = {
  "zh-CN": { title: "出行指南", description: "英国出行中的常见问题与处理步骤。" },
  "zh-TW": { title: "出行指南", description: "英國出行的常見問題與處理步驟。" },
  en: { title: "Travel Guides", description: "Practical guidance for travelling in the UK." },
  ur: { title: "سفری رہنمائی", description: "برطانیہ میں سفر کے لیے عملی رہنمائی۔" },
  hi: { title: "यात्रा मार्गदर्शिकाएँ", description: "यूके में यात्रा के लिए व्यावहारिक मार्गदर्शन।" },
};
