// `npm run build:release`: the only build that produces a deployable site.
//
//   PUBLIC_ORIGIN=https://lifeinuk.info API_BASE=http://127.0.0.1:8188 npm run build:release
//
// 1. Requires an explicit public https origin (never localhost).
// 2. Type-checks and builds the app (same as `npm run build`).
// 3. Loads the published inventory from the Guide API (fails if unreachable).
// 4. Prerenders every published Guide and topic hub (scripts/seo/prerender.mjs,
//    the same pipeline as `build:static`) and writes the redirect manifest.
// 5. Writes dist/sitemap.xml and dist/release-pages.json from the prerendered pages (scripts/seo/sitemap.mjs).
// 6. Validates the output and its own sitemap against the inventory (scripts/seo/release-sitemap.mjs).
//    The public sitemap describes the live release, not this one; it is only compared for information.
// Any failure exits nonzero; it never falls back to an SPA-only build.
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expectedPages, loadInventory } from "./seo/inventory.mjs";
import { resolveReleaseOrigin } from "./seo/origin.mjs";
import { prerender } from "./seo/prerender.mjs";
import { writeRedirects } from "./seo/redirects.mjs";
import { checkEmbeddedReleasePages, embedReleasePages, RELEASE_PAGES_FILE, renderReleasePages, renderSitemap, SITEMAP_FILE, sitemapEntries } from "./seo/sitemap.mjs";
import { checkCatalogue, checkReleaseSitemapFiles, compareWithPublic } from "./seo/release-sitemap.mjs";
import { formatReport, validateSeoOutput } from "./seo/validate.mjs";

const API = (process.env.API_BASE || "http://127.0.0.1:8188").replace(/\/$/, "");
const DIST = resolve(process.env.DIST_DIR || "dist");

/**
 * release/build.json: what was validated, for the deploy script (scripts/edge/deploy-site.mjs),
 * which refuses a dist/ that is not a validated release of the current, committed source.
 */
function writeReleaseMarker(details) {
  const git = (...args) => spawnSync("git", args, { encoding: "utf8" }).stdout.trim();
  const marker = { ...details, distDir: DIST, apiBase: API, commit: git("rev-parse", "HEAD"), dirty: git("status", "--porcelain") !== "", builtAt: new Date().toISOString() };
  mkdirSync(resolve("release"), { recursive: true });
  writeFileSync(resolve("release", "build.json"), JSON.stringify(marker, null, 1) + "\n", "utf8");
}

function run(step, command, args) {
  console.log(`\n▶ ${step}`);
  const result = spawnSync(command, args, { stdio: "inherit" });
  if (result.status !== 0) throw new Error(`${step} failed (exit ${result.status})`);
}

try {
  const origin = resolveReleaseOrigin(process.env.PUBLIC_ORIGIN);
  console.log(`Release build for ${origin} (Guide API ${API})`);
  // A failed build must never leave the previous build's marker next to a new, unvalidated dist/.
  rmSync(resolve("release", "build.json"), { force: true });
  run("Type-check", "npx", ["tsc", "-b"]);
  run("App build", "npx", ["vite", "build"]);
  console.log("\n▶ Load published inventory");
  const inventory = await loadInventory(API);
  console.log("▶ Prerender");
  const { written } = await prerender({ distDir: DIST, origin, inventory });
  const redirects = await writeRedirects(DIST, expectedPages(inventory));
  const entries = sitemapEntries(DIST, origin);
  writeFileSync(resolve(DIST, SITEMAP_FILE), renderSitemap(entries), "utf8");
  writeFileSync(resolve(DIST, RELEASE_PAGES_FILE), renderReleasePages(entries), "utf8");
  // The same list embedded in the release, so every page knows its own release's pages.
  const embedded = embedReleasePages(DIST, entries);
  console.log(`  release page list embedded as ${embedded}`);
  console.log(`  ${written.length} HTML files, ${redirects.length} redirects, sitemap of ${entries.length} URLs (${entries.filter((entry) => entry.lastmod).length} with lastmod)`);
  console.log("▶ Validate");
  const { errors, report } = await validateSeoOutput({ distDir: DIST, inventory, origin, release: true });
  const pages = expectedPages(inventory);
  errors.push(...checkCatalogue(inventory));
  // The release's own sitemap and page list describe exactly its canonical pages.
  const sitemap = checkReleaseSitemapFiles({ distDir: DIST, pages, inventory, origin });
  errors.push(...sitemap.errors);
  errors.push(...checkEmbeddedReleasePages(DIST, pages.map((page) => page.path)));
  report.errors = errors.length;
  console.log(formatReport(report, errors));
  console.log(`  Sitemap URLs: ${sitemap.count} of ${pages.length} canonical pages`);
  console.log("  Compared with what is live (information only, not validated against):");
  for (const line of await compareWithPublic({ api: API, pages })) console.log(`    ${line}`);
  if (errors.length) {
    console.error("\nbuild:release FAILED: the output in dist/ is not deployable.");
    process.exitCode = 1;
  } else {
    writeReleaseMarker({ origin, pages: pages.length, redirects: redirects.length });
    console.log("\nbuild:release OK: dist/ is a validated release artifact.");
  }
} catch (error) {
  console.error(`\nbuild:release FAILED: ${error.message}`);
  process.exitCode = 1;
}
