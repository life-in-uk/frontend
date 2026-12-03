// PLAYWRIGHT_MODULE for the browser suites (tests/run-browser-suites.mjs): playwright-core (a pinned
// devDependency) with an optional browser channel, so CI can use the runner's installed Chrome
// (PLAYWRIGHT_CHANNEL=chrome) instead of downloading Playwright's own Chromium.
import { chromium as core } from "playwright-core";

const channel = process.env.PLAYWRIGHT_CHANNEL || undefined;

export const chromium = {
  launch: (options = {}) => core.launch({ ...(channel ? { channel } : {}), ...options }),
};
