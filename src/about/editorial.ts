import type { GuideLocale } from "../guides/locales.ts";

export const EDITORIAL_LABEL = "Life in UK Editorial";

export const EDITORIAL_COPY: Record<GuideLocale, { responsibility: string; policy: string }> = {
  "zh-CN": { responsibility: "编辑责任", policy: "编辑政策与更正" },
  "zh-TW": { responsibility: "編輯責任", policy: "編輯政策與更正" },
  en: { responsibility: "Editorial responsibility", policy: "Editorial policy and corrections" },
  ur: { responsibility: "ادارتی ذمہ داری", policy: "ادارتی پالیسی اور تصحیحات" },
  hi: { responsibility: "संपादकीय ज़िम्मेदारी", policy: "संपादकीय नीति और सुधार" },
};

export function editorialPolicyPath(locale: GuideLocale): string {
  return `/${locale}/about#corrections`;
}
